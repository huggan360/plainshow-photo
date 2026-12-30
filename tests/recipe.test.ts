import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guess, mostly, recognise, taste } from '../src/core/scene.ts';
import type { Kinds, Scene } from '../src/core/scene.ts';
import { DESCRIBED, SCENES } from '../src/core/scenes.data.ts';
import { autoFocus, behind, autoLight, brightest, joinPresets, levels, mood } from '../src/core/auto.ts';
import { fromSource, LOCAL, toSource } from '../src/core/render.ts';
import { CATEGORIES, LOOKS } from '../src/ui/presets.ts';
import { blend, copy, empty, forget, get, isEdited, lamps, look, merge, paste, pendingAi, same, set, strength, usesDepth, withAi, withLamps } from '../src/core/recipe.ts';
import type { Lamp, Mask, Recipe } from '../src/core/recipe.ts';

const mask = (id: string, kind: 'sky' | 'brush', settings = {}): Mask => ({ id, name: id, visible: true, amount: 100, order: 0, settings, parts: [{ id: id + 'p', kind, mode: 'add', shape: {}, ...(kind === 'sky' ? { computedFor: 'old' } : {}) }] });
const withMasks = (...list: Mask[]): Recipe => ({ ...empty(), masks: Object.fromEntries(list.map((m) => [m.id, m])) });

test('defaults are never stored', () => {
    const edited = set(empty(), { 'light.exposure': 1.5 });
    assert.equal(get(edited, 'light.exposure'), 1.5);
    assert.equal(isEdited(set(edited, { 'light.exposure': 0 })), false);
    assert.throws(() => set(empty(), { 'light.nope': 1 }));
});
test('a copied group replaces the group and leaves others alone', () => {
    const clip = copy(set(empty(), { 'light.exposure': 1, 'geometry.angle': 4 }), ['light']);
    const out = paste(set(empty(), { 'light.contrast': 20, 'wb.temp': 9, 'geometry.angle': 2 }), clip);
    assert.deepEqual(out.settings, { 'light.exposure': 1, 'wb.temp': 9, 'geometry.angle': 2 });
});
test('pasted AI masks are queued again, manual ones only when asked', () => {
    const source = withMasks(mask('sky', 'sky'), mask('brush', 'brush'));
    assert.equal(pendingAi(source, 'old').length, 0);
    const out = paste(empty(), copy(source, ['aiMasks']));
    assert.equal(Object.keys(out.masks).length, 1);
    assert.equal(out.masks.sky, undefined);
    assert.equal(pendingAi(out, 'new').length, 1);
    assert.equal(source.masks.sky.parts[0].computedFor, 'old');
});
test('offline edits to different settings both survive', () => {
    const base = set(empty(), { 'light.exposure': 1 });
    const out = merge(base, set(base, { 'light.contrast': 10 }), set(base, { 'light.exposure': 0, 'geometry.angle': 3 }));
    assert.deepEqual(out.settings, { 'light.contrast': 10, 'geometry.angle': 3 });
});
test('masks merge by setting and an edited mask outlives a delete', () => {
    const base = withMasks(mask('a', 'sky', { exposure: 1 }));
    const mine = withMasks(mask('a', 'sky', { exposure: 2 })), theirs = withMasks(mask('a', 'sky', { exposure: 1, contrast: 5 }));
    assert.deepEqual(merge(base, mine, theirs).masks.a.settings, { exposure: 2, contrast: 5 });
    assert.ok(merge(base, empty(), theirs).masks.a);
    assert.ok(merge(base, mine, empty()).masks.a);
    assert.equal(merge(base, empty(), base).masks.a, undefined);
});
test('key order does not count as a change', () => assert.ok(same({ a: 1, b: [2] }, { b: [2], a: 1 })));

test('depth effects ask for a depth map, again after pasting', () => {
    const misty = set(empty(), { 'fx.mist': 40 });
    assert.deepEqual(pendingAi(misty, 'v1').map((x) => x.kind), ['depth']);
    const done = withAi(misty, new Set(['depth']), 'v1');
    assert.equal(pendingAi(done, 'v1').length, 0);
    const pasted = paste(empty(), copy(done, ['fx']));
    assert.equal(get(pasted, 'fx.mist'), 40); assert.equal(pendingAi(pasted, 'v2').length, 1);
    assert.equal(pendingAi(set(empty(), { 'fx.bloom': 40 }), 'v1').length, 0);
});
test('a preset from before the Effects tab leaves those effects alone', () => {
    const out = paste(set(empty(), { 'fx.bloom': 30 }), { groups: ['effects'], settings: { 'effects.vignette': -20 }, masks: [] });
    assert.deepEqual(out.settings, { 'fx.bloom': 30, 'effects.vignette': -20 });
});
const picture = (at: (x: number, y: number) => number, w = 96, h = 64) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([at(x, y), at(x, y), at(x, y), 255], (y * w + x) * 4); return { data, width: w, height: h }; };
/** Exposure the way the editor does it, enough to follow the steps. */
const shot = (base: (x: number) => number) => (s: Record<string, unknown>) => picture((x) => { const v = (base(x) / 255) ** 2.2 * 2 ** (s['light.exposure'] as number); return Math.min(1, v) ** (1 / 2.2) * 255; });
test('what the photo is of decides its light', () => {
    // A row of the table itself is that scene, whatever its size.
    const all = Uint8Array.from(atob(DESCRIBED), (c) => c.charCodeAt(0)), row = (name: Scene) => Uint8Array.from(new Int8Array(all.buffer, SCENES.indexOf(name) * 512, 512), (v) => v + 127.5);
    for (const name of SCENES) assert.equal(mostly(recognise(row(name))), name);
    const sum = Object.values(recognise(row('fog'))).reduce((a, b) => a + b, 0); assert.ok(Math.abs(sum - 1) < 1e-6);
    // The same grey picture: snow belongs near white, a silhouette stays dark, fog keeps its veil.
    const grey = shot((x) => 70 + x * .8), e = (kinds: Kinds) => autoLight(grey, kinds)['light.exposure'] as number;
    assert.ok(e({ snow: 1 }) > e({ portrait: 1 }) && e({ portrait: 1 }) > e({ sunset: 1 }) && e({ sunset: 1 }) >= e({ silhouette: 1 }));
    assert.ok((autoLight(grey, { landscape: 1 })['light.contrast'] as number) > (autoLight(grey, { fog: 1 })['light.contrast'] as number));
    // Half of each lands between, and what somebody has set stays theirs.
    const half = taste({ snow: .5, night: .5 }).middle; assert.ok(half > taste({ night: 1 }).middle && half < taste({ snow: 1 }).middle);
    assert.equal(autoLight(grey, { landscape: 1 }, (key) => key === 'presence.clarity')['presence.clarity'], undefined);
    assert.equal(mostly(guess(picture((x) => (x > 92 ? 250 : 12)))), 'night');
});
test('automatic light brightens the dark, calms the bright and keeps night', () => {
    const e = (base: (x: number) => number) => autoLight(shot(base))['light.exposure'] as number;
    assert.ok(e((x) => 30 + x * .9) > .3); assert.ok(e((x) => 150 + x) < -.2);
    const dark = shot((x) => (x > 92 ? 250 : 12)), lit = levels(dark(autoLight(dark)))(.5); assert.ok(lit > .05 && lit < .3, String(lit)); // lifted, and still night
    assert.ok(Math.abs(e((x) => 60 + x * 1.2)) < .3);
    assert.ok(levels(picture((x) => x))(.5) > .15);
});
const lights = (...of: Parameters<typeof mood>) => { const [l] = mood(...of)['fx.lights'] as unknown as Lamp[]; return [l.x, l.y, l.scene]; };
test('the light is found where it is, and moods aim at it', () => {
    const sun = picture((x, y) => (Math.hypot(x - 72, y - 12) < 7 ? 255 : 60)), at = brightest(sun);
    assert.ok(Math.abs(at[0] - .75) < .06 && Math.abs(at[1] - .19) < .08, at.join());
    assert.deepEqual(lights('golden', sun, false).slice(0, 2), at);
    assert.equal(lights('golden', sun, false)[2], 0);
    for (const kind of ['golden', 'dream', 'night', 'film', 'mist', 'depth'] as const) set(empty(), mood(kind, sun, true)); // only settings that exist
});
test('a photo that is bright all over gets much less light added', () => {
    const lit = (v: number) => mood('golden', picture((x, y) => (Math.hypot(x - 72, y - 12) < 7 ? 255 : v)), true)['fx.lights'] as unknown as Lamp[];
    const [much, little] = [lit(90)[0].glow, lit(215)[0].glow].map(strength); assert.ok(little < much * .5, [little, much].join());
});
test('automatic focus takes what is near the middle, not the ground', () => {
    const w = 100, h = 100, data = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = y > 80 ? 250 : Math.abs(x - 50) < 8 && y > 20 ? 180 : 20;
    assert.ok(Math.abs(autoFocus({ data, width: w, height: h }) - 180 / 255) < .01);
});
test('a place in the original is found again after crop, turn and tilt', () => {
    const r = set(empty(), { 'geometry.crop': [.1, .2, .6, .5], 'geometry.angle': 7, 'geometry.turns': 1, 'geometry.flipX': true, 'geometry.vertical': 20, 'lens.distortion': 15 });
    for (const [u, v] of [[.3, .6], [.9, .1]]) { const back = fromSource(r, 300, 200, ...toSource(r, 300, 200, u, v)); assert.ok(Math.hypot(back[0] - u, back[1] - v) < 1e-4, back.join()); }
});
test('a place is found again inside a frame, and the frame keeps the whole width', () => {
    for (const frame of ['film', 'instant', 'rounded', 'white']) { const r = set(empty(), { 'retro.frame': frame, 'geometry.crop': [.1, .1, .5, .8] }); for (const [u, v] of [[.3, .6], [.8, .2]]) { const back = fromSource(r, 300, 200, ...toSource(r, 300, 200, u, v)); assert.ok(Math.hypot(back[0] - u, back[1] - v) < 1e-4, frame + back.join()); } }
    const [left] = toSource(set(empty(), { 'retro.frame': 'instant' }), 1500, 1000, .03, .4), [right] = toSource(set(empty(), { 'retro.frame': 'instant' }), 1500, 1000, .97, .4); assert.ok(Math.abs(left) < .001 && Math.abs(right - 1) < .001, [left, right].join());
});
test('a preset can be made weaker and stronger', () => {
    const from = set(empty(), { 'light.exposure': 1, 'presence.clarity': 10 }), to = look(from, { groups: [], settings: { 'presence.clarity': 40, 'light.exposure': 0, 'grade.shadows.hue': 200, 'grade.shadows.sat': 30, 'curve.rgb': [[0, .1], [1, 1]] }, masks: [{ id: 's', name: 's', visible: true, amount: 80, order: 0, settings: { exposure: 1 }, parts: [] }] });
    assert.deepEqual(blend(from, to, 0), from); assert.deepEqual(blend(from, to, 1).settings, to.settings);
    const half = blend(from, to, .5); assert.equal(get(half, 'grade.shadows.hue'), 200); assert.equal(get(half, 'grade.shadows.sat'), 15); assert.ok(Math.abs((get(half, 'curve.rgb') as number[][])[0][1] - .05) < 1e-9); assert.equal(Object.values(half.masks)[0].amount, 40);
    assert.equal(get(blend(from, to, 1.5), 'grade.shadows.sat'), 45); assert.ok((get(blend(from, to, 1.5), 'presence.clarity') as number) <= 100);
});
test('looking again gives AI parts new names and leaves painted ones', () => {
    let n = 0; const part = (id: string, kind: 'subject' | 'brush') => ({ id, kind, mode: 'add' as const, shape: {}, computedFor: 'v1' }), r = { ...set(empty(), { 'fx.depth': 'v1', 'fx.mist': 20 }), masks: { m: { id: 'm', name: 'm', visible: true, amount: 100, order: 0, settings: {}, parts: [part('a', 'subject'), part('b', 'brush')] } } };
    const out = forget(r, () => 'new' + n++); assert.deepEqual(out.masks.m.parts.map((p) => [p.id, p.computedFor]), [['new0', undefined], ['b', undefined]]); assert.deepEqual(out.settings, { 'fx.mist': 20 });
});
test('presets from two devices are joined, and deleted ones stay deleted', () => {
    const p = (...ids: string[]) => ids.map((id) => ({ id })), ids = (l: { id: string }[]) => l.map((x) => x.id).sort().join();
    assert.equal(ids(joinPresets(p(), p('a'), p('b'))), 'a,b');
    assert.equal(ids(joinPresets(p('a', 'b'), p('a'), p('a', 'b', 'c'))), 'a,c');
    assert.equal(ids(joinPresets(p('a', 'b'), p('a', 'b', 'd'), p('b'))), 'b,d');
});

test('a preset replaces the edits, or keeps the rest, and never piles up', () => {
    let n = 0; const id = () => 'n' + n++, mask = (name: string) => ({ id: 'm', name, visible: true, amount: 100, order: 0, parts: [{ id: 'p', kind: 'subject' as const, mode: 'add' as const, shape: {} }], settings: { exposure: 1 } });
    const mine = { ...set(empty(), { 'light.exposure': 1, 'wb.temp': 20, 'geometry.angle': 3, 'fx.bloom': 40 }), masks: { a: { ...mask('Mine'), id: 'a' } } }, clip = { groups: [], settings: { 'wb.temp': -10, 'light.contrast': 5 }, masks: [mask('Subject')] };
    const all = look(mine, clip, {}, false, id); assert.deepEqual(all.settings, { 'wb.temp': -10, 'light.contrast': 5, 'geometry.angle': 3 }); assert.deepEqual(Object.values(all.masks).map((m) => m.name), ['Subject']);
    const rest = look(mine, clip, {}, true, id); assert.equal(rest.settings['light.exposure'], 1); assert.equal(rest.settings['fx.bloom'], 40); assert.equal(Object.keys(rest.masks).length, 2);
    assert.equal(Object.keys(look(rest, clip, {}, true, id).masks).length, 2); assert.deepEqual(look(all, clip, {}, false, id).settings, all.settings);
    assert.equal(look(mine, clip, { light: { 'light.contrast': 8, 'light.exposure': .5 } }, false, id).settings['light.contrast'], 13);
});
test('every preset holds only settings and masks that exist, in a known category', () => {
    assert.equal(new Set(LOOKS.map((p) => p.id)).size, LOOKS.length); assert.equal(new Set(LOOKS.map((p) => p.name)).size, LOOKS.length);
    const local = new Set([...LOCAL.map(([k]) => k as string), 'vibrance', 'hue', 'sharpen', 'noise', 'colorNoise', 'defringe', 'tintHue', 'tintSat']);
    for (const p of LOOKS) { assert.ok(CATEGORIES.includes(p.category!), p.id); set(empty(), p.clip.settings); for (const m of p.clip.masks) for (const k of Object.keys(m.settings)) assert.ok(local.has(k), p.id + ' ' + k); }
});
test('one light from before looks as it did, and the first steps are faint', () => {
    const old = lamps(set(empty(), { 'fx.sun': 50, 'fx.sunPoint': [.2, .3], 'fx.sunWarm': 70 })); assert.equal(old.length, 1); assert.deepEqual([old[0].x, old[0].y], [.2, .3]); assert.ok(Math.abs(strength(old[0].glow) - .5) < .02);
    assert.ok(strength(1) < .0001 && strength(10) < .01 && strength(100) === 1); assert.deepEqual(lamps(empty()), []);
    const now = set(set(empty(), { 'fx.sun': 50 }), withLamps([old[0], { ...old[0], x: .8 }])); assert.equal(lamps(now).length, 2); assert.equal(now.settings['fx.sun'], undefined); assert.equal(usesDepth(set(empty(), withLamps([{ ...old[0], scene: 5 }]))), true);
});
test('a light stands right behind what is pointed at', () => {
    // A person (200) in front of a tree (120) and a sky (20), on ground that comes closer.
    const w = 160, h = 120, map = (f: (x: number, y: number) => number) => ({ data: Uint8Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w))), width: w, height: h });
    const person = (x: number, y: number) => x > 60 && x < 90 && y > 30, tree = (x: number, y: number) => x > 110 && x < 140 && y > 20, depth = map((x, y) => (person(x, y) ? 200 : tree(x, y) ? 120 : 20));
    const at = (d: number) => d / 2.55, one = behind(depth, map((x, y) => (person(x, y) ? 255 : 0)), [.47, .6]), two = behind(depth, null, [.78, .6]);
    assert.ok(one < at(200) && one > at(120), String(one)); // the person covers it, the tree does not
    assert.ok(two < at(120) && two > at(20), String(two));
    assert.equal(Math.abs(behind(depth, null, [.47, .6]) - one) < 3, true); // the depth alone finds the same
    assert.ok(behind(map(() => 90), null, [.5, .5]) < at(90)); // nothing stands out
    const lit = (deep?: number) => usesDepth(set(empty(), withLamps([{ x: .5, y: .5, glow: 40, size: 30, hue: 0, sat: 0, rays: 0, length: 0, scene: 0, deep }]))); assert.deepEqual([lit(), lit(50)], [false, true]);
});
