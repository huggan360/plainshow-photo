import { AUTO, finer, withLamps } from './recipe.ts';
import type { Lamp, Settings } from './recipe.ts';
import { guess, isSkin, taste } from './scene.ts';
import type { Kinds } from './scene.ts';

type Picture = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
const linear = (v: number) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), whole = (v: number) => Math.round(v);

/** Brightness (0 to 1) below which each part of the picture lies. */
export function levels(image: Picture) {
    const bins = new Uint32Array(256); let n = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) { bins[Math.round(image.data[i] * .2126 + image.data[i + 1] * .7152 + image.data[i + 2] * .0722)]++; n++; }
    return (part: number) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += bins[i]; if (sum >= part * n && sum > 0) return i / 255; } return 1; };
}

/** As `levels`, but what matters counts: the middle more than the edges, a blown-out sky hardly at all, and in portraits above all the skin. */
function subject(image: Picture, skin = 0) {
    const bins = new Float32Array(256), { data, width: w, height: h } = image; let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4; if (!data[i + 3]) continue; const v = (data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722) / 255, dx = x / w - .5, dy = y / h - .54;
        const weight = (.25 + Math.exp(-(dx * dx + dy * dy) * 7)) * (1 - .9 * clamp((v - .8) / .14, 0, 1)) * (skin && isSkin(data[i], data[i + 1], data[i + 2]) ? 1 + 5 * skin : 1); bins[Math.round(v * 255)] += weight; n += weight;
    }
    return (part: number) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += bins[i]; if (sum >= part * n && sum > 0) return i / 255; } return 1; };
}

const burnt = (i: Picture) => { let n = 0; for (let k = 0; k < i.data.length; k += 4) if (Math.min(i.data[k], i.data[k + 1], i.data[k + 2]) > 249) n++; return n / (i.width * i.height); };

/** Slider values that take a color cast away, read from what is nearly grey. */
function cast({ data }: Picture): [number, number] {
    const sum = [0, 0, 0]; let n = 0;
    for (let i = 0; i < data.length; i += 4) { const [r, g, b] = [data[i], data[i + 1], data[i + 2]], top = Math.max(r, g, b); if (top < 50 || top > 245 || top - Math.min(r, g, b) > top * .28) continue; sum[0] += linear(r / 255); sum[1] += linear(g / 255); sum[2] += linear(b / 255); n++; }
    // Too little grey to trust.
    if (n < data.length / 4 * .06) return [0, 0]; const [r, g, b] = sum; return [clamp(-Math.log2(r / b) / 1.2 * 100, -28, 28), clamp(Math.log2(g / Math.sqrt(r * b)) / .6 * 100, -22, 22)];
}

/**
 * Light that suits this photo, as somebody who knows the craft would set it. First what the photo is
 * of (`kinds`, from the model; told from its colors without one) decides what is wanted: see scene.ts.
 * Then each slider is found by trying: `look` develops the photo, and the slider moves until the
 * picture itself measures right. Color and presence settings the person has made are left to them (`taken`).
 */
export function autoLight(look: (settings: Settings) => Picture, kinds?: Kinds | null, taken: (key: string) => boolean = () => false): Settings {
    const out: Settings = { 'light.exposure': 0, 'light.contrast': 0, 'light.highlights': 0, 'light.shadows': 0, 'light.whites': 0, 'light.blacks': 0 }, first = look(out), want = taste(kinds ?? guess(first)), empty = clamp((.05 - levels(first)(.35)) / .04, 0, 1), v = (key: string) => out[key] as number;
    /** Moves a slider until `measure`, which rises with it, reaches the goal. */
    const solve = (key: string, low: number, high: number, goal: number, measure: (image: Picture) => number, round = 1) => {
        for (let i = 0; i < 6; i++) { const mid = (low + high) / 2; if (measure(look({ ...out, [key]: mid })) < goal) low = mid; else high = mid; }
        out[key] = Number((Math.round((low + high) / 2 / round) * round).toFixed(2)) + 0;
    };
    // Color and depth first, for they change how bright everything is.
    const own = (key: string, value: number) => { if (!taken(key) && Math.round(value)) out[key] = whole(value); }, [temp, tint] = cast(first);
    own('wb.temp', want.temp + temp * want.balance); own('wb.tint', tint * want.balance); own('presence.clarity', want.clarity); own('presence.texture', want.texture); own('presence.dehaze', want.dehaze); own('detail.colorNoise', want.noise); own('detail.noise', want.noise * .4);
    const heart = (i: Picture) => subject(i, want.skin)(.5), middle = heart(look(out)), goal = middle + (want.middle - middle) * (middle < want.middle ? want.up : want.down);
    // Where a third of the photo is pure black there is nothing to lift but noise.
    const most = want.reach * (1 - .4 * empty * clamp((.4 - want.middle) / -.1 + .5, 0, 1)), open = want.open * (1 - .7 * empty);
    solve('light.exposure', -.8, most, goal, heart, .05); if (Math.abs(v('light.exposure')) < .1) out['light.exposure'] = 0;
    // Bright parts get their drawing back, dark parts open up; neither may turn grey.
    // What is burnt out holds nothing to bring back: pulling it down only paints it grey.
    const lost = burnt(first); if (levels(look(out))(.94) > want.bright) solve('light.highlights', -80 + 65 * clamp((lost - .02) / .08, 0, 1), 0, want.bright, (i) => levels(i)(.94));
    if (open > 0 && subject(look(out))(.12) < want.floor) solve('light.shadows', 0, open, want.floor, (i) => subject(i)(.12));
    solve('light.whites', -12, 28, want.white, (i) => levels(i)(.99)); solve('light.blacks', -15, 14, want.black, (i) => levels(i)(.01));
    // A flat photo takes more contrast than one that has it already.
    const now = levels(look(out)), spread = now(.9) - now(.1); out['light.contrast'] = whole(want.contrast + clamp((.62 - spread) * 25, -6, 8) * clamp(want.contrast / 5, 0, 1));
    solve('light.exposure', Math.max(-.8, v('light.exposure') - .4), Math.min(most, v('light.exposure') + .4), goal, heart, .05); // the others moved the middle
    // Brightening never burns out what still had drawing.
    for (let i = 0; i < 6 && burnt(look(out)) > lost + .012; i++) { if (v('light.whites') > 0) out['light.whites'] = Math.max(0, v('light.whites') - 12); else out['light.exposure'] = Number((v('light.exposure') - .1).toFixed(2)); }
    // A dull photo gets some color, a colorful one is left alone.
    const image = look(out); let color = 0, n = 0; for (let i = 0; i < image.data.length; i += 16) { const [r, g, b] = [image.data[i], image.data[i + 1], image.data[i + 2]]; color += Math.max(r, g, b) - Math.min(r, g, b); n++; }
    own('presence.vibrance', want.vibrance * clamp(1.7 - color / Math.max(1, n) / 60, 0, 1.4)); return out;
}

/** The brightest place, preferring large bright areas in the upper part, where a sun or a lamp would be. */
export function brightest(image: Picture): [number, number] {
    const n = 24, sum = new Float32Array(n * n), count = new Float32Array(n * n), { width: w, height: h, data } = image;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (!data[i + 3]) continue; const cell = Math.floor(y * n / h) * n + Math.floor(x * n / w); sum[cell] += ((data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722) / 255) ** 3; count[cell]++; }
    const value = (x: number, y: number) => { const i = clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1); return sum[i] / Math.max(1, count[i]); };
    let best = -1, at: [number, number] = [.5, .2];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v += value(x + a, y + b); v *= 1.15 - .45 * y / n; if (v > best) { best = v; at = [(x + .5) / n, (y + .5) / n]; } }
    return [Math.round(at[0] * 1000) / 1000, Math.round(at[1] * 1000) / 1000];
}

export interface Shine { x: number; y: number; deep: number; size: number; power: number; sky: boolean }
/**
 * The lights in the photo itself, strongest first: lamps, windows and signs in the dark, and by day the sky or the sun.
 * Places and sizes are parts of the picture, `deep` is 0 far away and 1 up close.
 */
export function lightsIn(image: Picture, depth: { data: Uint8Array; width: number; height: number }, most = 5): Shine[] {
    const { width: w, height: h, data } = image, n = w * h, light = new Float32Array(n), soft = new Float32Array(n);
    for (let i = 0; i < n; i++) light[i] = Math.max(data[i * 4] * .2126 + data[i * 4 + 1] * .7152 + data[i * 4 + 2] * .0722, Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) * .8) / 255;
    const sorted = Float32Array.from(light).sort(), top = sorted[Math.floor(n * .997)], middle = sorted[n >> 1] / Math.max(top, .01), found: Shine[] = [], taken = new Uint8Array(n);
    if (top < .12) return [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let sum = 0, m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (x + a >= 0 && x + a < w && y + b >= 0 && y + b < h) { sum += light[(y + b) * w + x + a]; m++; } soft[y * w + x] = Math.min(1, sum / m / top); }
    const far = (i: number) => depth.data[Math.floor((Math.floor(i / w) + .5) / h * depth.height) * depth.width + Math.floor((i % w + .5) / w * depth.width)] / 255;
    for (let round = 0; round < most * 4 && found.length < most; round++) {
        let best = -1, value = 0; for (let i = 0; i < n; i++) if (!taken[i] && soft[i] > value) { value = soft[i]; best = i; }
        if (best < 0 || value < Math.max(.5, middle * 1.15)) break;
        // Everything around it that shines about as much is the same light, and so is what it fades into.
        const stack = [best]; taken[best] = 1; let area = 0, sum = 0, sx = 0, sy = 0, deep = 0;
        while (stack.length) {
            const i = stack.pop()!, x = i % w, y = Math.floor(i / w), k = Math.max(0, soft[i] - value * .8) ** 2 + 1e-6; if (soft[i] > value * .72) area++; sum += k; sx += (x + .5) * k; sy += (y + .5) * k; deep += far(i) * k;
            for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = x + a, q = y + b, j = q * w + p; if (p >= 0 && q >= 0 && p < w && q < h && !taken[j] && (soft[j] > value * .72 || (soft[j] > .3 && soft[j] <= soft[i]))) { taken[j] = 1; stack.push(j); } }
        }
        const size = Math.sqrt(area / n), sky = deep / sum < .1 && (size > .12 || middle > .35);
        if (!sky && (middle > .55 || size > .35 || (middle > .4 && deep / sum > .5))) continue; // by day a white wall is no lamp
        if (sky && found.some((l) => l.sky)) continue;
        // A light among many dark things tells more than one in a bright picture.
        found.push({ x: sx / sum / w, y: sy / sum / h, deep: Math.min(1, deep / sum + (sky ? 0 : .02)), size: clamp(size, .012, .4), power: clamp((value - middle) * 1.5, .15, 1) * (sky ? 1 : clamp(.45 + size * 6, .45, 1.2)), sky });
    }
    return found;
}

/** How near the thing in focus is, when nobody has chosen: what is closest around the middle. */
export function autoFocus(depth: { data: Uint8Array; width: number; height: number }): number {
    const bins = new Uint32Array(256), { width: w, height: h, data } = depth; let n = 0;
    for (let y = Math.floor(h * .22); y < h * .68; y += 4) for (let x = Math.floor(w * .34); x < w * .66; x += 4) { bins[data[y * w + x]]++; n++; }
    let sum = 0; for (let i = 255; i >= 0; i--) { sum += bins[i]; if (sum >= n * .1) return i / 255; } return .8;
}

type Map8 = { data: Uint8Array; width: number; height: number };
/**
 * How close a light is that stands right behind the thing at `point`, 0 to 100. `object` is that thing's
 * mask; without one, it is what hangs together with the point in depth.
 */
export function behind(depth: Map8, object: Map8 | null, point: [number, number]): number {
    const S = 128, at = (m: Map8, x: number, y: number) => m.data[Math.min(m.height - 1, Math.floor((y + .5) / S * m.height)) * m.width + Math.min(m.width - 1, Math.floor((x + .5) / S * m.width))];
    const far = new Uint8Array(S * S), inside = new Uint8Array(S * S), px = clamp(Math.floor(point[0] * S), 0, S - 1), py = clamp(Math.floor(point[1] * S), 0, S - 1); let count = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { far[y * S + x] = at(depth, x, y); if (object && at(object, x, y) > 127) { inside[y * S + x] = 1; count++; } }
    const next = (i: number) => [i % S ? i - 1 : -1, i % S < S - 1 ? i + 1 : -1, i - S, i + S].filter((k) => k >= 0 && k < S * S);
    if (count < 6) { // no mask, or an empty one
        inside.fill(0); const first = py * S + px, list = [first]; inside[first] = 1;
        for (let i = 0; i < list.length; i++) for (const k of next(list[i])) if (!inside[k] && Math.abs(far[k] - far[list[i]]) < 7 && Math.abs(far[k] - far[first]) < 40) { inside[k] = 1; list.push(k); }
    }
    const part = (list: number[], k: number) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * k))];
    // The edge itself is a mix of both sides: only the inner part says how close the thing is.
    const all = [...inside.keys()].filter((i) => inside[i]), inner = all.filter((i) => next(i).every((k) => inside[k])), own = part((inner.length > 5 ? inner : all).map((i) => far[i]), .08);
    // What it is part of, holds or stands on is hardly further away, and covers the light too. So the light goes
    // where there is least: into the gap between that and the background.
    const xs = all.map((i) => i % S), ys = all.map((i) => Math.floor(i / S)), [x0, x1, y0, y1] = [part(xs, 0) - 20, part(xs, 1) + 20, part(ys, 0) - 20, part(ys, 1) + 20], bins = new Float32Array(256);
    for (let y = Math.max(0, y0); y <= Math.min(S - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(S - 1, x1); x++) bins[far[y * S + x]]++;
    let best = own - 8, least = Infinity;
    for (let d = own - 8; d >= Math.max(2, own - 80); d--) { let n = 0; for (let k = -12; k <= 12; k++) n += (bins[d + k] ?? 0) * (13 - Math.abs(k)) * (d + k < own ? 1 : 0); if (n < least) { least = n; best = d; } }
    return Math.round(clamp(best, 0, 255) / 2.55 * 2) / 2;
}

export type Mood = 'golden' | 'dream' | 'night' | 'film' | 'mist' | 'depth';
/** Which moods need a depth map to show anything of their own. */
export const DEEP: ReadonlySet<Mood> = new Set(['mist', 'depth']);
/** One click: a set of effects fitted to this photo. `deep` is false where depth effects cannot be made. */
export function mood(kind: Mood, image: Picture, deep: boolean): Settings {
    const at = levels(image), sun = brightest(image), from = whole(clamp(at(.94) * 100 - 6, 35, 94)), dark = at(.5) < .3;
    // A photo that is bright already needs less light added.
    const k = clamp(1.25 - at(.75) * .75, .5, 1.1) * clamp(1.75 - at(.5) * 1.5, .3, 1), n = (v: number) => whole(v * k), up = (v: number) => finer(n(v) / 100), lamp = (more: Partial<Lamp>): Settings => withLamps([{ x: sun[0], y: sun[1], glow: 0, size: 60, hue: 33, sat: 40, rays: 0, length: 70, scene: 0, ...more }]);
    switch (kind) {
        case 'golden': return { ...lamp({ glow: up(dark ? 14 : 42), size: dark ? 45 : 65, rays: up(dark ? 20 : 45), scene: deep ? up(30) : 0, ...(deep ? { deep: AUTO } : {}) }), 'fx.bloom': n(30), 'fx.bloomFrom': from, 'fx.bloomSize': 65, 'fx.bloomWarm': 50 };
        case 'dream': return { 'fx.dream': n(60), 'fx.dreamSize': 55, 'fx.bloom': n(28), 'fx.bloomFrom': from, 'fx.bloomSize': 70, 'fx.bloomWarm': 15 };
        case 'night': return { 'fx.bloom': dark ? 38 : n(30), 'fx.bloomFrom': Math.max(from, 72), 'fx.bloomSize': 18, 'fx.bloomWarm': 8, 'fx.stars': dark ? 38 : n(30), 'fx.starsPoints': 3, 'fx.starsLength': 35, 'fx.starsAngle': 15, 'fx.halation': dark ? 40 : n(25) };
        case 'film': return { 'fx.halation': n(45), 'fx.bloom': n(18), 'fx.bloomFrom': from, 'fx.bloomWarm': 30, 'fx.leak': n(dark ? 8 : 38), 'fx.leakAngle': sun[0] < .5 ? 180 : 0, 'fx.leakHue': 18 };
        case 'mist': return { 'fx.mist': 40, 'fx.mistFrom': 35, 'fx.mistWarm': 5, 'fx.dream': n(12) };
        case 'depth': return { 'fx.focusBlur': 55, 'fx.focusRange': 25, 'fx.focus': -1 };
    }
}

const splits = new WeakMap<Uint8Array, number>();
/** The depth that best parts what is near from what is far, 0 to 255 (Otsu's method). */
function split(depth: Map8): number {
    const had = splits.get(depth.data); if (had !== undefined) return had;
    const bins = new Float64Array(256), step = Math.max(1, Math.floor(depth.data.length / 60000)); let n = 0, sum = 0; for (let i = 0; i < depth.data.length; i += step) { bins[depth.data[i]]++; n++; sum += depth.data[i]; }
    let best = 255, most = 0, under = 0, low = 0;
    for (let v = 0; v < 255; v++) { under += bins[v]; low += v * bins[v]; if (!under || under === n) continue; const apart = low / under - (sum - low) / (n - under), score = under * (n - under) * apart * apart; if (score > most) { most = score; best = v; } }
    splits.set(depth.data, best); return best;
}
/**
 * How close a light at this place is when nobody has said, 0 to 100. It stands by what is there, so all that is
 * closer covers it. On the subject itself, or anything else near, it goes behind that instead.
 */
export function stand(depth: Map8, point: [number, number]): number {
    const { data, width: w, height: h } = depth, x = Math.round(clamp(point[0], 0, 1) * (w - 1)), y = Math.round(clamp(point[1], 0, 1) * (h - 1)), r = Math.max(1, Math.round(Math.max(w, h) * .012)), seen: number[] = [];
    for (let j = -r; j <= r; j += Math.max(1, r >> 2)) for (let i = -r; i <= r; i += Math.max(1, r >> 2)) seen.push(data[clamp(y + j, 0, h - 1) * w + clamp(x + i, 0, w - 1)]);
    const here = seen.sort((a, b) => a - b)[seen.length >> 1], near = split(depth);
    return here > near ? behind(depth, null, [clamp(point[0], 0, 1), clamp(point[1], 0, 1)]) : Math.min(here / 2.55 + 4, Math.max(near / 2.55, here / 2.55 + 1));
}

const planes = new WeakMap<Uint8Array, [number, number, number] | null>();
/**
 * The plane the ground lies in, as REFLECT needs it: one over the distance is a*x + b*y + c, with x and y from the
 * middle of the picture in its heights. Without a map of surfaces it is looked for low in the picture. Null when there is little ground, or it does not lie flat.
 */
export function ground(depth: Map8, surface: Map8 | null, aspect: number): [number, number, number] | null {
    const about = (surface ?? depth).data, had = planes.get(about); if (had !== undefined) return had;
    const seen: number[][] = [], S = 96; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const u = (x + .5) / S, v = (y + .5) / S, at = (m: Map8) => m.data[Math.floor(v * m.height) * m.width + Math.floor(u * m.width)]; if (surface ? at(surface) > 127 : v > .55) seen.push([(u - .5) * aspect, v - .5, at(depth) / 255 + .04]);
    }
    let plane: [number, number, number] | null = null, used = seen;
    for (let turn = 0; turn < 4 && used.length > 150; turn++) {
        const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; for (const [x, y, d] of used) { const r = [x, y, 1, d]; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m[i][j] += r[i] * r[j]; }
        for (let i = 0; i < 3; i++) m[i][i] += 1e-6 * used.length;
        for (let i = 0; i < 3; i++) { const p = m[i][i]; for (let j = i; j < 4; j++) m[i][j] /= p; for (let k = 0; k < 3; k++) if (k !== i) { const f = m[k][i]; for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]; } }
        const [a, b, c] = plane = [m[0][3], m[1][3], m[2][3]]; used = seen.filter(([x, y, d]) => Math.abs(a * x + b * y + c - d) < .12 - turn * .02);
    }
    // Ground comes closer towards the bottom of the picture.
    if (plane && (plane[1] < .15 || Math.abs(plane[0]) > plane[1] * 1.2 || used.length < seen.length * .5)) plane = null;
    planes.set(about, plane); return plane;
}

/** Presets on two devices since they last met, joined: what either added stays, what either deleted goes. */
export function joinPresets<T extends { id: string }>(met: T[], mine: T[], theirs: T[]): T[] {
    const had = new Set(met.map((p) => p.id)), here = new Set(mine.map((p) => p.id)), there = new Set(theirs.map((p) => p.id));
    return [...theirs.filter((p) => here.has(p.id) || !had.has(p.id)), ...mine.filter((p) => !there.has(p.id) && !had.has(p.id))];
}
