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
    'lens.distortion': 0, 'lens.vignette': 0, 'lens.defringe': 0,
    'effects.vignette': 0, 'effects.midpoint': 50, 'effects.feather': 50, 'effects.grain': 0, 'effects.grainSize': 25,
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
    { id: 'detail', prefixes: ['detail.'], on: true },
    { id: 'lens', prefixes: ['lens.'], on: true },
    { id: 'effects', prefixes: ['effects.'], on: true },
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

export type Clip = { groups: GroupId[]; settings: Settings; masks: Mask[] };
const groupOf = (key: string): GroupId | undefined => GROUPS.find((g) => g.prefixes.some((p) => key.startsWith(p)))?.id;
const maskGroup = (mask: Mask): GroupId => (mask.parts.some((p) => isAi(p.kind)) ? 'aiMasks' : 'manualMasks');

export function copy(recipe: Recipe, groups: GroupId[]): Clip {
    return structuredClone({
        groups,
        settings: Object.fromEntries(Object.entries(recipe.settings).filter(([key]) => { const g = groupOf(key); return g !== undefined && groups.includes(g); })),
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

/** AI parts that still have to be computed for this version of the photo. */
export const pendingAi = (recipe: Recipe, photoVersion: string) => Object.values(recipe.masks)
    .flatMap((mask) => mask.parts.filter((part) => isAi(part.kind) && part.computedFor !== photoVersion).map((part) => ({ mask: mask.id, part: part.id, kind: part.kind })));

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
