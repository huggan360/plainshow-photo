import type { Settings } from './recipe.ts';

type Picture = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
const linear = (v: number) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), whole = (v: number) => Math.round(v);

/** Brightness (0 to 1) below which each part of the picture lies. */
export function levels(image: Picture) {
    const bins = new Uint32Array(256); let n = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) { bins[Math.round(image.data[i] * .2126 + image.data[i + 1] * .7152 + image.data[i + 2] * .0722)]++; n++; }
    return (part: number) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += bins[i]; if (sum >= part * n && sum > 0) return i / 255; } return 1; };
}

/** As `levels`, but what matters counts: the middle more than the edges, and a blown-out sky hardly at all. */
function subject(image: Picture) {
    const bins = new Float32Array(256), { data, width: w, height: h } = image; let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4; if (!data[i + 3]) continue; const v = (data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722) / 255, dx = x / w - .5, dy = y / h - .54;
        const weight = (.25 + Math.exp(-(dx * dx + dy * dy) * 7)) * (1 - .9 * clamp((v - .8) / .14, 0, 1)); bins[Math.round(v * 255)] += weight; n += weight;
    }
    return (part: number) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += bins[i]; if (sum >= part * n && sum > 0) return i / 255; } return 1; };
}

/**
 * Light settings that suit this photo. `look` develops it with the settings so far. Each slider is
 * found by trying: it moves until the picture itself measures right, so RAW files, flat scans and
 * photos with a strong sky all end up where they should, whatever the slider does to them.
 */
export function autoLight(look: (settings: Settings) => Picture): Settings {
    const out: Settings = { 'light.exposure': 0, 'light.contrast': 0, 'light.highlights': 0, 'light.shadows': 0, 'light.whites': 0, 'light.blacks': 0, 'presence.vibrance': 0 };
    /** Moves a slider until `measure`, which rises with it, reaches the goal. */
    const solve = (key: string, low: number, high: number, goal: number, measure: (image: Picture) => number, round = 1) => {
        for (let i = 0; i < 6; i++) { const mid = (low + high) / 2; if (measure(look({ ...out, [key]: mid })) < goal) low = mid; else high = mid; }
        out[key] = Number((Math.round((low + high) / 2 / round) * round).toFixed(2)) + 0;
    };
    const first = look(out), middle = subject(first)(.5), all = levels(first), night = clamp((.4 - middle) / .22, 0, 1) * clamp((.55 - all(.75)) / .25, 0, 1);
    // Night stays night: it is lifted a little. Everything else moves most of the way to a good middle.
    const goal = middle < .46 ? middle + (.46 - middle) * (.78 - .48 * night) : middle > .54 ? middle - (middle - .54) * .4 : middle;
    solve('light.exposure', -1, 2.2 - .9 * night, goal, (i) => subject(i)(.5), .05);
    if (Math.abs(out['light.exposure'] as number) < .1) out['light.exposure'] = 0;
    // Bright parts get their drawing back, dark parts open up; neither may turn grey.
    if (levels(look(out))(.94) > .88) solve('light.highlights', -75, 0, .88, (i) => levels(i)(.94));
    const dark = .115 - .06 * night; if (subject(look(out))(.12) < dark) solve('light.shadows', 0, 55 - 25 * night, dark, (i) => subject(i)(.12));
    solve('light.whites', -10, 40, .965, (i) => levels(i)(.99)); solve('light.blacks', -20, 8, .025, (i) => levels(i)(.01));
    const now = levels(look(out)), spread = now(.9) - now(.1); out['light.contrast'] = whole(clamp((.68 - spread) * 45, 0, 18) * (1 - .6 * night));
    solve('light.exposure', (out['light.exposure'] as number) - .4, (out['light.exposure'] as number) + .4, goal, (i) => subject(i)(.5), .05); // the others moved the middle
    // Brightening never burns out what still had drawing.
    const burnt = (i: Picture) => { let n = 0; for (let k = 0; k < i.data.length; k += 4) if (Math.min(i.data[k], i.data[k + 1], i.data[k + 2]) > 249) n++; return n / (i.width * i.height); }, before = burnt(first);
    for (let i = 0; i < 6 && burnt(look(out)) > before + .012; i++) { if ((out['light.whites'] as number) > 0) out['light.whites'] = Math.max(0, (out['light.whites'] as number) - 12); else out['light.exposure'] = Number(((out['light.exposure'] as number) - .1).toFixed(2)); }
    // A dull photo gets some color, a colorful one is left alone.
    const image = look(out); let color = 0, n = 0; for (let i = 0; i < image.data.length; i += 16) { const [r, g, b] = [image.data[i], image.data[i + 1], image.data[i + 2]]; color += Math.max(r, g, b) - Math.min(r, g, b); n++; }
    out['presence.vibrance'] = whole(clamp(24 - color / Math.max(1, n) * .22, 0, 18));
    return out;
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

/** How near the thing in focus is, when nobody has chosen: what is closest around the middle. */
export function autoFocus(depth: { data: Uint8Array; width: number; height: number }): number {
    const bins = new Uint32Array(256), { width: w, height: h, data } = depth; let n = 0;
    for (let y = Math.floor(h * .22); y < h * .68; y += 4) for (let x = Math.floor(w * .34); x < w * .66; x += 4) { bins[data[y * w + x]]++; n++; }
    let sum = 0; for (let i = 255; i >= 0; i--) { sum += bins[i]; if (sum >= n * .1) return i / 255; } return .8;
}

export type Mood = 'golden' | 'dream' | 'night' | 'film' | 'mist' | 'depth';
/** Which moods need a depth map to show anything of their own. */
export const DEEP: ReadonlySet<Mood> = new Set(['mist', 'depth']);
/** One click: a set of effects fitted to this photo. `deep` is false where depth effects cannot be made. */
export function mood(kind: Mood, image: Picture, deep: boolean): Settings {
    const at = levels(image), sun = brightest(image), from = whole(clamp(at(.94) * 100 - 6, 35, 94)), dark = at(.5) < .3;
    // A photo that is bright already needs less light added.
    const k = clamp(1.25 - at(.75) * .75, .5, 1.1) * clamp(1.75 - at(.5) * 1.5, .3, 1), n = (v: number) => whole(v * k), relight = (v: number): Settings => (deep ? { 'fx.relight': v } : {});
    switch (kind) {
        case 'golden': return { 'fx.sunPoint': sun, 'fx.sun': n(42), 'fx.sunSize': 55, 'fx.sunWarm': 70, 'fx.rays': n(45), 'fx.raysLength': 70, 'fx.bloom': n(30), 'fx.bloomFrom': from, 'fx.bloomSize': 65, 'fx.bloomWarm': 50, ...relight(n(30)) };
        case 'dream': return { 'fx.dream': n(60), 'fx.dreamSize': 55, 'fx.bloom': n(28), 'fx.bloomFrom': from, 'fx.bloomSize': 70, 'fx.bloomWarm': 15 };
        case 'night': return { 'fx.bloom': dark ? 38 : n(30), 'fx.bloomFrom': Math.max(from, 72), 'fx.bloomSize': 18, 'fx.bloomWarm': 8, 'fx.stars': dark ? 38 : n(30), 'fx.starsPoints': 3, 'fx.starsLength': 35, 'fx.starsAngle': 15, 'fx.halation': dark ? 40 : n(25) };
        case 'film': return { 'fx.halation': n(45), 'fx.bloom': n(18), 'fx.bloomFrom': from, 'fx.bloomWarm': 30, 'fx.leak': n(42), 'fx.leakAngle': sun[0] < .5 ? 180 : 0, 'fx.leakHue': 18 };
        case 'mist': return { 'fx.mist': 40, 'fx.mistFrom': 35, 'fx.mistWarm': 5, 'fx.dream': n(18), 'fx.sunPoint': sun, 'fx.rays': n(45), 'fx.raysLength': 75, 'fx.sunWarm': 25 };
        case 'depth': return { 'fx.focusBlur': 55, 'fx.focusRange': 25, 'fx.focus': -1 };
    }
}

/** Presets on two devices since they last met, joined: what either added stays, what either deleted goes. */
export function joinPresets<T extends { id: string }>(met: T[], mine: T[], theirs: T[]): T[] {
    const had = new Set(met.map((p) => p.id)), here = new Set(mine.map((p) => p.id)), there = new Set(theirs.map((p) => p.id));
    return [...theirs.filter((p) => here.has(p.id) || !had.has(p.id)), ...mine.filter((p) => !there.has(p.id) && !had.has(p.id))];
}
