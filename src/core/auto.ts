import type { Settings } from './recipe.ts';

type Picture = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
const linear = (v: number) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), whole = (v: number) => Math.round(v);

/** Brightness (0 to 1) below which each part of the picture lies. */
export function levels(image: Picture) {
    const bins = new Uint32Array(256); let n = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) { bins[Math.round(image.data[i] * .2126 + image.data[i + 1] * .7152 + image.data[i + 2] * .0722)]++; n++; }
    return (part: number) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += bins[i]; if (sum >= part * n && sum > 0) return i / 255; } return 1; };
}

/**
 * Light settings that suit this photo. `look` develops it with the settings so far, so each step
 * reacts to what the one before really did: exposure first, then the bright and dark ends.
 */
export function autoLight(look: (settings: Settings) => Picture): Settings {
    const none: Settings = { 'light.exposure': 0, 'light.contrast': 0, 'light.highlights': 0, 'light.shadows': 0, 'light.whites': 0, 'light.blacks': 0 };
    const at = levels(look(none)), middle = at(.5), top = at(.98);
    // A night or a stage stays dark: the darker the photo, the smaller the share of the way it goes.
    const target = .44, way = clamp(.15 + middle * 1.6, .15, .6);
    let exposure = clamp(Math.log2(linear(target) / Math.max(linear(middle), 1e-3)) * way, -1.4, clamp(.6 + middle * 3, .6, 1.8));
    if (exposure > 0 && top > .9) exposure *= clamp((1.06 - top) / .16, .25, 1); // little room above
    const out: Settings = { ...none, 'light.exposure': Math.round(exposure * 20) / 20 };
    let now = levels(look(out));
    out['light.highlights'] = -whole(clamp((now(.97) - .8) * 330, 0, 70)); out['light.shadows'] = whole(clamp((.2 - now(.1)) * 260 * (middle < .12 ? .6 : 1), 0, 55));
    now = levels(look(out));
    out['light.whites'] = whole(clamp((.965 - now(.995)) * 170, -30, 45)); out['light.blacks'] = -whole(clamp((now(.005) - .02) * 260, 0, 40));
    now = levels(look(out));
    out['light.contrast'] = whole(clamp((.62 - (now(.92) - now(.08))) * 70, -8, 26));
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
