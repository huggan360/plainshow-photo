import type { Mood } from '../core/auto.ts';
import { isAi, usesDepth } from '../core/recipe.ts';
import type { Clip, Mask, MaskKind, Settings } from '../core/recipe.ts';

export type Preset = {
    id: string; name: string; clip: Clip; /** A category here is its English name; a person's own is as they wrote it. */ category?: string;
    /** Sets the light to suit each photo first; the preset's own light adds to that. */ auto?: boolean;
    /** Effects fitted to each photo. */ fit?: Mood;
    /** Not a preset: it holds a category that has none yet, or marks a favorite (see `star`). */ holder?: boolean;
};

export const MINE = 'My presets';
export const CATEGORIES = ['Portrait', 'Landscape', 'Night and city', 'Film', 'Retro', 'Cinematic', 'Color', 'Black and white', 'Food and products', 'Light effects'];

/** Favorites are kept in the same list, so they follow to every device. */
const STAR = 'star:';
export const isStar = (mine: Preset[], id: string) => mine.some((p) => p.id === STAR + id);
export const star = (mine: Preset[], id: string): Preset[] => (isStar(mine, id) ? mine.filter((p) => p.id !== STAR + id) : [...mine, { id: STAR + id, name: '', holder: true, clip: { groups: [], settings: {}, masks: [] } }]);

/** What a preset does besides moving sliders, for the icons on it. */
export const abilities = (p: Preset) => ({
    ai: p.clip.masks.flatMap((m) => m.parts).filter((x) => isAi(x.kind)).map((x) => x.kind), light: !!p.auto,
    effects: !!p.fit || Object.keys(p.clip.settings).some((k) => /^(fx|retro)\./.test(k) && k !== 'fx.depth'),
    depth: p.fit === 'golden' || p.fit === 'mist' || p.fit === 'depth' || usesDepth({ version: 1, settings: p.clip.settings, masks: {} }),
});
/** Whether it needs the models that run in the program on a computer. */
export const needsProgram = (p: Preset) => { const a = abilities(p); return a.ai.length > 0 || a.depth; };

type More = { auto?: boolean; fit?: Mood; masks?: Mask[] };
/** A part of the photo that is found by itself, with its own settings. */
const area = (kind: MaskKind, name: string, settings: Settings, amount = 100): Mask => ({ id: kind, name, visible: true, amount, order: 0, parts: [{ id: kind, kind, mode: 'add', shape: {} }], settings });
const subject = (s: Settings) => area('subject', 'Subject', s), background = (s: Settings) => area('background', 'Background', s), sky = (s: Settings) => area('sky', 'Sky', s);
const curve = (...points: number[][]) => ({ 'curve.rgb': points }), S = (low: number, high: number) => curve([0, 0], [.25, .25 - low], [.75, .75 + high], [1, 1]), FADE = curve([0, .07], [.25, .25], [.75, .77], [1, .95]);
const tone = (shadow: [number, number], high: [number, number], mid?: [number, number]) => ({ 'grade.shadows.hue': shadow[0], 'grade.shadows.sat': shadow[1], 'grade.highlights.hue': high[0], 'grade.highlights.sat': high[1], ...(mid ? { 'grade.midtones.hue': mid[0], 'grade.midtones.sat': mid[1] } : {}) });
const mix = (all: Record<string, [number, number, number]>): Settings => Object.fromEntries(Object.entries(all).flatMap(([c, v]) => (['hue', 'sat', 'lum'] as const).map((k, i) => [`mixer.${c}.${k}`, v[i]] as const)));
const vignette = (n: number, more: Settings = {}) => ({ 'effects.vignette': n, 'effects.midpoint': 35, 'effects.feather': 80, ...more });
const mono = { profile: 'mono' };
let category = '';
const p = (id: string, name: string, settings: Settings, more: More = {}): Preset => ({ id, name, category, auto: more.auto ?? true, ...(more.fit ? { fit: more.fit } : {}), clip: { groups: [], settings, masks: more.masks ?? [] } });
const group = (name: string, make: () => Preset[]) => { category = name; return make(); };

/** The presets everyone has. */
export const LOOKS: Preset[] = [
    ...group('Portrait', () => [
        p('portrait-clean', 'Clean portrait', { 'presence.clarity': -4, 'detail.sharpen': 25, 'detail.masking': 60 }, { masks: [subject({ exposure: .2, shadows: 12, texture: -8 }), background({ exposure: -.2, saturation: -10 })] }),
        p('portrait-skin', 'Soft skin', { 'light.contrast': -6, ...mix({ orange: [0, -6, 8], red: [6, -8, 4] }) }, { masks: [subject({ texture: -32, clarity: -14, exposure: .15 })] }),
        p('portrait-warm', 'Warm portrait', { 'wb.temp': 14, ...tone([28, 8], [42, 14]), ...mix({ orange: [-4, 6, 6], green: [-12, -22, -6] }), ...vignette(-14) }),
        p('portrait-airy', 'Bright and airy', { 'light.exposure': .35, 'light.shadows': 22, 'light.contrast': -14, 'presence.clarity': -10, 'presence.saturation': -8, ...curve([0, .05], [.3, .36], [.75, .81], [1, 1]), ...mix({ green: [10, -30, 18], orange: [0, -4, 10] }) }),
        p('portrait-moody', 'Moody portrait', { 'light.exposure': -.2, ...FADE, ...tone([215, 14], [35, 12]), ...mix({ green: [-14, -45, -18], yellow: [-10, -25, -8] }), 'effects.grain': 10 }, { masks: [subject({ exposure: .35, clarity: 6 }), background({ exposure: -.55, saturation: -22 })] }),
        p('portrait-studio', 'Dark studio', { ...S(.03, .02), 'presence.clarity': 8 }, { masks: [background({ exposure: -2.4, contrast: -10, saturation: -55, clarity: -20 }), subject({ exposure: .2, contrast: 8 })] }),
        p('portrait-blur', 'Portrait lens', { 'fx.focusBlur': 58, 'fx.focusRange': 28, 'presence.vibrance': 6 }, { masks: [subject({ exposure: .15, sharpen: 12 })] }),
        p('portrait-pop', 'Color only on the subject', { ...S(.02, .02) }, { masks: [background({ saturation: -100, exposure: -.25 }), subject({ vibrance: 15, clarity: 8 })] }),
        p('portrait-golden', 'Golden portrait', { 'wb.temp': 16, ...tone([20, 12], [40, 24]), ...mix({ green: [-26, -20, 0], orange: [0, 8, 6] }), 'fx.bloom': 14, 'fx.bloomFrom': 74, 'fx.bloomWarm': 40 }, { masks: [subject({ exposure: .25, texture: -10 }), background({ highlights: -10, temp: 14 })] }),
        p('portrait-cool', 'Cool magazine', { ...S(.03, .02), 'wb.temp': -8, 'presence.saturation': -14, ...tone([210, 18], [200, 6]), ...mix({ orange: [-2, -10, 12], red: [0, -8, 4] }) }, { masks: [subject({ exposure: .25, clarity: 6 }), background({ exposure: -.3, saturation: -20 })] }),
    ]),
    ...group('Landscape', () => [
        p('land-vivid', 'Vivid nature', { 'presence.vibrance': 28, 'presence.clarity': 14, 'presence.dehaze': 8, ...S(.025, .03), ...mix({ green: [-6, 8, -4], blue: [-4, 12, -10], aqua: [-6, 10, -6] }) }),
        p('land-sky', 'Dramatic sky', { 'presence.clarity': 12, ...S(.03, .02) }, { masks: [sky({ exposure: -.75, contrast: 32, highlights: -45, clarity: 34, dehaze: 24, saturation: 8 })] }),
        p('land-blue', 'Blue sky', { 'presence.vibrance': 14 }, { masks: [sky({ exposure: -.35, highlights: -30, temp: -22, dehaze: 14, vibrance: 34 })] }),
        p('land-golden', 'Golden hour', { 'wb.temp': 10, ...tone([225, 8], [40, 18]), 'presence.vibrance': 10 }, { fit: 'golden' }),
        p('land-mist', 'Morning mist', { 'presence.saturation': -10, ...tone([210, 10], [45, 8]) }, { fit: 'mist' }),
        p('land-forest', 'Deep forest', { 'light.exposure': -.25, 'presence.clarity': 10, 'presence.texture': 10, ...mix({ green: [18, -18, -24], yellow: [24, -22, -14], aqua: [10, -10, -8] }), ...tone([170, 14], [50, 8]), ...vignette(-20) }),
        p('land-autumn', 'Autumn', { 'wb.temp': 10, 'presence.vibrance': 14, ...mix({ green: [-55, -8, -4], yellow: [-22, 14, 0], orange: [-6, 18, 0], red: [4, 10, 0] }), ...tone([30, 8], [40, 10]) }),
        p('land-alpine', 'Clear mountains', { 'presence.dehaze': 24, 'presence.clarity': 22, 'presence.texture': 14, 'wb.temp': -5, ...S(.02, .03), ...mix({ blue: [-6, 8, -18], aqua: [-8, 6, -8] }) }),
        p('land-sea', 'By the sea', { ...mix({ aqua: [-10, 20, 8], blue: [-16, 10, 4], yellow: [-6, -14, 10] }), ...tone([195, 10], [48, 8]), 'presence.vibrance': 10, 'presence.dehaze': 6 }),
        p('land-winter', 'Winter', { 'wb.temp': -14, 'light.whites': 10, 'presence.clarity': 10, 'presence.saturation': -12, ...tone([212, 18], [200, 8]), ...mix({ blue: [-6, 8, 6], green: [10, -30, -6], yellow: [0, -28, 6] }) }),
        p('land-storm', 'Storm', { 'light.exposure': -.3, 'presence.dehaze': 18, 'presence.clarity': 26, 'presence.saturation': -30, ...tone([208, 20], [50, 6]), ...S(.04, .02), ...vignette(-26) }, { masks: [sky({ exposure: -.6, contrast: 30, clarity: 30 })] }),
        p('land-dusk', 'Dusk', { 'light.exposure': -.15, 'wb.tint': 10, ...tone([248, 28], [18, 24], [330, 8]), 'presence.vibrance': 16, ...mix({ blue: [14, 10, -8], orange: [-8, 14, 0], green: [0, -26, -10] }) }),
    ]),
    ...group('Night and city', () => [
        p('night-lights', 'City lights', { ...tone([225, 14], [35, 8]), 'presence.clarity': 8, 'light.blacks': -8 }, { fit: 'night' }),
        p('night-clean', 'Clean night', { 'detail.noise': 38, 'detail.colorNoise': 55, 'detail.sharpen': 25, 'detail.masking': 50, ...mix({ orange: [0, -28, 0], yellow: [-6, -34, 0] }), 'wb.temp': -10 }),
        p('night-neon', 'Neon', { 'presence.vibrance': 26, 'presence.clarity': 10, ...tone([268, 26], [188, 20]), ...mix({ red: [-22, 18, 0], magenta: [0, 24, 6], purple: [8, 20, 4], blue: [-12, 18, 0], yellow: [-30, -18, 0], green: [28, -18, -8] }), 'fx.bloom': 26, 'fx.bloomFrom': 74, 'fx.bloomSize': 30, 'fx.bloomWarm': -20 }),
        p('night-blue', 'Blue night', { 'wb.temp': -26, 'light.exposure': -.15, ...tone([222, 26], [205, 8]), ...mix({ orange: [-6, 10, 4], yellow: [-18, -8, 0] }), ...S(.03, .02) }),
        p('night-amber', 'Amber street', { 'wb.temp': 6, ...FADE, ...tone([200, 14], [36, 22]), 'presence.saturation': -6, 'fx.halation': 34, 'fx.bloom': 14, 'fx.bloomFrom': 76, 'fx.bloomWarm': 40, 'effects.grain': 14 }),
        p('night-trails', 'Light trails', { 'presence.clarity': 18, 'presence.dehaze': 14, 'presence.vibrance': 22, 'light.exposure': -.2, ...S(.04, .03), 'fx.bloom': 18, 'fx.bloomFrom': 78, 'fx.bloomSize': 22, ...vignette(-18) }),
        p('night-mono', 'Night in black and white', { ...mono, ...S(.05, .05), 'presence.clarity': 18, 'effects.grain': 22, 'fx.bloom': 18, 'fx.bloomFrom': 78 }),
        p('night-rain', 'Rainy night', { 'wb.temp': -12, 'presence.clarity': 20, 'presence.dehaze': 10, ...tone([196, 24], [32, 14]), ...S(.03, .03), ...mix({ yellow: [-14, 4, 0], green: [26, -10, -6] }), 'fx.bloom': 20, 'fx.bloomFrom': 78, 'fx.halation': 14 }),
        p('night-tungsten', 'Cinema film at night', { 'wb.temp': -16, ...FADE, ...tone([200, 20], [22, 14]), 'presence.saturation': -4, 'fx.halation': 62, 'fx.bloom': 10, 'fx.bloomFrom': 80, 'effects.grain': 22 }),
    ]),
    ...group('Film', () => [
        p('film', 'Warm film', { 'presence.saturation': -8, ...curve([0, .06], [.25, .23], [.75, .77], [1, .96]), ...tone([190, 12], [42, 16]), 'effects.grain': 18 }),
        p('film-old', 'Old film', { ...FADE, 'presence.saturation': -14, ...tone([180, 12], [38, 18]), 'effects.grain': 26, 'effects.grainSize': 38 }, { fit: 'film' }),
        p('film-gold', 'Golden negative', { 'wb.temp': 12, 'presence.vibrance': 8, ...curve([0, .04], [.25, .24], [.75, .79], [1, .98]), ...tone([32, 10], [46, 20]), ...mix({ green: [-20, -12, 0], blue: [-14, -18, 4] }), 'effects.grain': 12, 'fx.halation': 14 }),
        p('film-green', 'Cool negative', { ...curve([0, .05], [.25, .24], [.75, .77], [1, .97]), ...tone([165, 18], [52, 8]), 'presence.saturation': -8, ...mix({ green: [14, -10, -6], red: [-4, 6, 0] }), 'effects.grain': 14 }),
        p('film-slide', 'Slide film', { ...S(.05, .04), 'presence.vibrance': 22, 'presence.saturation': 8, ...mix({ blue: [-4, 14, -14], red: [2, 10, -4], green: [-4, 6, -10] }), 'effects.grain': 6 }),
        p('film-pushed', 'Pushed film', { ...S(.06, .06), 'presence.saturation': -16, 'effects.grain': 42, 'effects.grainSize': 34, ...tone([210, 10], [45, 8]), ...vignette(-14) }),
        p('film-faded', 'Faded print', { ...curve([0, .12], [.3, .34], [.75, .74], [1, .9]), 'presence.saturation': -24, ...tone([260, 10], [48, 16]), 'effects.grain': 14 }),
        p('film-instant', 'Instant photo', { ...curve([0, .1], [.3, .32], [.75, .8], [1, .95]), 'wb.temp': 6, 'wb.tint': -6, ...tone([190, 20], [50, 18]), 'presence.saturation': -10, 'presence.clarity': -8, ...vignette(-24, { 'effects.shape': -45 }) }),
        p('film-pastel', 'Pastel negative', { 'light.exposure': .35, ...curve([0, .07], [.25, .29], [.75, .81], [1, .98]), 'light.contrast': -8, ...tone([170, 10], [32, 10]), ...mix({ green: [16, -24, 14], blue: [-14, -10, 14], orange: [0, -4, 8] }), 'effects.grain': 10 }),
        p('film-portrait', 'Portrait negative', { ...curve([0, .04], [.25, .25], [.75, .78], [1, .98]), 'wb.temp': 5, ...tone([200, 7], [38, 13]), ...mix({ orange: [-2, -4, 7], red: [4, -6, 2], green: [-10, -22, 2], blue: [-8, -14, 2] }), 'effects.grain': 9 }),
        p('film-chrome', 'Muted chrome', { ...S(.04, .01), 'presence.saturation': -22, 'presence.clarity': 10, ...tone([205, 9], [48, 9]), ...mix({ blue: [-10, -4, -20], red: [0, 8, -10], green: [-8, -14, -10] }), 'effects.grain': 9 }),
        p('film-mono', 'Classic black and white film', { ...mono, ...curve([0, .03], [.25, .2], [.75, .79], [1, .98]), ...mix({ blue: [0, 0, -18], orange: [0, 0, 8], green: [0, 0, 6] }), 'presence.clarity': 10, 'effects.grain': 34, 'effects.grainSize': 30 }),
    ]),
    ...group('Retro', () => [
        p('retro-70s', 'Seventies', { 'wb.temp': 14, 'presence.saturation': -8, ...curve([0, .08], [.25, .27], [.75, .77], [1, .94]), ...tone([26, 14], [46, 24]), ...mix({ green: [-22, -14, 0], blue: [-18, -24, 4], orange: [0, 10, 0] }), 'effects.grain': 20, 'fx.halation': 18 }),
        p('retro-80s', 'Eighties', { ...curve([0, .05], [.25, .23], [.75, .8], [1, 1]), 'wb.tint': 8, 'presence.vibrance': 24, ...tone([285, 34], [28, 22], [320, 8]), ...mix({ red: [-6, 14, 0], magenta: [0, 14, 4], blue: [6, 10, 0] }), 'fx.bloom': 16, 'fx.bloomFrom': 78, 'effects.grain': 10 }),
        p('retro-90s', 'Nineties', { ...curve([0, .03], [.25, .22], [.75, .79], [1, .98]), ...tone([172, 14], [50, 12]), 'presence.saturation': -4, ...mix({ red: [4, 10, 0], green: [10, -8, -4] }), 'effects.grain': 16, ...vignette(-12) }),
        p('retro-disposable', 'Disposable camera', { ...S(.05, .04), 'presence.saturation': 8, ...tone([160, 14], [48, 12]), 'presence.clarity': 8, 'effects.grain': 30, 'effects.grainSize': 36, 'retro.shift': 8, ...vignette(-32, { 'effects.shape': 60 }) }, { masks: [subject({ exposure: .4, contrast: 8 })] }),
        p('retro-instant', 'Instant in its frame', { ...curve([0, .09], [.3, .32], [.75, .8], [1, .95]), 'wb.temp': 10, ...tone([190, 16], [46, 22]), 'presence.saturation': -8, 'presence.clarity': -8, 'retro.frame': 'instant', ...vignette(-20, { 'effects.shape': -45 }) }),
        p('retro-instant-cool', 'Cool instant', { ...curve([0, .1], [.3, .34], [.75, .82], [1, .97]), 'wb.temp': -10, 'wb.tint': -6, ...tone([200, 22], [180, 8]), 'presence.saturation': -20, 'presence.clarity': -8, 'retro.frame': 'instant', 'effects.grain': 8 }),
        p('retro-home', 'Home movie', { ...curve([0, .07], [.25, .25], [.75, .78], [1, .95]), 'wb.temp': 18, ...tone([20, 12], [44, 26]), 'presence.clarity': -12, 'effects.grain': 38, 'effects.grainSize': 45, 'retro.dust': 45, 'retro.frame': 'rounded', 'fx.leak': 8, 'fx.leakHue': 22, 'fx.halation': 24, ...vignette(-24) }),
        p('retro-video', 'Video tape', { ...curve([0, .07], [.3, .31], [.75, .77], [1, .95]), 'presence.clarity': -22, 'presence.texture': -30, 'presence.saturation': 10, ...tone([236, 14], [190, 6]), 'retro.lines': 45, 'retro.shift': 38 }),
        p('retro-digicam', 'Early digital camera', { 'light.exposure': .1, ...S(.025, .03), 'wb.temp': -6, 'presence.saturation': 8, 'detail.sharpen': 55, 'detail.radius': 2, 'light.highlights': 10, ...mix({ blue: [-6, 10, 0], red: [-4, 10, 0] }) }),
        p('retro-cross', 'Cross processed', { 'curve.red': [[0, 0], [.25, .17], [.75, .85], [1, 1]], 'curve.green': [[0, 0], [.25, .23], [.75, .81], [1, 1]], 'curve.blue': [[0, .14], [.5, .49], [1, .84]], 'presence.saturation': 8, 'effects.grain': 12 }),
        p('retro-three', 'Three-color film', { ...S(.04, .03), 'presence.saturation': 14, 'presence.vibrance': 12, ...mix({ red: [-4, 24, -6], orange: [-8, 10, 2], green: [24, 8, -14], aqua: [-6, 16, -8], blue: [-14, 16, -12], yellow: [-6, 8, 4] }), 'fx.halation': 10, 'effects.grain': 8 }),
        p('retro-toy', 'Toy camera', { ...S(.06, .05), 'presence.saturation': 22, ...tone([190, 14], [50, 14]), 'retro.shift': 22, 'blur.amount': 24, 'blur.midpoint': 40, 'fx.leak': 6, ...vignette(-46, { 'effects.shape': 70 }), 'effects.grain': 18 }),
        p('retro-slide', 'Slide from a box', { ...S(.05, .03), 'presence.vibrance': 16, ...mix({ red: [0, 16, -6], blue: [-6, 12, -16], yellow: [-6, 6, 0] }), 'wb.temp': 6, 'retro.frame': 'rounded', 'retro.dust': 14, 'effects.grain': 8 }),
        p('retro-negative', 'Contact print', { ...S(.04, .04), ...tone([175, 10], [44, 12]), 'effects.grain': 22, 'retro.frame': 'film', 'retro.dust': 10 }),
        p('retro-postcard', 'Old postcard', { ...curve([0, .13], [.3, .36], [.75, .77], [1, .91]), 'presence.saturation': -26, ...tone([18, 12], [48, 30]), 'retro.frame': 'white', 'retro.dust': 20, 'effects.grain': 16 }),
        p('retro-summer', 'Faded summer', { 'light.exposure': .15, 'wb.temp': 12, ...curve([0, .1], [.3, .36], [.75, .82], [1, .97]), ...tone([340, 10], [46, 20]), 'presence.saturation': -12, 'fx.leak': 12, 'fx.leakHue': 16, 'effects.grain': 12 }),
        p('retro-sepia', 'Sepia', { ...mono, ...curve([0, .05], [.25, .24], [.75, .78], [1, .96]), ...tone([30, 58], [44, 40], [36, 64]), 'effects.grain': 14, ...vignette(-20) }),
        p('retro-blueprint', 'Blueprint', { ...mono, ...S(.03, .04), ...tone([214, 78], [198, 16], [210, 58]), 'effects.grain': 10 }),
        p('retro-tin', 'Metal plate', { ...mono, ...S(.08, .01), 'presence.clarity': 32, 'presence.texture': 18, ...mix({ red: [0, 0, -30], orange: [0, 0, -16], blue: [0, 0, 32] }), ...tone([30, 14], [40, 10]), 'retro.dust': 38, 'blur.amount': 20, 'blur.midpoint': 45, ...vignette(-52) }),
    ]),
    ...group('Cinematic', () => [
        p('cine-teal', 'Teal and orange', { ...S(.03, .02), ...tone([192, 30], [34, 22]), ...mix({ orange: [-4, 14, 2], blue: [-24, 6, -8], green: [28, -28, -10], yellow: [-18, -8, 0] }) }),
        p('cine-cold', 'Cold thriller', { 'light.exposure': -.25, 'wb.temp': -14, 'presence.saturation': -26, 'presence.clarity': 12, ...tone([205, 24], [190, 8]), ...S(.04, .01), ...vignette(-18) }),
        p('cine-desert', 'Desert', { 'wb.temp': 18, ...tone([22, 16], [44, 24]), 'presence.saturation': -8, 'presence.dehaze': 6, ...mix({ blue: [-28, -30, 6], green: [-34, -28, 0], orange: [0, 10, 4] }) }),
        p('cine-bleach', 'Bleached silver', { 'presence.saturation': -48, 'presence.clarity': 24, ...S(.07, .05), 'effects.grain': 12 }),
        p('cine-romance', 'Romance', { ...FADE, 'wb.temp': 8, 'wb.tint': 8, ...tone([330, 12], [38, 16]), 'presence.clarity': -10, 'fx.dream': 28, 'fx.dreamSize': 45 }),
        p('cine-hero', 'Hero', { 'light.exposure': -.15, ...tone([200, 20], [38, 14]) , ...S(.04, .03) }, { masks: [subject({ exposure: .4, clarity: 16, contrast: 8 }), background({ exposure: -.6, saturation: -18, clarity: -8 })] }),
        p('cine-code', 'Green code', { 'light.exposure': -.15, 'wb.tint': -14, 'presence.saturation': -24, ...tone([140, 26], [95, 14]), ...S(.05, .02), ...vignette(-16) }),
        p('cine-western', 'Western', { 'wb.temp': 14, 'presence.clarity': 16, 'presence.saturation': -14, ...tone([24, 20], [42, 26]), ...S(.05, .03), ...mix({ blue: [-30, -20, -6], green: [-40, -24, -6] }), 'effects.grain': 14, ...vignette(-22) }),
        p('cine-symmetry', 'Candy colors', { 'light.exposure': .2, 'light.contrast': -10, 'wb.temp': 8, 'presence.vibrance': 16, ...curve([0, .06], [.3, .35], [.75, .8], [1, .98]), ...tone([345, 14], [44, 18]), ...mix({ red: [-10, 10, 8], yellow: [-8, 12, 8], aqua: [-8, 6, 10], green: [22, -14, 8], blue: [-22, 0, 12] }) }),
    ]),
    ...group('Color', () => [
        p('vivid', 'Vivid', { 'presence.vibrance': 35, 'presence.clarity': 12, 'presence.saturation': 6, ...S(.04, .05) }),
        p('soft', 'Soft', { 'presence.texture': -12, 'presence.clarity': -14, 'presence.vibrance': 8, ...curve([0, .05], [.3, .33], [.75, .78], [1, .98]) }),
        p('cold', 'Cold', { 'presence.saturation': -14, 'presence.clarity': 10, ...tone([215, 16], [205, 7]) }),
        p('color-pastel', 'Pastel', { 'light.exposure': .25, 'light.contrast': -20, 'presence.saturation': -22, 'presence.vibrance': 16, ...curve([0, .1], [.3, .4], [.75, .84], [1, 1]), ...tone([300, 8], [190, 7]) }),
        p('color-matte', 'Matte', { ...curve([0, .1], [.25, .25], [.75, .75], [1, .95]), 'presence.saturation': -12, 'presence.clarity': 6 }),
        p('color-rich', 'Rich and deep', { 'light.exposure': -.2, 'presence.vibrance': 22, 'presence.saturation': 6, ...S(.05, .01), ...mix({ blue: [0, 8, -18], green: [0, 6, -14], red: [0, 8, -8] }) }),
        p('color-natural', 'Natural', { 'detail.sharpen': 20, 'detail.masking': 50 }),
        p('color-earth', 'Earth colors', { 'presence.saturation': -10, 'wb.temp': 6, ...tone([28, 14], [44, 10]), ...mix({ green: [-30, -34, -10], blue: [-20, -40, -6], aqua: [0, -40, 0], orange: [-2, 6, -2], yellow: [-14, -6, -6] }), ...S(.03, .01) }),
        p('color-mint', 'Mint and peach', { 'light.exposure': .15, ...curve([0, .07], [.3, .34], [.75, .79], [1, .98]), ...tone([164, 18], [22, 18]), ...mix({ green: [26, -14, 10], blue: [-24, -6, 8], orange: [-4, 6, 6] }), 'presence.saturation': -8 }),
    ]),
    ...group('Black and white', () => [
        p('mono', 'Black and white', { ...mono, 'presence.clarity': 8, ...S(.05, .06) }),
        p('noir', 'Dark black and white', { ...mono, 'light.exposure': -.25, 'presence.clarity': 22, ...curve([0, 0], [.3, .17], [.7, .76], [1, 1]), ...vignette(-28), 'effects.grain': 22 }),
        p('mono-hard', 'High contrast', { ...mono, ...S(.09, .09), 'presence.clarity': 20, 'presence.texture': 12 }),
        p('mono-soft', 'Soft grey', { ...mono, ...curve([0, .08], [.3, .34], [.75, .78], [1, .96]), 'presence.clarity': -10 }),
        p('mono-sky', 'Black sky', { ...mono, 'presence.clarity': 16, ...S(.04, .05), ...mix({ blue: [0, 0, -62], aqua: [0, 0, -40], orange: [0, 0, 14], yellow: [0, 0, 16] }) }),
        p('mono-leaves', 'White leaves', { ...mono, ...S(.03, .04), ...mix({ green: [0, 0, 55], yellow: [0, 0, 48], blue: [0, 0, -45], aqua: [0, 0, -25] }), 'fx.dream': 18, 'effects.grain': 14 }),
        p('mono-portrait', 'Black and white portrait', { ...mono, ...S(.04, .03), ...mix({ orange: [0, 0, 22], red: [0, 0, 8] }), 'effects.grain': 12 }, { masks: [subject({ exposure: .25, clarity: 6 }), background({ exposure: -.7 })] }),
        p('mono-silver', 'Silver', { ...mono, ...curve([0, .02], [.25, .22], [.6, .66], [1, 1]), 'presence.clarity': 14, 'presence.texture': 10, ...tone([215, 9], [210, 5], [212, 7]), ...mix({ blue: [0, 0, -24], orange: [0, 0, 12] }) }),
    ]),
    ...group('Food and products', () => [
        p('food-fresh', 'Fresh food', { 'wb.temp': 5, 'presence.vibrance': 18, 'presence.texture': 14, 'light.exposure': .15, ...mix({ red: [2, 12, 4], orange: [0, 10, 6], green: [-6, 10, 6] }) }),
        p('food-dark', 'Dark table', { 'light.exposure': -.3, 'presence.clarity': 12, ...tone([28, 10], [40, 12]), ...S(.05, .03), ...vignette(-32) }),
        p('product-white', 'White background', { 'detail.sharpen': 25 }, { masks: [background({ exposure: 1.6, highlights: 30, whites: 60, saturation: -80, clarity: -30 }), subject({ clarity: 8 })] }),
        p('product-crisp', 'Crisp details', { 'presence.texture': 24, 'presence.clarity': 12, 'detail.sharpen': 45, 'detail.masking': 30 }),
    ]),
    ...group('Light effects', () => [
        p('fx-dream', 'Dream', { 'presence.clarity': -6 }, { fit: 'dream' }),
        p('fx-depth', 'Depth blur', {}, { fit: 'depth' }),
        p('fx-leak', 'Light leak', { ...FADE, 'fx.leak': 17, 'fx.leakHue': 20, 'fx.halation': 20 }),
        p('fx-stars', 'Star lights', { 'fx.stars': 55, 'fx.starsPoints': 4, 'fx.starsLength': 45, 'fx.starsAngle': 12, 'fx.bloomFrom': 80 }),
        p('fx-streak', 'Blue streaks', { ...tone([205, 16], [195, 8]), 'fx.stars': 60, 'fx.starsPoints': 1, 'fx.starsLength': 85, 'fx.bloomFrom': 80 }),
        p('fx-spin', 'Spinning edge', { 'blur.amount': 45, 'blur.type': 'spin', 'blur.midpoint': 30 }),
        p('fx-speed', 'Speed', { 'blur.amount': 40, 'blur.type': 'zoom', 'blur.midpoint': 25, 'presence.clarity': 10 }),
        p('fx-glow', 'Warm glow', { 'wb.temp': 6, 'presence.clarity': -6, 'fx.bloom': 34, 'fx.bloomFrom': 66, 'fx.bloomSize': 60, 'fx.bloomWarm': 50 }),
    ]),
];
