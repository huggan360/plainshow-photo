import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoFocus, autoLight, brightest, joinPresets, levels, mood } from '../src/core/auto.ts';
import { fromSource, toSource } from '../src/core/render.ts';
import { copy, empty, get, isEdited, merge, paste, pendingAi, same, set, withAi } from '../src/core/recipe.ts';
import type { Mask, Recipe } from '../src/core/recipe.ts';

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
test('automatic light brightens the dark, calms the bright and keeps night', () => {
    const e = (base: (x: number) => number) => autoLight(shot(base))['light.exposure'] as number;
    assert.ok(e((x) => 30 + x * .9) > .3); assert.ok(e((x) => 150 + x) < -.2);
    const night = e((x) => (x > 92 ? 250 : 12)); assert.ok(night >= 0 && night <= 1, String(night));
    assert.ok(Math.abs(e((x) => 60 + x * 1.2)) < .3);
    assert.ok(levels(picture((x) => x))(.5) > .15);
});
test('the light is found where it is, and moods aim at it', () => {
    const sun = picture((x, y) => (Math.hypot(x - 72, y - 12) < 7 ? 255 : 60)), at = brightest(sun);
    assert.ok(Math.abs(at[0] - .75) < .06 && Math.abs(at[1] - .19) < .08, at.join());
    assert.deepEqual(mood('golden', sun, false)['fx.sunPoint'], at);
    assert.equal(mood('golden', sun, false)['fx.relight'], undefined);
    for (const kind of ['golden', 'dream', 'night', 'film', 'mist', 'depth'] as const) set(empty(), mood(kind, sun, true)); // only settings that exist
});
test('a photo that is bright all over gets much less light added', () => {
    const lit = (v: number) => mood('golden', picture((x, y) => (Math.hypot(x - 72, y - 12) < 7 ? 255 : v)), true)['fx.sun'] as number;
    assert.ok(lit(215) < lit(90) * .5, [lit(215), lit(90)].join());
});
test('automatic focus takes what is near the middle, not the ground', () => {
    const w = 100, h = 100, data = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = y > 80 ? 250 : Math.abs(x - 50) < 8 && y > 20 ? 180 : 20;
    assert.ok(Math.abs(autoFocus({ data, width: w, height: h }) - 180 / 255) < .01);
});
test('a place in the original is found again after crop, turn and tilt', () => {
    const r = set(empty(), { 'geometry.crop': [.1, .2, .6, .5], 'geometry.angle': 7, 'geometry.turns': 1, 'geometry.flipX': true, 'geometry.vertical': 20, 'lens.distortion': 15 });
    for (const [u, v] of [[.3, .6], [.9, .1]]) { const back = fromSource(r, 300, 200, ...toSource(r, 300, 200, u, v)); assert.ok(Math.hypot(back[0] - u, back[1] - v) < 1e-4, back.join()); }
});
test('presets from two devices are joined, and deleted ones stay deleted', () => {
    const p = (...ids: string[]) => ids.map((id) => ({ id })), ids = (l: { id: string }[]) => l.map((x) => x.id).sort().join();
    assert.equal(ids(joinPresets(p(), p('a'), p('b'))), 'a,b');
    assert.equal(ids(joinPresets(p('a', 'b'), p('a'), p('a', 'b', 'c'))), 'a,c');
    assert.equal(ids(joinPresets(p('a', 'b'), p('a', 'b', 'd'), p('b'))), 'b,d');
});
