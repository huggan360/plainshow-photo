import assert from 'node:assert/strict';
import test from 'node:test';
import { empty, get, set } from '../src/core/recipe.ts';
import type { Recipe } from '../src/core/recipe.ts';
import { Offline, Sync } from '../src/core/sync.ts';
import type { Entry, Remote, Stored } from '../src/core/sync.ts';

const cloud = () => { const all = new Map<string, Stored>(); return {
    all, online: true,
    remote(): Remote { const up = async () => { await new Promise((r) => setTimeout(r, 1)); if (!this.online) throw new Offline(); }; return {
        get: async (id) => { await up(); return structuredClone(all.get(id) ?? { revision: 0, recipe: null }); },
        put: async (id, base, recipe) => { await up(); const now = all.get(id) ?? { revision: 0, recipe: null }; if (now.revision !== base) return { conflict: structuredClone(now) }; all.set(id, { revision: base + 1, recipe: structuredClone(recipe) }); return { revision: base + 1 }; },
        revisions: async (ids) => { await up(); return Object.fromEntries(ids.filter((i) => all.has(i)).map((i) => [i, all.get(i)!.revision])); },
    }; } }; };
const device = (c: ReturnType<typeof cloud>, disk = new Map<string, Entry>()) => { const seen: [string, Recipe, Recipe][] = []; return { disk, seen, sync: new Sync(c.remote(), { get: async (i) => structuredClone(disk.get(i)), set: async (i, e) => { disk.set(i, structuredClone(e)); }, waiting: async () => [...disk].filter(([, e]) => e.local).map(([i]) => i) }, (...a) => seen.push(a)) }; };
const E = 'light.exposure', C = 'light.contrast';

test('an edit on the computer shows up on the phone', async () => {
    const c = cloud(), pc = device(c), phone = device(c); await phone.sync.load('1');
    assert.equal(await pc.sync.save('1', set(empty(), { [E]: 1 })), 'saved'); await phone.sync.poll(['1']);
    assert.equal(get(phone.seen[0][2], E), 1); assert.deepEqual(phone.seen[0][1], empty()); await phone.sync.poll(['1']); assert.equal(phone.seen.length, 1);
});
test('an edit found while the filmstrip loads reaches the open photo', async () => {
    const c = cloud(), pc = device(c), phone = device(c); await phone.sync.load('1');
    await pc.sync.save('1', set(empty(), { [E]: 1 })); await phone.sync.load('1');
    assert.equal(phone.seen.length, 1); assert.equal(get(phone.seen[0][2], E), 1);
});
test('edits without a connection survive a restart and are sent later', async () => {
    const c = cloud(), a = device(c); await a.sync.load('1'); c.online = false;
    assert.equal(await a.sync.save('1', set(empty(), { [E]: 1 })), 'queued'); assert.equal(await a.sync.save('1', set(empty(), { [E]: 2 })), 'queued');
    const again = device(c, a.disk); assert.equal(get(await again.sync.load('1'), E), 2); assert.equal(await again.sync.flush(), 1);
    c.online = true; assert.equal(await again.sync.flush(), 0); assert.equal(get(c.all.get('1')!.recipe!, E), 2); assert.equal(c.all.get('1')!.revision, 1);
});
test('both devices edited while one was offline: both edits stay', async () => {
    const c = cloud(), a = device(c), b = device(c); await a.sync.load('1'); await b.sync.load('1');
    c.online = false; await a.sync.save('1', set(empty(), { [E]: 1 })); c.online = true; await b.sync.save('1', set(empty(), { [C]: 20 }));
    await a.sync.flush(); const r = c.all.get('1')!.recipe!; assert.equal(get(r, E), 1); assert.equal(get(r, C), 20); assert.equal(get(a.seen[0][2], C), 20);
    await b.sync.poll(['1']); assert.equal(get(b.seen[0][2], E), 1);
});
test('many quick saves from two devices end up the same everywhere', async () => {
    const c = cloud(), a = device(c), b = device(c);
    await Promise.all(Array.from({ length: 20 }, (_, i) => [a.sync.save('1', set(empty(), { [E]: i / 10 })), b.sync.save('1', set(empty(), { [C]: i }))]).flat());
    await a.sync.poll(['1']); await b.sync.poll(['1']); assert.deepEqual(await a.sync.load('1'), await b.sync.load('1')); assert.equal(a.disk.get('1')!.local, null);
});
test('removing all edits reaches the other device', async () => {
    const c = cloud(), a = device(c), b = device(c); await a.sync.save('1', set(empty(), { [E]: 1 })); await b.sync.load('1'); await a.sync.save('1', empty()); await b.sync.poll(['1']); assert.deepEqual(b.seen[0][2], empty());
});
test('a refused save is an error, not a silent queue', async () => {
    const c = cloud(), r = c.remote(), s = new Sync({ ...r, put: async () => { throw new Error('You can view this photo, but not edit it.'); } }, device(c).sync['store'], () => {}); await assert.rejects(s.save('1', set(empty(), { [E]: 1 })), /not edit/);
});
