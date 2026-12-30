/**
 * An edit is a recipe: plain JSON next to an untouched original. Only values
 * that differ from the defaults are stored, so a recipe stays small, can be
 * merged setting by setting and reads the same on every device.
 */
export const VERSION = 1;

export const COLORS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Settings = Record<string, Json>;

export type MaskKind = 'subject' | 'sky' | 'background' | 'person' | 'object' | 'brush' | 'linear' | 'radial' | 'color' | 'luminance';
/** What a model can be asked for: a mask, or how far away everything is. */
export type AiKind = MaskKind | 'depth' | 'clean' | 'surface';
export type MaskPart = { id: string; kind: MaskKind; mode: 'add' | 'subtract' | 'intersect'; invert?: boolean; shape: Settings; /** The photo version an AI part was computed for. */ computedFor?: string };
export type Mask = { id: string; name: string; visible: boolean; amount: number; order: number; parts: MaskPart[]; settings: Settings };
export type Recipe = { version: number; settings: Settings; masks: Record<string, Mask> };

const AI: ReadonlySet<MaskKind> = new Set(['subject', 'sky', 'background', 'person', 'object']);
export const isAi = (kind: MaskKind) => AI.has(kind);

const LINE: Json = [[0, 0], [1, 1]];
export const DEFAULTS: Readonly<Settings> = Object.freeze({
    'profile': 'color', 'wb.temp': 0, 'wb.tint': 0,
    'light.exposure': 0, 'light.contrast': 0, 'light.highlights': 0, 'light.shadows': 0, 'light.whites': 0, 'light.blacks': 0,
    'presence.texture': 0, 'presence.clarity': 0, 'presence.dehaze': 0, 'presence.vibrance': 0, 'presence.saturation': 0,
    'curve.rgb': LINE, 'curve.red': LINE, 'curve.green': LINE, 'curve.blue': LINE,
    ...Object.fromEntries(COLORS.flatMap((c) => ['hue', 'sat', 'lum'].map((k) => [`mixer.${c}.${k}`, 0]))),
    ...Object.fromEntries(['shadows', 'midtones', 'highlights', 'global'].flatMap((r) => ['hue', 'sat', 'lum'].map((k) => [`grade.${r}.${k}`, 0]))),
    'grade.blending': 50, 'grade.balance': 0,
    'detail.sharpen': 0, 'detail.radius': 1, 'detail.masking': 0, 'detail.noise': 0, 'detail.colorNoise': 0,
    // How much of the picture the denoising model made is used, and the photo version it was made for.
    'detail.ai': 0, 'detail.aiFor': '',
    'lens.distortion': 0, 'lens.vignette': 0, 'lens.defringe': 0,
    'effects.vignette': 0, 'effects.midpoint': 50, 'effects.feather': 50, 'effects.shape': 0, 'effects.center': [.5, .5], 'effects.grain': 0, 'effects.grainSize': 25,
    'blur.amount': 0, 'blur.type': 'soft', 'blur.midpoint': 25, 'blur.feather': 60, 'blur.shape': 0, 'blur.center': [.5, .5], 'blur.angle': 0,
    // The Effects tab. Places are in the original's frame; `fx.depth` is the photo version a depth map was made for.
    'fx.amount': 100, 'fx.depth': '', 'fx.surface': '',
    'fx.lights': [], // see Lamp; the seven after it are how one light was kept before v0.3.0
    'fx.sun': 0, 'fx.sunSize': 40, 'fx.sunWarm': 40, 'fx.sunPoint': [.5, .2], 'fx.rays': 0, 'fx.raysLength': 60, 'fx.relight': 0,
    'fx.bloom': 0, 'fx.bloomFrom': 60, 'fx.bloomSize': 50, 'fx.bloomWarm': 10, 'fx.halation': 0,
    'fx.stars': 0, 'fx.starsLength': 40, 'fx.starsPoints': 2, 'fx.starsAngle': 0,
    'fx.dream': 0, 'fx.dreamSize': 40, 'fx.leak': 0, 'fx.leakAngle': 0, 'fx.leakHue': 20,
    // A focus of -1 follows the nearest thing by the middle.
    'fx.focusBlur': 0, 'fx.focus': -1, 'fx.focusRange': 25, 'fx.mist': 0, 'fx.mistLow': 35, 'fx.mistVary': 25, 'fx.clouds': [], 'fx.mistFrom': 30, 'fx.mistWarm': 0,
    'retro.frame': 'none', 'frame.size': 100, 'frame.color': '', 'retro.dust': 0, 'retro.shift': 0, 'retro.lines': 0,
    'geometry.crop': [0, 0, 1, 1], 'geometry.angle': 0, 'geometry.turns': 0, 'geometry.flipX': false, 'geometry.flipY': false,
    'geometry.vertical': 0, 'geometry.horizontal': 0,
    'heal.spots': [],
});

/** The checkboxes of "Copy edits". Crop and healing belong to one picture, so they start unticked. */
export const GROUPS = [
    { id: 'profile', prefixes: ['profile'], on: true },
    { id: 'whiteBalance', prefixes: ['wb.'], on: true },
    { id: 'light', prefixes: ['light.'], on: true },
    { id: 'presence', prefixes: ['presence.'], on: true },
    { id: 'curve', prefixes: ['curve.'], on: true },
    { id: 'mixer', prefixes: ['mixer.'], on: true },
    { id: 'grading', prefixes: ['grade.'], on: true },
    { id: 'noise', prefixes: ['detail.noise', 'detail.colorNoise', 'detail.ai'], on: true },
    { id: 'detail', prefixes: ['detail.'], on: true },
    { id: 'lens', prefixes: ['lens.'], on: true },
    { id: 'effects', prefixes: ['effects.', 'blur.'], on: true },
    { id: 'frame', prefixes: ['frame.', 'retro.frame'], on: true },
    { id: 'fx', prefixes: ['fx.', 'retro.'], on: true },
    { id: 'geometry', prefixes: ['geometry.'], on: false },
    { id: 'healing', prefixes: ['heal.'], on: false },
    { id: 'aiMasks', prefixes: [], on: true },
    { id: 'manualMasks', prefixes: [], on: false },
] as const;
export type GroupId = (typeof GROUPS)[number]['id'];

export const empty = (): Recipe => ({ version: VERSION, settings: {}, masks: {} });

/** Equal whatever order the keys were written in: servers may reorder JSON. */
export function same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
    const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
    const keys = Object.keys(x).filter((k) => x[k] !== undefined);
    return keys.length === Object.keys(y).filter((k) => y[k] !== undefined).length && keys.every((k) => Object.hasOwn(y, k) && same(x[k], y[k]));
}

export const get = (recipe: Recipe, key: string): Json => (Object.hasOwn(recipe.settings, key) ? recipe.settings[key] : DEFAULTS[key]);

export function set(recipe: Recipe, changes: Settings): Recipe {
    const settings = { ...recipe.settings };
    for (const [key, value] of Object.entries(changes)) {
        if (!Object.hasOwn(DEFAULTS, key)) throw new Error(`Unknown setting: ${key}`);
        if (same(value, DEFAULTS[key])) delete settings[key]; else settings[key] = value;
    }
    return { ...recipe, settings };
}

export const isEdited = (recipe: Recipe) => Object.keys(recipe.settings).length > 0 || Object.keys(recipe.masks).length > 0;

/** What the models made for one photo: never part of a look, and the same whatever the photo looks like. */
export const BOUND: ReadonlySet<string> = new Set(['fx.depth', 'fx.surface', 'detail.aiFor']);
/** This edit with what was already made for the photo, taken from another edit of it. */
export function rebind(recipe: Recipe, from: Recipe): Recipe {
    const settings = Object.fromEntries(Object.entries(recipe.settings).filter(([key]) => !BOUND.has(key)));
    for (const { key, uses } of MADE) if (uses(recipe) && from.settings[key]) settings[key] = from.settings[key];
    return { ...recipe, settings };
}

export type Clip = { groups: GroupId[]; settings: Settings; masks: Mask[] };
const groupOf = (key: string): GroupId | undefined => GROUPS.find((g) => g.prefixes.some((p) => key.startsWith(p)))?.id;
const maskGroup = (mask: Mask): GroupId => (mask.parts.some((p) => isAi(p.kind)) ? 'aiMasks' : 'manualMasks');

export function copy(recipe: Recipe, groups: GroupId[]): Clip {
    return structuredClone({
        groups,
        settings: Object.fromEntries(Object.entries(recipe.settings).filter(([key]) => { const g = groupOf(key); return !BOUND.has(key) && g !== undefined && groups.includes(g); })),
        masks: Object.values(recipe.masks).filter((mask) => groups.includes(maskGroup(mask))),
    });
}

/**
 * Paste onto another photo. A copied group replaces that whole group, so its
 * unset values go back to default. AI parts lose `computedFor`, which is what
 * queues them to be found again in the new picture.
 */
export function paste(target: Recipe, clip: Clip, newId: () => string = () => crypto.randomUUID()): Recipe {
    const settings = Object.fromEntries(Object.entries(target.settings).filter(([key]) => { const g = groupOf(key); return g === undefined || !clip.groups.includes(g); }));
    const masks = Object.fromEntries(Object.entries(target.masks).filter(([, mask]) => !clip.groups.includes(maskGroup(mask))));
    let order = Math.max(-1, ...Object.values(masks).map((m) => m.order));
    for (const source of [...clip.masks].sort((a, b) => a.order - b.order)) {
        const mask = structuredClone(source);
        mask.id = newId();
        mask.order = ++order;
        mask.parts = mask.parts.map((part) => { const next = { ...part, id: newId() }; if (isAi(part.kind)) delete next.computedFor; return next; });
        masks[mask.id] = mask;
    }
    return { version: VERSION, settings: { ...settings, ...structuredClone(clip.settings) }, masks };
}

/** What belongs to the photo and not to a look: a preset never touches it. */
const OWN = ['geometry.', 'heal.', 'lens.'];
/** What a preset asks to have worked out for each photo. */
export type Fitted = { light?: Settings; effects?: Settings };

/**
 * Use a preset. It replaces the edits instead of piling up on them; with `keep`, settings and
 * masks it says nothing about stay. Light and white balance fitted to the photo are the ground its own
 * add to; for the rest its own word counts.
 */
export function look(target: Recipe, clip: Clip, fitted: Fitted = {}, keep = false, newId: () => string = () => crypto.randomUUID()): Recipe {
    const kept = Object.fromEntries(Object.entries(target.settings).filter(([key]) => (keep && !BOUND.has(key)) || OWN.some((p) => key.startsWith(p)))), mine = Object.fromEntries(Object.entries(clip.settings).filter(([key]) => !BOUND.has(key)));
    const ground = Object.fromEntries(Object.entries(fitted.light ?? {}).filter(([key]) => /^(light|wb)\./.test(key) || mine[key] === undefined).map(([key, value]) => { const most = key === 'light.exposure' ? 5 : 100; return [key, Math.min(most, Math.max(-most, (value as number) + ((mine[key] as number | undefined) ?? 0)))]; }));
    const next = set({ ...target, settings: kept }, structuredClone({ ...fitted.effects, ...mine, ...ground })), kinds = (mask: Mask) => mask.parts.map((p) => p.kind + p.mode + !!p.invert).join();
    // Using the same preset twice must not leave its masks twice.
    const old = keep ? Object.values(target.masks).filter((m) => !clip.masks.some((c) => c.name === m.name && kinds(c) === kinds(m))) : [];
    const done = paste({ ...next, masks: Object.fromEntries(old.map((m) => [m.id, m])) }, { groups: [], settings: {}, masks: clip.masks }, newId);
    return rebind(done, target);
}

/** Settings that say how something looks, not how much of it there is. */
const HOW = /^(profile|grade\..*\.hue|grade\.(blending|balance)|detail\.(radius|masking|aiFor)|effects\.(midpoint|feather|shape|center|grainSize)|blur\.(?!amount)|fx\.(depth|surface|amount|focus|\w+(Size|Warm|Points?|Angle|Hue|From|Length|Range))$|retro\.frame)/;
/** The way from one edit to another: 0 is `from`, 1 is `to`, and a bit more than 1 goes further the same way. */
export function blend(from: Recipe, to: Recipe, k: number): Recipe {
    if (k <= 0) return from; const settings: Settings = {}, line = (points: number[][], x: number) => { const i = Math.max(1, points.findIndex((p) => p[0] >= x)), [a, b] = [points[i - 1], points[i]]; return a[1] + (b[1] - a[1]) * (b[0] > a[0] ? Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))) : 0); };
    for (const key of new Set([...Object.keys(from.settings), ...Object.keys(to.settings)])) {
        const a = get(from, key), b = get(to, key);
        if (HOW.test(key) || same(a, b)) settings[key] = b;
        else if (typeof a === 'number' && typeof b === 'number') { const most = key === 'light.exposure' ? 5 : 100, v = Math.min(most, Math.max(a >= 0 && b >= 0 ? 0 : -most, a + (b - a) * k)); settings[key] = Math.round(v * (most === 5 ? 100 : 1)) / (most === 5 ? 100 : 1); }
        else if (key.startsWith('curve.')) settings[key] = (b as number[][]).map(([x, y]) => { const was = line(a as number[][], x); return [x, Math.min(1, Math.max(0, was + (y - was) * k))]; });
        else if (key === 'fx.clouds') settings[key] = (b as unknown as Cloud[]).map((c) => ({ ...c, amount: Math.min(100, c.amount * k) })) as unknown as Json;
        else if (key === 'fx.lights') settings[key] = (b as unknown as Lamp[]).map((l) => ({ ...l, glow: Math.min(100, l.glow * k), rays: Math.min(100, l.rays * k), scene: Math.min(100, l.scene * k), ...(l.reflect ? { reflect: Math.min(100, l.reflect * k) } : {}) })) as unknown as Json;
        else settings[key] = b;
    }
    return { ...set({ ...to, settings: {} }, settings), masks: Object.fromEntries(Object.entries(to.masks).map(([id, m]) => [id, from.masks[id] ? m : { ...m, amount: Math.min(100, m.amount * k) }])) };
}

/** A light source in the picture. Strengths and size go from 0 to 100, hue is in degrees, and `sat` is how colored it is. */
export type Lamp = { x: number; y: number; glow: number; size: number; hue: number; sat: number; rays: number; length: number; /** Light it throws on the scene; needs the depth. */ scene: number; /** How close it is, 0 (far away) to 100 (in front): what is closer covers it. AUTO finds its place in the depth map; without this it is in front of everything, as before lights had a depth. */ deep?: number; /** How much of it the surfaces throw back, and how wet the ground is: 50 is as the photo shows it. */ reflect?: number; wet?: number; /** What it points at, as x, y and how close, when it shines one way only, and how wide it opens. */ aim?: [number, number, number]; beam?: number; off?: boolean };
export const MAX_LAMPS = 6, AUTO = -1;
/** Whether something in the photo can cover the light. */
export const covered = (l: Lamp) => l.deep !== undefined && l.deep < 100;
/** Strength as it is drawn: a slider's first steps are barely visible, also at night. `finer` is the way back. */
export const strength = (v: number) => (v / 100) ** 2.2, finer = (v: number) => Math.round(Math.max(0, v) ** (1 / 2.2) * 100);
export const lampSize = (v: number) => .006 + .394 * (v / 100) ** 2;
/** Half the angle a beam opens to, in radians. */
export const opens = (l: Lamp) => .05 + 1.2 * ((l.beam ?? 35) / 100) ** 1.3;
/** The lights of an edit. One made before there could be several looks as it did. */
/** A cloud in the scene: its middle, how close it is (0 to 100), how large on the photo, how dense, how wide, and which shape it has. */
export type Cloud = { x: number; y: number; deep: number; size: number; amount: number; wide: number; seed: number; off?: boolean };
export const MAX_CLOUDS = 6;
export const clouds = (recipe: Recipe) => get(recipe, 'fx.clouds') as unknown as Cloud[];
export function lamps(recipe: Recipe): Lamp[] {
    const all = recipe.settings['fx.lights'], n = (key: string) => get(recipe, 'fx.' + key) as number; if (Array.isArray(all) && all.length) return all as unknown as Lamp[];
    if (!(n('sun') > 0 || n('rays') > 0 || n('relight') > 0)) return []; const [x, y] = get(recipe, 'fx.sunPoint') as number[], warm = n('sunWarm') / 100;
    return [{ x, y, glow: finer(n('sun') / 100), size: Math.round(Math.sqrt((.014 + .28 * n('sunSize') / 100) / .394) * 100), hue: warm < 0 ? 215 : 33, sat: Math.round(warm < 0 ? -warm * 35 : warm * 58), rays: finer(n('rays') / 100), length: n('raysLength'), scene: finer(n('relight') / 100) }];
}
/** Settings that hold these lights, and nothing of the old kind. */
export const withLamps = (all: Lamp[]): Settings => ({ 'fx.lights': all as unknown as Json, ...Object.fromEntries(['sun', 'sunSize', 'sunWarm', 'sunPoint', 'rays', 'raysLength', 'relight'].map((k) => ['fx.' + k, DEFAULTS['fx.' + k]])) });

/** Effects that look at how far away things are. Without a depth map they show nothing. */
export const usesDepth = (recipe: Recipe) => ['fx.focusBlur', 'fx.mist'].some((key) => (get(recipe, key) as number) > 0) || clouds(recipe).some((c) => !c.off && c.amount > 0) || lamps(recipe).some((l) => !l.off && (l.scene > 0 || (l.reflect ?? 0) > 0 || ((covered(l) || l.aim) && (l.glow > 0 || l.rays > 0))));
/** The depth map is kept beside the masks under this name. */
export const DEPTH_MAP = 'depth';
/** The photo without its noise, as the denoising model made it. Kept there too. */
export const CLEAN = 'clean';
export const usesClean = (recipe: Recipe) => (get(recipe, 'detail.ai') as number) > 0;
/** How much each surface reflects, and in the upper half of the values, that it lies flat. */
export const SURFACE = 'surface';
export const usesSurface = (recipe: Recipe) => (get(recipe, 'fx.mist') as number) > 0 || clouds(recipe).some((c) => !c.off && c.amount > 0) || lamps(recipe).some((l) => !l.off && (l.reflect ?? 0) > 0);
/** What is made once for a photo and shared by all that uses it. `key` holds the version it was made for. */
export const MADE = [{ id: DEPTH_MAP, kind: 'depth', key: 'fx.depth', uses: usesDepth }, { id: SURFACE, kind: 'surface', key: 'fx.surface', uses: usesSurface }, { id: CLEAN, kind: 'clean', key: 'detail.aiFor', uses: usesClean }] as const;

/** Every picture the edit needs from an AI model, and the photo version it was made for. */
export const aiParts = (recipe: Recipe): { mask: string; part: string; kind: AiKind; computedFor?: string }[] => [
    ...Object.values(recipe.masks).flatMap((mask) => mask.parts.filter((part) => isAi(part.kind)).map((part) => ({ mask: mask.id, part: part.id, kind: part.kind, computedFor: part.computedFor }))),
    ...MADE.filter((m) => m.uses(recipe)).map(({ id, kind, key }) => ({ mask: '', part: id, kind, computedFor: get(recipe, key) as string })),
];
/** Those that still have to be computed for this version of the photo. */
export const pendingAi = (recipe: Recipe, photoVersion: string) => aiParts(recipe).filter((part) => part.computedFor !== photoVersion).map(({ mask, part, kind }) => ({ mask, part, kind }));
/** The edit without what the models found, so that they look again. New names, because devices keep masks under theirs. */
export const forget = (recipe: Recipe, newId: () => string): Recipe => {
    const { ['fx.depth']: _, ['fx.surface']: __, ...settings } = recipe.settings;
    return { ...recipe, settings, masks: Object.fromEntries(Object.entries(recipe.masks).map(([id, m]) => [id, { ...m, parts: m.parts.map(({ computedFor, ...p }) => (isAi(p.kind) ? { ...p, id: newId() } : p)) }])) };
};
/** The edit once these parts are there. */
export const withAi = (recipe: Recipe, parts: ReadonlySet<string>, version: string): Recipe => ({
    ...recipe, settings: { ...recipe.settings, ...Object.fromEntries(MADE.filter((m) => parts.has(m.id)).map((m) => [m.key, version])) },
    masks: Object.fromEntries(Object.entries(recipe.masks).map(([id, m]) => [id, { ...m, parts: m.parts.map((p) => (parts.has(p.id) ? { ...p, computedFor: version } : p)) }])),
});

/**
 * Three-way merge of edits made on two devices since `base`. Different
 * settings both survive; when both changed the same one, `mine` wins. A mask
 * edited on one device outlives its deletion on the other: work is never lost.
 */
export function merge(base: Recipe, mine: Recipe, theirs: Recipe): Recipe {
    const pick = <T>(b: Record<string, T>, m: Record<string, T>, t: Record<string, T>, keepEdited: boolean) => {
        const out: Record<string, T> = {};
        for (const key of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(t)])) {
            let value = same(m[key], b[key]) ? t[key] : m[key];
            if (keepEdited && value === undefined && !same(t[key], b[key])) value = t[key];
            if (value !== undefined) out[key] = value;
        }
        return out;
    };
    const masks = pick(base.masks, mine.masks, theirs.masks, true);
    for (const id of Object.keys(masks)) {
        const b = base.masks[id], m = mine.masks[id], t = theirs.masks[id];
        if (b && m && t) masks[id] = { ...(pick(b as never, m as never, t as never, false) as unknown as Mask), settings: pick(b.settings, m.settings, t.settings, false) };
    }
    return { version: Math.max(mine.version, theirs.version), settings: pick(base.settings, mine.settings, theirs.settings, false), masks };
}
