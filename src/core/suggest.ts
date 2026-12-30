/**
 * Suggests a whole edit for a photo: what the photo is of picks the styles that suit it, automatic light sets the
 * ground, and what was measured (noise, how much sky there is) decides the rest. The next suggestion is the next style.
 */
import type { Clip, Mask, MaskKind, Settings } from './recipe.ts';
import { guess, mostly } from './scene.ts';
import type { Kinds, Scene } from './scene.ts';

type Picture = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
type Areas = Partial<Record<'subject' | 'background' | 'sky', Settings>>;
type Style = { id: string; name: string; /** How well it suits each kind of photo, 0 to 1. */ suits: Partial<Record<Scene, number>>; settings: Settings; areas?: Areas; /** Noise is part of how it looks. */ grainy?: boolean };

const S = (low: number, high: number): Settings => ({ 'curve.rgb': [[0, 0], [.25, .25 - low], [.75, .75 + high], [1, 1]] }), C = (...points: number[][]): Settings => ({ 'curve.rgb': points });
const tone = (shadow: [number, number], high: [number, number], mid?: [number, number]): Settings => ({ 'grade.shadows.hue': shadow[0], 'grade.shadows.sat': shadow[1], 'grade.highlights.hue': high[0], 'grade.highlights.sat': high[1], ...(mid ? { 'grade.midtones.hue': mid[0], 'grade.midtones.sat': mid[1] } : {}) });
const mix = (all: Record<string, [number, number, number]>): Settings => Object.fromEntries(Object.entries(all).flatMap(([c, v]) => (['hue', 'sat', 'lum'] as const).map((k, i) => [`mixer.${c}.${k}`, v[i]] as const)));
const edge = (n: number): Settings => ({ 'effects.vignette': n, 'effects.midpoint': 35, 'effects.feather': 85 }), crisp = (n: number): Settings => ({ 'detail.sharpen': n, 'detail.masking': 55 });
const people: Partial<Record<Scene, number>> = { portrait: 1, backlit: .7, indoor: .5 }, wide: Partial<Record<Scene, number>> = { landscape: 1, forest: .8, beach: .8, overcast: .8, snow: .6, fog: .5, sunset: .5 }, dark: Partial<Record<Scene, number>> = { night: 1, blue: .8, stage: .6 };

export const STYLES: Style[] = [
    { id: 'true', name: 'Clean and true', suits: { portrait: .8, landscape: .72, city: .85, indoor: .95, food: .8, flower: .8, animal: .9, detail: .95, paper: 1, snow: .9, beach: .8, night: .55, overcast: .6, backlit: .8, forest: .6 }, settings: { ...S(.012, .012), ...crisp(28), ...mix({ orange: [0, -3, 3] }) }, areas: { subject: { exposure: .12, clarity: 4 }, sky: { highlights: -22, dehaze: 6 } } },
    { id: 'rich', name: 'Rich and warm', suits: { ...wide, landscape: 1, forest: 1, flower: .95, animal: .85, overcast: .95, food: .6, city: .6, portrait: .62 }, settings: { 'wb.temp': 7, 'presence.vibrance': 8, ...S(.032, .008), ...tone([205, 7], [42, 15]), ...mix({ green: [-9, -4, -16], yellow: [-7, -2, -4], blue: [-8, -2, -14], orange: [-2, 6, 0] }), ...edge(-13), ...crisp(24) }, areas: { sky: { exposure: -.25, highlights: -30, temp: 9, clarity: 8 }, subject: { exposure: .15 } } },
    { id: 'film', name: 'Soft film', grainy: true, suits: { ...people, portrait: .92, beach: .85, city: .8, food: .55, animal: .6, flower: .6, forest: .55, indoor: .8, sunset: .6 }, settings: { 'wb.temp': 4, 'presence.saturation': -7, ...C([0, .045], [.25, .245], [.75, .775], [1, .975]), ...tone([195, 8], [40, 14]), ...mix({ orange: [-2, -4, 6], red: [4, -6, 2], green: [-14, -22, 0], blue: [-9, -14, 2] }), 'effects.grain': 12 }, areas: { subject: { exposure: .12, texture: -6 } } },
    { id: 'cinema', name: 'Cinema', suits: { city: .9, night: .9, blue: .9, backlit: .75, portrait: .7, indoor: .6, stage: .8, overcast: .65, sunset: .55, fog: .6, landscape: .5 }, settings: { 'light.exposure': -.06, ...S(.03, .012), ...tone([196, 22], [34, 17]), ...mix({ orange: [-3, 8, 2], blue: [-20, -4, -8], green: [22, -26, -10], yellow: [-14, -8, 0] }), ...edge(-14), ...crisp(20) }, areas: { subject: { exposure: .22, clarity: 5 }, background: { exposure: -.18, saturation: -8 }, sky: { exposure: -.2, highlights: -20 } } },
    { id: 'airy', name: 'Bright and airy', suits: { portrait: .66, beach: .9, snow: .92, food: .92, flower: .8, indoor: .72, fog: .8, animal: .45, landscape: .35 }, settings: { 'light.exposure': .22, 'light.shadows': 12, 'light.contrast': -9, 'presence.clarity': -6, ...C([0, .035], [.3, .335], [.75, .795], [1, 1]), ...mix({ green: [6, -22, 12], orange: [0, -4, 8], blue: [-8, -10, 10] }), ...crisp(18) }, areas: { subject: { exposure: .1, texture: -5 } } },
    { id: 'moody', name: 'Moody', suits: { forest: .9, overcast: 1, fog: .95, landscape: .66, portrait: .58, flower: .72, animal: .72, city: .55, detail: .6, food: .72 }, settings: { 'light.exposure': -.22, 'presence.saturation': -12, ...C([0, .03], [.25, .215], [.75, .755], [1, .97]), ...tone([208, 14], [40, 11]), ...mix({ green: [-14, -34, -20], yellow: [-10, -20, -10], blue: [-10, -14, -10] }), ...edge(-22), ...crisp(22) }, areas: { sky: { exposure: -.4, highlights: -35, clarity: 18 }, subject: { exposure: .3, clarity: 6 }, background: { exposure: -.2 } } },
    { id: 'golden', name: 'Golden evening', suits: { sunset: 1, backlit: .95, landscape: .6, beach: .7, portrait: .55, forest: .5, silhouette: .85, animal: .5 }, settings: { 'wb.temp': 13, 'presence.vibrance': 9, ...S(.018, .015), ...tone([18, 9], [40, 23]), ...mix({ green: [-22, -14, -4], orange: [0, 8, 3], yellow: [-8, 6, 2], blue: [-8, -8, -8] }), 'fx.bloom': 16, 'fx.bloomFrom': 76, 'fx.bloomSize': 60, 'fx.bloomWarm': 45, ...edge(-10) }, areas: { subject: { exposure: .2 }, sky: { highlights: -28 } } },
    { id: 'clear', name: 'Clear and vivid', suits: { landscape: .92, paper: .5, detail: .55, beach: .95, snow: .8, flower: .85, city: .62, overcast: .7, forest: .65, sunset: .62, food: .7, blue: .5 }, settings: { 'presence.vibrance': 19, 'presence.dehaze': 8, 'presence.clarity': 5, ...S(.024, .022), ...mix({ blue: [-5, 9, -12], aqua: [-6, 9, -5], green: [-5, 5, -6], orange: [0, 2, 2] }), ...crisp(32) }, areas: { sky: { exposure: -.3, highlights: -30, dehaze: 12, vibrance: 16 }, subject: { clarity: 6 } } },
    { id: 'dusk', name: 'Purple dusk', suits: { sunset: .82, blue: .95, silhouette: 1, stars: .6, beach: .4 }, settings: { 'wb.tint': 6, 'presence.vibrance': 13, ...S(.026, .014), ...tone([248, 20], [22, 19], [330, 5]), ...mix({ blue: [11, 8, -8], orange: [-6, 10, 0], green: [0, -24, -10] }), ...edge(-12) }, areas: { sky: { exposure: -.2, highlights: -22, vibrance: 14 } } },
    { id: 'citynight', name: 'City lights', suits: { ...dark, night: 1, city: .3 }, settings: { 'wb.temp': -5, 'presence.clarity': 7, 'light.blacks': -5, ...S(.022, .02), ...tone([222, 17], [36, 10]), ...mix({ orange: [-3, -14, 2], yellow: [-9, -22, 0], green: [14, -20, -8] }), 'fx.bloom': 20, 'fx.bloomFrom': 80, 'fx.bloomSize': 25, 'fx.halation': 14, ...edge(-12), ...crisp(24) } },
    { id: 'tungsten', name: 'Night on film', grainy: true, suits: { night: .86, stage: .75, indoor: .35, blue: .6 }, settings: { 'wb.temp': -10, 'presence.saturation': -5, ...C([0, .04], [.25, .235], [.75, .77], [1, .97]), ...tone([200, 20], [24, 15]), 'fx.halation': 48, 'fx.bloom': 12, 'fx.bloomFrom': 80, 'effects.grain': 20, 'effects.grainSize': 30 } },
    { id: 'neon', name: 'Neon', suits: { night: .7, stage: 1, blue: .45 }, settings: { 'presence.vibrance': 20, 'presence.clarity': 8, ...S(.03, .02), ...tone([264, 24], [190, 15]), ...mix({ red: [-14, 14, 0], magenta: [0, 18, 6], purple: [6, 16, 4], blue: [-8, 14, 0], yellow: [-24, -18, 0], green: [24, -18, -8] }), 'fx.bloom': 22, 'fx.bloomFrom': 78, 'fx.bloomSize': 28, 'fx.bloomWarm': -15, ...edge(-14) } },
    { id: 'stars', name: 'Deep night sky', suits: { stars: 1.1 }, settings: { 'wb.temp': -6, 'presence.dehaze': 12, 'presence.clarity': 12, 'presence.vibrance': 12, ...S(.035, .03), ...tone([228, 20], [205, 8]), ...edge(-14) }, areas: { sky: { contrast: 16, clarity: 14, whites: 14 } } },
    { id: 'cold', name: 'Cold and quiet', suits: { snow: .85, fog: .9, overcast: .62, blue: .7, city: .5, landscape: .42 }, settings: { 'wb.temp': -9, 'presence.saturation': -16, 'presence.clarity': 5, ...S(.016, .012), ...tone([212, 17], [200, 7]), ...mix({ green: [8, -28, -6], yellow: [0, -24, 2], orange: [0, 4, 2] }), ...crisp(24) }, areas: { subject: { exposure: .12, temp: 6 } } },
    { id: 'mono', name: 'Classic black and white', grainy: true, suits: { portrait: .6, paper: .4, city: .7, backlit: .55, silhouette: .7, overcast: .5, detail: .75, fog: .72, indoor: .5, animal: .5, stage: .5, night: .45, snow: .5, landscape: .32, forest: .3 }, settings: { profile: 'mono', ...C([0, .012], [.25, .205], [.75, .79], [1, .99]), 'presence.clarity': 12, ...mix({ orange: [0, 0, 14], red: [0, 0, 4], blue: [0, 0, -24], green: [0, 0, 4] }), 'effects.grain': 20, 'effects.grainSize': 30, ...edge(-14) }, areas: { subject: { exposure: .2, clarity: 6 }, sky: { exposure: -.35, highlights: -20, contrast: 12 } } },
];

/**
 * How noisy a photo is: the deviation of light and of color, in steps of 255, where it is flat.
 * The picture has to be in its own size, for a smaller copy has lost most of it.
 */
export function noiseOf({ data, width: w, height: h, gain = 1 }: Picture & { /** How much brighter the picture was made. */ gain?: number }): { light: number; color: number } {
    const B = 12, across = Math.floor((w - 2) / B), down = Math.floor((h - 2) / B), step = Math.max(1, Math.floor(Math.sqrt(across * down / 6000))), all: [number, number][] = [];
    for (let j = 0; j < down; j += step) for (let i = 0; i < across; i += step) {
        let light = 0, color = 0, mean = 0; for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
            const at = (dx: number, dy: number) => ((j * B + y + 1 + dy) * w + i * B + x + 1 + dx) * 4, v = (p: number) => data[p] * .3 + data[p + 1] * .59 + data[p + 2] * .11, c = (p: number) => data[p] - data[p + 2];
            // What is left after taking away any slope or edge that goes straight through.
            const lap = (f: (p: number) => number) => f(at(-1, -1)) + f(at(1, -1)) + f(at(-1, 1)) + f(at(1, 1)) - 2 * (f(at(0, -1)) + f(at(0, 1)) + f(at(-1, 0)) + f(at(1, 0))) + 4 * f(at(0, 0));
            light += Math.abs(lap(v)); color += Math.abs(lap(c)); mean += v(at(0, 0));
        }
        mean /= B * B; if (mean > 14 && mean < 225) all.push([light, color]);
    }
    if (all.length < 20) return { light: 0, color: 0 }; const k = Math.sqrt(Math.PI / 2) / 6 / (B * B), part = (n: 0 | 1) => all.map((v) => v[n]).sort((a, b) => a - b)[Math.floor(all.length * .3)] * k;
    // Fine drawing looks like noise, but noise straight from a camera has color too.
    const color = part(1) / Math.sqrt(gain); return { light: Math.min(part(0) / Math.sqrt(gain), color / 1.2 + 1), color };
}

export type Facts = {
    look: (settings: Settings) => Picture; kinds: Kinds | null; /** Automatic light for it: the same for every style. */ light: Settings; noise: { light: number; color: number };
    /** The part of the photo that is sky, when it is known. */ sky?: number;
    /** Whether models can find areas and take noise away here. */ models: boolean;
};
export type Suggestion = { style: string; name: string; scene?: Scene; light: Settings; clip: Clip; /** What was done and why, in words to translate. */ why: string[] };
/** The styles for a photo, the most fitting first. */
export function ranked(kinds: Kinds): Style[] {
    const fits = (s: Style) => (Object.entries(kinds) as [Scene, number][]).reduce((sum, [kind, much]) => sum + much * (s.suits[kind] ?? 0), 0);
    return STYLES.map((s) => [s, fits(s)] as const).filter(([, v]) => v > .25).sort((a, b) => b[1] - a[1]).map(([s]) => s);
}
const FOUND: Record<keyof Areas, string> = { subject: 'Subject', background: 'Background', sky: 'Sky' }, WITH_SUBJECT = new Set<Scene | undefined>(['portrait', 'animal', 'flower', 'food', 'backlit']);

export function suggest(facts: Facts, turn: number): Suggestion {
    const seen = facts.kinds ?? guess(facts.look({})), scene = mostly(seen), list = ranked(seen), some = list.length ? list : STYLES.slice(0, 3), style = some[turn % some.length], again = Math.floor(turn / some.length), why: string[] = [];
    const settings: Settings = structuredClone(style.settings), light = { ...facts.light }, masks: Mask[] = [];
    // The same style another time round is a little warmer or cooler, and stronger or weaker.
    if (again) { settings['wb.temp'] = (settings['wb.temp'] as number ?? 0) + (again % 2 ? 7 : -7); settings['effects.vignette'] = Math.max(-40, (settings['effects.vignette'] as number ?? 0) - 6 * again); }
    // Portraits keep their skin, whatever the style does to everything orange.
    const skin = (seen.portrait ?? 0) + (seen.backlit ?? 0) * .5; if (skin > .3) for (const c of ['orange', 'red']) for (const k of ['hue', 'sat']) { const key = `mixer.${c}.${k}`; if (typeof settings[key] === 'number') settings[key] = Math.round(settings[key] as number * (1 - .6 * skin)); }
    const sky = facts.sky ?? 0, use = (kind: keyof Areas) => style.areas?.[kind] && facts.models && (kind === 'sky' ? sky > .08 && sky < .85 : WITH_SUBJECT.has(scene));
    for (const kind of ['sky', 'background', 'subject'] as const) if (use(kind)) masks.push({ id: kind, name: FOUND[kind], visible: true, amount: 100, order: masks.length, parts: [{ id: kind, kind: kind as MaskKind, mode: 'add', shape: {} }], settings: structuredClone(style.areas![kind]!) });
    if (masks.some((m) => m.id === 'sky')) why.push('The sky gets its own light.'); if (masks.some((m) => m.id === 'subject')) why.push('The subject is brought out.');
    const { light: grain, color } = facts.noise; delete light['detail.noise']; delete light['detail.colorNoise'];
    if (style.grainy && grain > 2.2) { // there is grain enough, only its color has to go
        settings['effects.grain'] = Math.round(Math.max(0, (settings['effects.grain'] as number) * (1 - (grain - 2.2) / 4))); settings['detail.colorNoise'] = Math.min(70, Math.round(20 + color * 5)); why.push('The noise stays as grain, which suits this look. Only its color is gone.');
        if (grain > 7 && facts.models) { settings['detail.ai'] = 45; }
    } else if (grain > 3.2 && facts.models) { settings['detail.ai'] = Math.round(Math.min(95, 60 + (grain - 3.2) * 8)); why.push('There is much noise, so AI takes it away.'); }
    else if (grain > 2.2 || color > 4) { settings['detail.noise'] = Math.round(Math.min(45, grain * 6)); settings['detail.colorNoise'] = Math.round(Math.min(65, 15 + color * 5)); why.push('A little noise is smoothed out.'); }
    else why.push('There is hardly any noise, so it is left alone.');
    if (grain > 3.2 && typeof settings['detail.sharpen'] === 'number') settings['detail.sharpen'] = Math.round((settings['detail.sharpen'] as number) * .6);
    return { style: style.id, name: style.name, scene, light, clip: { groups: [], settings, masks }, why };
}
