import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copy, empty, get, isEdited, merge, paste, pendingAi, same, set } from '../src/core/recipe.ts';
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
