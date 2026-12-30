/** What kind of photo this is, and what a photographer would do with it. */
import { DESCRIBED, SCENES, WETNESS } from './scenes.data.ts';

export type Scene = (typeof SCENES)[number];
/** How much a photo is of each kind; together 1. A portrait against the light is some of both. */
export type Kinds = Partial<Record<Scene, number>>;
type Picture = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };

export const SCENE_NAMES: Record<Scene, string> = { portrait: 'Portrait', backlit: 'Against the light', silhouette: 'Silhouette', sunset: 'Sunset', blue: 'Blue hour', night: 'Night', stars: 'Night sky', stage: 'Stage lights', snow: 'Snow', beach: 'Beach', fog: 'Fog', forest: 'Forest', landscape: 'Landscape', overcast: 'Grey weather', city: 'City', indoor: 'Indoors', food: 'Food', flower: 'Close-up', animal: 'Animal', detail: 'Detail', paper: 'Document' };

/**
 * What suits a kind of photo. `middle` is where what matters should lie, `up` and `down` how much of the
 * way there to go, never more than `reach` stops. `bright` is where the light parts stop, `floor` how far the dark ones open, `black`
 * and `white` where the ends go. The rest are slider values, and `balance` is how much of a color cast to take away.
 */
export type Taste = Record<'middle' | 'up' | 'down' | 'reach' | 'bright' | 'floor' | 'open' | 'black' | 'white' | 'contrast' | 'clarity' | 'texture' | 'dehaze' | 'vibrance' | 'temp' | 'balance' | 'noise' | 'skin', number>;
const PLAIN: Taste = { middle: .46, up: .7, down: .5, reach: 1.2, bright: .88, floor: .11, open: 45, black: .025, white: .965, contrast: 3, clarity: 4, texture: 0, dehaze: 0, vibrance: 8, temp: 0, balance: .35, noise: 0, skin: 0 };
const TASTES: Record<Scene, Partial<Taste>> = {
    portrait: { middle: .48, up: .55, reach: .9, bright: .9, floor: .12, contrast: 0, clarity: 0, texture: -4, vibrance: 7, temp: 3, balance: .45, skin: 1 },
    backlit: { middle: .43, up: .6, down: .2, reach: 1, bright: .85, floor: .13, open: 70, contrast: 2, clarity: 5, vibrance: 10, balance: .2, skin: .6 },
    // The dark shape is the picture: it stays dark.
    silhouette: { middle: .3, up: .1, down: .2, bright: .86, floor: 0, open: 0, black: .008, contrast: 10, clarity: 4, vibrance: 16, balance: 0 },
    // Warm and low is what makes it: neither neutral nor bright.
    sunset: { middle: .38, up: .45, down: .45, bright: .84, floor: .07, open: 35, black: .015, contrast: 6, clarity: 5, vibrance: 16, temp: 6, balance: 0 },
    blue: { middle: .32, up: .4, down: .3, bright: .86, floor: .05, open: 25, black: .012, contrast: 6, clarity: 8, vibrance: 12, temp: -3, balance: 0, noise: 12 },
    // Lifted a little, lamps kept from burning, and less of their orange.
    night: { middle: .25, up: .6, down: .2, reach: 1.6, bright: .86, floor: .045, open: 28, black: .01, white: .97, contrast: 6, clarity: 9, vibrance: 5, temp: -9, balance: .1, noise: 25 },
    stars: { middle: .2, up: .6, down: .3, reach: 2, bright: .8, floor: .03, open: 15, black: .01, white: .98, contrast: 14, clarity: 14, dehaze: 10, vibrance: 12, temp: -7, balance: .1, noise: 25 },
    stage: { middle: .27, up: .45, down: .2, bright: .84, floor: .03, open: 15, black: .008, contrast: 8, clarity: 6, vibrance: 6, balance: 0, noise: 18 },
    // Meters make snow grey: it belongs near white, and without a blue cast.
    snow: { middle: .68, up: .75, down: .15, bright: .94, floor: .14, black: .03, white: .98, contrast: 8, clarity: 9, texture: 5, vibrance: 8, balance: .75 },
    beach: { middle: .54, up: .7, down: .4, bright: .9, floor: .13, contrast: 4, clarity: 5, dehaze: 4, vibrance: 14, temp: 3, balance: .25 },
    // Full contrast would clear the fog away.
    fog: { middle: .55, up: .5, down: .2, bright: .9, floor: .08, open: 12, black: .09, white: .93, contrast: -3, clarity: 3, vibrance: 5, balance: .15 },
    forest: { middle: .42, up: .65, down: .6, bright: .84, floor: .095, black: .02, contrast: 6, clarity: 8, texture: 5, vibrance: 9, temp: 4, balance: .3 },
    landscape: { middle: .47, up: .65, down: .5, bright: .84, floor: .1, black: .02, contrast: 7, clarity: 11, texture: 5, dehaze: 8, vibrance: 16, temp: 2, balance: .2 },
    overcast: { middle: .41, up: .5, down: .5, bright: .82, floor: .09, black: .02, contrast: 9, clarity: 14, texture: 5, dehaze: 10, vibrance: 13, temp: 4, balance: .3 },
    city: { middle: .45, up: .7, down: .6, bright: .86, floor: .1, contrast: 7, clarity: 11, texture: 6, dehaze: 4, vibrance: 8, balance: .4 },
    indoor: { middle: .49, up: .8, down: .35, bright: .88, floor: .12, open: 55, contrast: 3, clarity: 5, vibrance: 5, balance: .6, noise: 8 },
    food: { middle: .52, up: .75, bright: .9, floor: .11, contrast: 5, clarity: 5, texture: 9, vibrance: 14, temp: 4, balance: .5 },
    flower: { middle: .45, up: .6, down: .75, bright: .84, floor: .09, contrast: 5, clarity: 4, texture: 7, vibrance: 9, balance: .1 },
    animal: { middle: .45, up: .65, down: .6, bright: .87, floor: .1, contrast: 5, clarity: 8, texture: 12, vibrance: 8, balance: .25 },
    detail: { middle: .41, up: .55, down: .5, bright: .86, floor: .08, black: .02, contrast: 10, clarity: 13, texture: 12, vibrance: 8, balance: .3 },
    paper: { middle: .8, up: .9, down: 0, bright: .98, floor: .1, open: 0, white: .995, contrast: 14, clarity: 6, vibrance: 0, balance: .9 },
};
/** One set of choices, mixed from all the kinds a photo is of. */
export function taste(kinds: Kinds): Taste {
    const out = Object.fromEntries(Object.keys(PLAIN).map((k) => [k, 0])) as Taste; let rest = 1;
    const add = (t: Partial<Taste>, much: number) => { for (const k of Object.keys(PLAIN) as (keyof Taste)[]) out[k] += (t[k] ?? PLAIN[k]) * much; };
    for (const [kind, much] of Object.entries(kinds) as [Scene, number][]) { add(TASTES[kind], much); rest -= much; } add({}, rest); return out;
}
export const mostly = (kinds: Kinds) => (Object.entries(kinds) as [Scene, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];

let rows: Float32Array[] | undefined;
/** Compares what the model saw with the described kinds. `seen` holds 512 numbers as bytes around 128. */
export function recognise(seen: Uint8Array): Kinds {
    rows ??= SCENES.map((_, k) => { const all = Uint8Array.from(atob(DESCRIBED), (c) => c.charCodeAt(0)), row = Float32Array.from(new Int8Array(all.buffer, k * 512, 512)), long = Math.hypot(...row); return row.map((v) => v / long); });
    const v = Float32Array.from(seen, (b) => b - 127.5), long = Math.hypot(...v) || 1, score = rows.map((row) => { let s = 0; for (let i = 0; i < 512; i++) s += row[i] * v[i]; return Math.exp(s / long * 80); }), all = score.reduce((a, b) => a + b);
    const some = score.map((s) => (s / all > .06 ? s : 0)), sum = some.reduce((a, b) => a + b);
    return Object.fromEntries(SCENES.map((name, i) => [name, some[i] / sum] as const).filter(([, p]) => p > 0));
}

/** How wet the ground looks, 0 to 1, from the same answer of the model. */
export function wetness(seen: Uint8Array): number {
    const all = new Int8Array(Uint8Array.from(atob(WETNESS), (c) => c.charCodeAt(0)).buffer), v = Float32Array.from(seen, (b) => b - 127.5), long = Math.hypot(...v) || 1;
    const [wet, dry] = [0, 512].map((at) => { const row = all.subarray(at, at + 512), size = Math.hypot(...row); let s = 0; for (let i = 0; i < 512; i++) s += row[i] * v[i]; return s / size / long; }), p = 1 / (1 + Math.exp((dry - wet) * 100)), t = Math.min(1, Math.max(0, (p - .45) / .45)); return t * t * (3 - 2 * t);
}

/** The kind of photo told from its light and colors alone, for where the model cannot run. */
export function guess({ data, width: w, height: h }: Picture): Kinds {
    let n = 0, sum = 0, white = 0, green = 0, blue = 0, glow = 0, skin = 0, core = 0, middle = 0, colored = 0; const bins = new Uint32Array(256);
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4, [r, g, b] = [data[i], data[i + 1], data[i + 2]], v = r * .2126 + g * .7152 + b * .0722, top = Math.max(r, g, b), sat = top ? (top - Math.min(r, g, b)) / top : 0, inside = Math.abs(x / w - .5) < .25 && Math.abs(y / h - .5) < .3;
        n++; sum += v; colored += sat; bins[Math.round(v)]++; if (v > 190 && sat < .13) white++; if (g > r * 1.03 && g > b * 1.12 && v > 25) green++; if (y < h * .45 && b > r * 1.12 && v > 90) blue++; if (r > g * 1.12 && g > b * 1.15 && v > 120) glow++; if (inside) { core++; middle += v; if (isSkin(r, g, b)) skin++; }
    }
    const at = (part: number) => { let c = 0; for (let i = 0; i < 256; i++) { c += bins[i]; if (c >= part * n) return i / 255; } return 1; }, spread = at(.92) - at(.08), out: Kinds = {}, put = (k: Scene, much: number) => { if (much > .1) out[k] = Math.min(1, much); };
    if (at(.5) < .2 && at(.75) < .4) put('night', 1); else if (at(.5) < .32 && at(.75) < .52 && at(.98) > .85) put('night', .7);
    else {
        if (at(.93) > .85 && middle / core / 255 < .3 && at(.5) < .5) put('backlit', .8); if (glow / n > .28 && at(.5) < .5) put('sunset', glow / n * 1.6);
        if (white / n > .45 && colored / n < .2) put(spread < .4 ? 'fog' : 'snow', white / n); else if (spread < .33 && colored / n < .22 && at(.5) > .35) put('fog', .7);
        if (skin / core > .35 && at(.5) > .3) put('portrait', skin / core * .6); if (green / n > .3) put('forest', green / n); if (blue / n > .15) put('landscape', blue / n * 2);
    }
    const all = Object.values(out).reduce((a, b) => a + b, 0); return all > 1 ? Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v / all])) : out;
}
/** Skin of every shade: it differs in brightness, hardly in hue. */
export const isSkin = (r: number, g: number, b: number) => { const cb = 128 - .169 * r - .331 * g + .5 * b, cr = 128 + .5 * r - .419 * g - .081 * b; const sat = (r - b) / r; return r > 40 && r > g && g >= b * .85 && sat > .22 && sat < .7 && cb > 80 && cb < 124 && cr > 137 && cr < 172; };
