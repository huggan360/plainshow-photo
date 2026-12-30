import { CLEAN, clouds, COLORS, covered, DEPTH_MAP, get, lamps, lampSize, MAX_CLOUDS, MAX_LAMPS, opens, strength, SURFACE } from './recipe.ts';
import { frameOf, KINDS } from './frames.ts';
import type { Shine } from './auto.ts';
import type { Cloud, Lamp, Mask, MaskPart, Recipe, Settings } from './recipe.ts';
import { BLUR, CLEANED, DEVELOP, DRIFT, FINISH, INPUT, MASK, VERTEX, VIEW } from './shaders.ts';
import { BLOCK, vapour } from './vapour.ts';
import { AIR, BOUNCE, BRIGHT, DEPTH, CLOUD, FOG, GATHER, GLOW, HAZE, OVERCAST, PATHS, REFINE, REFLECT, SHAPE, SLOPES, SPREAD, SURFACES } from './fx.ts';
import { autoFocus, ground, lightsIn, stand } from './auto.ts';

/** Local adjustments, in the order the shader reads them, with their slider range. */
export const LOCAL = [['exposure', 1], ['contrast', 100], ['highlights', 100], ['shadows', 100], ['whites', 100], ['blacks', 100], ['temp', 100], ['tint', 100], ['texture', 100], ['clarity', 100], ['dehaze', 100], ['saturation', 100]] as const;
/** What a mask can change besides `LOCAL`, by the key in its settings. Curves, mixer and grading use the names of the whole photo's settings. */
const MORE = [['vibrance', 100], ['hue', 100], ['sharpen', 100], ['noise', 100], ['colorNoise', 100], ['defringe', 100], ['tintHue', 360], ['tintSat', 100]] as const;
const RANGES = ['shadows', 'midtones', 'highlights', 'global'], CHANNELS = ['red', 'green', 'blue', 'rgb'], OWN = 19;
/** One row of the settings texture: 0-4 values, 5-12 mixer, 13-15 and 18 grading, 16 which of those are used, 17 how grading blends. */
function ownRow(m: Settings): number[] {
    const row = new Array<number>(OWN * 4).fill(0), n = (k: string, other = 0) => (typeof m[k] === 'number' ? m[k] as number : other);
    LOCAL.forEach(([k, range], i) => { row[i] = n(k) / range; }); MORE.forEach(([k, range], i) => { row[12 + i] = n(k) / range; });
    COLORS.forEach((c, i) => ['hue', 'sat', 'lum'].forEach((k, j) => { row[(5 + i) * 4 + j] = n(`mixer.${c}.${k}`) / 100; }));
    RANGES.forEach((r, i) => [['hue', 360], ['sat', 100], ['lum', 100]].forEach(([k, range], j) => { row[(i < 3 ? 13 + i : 18) * 4 + j] = n(`grade.${r}.${k}`) / (range as number); }));
    ['curve.', 'mixer.', 'grade.'].forEach((p, i) => { row[64 + i] = Object.keys(m).some((k) => k.startsWith(p)) ? 1 : 0; });
    row[68] = n('grade.blending', 50) / 100; row[69] = n('grade.balance') / 100;
    return row;
}
export const MAX_MASKS = 8, MAX_SPOTS = 32;

export type Source = { width: number; height: number } & ({ image: TexImageSource } | { linear: Uint16Array; /** Brightest usable value over white, for RAW. */ headroom?: number; /** Tone curve this photo starts from. */ base?: number[][] });
export type Spot = { x: number; y: number; sx: number; sy: number; r: number; feather: number; clone?: boolean };
/** One byte a pixel; with a `gain`, a picture of four, made that much brighter. */
export type Shape = { data: Uint8Array; width: number; height: number; version: string; gain?: number; /** The byte after `data` of each value, for a depth map with slopes as smooth as what it shows. */ fine?: Uint8Array };
export type Bitmaps = (part: MaskPart) => Shape | null;
/** A light's color in linear light, about as bright whatever the color. */
function tone({ hue, sat }: Lamp): number[] {
    const rgb = [5, 3, 1].map((k) => { const x = (k + hue / 60) % 6, v = 1 - sat / 100 * Math.max(0, Math.min(x, 4 - x, 1)); return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    const by = Math.sqrt(Math.max(.12, rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722)); return rgb.map((v) => v / by);
}
export const BLURS = ['soft', 'lens', 'zoom', 'spin', 'motion'] as const;
type Target = { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number };
type Uniform = number | boolean | number[] | Float32Array;

const num = (recipe: Recipe, key: string) => get(recipe, key) as number;

/** The oriented size, before cropping. */
export function orientedSize(recipe: Recipe, width: number, height: number): [number, number] {
    return num(recipe, 'geometry.turns') % 2 ? [height, width] : [width, height];
}
export function outputSize(recipe: Recipe, width: number, height: number): [number, number] {
    const [w, h] = orientedSize(recipe, width, height), crop = get(recipe, 'geometry.crop') as number[];
    return [Math.max(1, Math.round(w * crop[2])), Math.max(1, Math.round(h * crop[3]))];
}

/** How wide each side of the chosen frame is. */
const sidesOf = (recipe: Recipe) => { const f = frameOf(get(recipe, 'retro.frame')), k = num(recipe, 'frame.size') / 100; return f?.sides.map((m) => m * k); };
/** The picture is made smaller to fit inside its frame: the middle of the opening, and how much smaller. */
function framing(recipe: Recipe, w: number, h: number): [number, number, number] {
    const m = sidesOf(recipe); if (!m) return [.5, .5, 1];
    const unit = Math.min(w, h), x = m[0] * unit / w, y = m[1] * unit / h, wide = 1 - x - m[2] * unit / w, tall = 1 - y - m[3] * unit / h;
    return [x + wide / 2, y + tall / 2, Math.max(wide, tall)];
}
/** From a point of the finished picture, frame included, to one of the picture in it. */
export function inFrame(recipe: Recipe, width: number, height: number, u: number, v: number): [number, number] {
    const [x, y, k] = framing(recipe, ...outputSize(recipe, width, height)); return [(u - x) / k + .5, (v - y) / k + .5];
}

/** Where a point of the finished picture (0 to 1) comes from in the original. Mirrors FINISH. */
export function toSource(recipe: Recipe, width: number, height: number, u: number, v: number): [number, number] {
    const [w, h] = orientedSize(recipe, width, height), crop = get(recipe, 'geometry.crop') as number[];
    const a = num(recipe, 'geometry.angle') * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    [u, v] = inFrame(recipe, width, height, u, v);
    let x = (crop[0] + u * crop[2] - .5) * w, y = (crop[1] + v * crop[3] - .5) * h;
    [x, y] = [c * x + s * y, -s * x + c * y];
    const p = Math.max(.1, 1 + num(recipe, 'geometry.horizontal') / 200 * x / w + num(recipe, 'geometry.vertical') / 200 * y / h);
    x /= p; y /= p;
    const k = 1 + num(recipe, 'lens.distortion') / 500 * (x * x + y * y) / (w * w + h * h) * 4;
    x = x * k / w * (get(recipe, 'geometry.flipX') ? -1 : 1); y = y * k / h * (get(recipe, 'geometry.flipY') ? -1 : 1);
    const turns = num(recipe, 'geometry.turns');
    if (turns === 1) [x, y] = [y, -x]; else if (turns === 2) [x, y] = [-x, -y]; else if (turns === 3) [x, y] = [-y, x];
    return [x + .5, y + .5];
}

/** Where a point of the original shows in the finished picture: the other way around, found step by step. */
export function fromSource(recipe: Recipe, width: number, height: number, x: number, y: number): [number, number] {
    let u = .5, v = .5; const e = 1e-3;
    for (let i = 0; i < 12; i++) {
        const [px, py] = toSource(recipe, width, height, u, v), [ax, ay] = toSource(recipe, width, height, u + e, v), [bx, by] = toSource(recipe, width, height, u, v + e);
        const a = (ax - px) / e, b = (bx - px) / e, c = (ay - py) / e, d = (by - py) / e, det = a * d - b * c, dx = x - px, dy = y - py; if (Math.abs(det) < 1e-9) break;
        u = Math.min(9, Math.max(-9, u + (d * dx - b * dy) / det)); v = Math.min(9, Math.max(-9, v + (a * dy - c * dx) / det));
    }
    return [u, v];
}

/** A smooth curve through the points that never overshoots (monotone cubic). */
export function curveTable(points: number[][], size = 1024): Float32Array {
    const p = [...points].sort((a, b) => a[0] - b[0]), n = p.length, out = new Float32Array(size);
    const slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / Math.max(1e-6, q[0] - p[i][0]));
    const m = p.map((_, i) => i === 0 ? slope[0] ?? 0 : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : 2 / (1 / slope[i - 1] + 1 / slope[i]));
    for (let i = 0, j = 0; i < size; i++) {
        const x = i / (size - 1);
        while (j < n - 2 && x > p[j + 1][0]) j++;
        if (n < 2 || x <= p[0][0]) { out[i] = p[0]?.[1] ?? x; continue; }
        if (x >= p[n - 1][0]) { out[i] = p[n - 1][1]; continue; }
        const h = Math.max(1e-6, p[j + 1][0] - p[j][0]), t = (x - p[j][0]) / h, t2 = t * t, t3 = t2 * t;
        out[i] = Math.min(1, Math.max(0, (2 * t3 - 3 * t2 + 1) * p[j][1] + (t3 - 2 * t2 + t) * h * m[j] + (-2 * t3 + 3 * t2) * p[j + 1][1] + (t3 - t2) * h * m[j + 1]));
    }
    return out;
}

/** Enough light paths to look finished on the screen. */
const PATHS_SHOWN = 256;
/** Mist, from quick to fine: its longest side, steps through it, and steps from there to each light. */
const CLOUD_LEVELS = [[560, 16], [1000, 28], [2000, 48]] as const;
/** The balls a cloud is heaped up from, always the same for the same shape. */
function heap(c: Cloud): number[] {
    let n = Math.floor(c.seed * 977) + 1; const random = () => { n = Math.imul(n ^ (n >>> 15), 2246822507) ^ Math.imul(n ^ (n >>> 13), 3266489909); return ((n ^= n >>> 16) >>> 0) / 4294967296; }, wide = halfWidth(c);
    return Array.from({ length: 8 }, (_, i) => { const x = (i / 7 * 2 - 1) * wide, r = .15 + .25 * (1 - (x / wide) ** 2) * (.5 + .8 * random()) + .07 * random(); return [x + (random() - .5) * .25, .24 - r * .7 - (i % 2) * .1 * random(), (random() - .5) * .5, r]; }).flat();
}
const halfWidth = (c: Cloud) => .2 + 2 * c.wide / 100;
const FOG_LEVELS = [[420, 12, 10], [720, 18, 14], [1200, 32, 24]] as const;

export class Renderer {
    private power = -1; private shine?: { source: Target; version: string; lights: Shine[] };
    readonly gl: WebGL2RenderingContext;
    private programs = new Map<string, { program: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }>();
    private source?: Target; private wide?: Target; private fine?: Target; private developed?: Target; private made?: Target; private madeKey = ''; private mip?: Target; private mipKey = '';
    private maskArray?: { texture: WebGLTexture; width: number; height: number }; private maskKeys: string[] = [];
    private curve?: WebGLTexture; private local?: WebGLTexture; private curveKey = ''; private developKey = ''; private headroom = 1; private base: number[][] | null = null;
    private clean?: { version: string; texture: WebGLTexture; drift: Target; made: Target; ai: number; gain: number; width: number; height: number };
    private shapes = new Map<string, { texture: WebGLTexture; version: string }>();

    readonly canvas: HTMLCanvasElement | OffscreenCanvas;

    constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
        this.canvas = canvas;
        const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
        if (!gl) throw new Error('This device has no WebGL 2.');
        if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics card cannot edit photos.');
        this.gl = gl;
        gl.bindVertexArray(gl.createVertexArray());
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    }
    get maxSize() { return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number; }
    get size(): [number, number] { return this.source ? [this.source.width, this.source.height] : [0, 0]; }

    private use(name: string, code: string) {
        const gl = this.gl;
        let entry = this.programs.get(name);
        if (!entry) {
            const program = gl.createProgram()!;
            for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, code]] as const) {
                const shader = gl.createShader(type)!;
                gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
                if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${gl.getShaderInfoLog(shader)}`);
            }
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${gl.getProgramInfoLog(program)}`);
            this.programs.set(name, entry = { program, at: new Map() });
        }
        gl.useProgram(entry.program);
        const at = (key: string) => { if (!entry!.at.has(key)) entry!.at.set(key, gl.getUniformLocation(entry!.program, key)); return entry!.at.get(key)!; };
        return {
            int: (key: string, value: number) => gl.uniform1i(at(key), value),
            set: (values: Record<string, Uniform>) => { for (const [key, value] of Object.entries(values)) {
                if (typeof value === 'number') gl.uniform1f(at(key), value);
                else if (typeof value === 'boolean') gl.uniform1i(at(key), value ? 1 : 0);
                else (gl as never as Record<string, Function>)[`uniform${value.length}fv`].call(gl, at(key), value);
            } },
            list: (key: string, size: 1 | 2 | 3 | 4, value: number[]) => { if (value.length) (gl as never as Record<string, Function>)[`uniform${size}fv`].call(gl, at(key), value); },
            bind: (unit: number, key: string, texture: WebGLTexture, target: number = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, texture); gl.uniform1i(at(key), unit); },
            draw: (to: { frame: WebGLFramebuffer | null; width: number; height: number }) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame); gl.viewport(0, 0, to.width, to.height); gl.uniform1i(at('uFlip'), to.frame ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3); },
        };
    }
    private texture(target: number = this.gl.TEXTURE_2D, filter: number = this.gl.LINEAR) {
        const gl = this.gl, texture = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE7); gl.bindTexture(target, texture);
        for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, key, value);
        return texture;
    }
    private target(width: number, height: number, format: number = this.gl.RGBA16F): Target {
        const gl = this.gl, texture = this.texture(), frame = gl.createFramebuffer()!;
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Not enough graphics memory for this photo.');
        return { texture, frame, width, height };
    }
    private free(target?: Target) { if (target) { this.gl.deleteTexture(target.texture); this.gl.deleteFramebuffer(target.frame); } }

    load(source: Source) {
        const gl = this.gl, { width, height } = source;
        if (Math.max(width, height) > this.maxSize) throw new Error('This photo is larger than the graphics card can hold.');
        [this.source, this.wide, this.fine, this.developed, this.made, this.mip].forEach((t) => this.free(t)); this.forget(); this.canTrace = undefined; this.made = this.mip = undefined; this.madeKey = this.mipKey = '';
        if (this.maskArray) gl.deleteTexture(this.maskArray.texture);
        this.shapes.forEach((s) => gl.deleteTexture(s.texture)); this.shapes.clear();
        this.dropClean(); this.maskArray = undefined; this.maskKeys = []; this.developKey = ''; this.developed = undefined;
        const upload = this.texture(gl.TEXTURE_2D, gl.NEAREST);
        let scale = 1; this.headroom = 1; this.base = 'linear' in source ? source.base ?? null : null;
        if ('linear' in source) {
            // Half floats keep RAW's full range and need no extension to filter.
            const half = new Uint16Array(width * height * 4), table = halfTable();
            for (let i = 0, j = 0; i < source.linear.length; i += 3, j += 4) { half[j] = table[source.linear[i]]; half[j + 1] = table[source.linear[i + 1]]; half[j + 2] = table[source.linear[i + 2]]; half[j + 3] = 0x3c00; }
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, half);
            this.headroom = scale = source.headroom ?? 1;
        } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source.image);
        this.source = this.target(width, height);
        const input = this.use('input', INPUT);
        input.bind(0, 'uImage', upload); input.set({ uLinear: 'linear' in source, uScale: scale }); input.draw(this.source);
        gl.deleteTexture(upload);
        this.wide = this.blurred(8, 1 / 40); this.fine = this.blurred(2, 1 / 700);
    }
    private blurred(divide: number, radius: number): Target {
        const s = this.source!, w = Math.max(1, Math.round(s.width / divide)), h = Math.max(1, Math.round(s.height / divide));
        const a = this.target(w, h), b = this.target(w, h), step = Math.max(s.width, s.height) * radius / 5;
        let from = s;
        for (const [to, x, y] of [[a, step / s.width, 0], [b, 0, step / s.height]] as const) { const blur = this.use('blur', BLUR); blur.bind(0, 'uImage', from.texture); blur.set({ uStep: [x, y] }); blur.draw(to); from = to; }
        this.free(a);
        return b;
    }

    private dropClean() { if (this.clean) { this.gl.deleteTexture(this.clean.texture); this.free(this.clean.drift); this.free(this.clean.made); this.clean = undefined; } }
    /** How much brighter the denoising model should see this photo: it was not made for the dark. */
    private gain(): number {
        const to = this.target(96, 96, this.gl.RGBA8), p = this.use('view', VIEW), px = new Uint8Array(96 * 96 * 4), l = new Uint8Array(96 * 96);
        p.bind(0, 'uImage', this.source!.texture); p.set({ uGain: 1 }); p.draw(to); this.gl.readPixels(0, 0, 96, 96, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px); this.free(to);
        for (let i = 0; i < l.length; i++) l[i] = Math.round(px[i * 4] * .2126 + px[i * 4 + 1] * .7152 + px[i * 4 + 2] * .0722); l.sort();
        const v = Math.max(1, l[Math.floor(l.length * .7)]) / 255, linear = v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return 2 ** Math.round(Math.log2(Math.min(8, Math.max(1, .2 / linear))));
    }
    /** The lights in the photo itself, found once for a photo and its depth. */
    private ownLights(depth: Shape): Shine[] {
        if (this.shine?.source === this.source && this.shine?.version === depth.version) return this.shine!.lights;
        const N = 128, gain = this.gain(), to = this.target(N, N, this.gl.RGBA8), small = this.smaller(this.source!), p = this.use('view', VIEW), px = new Uint8Array(N * N * 4);
        p.bind(0, 'uImage', small.texture); p.set({ uGain: gain }); p.draw(to); this.gl.readPixels(0, 0, N, N, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px); this.free(to); this.free(small);
        this.shine = { source: this.source!, version: depth.version, lights: lightsIn({ data: px, width: N, height: N } as never, depth).slice(0, 10 - MAX_LAMPS) }; return this.shine.lights;
    }
    /** The photo for the denoising model, in the size it has here. */
    forModel(): { data: Uint8Array; width: number; height: number; gain: number } {
        const gl = this.gl, { width, height } = this.source!, gain = this.gain(), to = this.target(width, height, gl.RGBA8), p = this.use('view', VIEW), data = new Uint8Array(width * height * 4);
        p.bind(0, 'uImage', this.source!.texture); p.set({ uGain: gain }); p.draw(to); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data); this.free(to); return { data, width, height, gain };
    }
    /** The photo with `ai` (0 to 1) of its noise gone, or as it is while the model has not made that yet. */
    private cleaned(found: Shape | null, ai: number): Target {
        const gl = this.gl, s = this.source!; if (!found?.gain || ai <= 0 || found.width > s.width * 2) return s;
        const setUp = (p: ReturnType<Renderer['use']>, c: { texture: WebGLTexture }) => { p.bind(0, 'uImage', s.texture); p.bind(1, 'uClean', c.texture); p.set({ uGain: found.gain!, uPixel: [1 / found.width, 1 / found.height], uFiner: s.width > found.width * 1.2 }); };
        if (this.clean?.version !== found.version || this.clean.width !== found.width || this.clean.gain !== found.gain) {
            this.dropClean(); const texture = this.texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, found.width, found.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, found.data);
            const w = Math.max(1, Math.round(s.width / 12)), h = Math.max(1, Math.round(s.height / 12)), a = this.target(w, h), b = this.target(w, h), step = Math.max(s.width, s.height) / 70 / 5, p = this.use('drift', DRIFT);
            setUp(p, { texture }); p.set({ uStep: [1 / w, 1 / h] }); p.draw(a);
            for (const [from, to, x, y] of [[a, b, step / s.width, 0], [b, a, 0, step / s.height]] as const) { const blur = this.use('blur', BLUR); blur.bind(0, 'uImage', from.texture); blur.set({ uStep: [x, y] }); blur.draw(to); }
            this.free(b); this.clean = { version: found.version, texture, drift: a, made: this.target(s.width, s.height), ai: -1, gain: found.gain, width: found.width, height: found.height };
        }
        const c = this.clean; if (c.ai !== ai) { const p = this.use('cleaned', CLEANED); setUp(p, c); p.bind(2, 'uDrift', c.drift.texture); p.set({ uAmount: [ai, Math.min(1, ai * 1.5)] }); p.draw(c.made); c.ai = ai; }
        return c.made;
    }

    private drawMasks(masks: Mask[], bitmaps: Bitmaps) {
        const gl = this.gl, s = this.source!, shrink = Math.min(1, 2048 / Math.max(s.width, s.height)), w = Math.max(1, Math.round(s.width * shrink)), h = Math.max(1, Math.round(s.height * shrink));
        if (!this.maskArray) {
            const texture = this.texture(gl.TEXTURE_2D_ARRAY);
            gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, MAX_MASKS);
            this.maskArray = { texture, width: w, height: h }; this.maskKeys = [];
        }
        let pair: Target[] | null = null;
        masks.forEach((mask, layer) => {
            const found = mask.parts.map((part) => (['linear', 'radial', 'color', 'luminance'].includes(part.kind) ? null : bitmaps(part)));
            const key = JSON.stringify([mask.parts, found.map((f) => f?.version)]);
            if (this.maskKeys[layer] === key) return;
            pair ??= [this.target(w, h, gl.RGBA8), this.target(w, h, gl.RGBA8)];
            let [from, to] = pair;
            gl.bindFramebuffer(gl.FRAMEBUFFER, from.frame); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
            mask.parts.forEach((part, index) => {
                const n = (name: string, other: number) => (typeof part.shape[name] === 'number' ? part.shape[name] as number : other);
                const kind = { linear: 1, radial: 2, color: 3, luminance: 4 }[part.kind as string] ?? 0, byHand = kind === 3 && part.shape.hue !== undefined, bitmap = found[index];
                if (kind === 0 && !bitmap) return; // still being computed
                const pass = this.use('mask', MASK);
                pass.bind(0, 'uPrev', from.texture); pass.bind(1, 'uImage', s.texture); pass.bind(2, 'uShape', bitmap ? this.shape(part.id, bitmap) : s.texture);
                pass.int('uKind', byHand ? 5 : kind); pass.int('uMode', { add: 0, subtract: 1, intersect: 2 }[part.mode]);
                pass.set({ uInvert: !!part.invert, uAspect: s.width / s.height,
                    uA: byHand ? [n('hue', 0) / 360, n('width', 60) / 360, n('satFrom', .15), n('satTo', 1)] : kind === 1 ? [n('x0', .5), n('y0', 0), n('x1', .5), n('y1', .5)] : kind === 2 ? [n('x', .5), n('y', .5), n('rx', .3), n('ry', .3)] : kind === 3 ? [n('r', 0), n('g', 0), n('b', 0), n('range', .5)] : [n('min', 0), n('max', 1), n('soft', .1), 0],
                    uB: byHand ? [n('lumFrom', 0), n('lumTo', 1), n('soft', .3), 0] : [n('angle', 0), n('feather', .5), 0, 0] });
                pass.draw(to); [from, to] = [to, from];
            });
            gl.bindFramebuffer(gl.FRAMEBUFFER, from.frame); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.maskArray!.texture);
            gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, 0, 0, w, h);
            this.maskKeys[layer] = key; this.developKey = '';
        });
        (pair as Target[] | null)?.forEach((t) => this.free(t));
    }
    private shape(id: string, bitmap: Shape) {
        const gl = this.gl, old = this.shapes.get(id);
        if (old?.version === bitmap.version) return old.texture;
        if (old) gl.deleteTexture(old.texture);
        const texture = this.texture();
        const { fine } = bitmap; if (fine) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, bitmap.width, bitmap.height, 0, gl.RED, gl.FLOAT, Float32Array.from(bitmap.data, (v, i) => (v * 256 + fine[i]) / 65535)); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, bitmap.width, bitmap.height, 0, gl.RED, gl.UNSIGNED_BYTE, bitmap.data);
        this.shapes.set(id, { texture, version: bitmap.version });
        return texture;
    }

    /** The depth map with its outlines on the photo's own; made once for a photo. The subject's outline comes with the surfaces. */
    private depthOf(bitmap: Shape, surface: Shape | null) {
        const id = DEPTH_MAP + ' fine', old = this.shapes.get(id), rough = this.shape(DEPTH_MAP, bitmap), s = this.source!, gl = this.gl, cut = surface && this.cutOf(surface), version = bitmap.version + ' ' + (cut ? surface.version : ''); if (old?.version === version) return old.texture;
        if (old) gl.deleteTexture(old.texture);
        const k = Math.min(1, 2048 / Math.max(s.width, s.height)), to = this.target(Math.max(1, Math.round(s.width * k)), Math.max(1, Math.round(s.height * k)), bitmap.fine ? gl.R16F : gl.R8), small = this.smaller(s), p = this.use('refine', REFINE);
        p.bind(0, 'uImage', small.texture); p.bind(1, 'uDepth', rough); p.bind(2, 'uCut', cut ?? rough); p.set({ uAspect: s.width / s.height, uKnown: !!cut }); p.draw(to); gl.deleteFramebuffer(to.frame); this.free(small);
        this.shapes.set(id, { texture: to.texture, version }); return to.texture;
    }
    /** The subject's outline that was found with the surfaces, or nothing when the photo has none. */
    private cutOf(surface: Shape) { const { fine } = surface; if (!fine) return null; let inside = 0; for (let i = 0; i < fine.length; i += 7) if (fine[i] > 200) inside++; const part = inside * 7 / fine.length; return part < .002 || part > .9 ? null : this.shape(SURFACE + ' cut', { ...surface, data: fine, fine: undefined }); }

    /** How surfaces reflect, as two channels: how much, and whether they lie flat. `map` is the fine depth. */
    private surfaceOf(bitmap: Shape, map: WebGLTexture) {
        const gl = this.gl, s = this.source!, old = this.shapes.get(SURFACE); if (old?.version === bitmap.version) return old.texture; if (old) gl.deleteTexture(old.texture);
        const rough = this.texture(), { width, height } = bitmap, data = new Uint8Array(width * height * 2); for (let i = 0; i < width * height; i++) { const v = bitmap.data[i]; data[i * 2] = (v & 127) * 2; data[i * 2 + 1] = v > 127 ? 255 : 0; }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width, height, 0, gl.RG, gl.UNSIGNED_BYTE, data); const cut = this.cutOf(bitmap);
        const k = Math.min(1, 2048 / Math.max(s.width, s.height)), to = this.target(Math.max(1, Math.round(s.width * k)), Math.max(1, Math.round(s.height * k)), gl.RG8), small = this.smaller(s), p = this.use('surfaces', SURFACES);
        p.bind(0, 'uImage', small.texture); p.bind(1, 'uDepth', map); p.bind(2, 'uCut', cut ?? rough); p.bind(3, 'uFelt', rough); p.set({ uAspect: s.width / s.height, uKnown: !!cut }); p.draw(to); gl.deleteFramebuffer(to.frame); gl.deleteTexture(rough); this.free(small);
        this.shapes.set(SURFACE, { texture: to.texture, version: bitmap.version }); return to.texture;
    }

    /** How things reflect when nobody has looked: a little, and nothing lies flat. */
    private plain() { const had = this.shapes.get('plain'); if (had) return had.texture; const gl = this.gl, texture = this.texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 1, 1, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array([0, 0])); this.shapes.set('plain', { texture, version: '' }); return texture; }

    /** The slopes in the fine depth map; made once for a map. */
    private slopesOf(map: WebGLTexture, { width, height }: Target) {
        const id = DEPTH_MAP + ' slopes', old = this.shapes.get(id), version = `${this.shapes.get(DEPTH_MAP + ' fine')?.version} ${width}`; if (old?.version === version) return old.texture; if (old) this.gl.deleteTexture(old.texture);
        const to = this.target(width, height), p = this.use('slopes', SLOPES); p.bind(0, 'uDepth', map); p.set({ uAspect: width / height }); p.draw(to); this.gl.deleteFramebuffer(to.frame); this.shapes.set(id, { texture: to.texture, version }); return to.texture;
    }

    private develop(recipe: Recipe, bitmaps: Bitmaps, overlay: string | null) {
        const gl = this.gl, s = this.source!;
        const masks = Object.values(recipe.masks).filter((m) => m.visible || m.id === overlay).sort((a, b) => a.order - b.order).slice(0, MAX_MASKS);
        this.drawMasks(masks, bitmaps);
        const settings: Settings = Object.fromEntries(Object.entries(recipe.settings).filter(([key]) => !/^(geometry|effects|blur|fx|frame|retro|lens\.(dist|vig)|detail\.(sharpen|radius|masking))/.test(key)));
        const ai = num(recipe, 'detail.ai') / 100, made = get(recipe, 'detail.aiFor') as string, found = ai > 0 && made ? bitmaps({ id: CLEAN, kind: 'subject', mode: 'add', shape: {}, computedFor: made }) : null, clean = found?.version === made ? found : null;
        const key = JSON.stringify([settings, !!clean, masks.map((m) => [m.id, m.visible, m.amount, m.settings]), overlay]);
        if (key === this.developKey && this.developed) return;
        const curves = CHANNELS.map((c) => get(recipe, `curve.${c}`) as number[][]), line = [[0, 0], [1, 1]], own = masks.map((m) => (Object.keys(m.settings).some((k) => k.startsWith('curve.')) ? CHANNELS.map((c) => (m.settings[`curve.${c}`] as number[][] | undefined) ?? line) : null)), curveKey = JSON.stringify([curves, this.base, own]);
        if (!this.curve || this.curveKey !== curveKey) {
            this.curve ??= this.texture(gl.TEXTURE_2D, gl.NEAREST);
            const tables = curves.map((c) => curveTable(c)), data = new Float32Array(4096 * (2 + MAX_MASKS)), start = curveTable(this.base ?? [[0, 0], [1, 1]]);
            for (let i = 0; i < 4096; i++) { data[i] = tables[i % 4][i >> 2]; data[4096 + i] = start[i >> 2]; }
            own.forEach((set, k) => set?.map((c) => curveTable(c)).forEach((table, c) => { for (let i = 0; i < 1024; i++) data[4096 * (2 + k) + i * 4 + c] = table[i]; }));
            gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.curve);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, 2 + MAX_MASKS, 0, gl.RGBA, gl.FLOAT, data); this.curveKey = curveKey;
        }
        this.developed ??= this.target(s.width, s.height); const photo = this.cleaned(clean, ai);
        const p = this.use('develop', DEVELOP), v = (k: string) => num(recipe, k);
        p.bind(0, 'uImage', photo.texture); p.bind(1, 'uWide', this.wide!.texture); p.bind(2, 'uFine', this.fine!.texture); p.bind(3, 'uCurve', this.curve); p.bind(4, 'uMasks', this.maskArray!.texture, gl.TEXTURE_2D_ARRAY);
        const globals = ['light.exposure', 'light.contrast', 'light.highlights', 'light.shadows', 'light.whites', 'light.blacks', 'wb.temp', 'wb.tint', 'presence.texture', 'presence.clarity', 'presence.dehaze', 'presence.saturation'];
        p.list('uSet', 4, globals.map((k, i) => v(k) / LOCAL[i][1]));
        this.local ??= this.texture(gl.TEXTURE_2D, gl.NEAREST); const rows = new Float32Array(OWN * 4 * MAX_MASKS); masks.forEach((m, i) => rows.set(ownRow(m.settings), i * OWN * 4));
        gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.local); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, OWN, MAX_MASKS, 0, gl.RGBA, gl.FLOAT, rows); p.bind(5, 'uLocal', this.local);
        p.list('uAmount', 1, masks.map((m) => (m.visible ? m.amount / 100 : 0)));
        const spots = (get(recipe, 'heal.spots') as unknown as Spot[]).slice(0, MAX_SPOTS);
        // A negative source marks a plain clone.
        p.list('uSpot', 4, spots.flatMap((q) => [q.x, q.y, q.clone ? -Math.max(q.sx, 1e-6) : q.sx, q.sy])); p.list('uSpotX', 2, spots.flatMap((q) => [q.r, q.feather]));
        const mix = COLORS.flatMap((c) => ['hue', 'sat', 'lum'].map((k) => v(`mixer.${c}.${k}`) / 100));
        p.list('uMix', 3, mix);
        p.list('uGrade', 3, ['shadows', 'midtones', 'highlights', 'global'].flatMap((r) => [v(`grade.${r}.hue`) / 360, v(`grade.${r}.sat`) / 100, v(`grade.${r}.lum`) / 100]));
        p.int('uCount', masks.length); p.int('uSpots', spots.length); p.int('uOverlay', overlay ? masks.findIndex((m) => m.id === overlay) : -1);
        p.set({ uVibrance: v('presence.vibrance') / 100, uPeak: this.headroom, uNoise: v('detail.noise') / 100, uColorNoise: v('detail.colorNoise') / 100, uDefringe: v('lens.defringe') / 100, uAspect: s.width / s.height,
            uGradeX: [v('grade.blending') / 100, v('grade.balance') / 100], uBase: !!this.base, uCurves: curves.some((c) => JSON.stringify(c) !== '[[0,0],[1,1]]'), uMono: get(recipe, 'profile') === 'mono', uMixer: mix.some((x) => x !== 0) || masks.some((m) => Object.keys(m.settings).some((k) => k.startsWith('mixer.'))), uPx: [1 / s.width, 1 / s.height] });
        p.draw(this.developed); this.developKey = key;
    }

    /** A smaller copy with ever smaller ones behind it, to blur from. */
    private mips(from: Target, format: number = this.gl.RGBA16F): Target {
        const gl = this.gl, scale = Math.min(.5, 2048 / Math.max(from.width, from.height)), width = Math.max(1, Math.round(from.width * scale)), height = Math.max(1, Math.round(from.height * scale));
        const texture = this.texture(), frame = gl.createFramebuffer()!;
        gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, format, width, height); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        return { texture, frame, width, height };
    }
    private shrink(to: Target) { const gl = this.gl; gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, to.texture); gl.generateMipmap(gl.TEXTURE_2D); return to; }
    private smaller(from: Target) { const to = this.mips(from), copy = this.use('input', INPUT); copy.bind(0, 'uImage', from.texture); copy.set({ uLinear: true, uScale: 1 }); copy.draw(to); return this.shrink(to); }

    /** The Effects tab, between developing and cropping. Only drawn again when something it uses changed. */
    private effects(recipe: Recipe, bitmaps: Bitmaps, shown: number): Target {
        const gl = this.gl, base = this.developed!, v = (key: string) => (get(recipe, 'fx.' + key) as number) / 100, all = v('amount'), s = this.source!, aspect = s.width / s.height;
        const version = get(recipe, 'fx.depth') as string, found = version ? bitmaps({ id: DEPTH_MAP, kind: 'subject', mode: 'add', shape: {}, computedFor: version }) : null, depth = found?.version === version ? found : null;
        const lights = lamps(recipe).filter((l) => !l.off).slice(0, MAX_LAMPS), shining = lights.filter((l) => l.glow > 0 || l.rays > 0);
        const place = (l: Lamp) => (depth && covered(l) ? (l.deep! < 0 ? stand(depth, [l.x, l.y]) : l.deep!) / 100 : -1);
        const about = get(recipe, 'fx.surface') as string, felt = about && depth ? bitmaps({ id: SURFACE, kind: 'subject', mode: 'add', shape: {}, computedFor: about }) : null, surface = felt?.version === about ? felt : null, mirrored = depth ? lights.filter((l) => l.scene > 0 || (surface && (l.reflect ?? 0) > 0)) : [];
        // Where a light stands in the depth map, and the way it points in the world.
        const where = (l: Lamp) => { const at = place(l); return at >= 0 ? at : covered(l) || !depth ? 1 : l.deep === undefined ? 1 : l.deep / 100; };
        const aimed = (l: Lamp) => { if (!l.aim) return [0, 0, 1, -2]; const real = (x: number, y: number, d: number) => [(x - .5) * aspect / (d + .04), (y - .5) / (d + .04), 1 / (d + .04)], a = real(l.x, l.y, where(l)), b = real(l.aim[0], l.aim[1], l.aim[2] / 100), w = b.map((q, i) => q - a[i]), long = Math.hypot(...w) || 1; return [...w.map((q) => q / long), Math.cos(opens(l))]; };
        const near = !!depth && v('focusBlur') > 0, misty = !!depth && v('mist') > 0, sky = depth ? clouds(recipe).filter((c) => !c.off && c.amount > 0).slice(0, MAX_CLOUDS).sort((a, b) => b.deep - a.deep) : [], glow = shining.length > 0 || ['bloom', 'halation', 'stars', 'dream'].some((k) => v(k) > 0);
        if (all <= 0 || (!near && !misty && !sky.length && !glow && !mirrored.length)) { this.free(this.made); this.made = undefined; this.madeKey = ''; return base; }
        // Half the size is four times as fast, and looks the same when no more than that is shown.
        const size = shown <= .5 ? .5 : 1, width = Math.round(s.width * size), height = Math.round(s.height * size);
        const calm = JSON.stringify([size, this.developKey, recipe.settings]), fine = (misty || sky.length > 0) && this.calm === calm; if (this.live) this.now = misty || sky.length ? calm : '';
        const key = JSON.stringify([size, fine, this.developKey, Object.entries(recipe.settings).filter(([k]) => k.startsWith('fx.') && !k.startsWith('fx.leak')), !!depth, !!surface, this.batch, this.paths?.n ?? 0]);
        if (key === this.madeKey && this.made) return this.made;
        if (this.paths && (!mirrored.length || !this.traces)) this.forget();
        this.free(this.made); this.made = undefined;
        const map = depth ? this.depthOf(depth, surface) : s.texture; let from = base;
        const next = (draw: (to: Target) => void) => { const to = this.target(width, height, gl.RGB10_A2); draw(to); if (from !== base) this.free(from); from = to; };
        if (near) next((to) => {
            const small = this.smaller(from), p = this.use('depth', DEPTH), focus = get(recipe, 'fx.focus') as number;
            p.bind(0, 'uImage', from.texture); p.bind(1, 'uMip', small.texture); p.bind(2, 'uDepth', map);
            p.set({ uBlur: [v('focusBlur') * all, focus < 0 ? autoFocus(depth!) : focus / 100, v('focusRange')], uAspect: aspect, uTall: small.height });
            p.draw(to); this.free(small);
        });
        // The paths belong to these lights in this photo. With other ones they start over.
        const traced = !mirrored.length || !this.traces ? '' : JSON.stringify([width, height, this.developKey, mirrored, all, depth!.version, surface?.version, v('focusBlur') > 0 && [v('focusBlur'), get(recipe, 'fx.focus'), v('focusRange')]]), ready = !!traced && (this.batch > 0 || (this.paths?.key === traced && this.paths.n > 0));
        if (this.live && this.paths && this.paths.key !== traced) this.forget();
        if (mirrored.length) next((to) => {
            const small = this.smaller(from), lies = surface && ground(depth!, surface, aspect), lit = this.target(width, height), felt = surface ? this.surfaceOf(surface, map) : this.plain(), slopes = this.slopesOf(map, small), shape = this.target(small.width, small.height), f = this.use('shape', SHAPE);
            f.bind(0, 'uSlopes', slopes); f.bind(1, 'uDepth', map); f.bind(2, 'uMip', small.texture); f.set({ uAspect: aspect, uTall: small.height }); f.draw(shape);
            const world = (name: string, code: string) => { const p = this.use(name, code); p.bind(0, 'uImage', from.texture); p.bind(1, 'uMip', small.texture); p.bind(2, 'uDepth', map); p.bind(3, 'uSurface', felt); p.bind(6, 'uShape', shape.texture); p.set({ uAspect: aspect, uTall: small.height, uFlat: !!lies, uGround: lies ?? [0, 0, 1] }); return p; }, p = world('reflect', REFLECT);
            const lamplight = (p: ReturnType<typeof world>) => { p.int('uLamps', mirrored.length); p.list('uLamp', 4, mirrored.flatMap((l) => [l.x, l.y, where(l), lampSize(l.size)])); p.list('uAim', 4, mirrored.flatMap(aimed)); p.list('uTone', 3, mirrored.flatMap(tone)); p.list('uHow', 3, mirrored.flatMap((l) => [surface ? strength(l.reflect ?? 0) * all * 4 : 0, (l.wet ?? 50) / 100, strength(l.scene) * all * 2])); };
            if (ready) {
                if (this.paths?.key !== traced) { this.forget(); this.paths = { key: traced, n: 0, sum: this.target(width, height, gl.RGBA32F), spare: this.target(width, height, gl.RGBA32F) }; }
                const paths = this.paths!; for (let i = 0; i < this.batch; i++) { const t = world('paths', PATHS); t.bind(4, 'uPast', paths.sum.texture); t.int('uTurn', paths.n); lamplight(t); t.draw(paths.spare); [paths.sum, paths.spare] = [paths.spare, paths.sum]; paths.n++; }
                const g = this.use('gather', GATHER); g.bind(0, 'uImage', from.texture); g.bind(1, 'uDepth', map); g.bind(2, 'uSum', paths.sum.texture); g.draw(to); this.free(lit); this.free(shape); this.free(small); return;
            }
            lamplight(p);
            p.draw(lit); const mean = this.mips(lit), copy = this.use('spread', SPREAD); copy.bind(0, 'uImage', lit.texture); copy.draw(mean); this.shrink(mean);
            const b = world('bounce', BOUNCE); b.bind(4, 'uLight', lit.texture); b.bind(5, 'uSpread', mean.texture); b.draw(to); this.free(mean); this.free(lit); this.free(shape); this.free(small);
        });
        const mist = [v('mist') * all, v('mistFrom'), v('mistWarm')], own = misty || sky.length ? this.ownLights(depth!) : [], added = lights.filter((l) => l.glow > 0 || l.rays > 0 || l.scene > 0);
        // The lights that shine into fog and clouds: the added ones, and those the photo has itself.
        const shine = (p: ReturnType<Renderer['use']>) => {
            this.noise(3); p.int('uNoise', 3); p.set({ uMist: mist, uAspect: aspect }); p.int('uLamps', added.length + own.length);
            p.list('uAim', 4, [...added.flatMap(aimed), ...own.flatMap(() => [0, 0, 1, -2])]); p.list('uLamp', 4, [...added.flatMap((l) => [l.x, l.y, where(l), lampSize(l.size)]), ...own.flatMap((l) => [l.x, l.y, l.deep, l.size])]);
            p.list('uTone', 3, [...added.flatMap(tone), ...own.flatMap(() => [1, 1, 1])]); p.list('uHow', 3, [...added.flatMap((l) => [strength(Math.max(l.glow, l.rays, l.scene)) * 5, 0, 0]), ...own.flatMap((l) => [l.power * (l.sky ? 1.3 : 4.5), l.sky ? 1 : 0, 1])]);
        };
        if (misty) next((to) => {
            const small = this.smaller(from), flat = ground(depth!, surface, aspect) ?? ground(depth!, null, aspect) ?? [0, 1.6, .04];
            const draw = (level: number) => {
                const [long, steps, shadow] = FOG_LEVELS[level], k = Math.min(1, long / Math.max(width, height)), fog = this.target(Math.max(8, Math.round(width * k)), Math.max(8, Math.round(height * k))), p = this.use('fog', FOG);
                p.bind(0, 'uMip', small.texture); p.bind(1, 'uDepth', map); p.set({ uTall: small.height, uGround: flat, uHigh: 1 - v('mistLow'), uVary: v('mistVary') }); p.int('uSteps', steps); p.int('uShadow', shadow); shine(p);
                p.draw(fog); return fog;
            };
            // How fine the mist can be while editing depends on the graphics card, so it is timed once. The first drawing only gets it ready.
            if (this.power < 0) { const px = new Float32Array(4), time = () => { const start = performance.now(), t = draw(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px); this.free(t); return performance.now() - start; }; time(); const ms = Math.min(time(), time()); this.power = ms < 5 ? 2 : ms < 22 ? 1 : 0; }
            const fog = draw(Math.min(2, this.power + (size === 1 || fine ? 1 : 0))), p = this.use('haze', HAZE);
            p.bind(0, 'uImage', from.texture); p.bind(1, 'uMip', small.texture); p.bind(2, 'uDepth', map); p.bind(3, 'uFog', fog.texture); p.set({ uMist: mist, uAspect: aspect, uTall: small.height }); p.draw(to); this.free(fog); this.free(small);
        });
        if (sky.length) next((to) => {
            const small = this.smaller(from), [long, steps] = CLOUD_LEVELS[Math.min(2, Math.max(0, this.power) + (size === 1 || fine ? 1 : 0))], flat = surface && ground(depth!, surface, aspect), felt = flat ? this.surfaceOf(surface!, map) : this.plain(), k = Math.min(1, long / Math.max(width, height)), layer = this.target(Math.max(8, Math.round(width * k)), Math.max(8, Math.round(height * k))), p = this.use('cloud', CLOUD);
            p.bind(0, 'uMip', small.texture); p.bind(1, 'uDepth', map); p.bind(2, 'uSurface', felt); p.set({ uTall: small.height, uFlat: !!flat, uGround: flat ?? [0, 1.6, .04] }); p.int('uSteps', steps); p.int('uClouds', sky.length); shine(p);
            p.list('uCloud', 4, sky.flatMap((c) => [c.x, c.y, c.deep / 100, .04 + .7 * (c.size / 100) ** 1.3])); p.list('uBall', 4, sky.flatMap(heap)); p.list('uPuff', 4, sky.flatMap((c) => [(c.amount / 100) ** 1.5 * all * 1.6, halfWidth(c), c.seed, 0])); p.draw(layer);
            const m = this.use('overcast', OVERCAST); m.bind(0, 'uImage', from.texture); m.bind(1, 'uDepth', map); m.bind(2, 'uSky', layer.texture); m.draw(to); this.free(layer); this.free(small);
        });
        if (glow) next((to) => {
            const small = this.smaller(from), bright = this.mips(from), b = this.use('bright', BRIGHT);
            b.bind(0, 'uImage', small.texture); b.bind(1, 'uDepth', map); b.set({ uFrom: v('bloomFrom'), uDeep: !!depth }); b.draw(bright); this.shrink(bright);
            let air: Target | null = null; if (depth && shining.length) { const k = Math.min(1, (size === 1 ? 1400 : 900) / Math.max(width, height)), a = this.use('air', AIR); air = this.target(Math.max(8, Math.round(width * k)), Math.max(8, Math.round(height * k)));
                a.bind(0, 'uBright', bright.texture); a.bind(1, 'uDepth', map); a.set({ uAspect: aspect }); a.int('uSteps', size === 1 ? 24 : 14); a.int('uShadow', size === 1 ? 24 : 14); a.int('uLamps', shining.length); a.list('uLamp', 4, shining.flatMap((l) => [l.x, l.y, where(l), lampSize(l.size)])); a.list('uAim', 4, shining.flatMap(aimed)); a.list('uTone', 3, shining.flatMap(tone));
                a.list('uHow', 3, shining.flatMap((l) => [strength(l.glow) * all, strength(l.rays) * all, l.length / 100])); a.draw(air); }
            const p = this.use('glow', GLOW); p.bind(0, 'uImage', from.texture); p.bind(1, 'uMip', small.texture); p.bind(2, 'uBright', bright.texture); p.bind(3, 'uDepth', map); p.bind(4, 'uAir', (air ?? bright).texture);
            p.set({ uBloom: [v('bloom') * all, v('bloomSize'), v('bloomWarm')], uDream: [v('dream') * all, v('dreamSize')], uHalo: v('halation') * all, uStars: [v('stars') * all, v('starsLength'), get(recipe, 'fx.starsPoints') as number, v('starsAngle') * 100 * Math.PI / 180],
                uAspect: aspect, uTall: small.height, uDeep: !!air });
            p.int('uLamps', shining.length); p.list('uLamp', 4, shining.flatMap((l) => [l.x, l.y, strength(l.glow) * all, lampSize(l.size)])); p.list('uTone', 3, shining.flatMap(tone)); p.list('uRays', 2, shining.flatMap((l) => [strength(l.rays) * all, l.length / 100]));
            p.draw(to); this.free(small); this.free(bright); if (air) this.free(air);
        });
        this.made = from; this.madeKey = key; return from;
    }

    private block?: WebGLTexture;
    /** The noise that fog and clouds are made of, ready to be read from a texture unit. */
    private noise(unit: number) {
        const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); if (this.block) { gl.bindTexture(gl.TEXTURE_3D, this.block); return; }
        this.block = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_3D, this.block); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, BLOCK, BLOCK, BLOCK, 0, gl.RG, gl.UNSIGNED_BYTE, vapour());
        for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, side, gl.REPEAT); for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, f, gl.LINEAR);
    }
    /** Whether the graphics card is one that light paths are traced on. */
    get traces() { if (this.canTrace === undefined) { const gl = this.gl, info = gl.getExtension('WEBGL_debug_renderer_info'), name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''; let wanted = ''; try { wanted = localStorage.getItem('photo.trace') ?? ''; } catch { /* not kept here */ } this.canTrace = wanted ? wanted === '1' : /nvidia|geforce|quadro/i.test(name) && !!gl.getExtension('EXT_color_buffer_float'); } return this.canTrace; }
    private canTrace?: boolean; private calm = ''; private now = ''; private batch = 0; private pace = 1; private last = 0; private live = false; /** How far the tracing has come. */ get traced() { return this.paths?.n ?? 0; } private paths?: { key: string; n: number; sum: Target; spare: Target };
    private forget() { if (this.paths) { this.free(this.paths.sum); this.free(this.paths.spare); this.paths = undefined; } }
    /** Draws again with some more light paths. False when there are enough, or nothing to trace. */
    refine(recipe: Recipe, options: Parameters<Renderer['render']>[1] = {}): boolean {
        // Fog and clouds get finer once nothing changes.
        if (this.now && this.calm !== this.now) { this.calm = this.now; this.render(recipe, options); return true; }
        if (!this.traces || !this.source || !lamps(recipe).some((l) => !l.off && (l.scene > 0 || (l.reflect ?? 0) > 0)) || (this.paths?.n ?? 0) >= PATHS_SHOWN) return false;
        const now = performance.now(), took = now - this.last; this.last = now; this.pace = Math.min(8, Math.max(1, took < 24 ? this.pace * 2 : took > 60 ? this.pace / 2 : this.pace)); this.batch = Math.round(this.pace); try { this.render(recipe, options); } finally { this.batch = 0; } return !!this.paths && this.paths.n < PATHS_SHOWN;
    }

    /** Draw to the canvas, at its own size. `uncropped` shows the whole frame, for the crop tool. */
    render(recipe: Recipe, options: { bitmaps?: Bitmaps; overlay?: string | null; uncropped?: boolean } = {}) {
        this.live = true; try { this.finish(recipe, options, { frame: null, width: this.canvas.width, height: this.canvas.height }); } finally { this.live = false; }
    }
    private finish(recipe: Recipe, { bitmaps = () => null, overlay = null, uncropped = false }: { bitmaps?: Bitmaps; overlay?: string | null; uncropped?: boolean }, to: { frame: WebGLFramebuffer | null; width: number; height: number }) {
        if (!this.source) return;
        this.develop(recipe, bitmaps, overlay);
        const s = this.source, v = (k: string) => num(recipe, k), k = Math.max(s.width, s.height) / 6000, frame = get(recipe, 'geometry.crop') as number[], full = orientedSize(recipe, s.width, s.height), picture = overlay && overlay !== 'marked' ? this.developed! : this.effects(recipe, bitmaps, Math.max(to.width / full[0], to.height / full[1]) / (uncropped ? 1 : Math.max(frame[2], frame[3]))), blur = !uncropped && v('blur.amount') > 0, edge = uncropped ? undefined : frameOf(get(recipe, 'retro.frame')), soft = blur || edge?.kind === 'blurred' || edge?.kind === 'color';
        if (soft) { const key = this.developKey + '|' + (picture === this.developed ? '' : this.madeKey); if (!this.mip || this.mipKey !== key) { this.free(this.mip); this.mip = this.smaller(picture); this.mipKey = key; } }
        const p = this.use('finish', FINISH), at = (name: string) => [...get(recipe, name + '.center') as number[], v(name + '.shape') / 100];
        p.bind(0, 'uImage', picture.texture); p.bind(1, 'uMip', soft ? this.mip!.texture : picture.texture); p.int('uBlurKind', Math.max(0, BLURS.indexOf(get(recipe, 'blur.type') as never)));
        p.set({ uVigAt: at('effects'), uBlur: [blur ? v('blur.amount') / 100 : 0, v('blur.midpoint') / 100, v('blur.feather') / 100], uBlurAt: at('blur'), uBlurAngle: v('blur.angle') * Math.PI / 180, uTall: soft ? this.mip!.height : 1,
            uLeak: [uncropped || overlay ? 0 : v('fx.leak') * v('fx.amount') / 10000, v('fx.leakAngle') * Math.PI / 180, v('fx.leakHue') / 360] }); p.int('uTurns', v('geometry.turns'));
        p.set({ uRetro: uncropped || overlay ? [0, 0, 0] : [v('retro.dust') / 100, v('retro.shift') / 100, v('retro.lines') / 100] }); p.int('uFrame', edge ? 1 + KINDS.indexOf(edge.kind) : 0); const paint = get(recipe, 'frame.color') as string;
        if (edge) p.set({ uPaper: /^#[0-9a-f]{6}$/i.test(paint) ? [1, 3, 5].map((i) => parseInt(paint.slice(i, i + 2), 16) / 255) : edge.paper, uInk: edge.ink, uEdge: [edge.round, edge.ragged, edge.shade, edge.grain], uRule: edge.lines, uOval: edge.oval ? 1 : 0 });
        p.set({ uMargin: edge ? sidesOf(recipe)! : [0, 0, 0, 0], uFit: uncropped ? [.5, .5, 1] : framing(recipe, to.width, to.height) });
        p.set({ uCrop: uncropped ? [0, 0, 1, 1] : get(recipe, 'geometry.crop') as number[], uSize: orientedSize(recipe, s.width, s.height), uAngle: v('geometry.angle') * Math.PI / 180, uPersp: [v('geometry.horizontal') / 200, v('geometry.vertical') / 200],
            uFlipXY: [get(recipe, 'geometry.flipX') ? -1 : 1, get(recipe, 'geometry.flipY') ? -1 : 1], uDistort: v('lens.distortion') / 500, uLensV: v('lens.vignette') / 100, uPx: [1 / s.width, 1 / s.height],
            uSharp: [v('detail.sharpen') / 100 * Math.min(1, .35 + k), v('detail.radius'), v('detail.masking') / 100], uVig: uncropped ? [0, 0, 1] : [v('effects.vignette') / 100, v('effects.midpoint') / 100, v('effects.feather') / 100], uGrain: [v('effects.grain') / 100, 1 + v('effects.grainSize') / 25], uOut: [to.width, to.height] });
        p.draw(to);
    }
    /** The finished picture's pixels, top row first: exports, previews and histograms. */
    pixels(recipe: Recipe, options: { bitmaps?: Bitmaps; max?: number; /** Light paths for each point, where they can be traced. */ paths?: number } = {}): ImageData {
        const [w, h] = outputSize(recipe, ...this.size), scale = Math.min(1, (options.max ?? Infinity) / Math.max(w, h));
        const gl = this.gl, to = this.target(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), gl.RGBA8);
        try {
            this.batch = this.traces ? options.paths ?? 0 : 0; try { this.finish(recipe, options, to); } finally { this.batch = 0; }
            const out = new ImageData(to.width, to.height);
            gl.readPixels(0, 0, to.width, to.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.data.buffer));
            return out;
        } finally { this.free(to); }
    }
    dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

let halves: Uint16Array | undefined;
/** 16-bit linear values (0 to 65535 is 0 to 1) as half floats. */
function halfTable() {
    if (halves) return halves;
    halves = new Uint16Array(65536);
    const f = new Float32Array(1), bits = new Uint32Array(f.buffer);
    for (let i = 0; i < 65536; i++) {
        f[0] = i / 65535;
        const e = (bits[0] >>> 23) - 112;
        halves[i] = i === 0 ? 0 : e <= 0 ? ((bits[0] & 0x7fffff) | 0x800000) >> (14 - e) : (e << 10) | ((bits[0] & 0x7fffff) >> 13);
    }
    return halves;
}
