/**
 * Edits kept in step with Cloud. Every edit is stored on this device first and
 * sent when Cloud can be reached; changes from two devices are merged setting
 * by setting. Used by the web editor and by PlainShow Photo alike.
 */
import { empty, merge, same } from './recipe.ts';
import type { Recipe } from './recipe.ts';

export type Stored = { revision: number; recipe: Recipe | null };
export type Remote = {
    get(id: string): Promise<Stored>;
    /** The new revision, or the newest edits when `base` is no longer it. Throws Offline without a connection. */
    put(id: string, base: number, recipe: Recipe): Promise<{ revision: number } | { conflict: Stored }>;
    revisions(ids: string[]): Promise<Record<string, number>>;
};
/** base is what Cloud had at `revision`; local is what still has to be sent. */
export type Entry = { revision: number; base: Recipe; local: Recipe | null };
export type Store = { get(id: string): Promise<Entry | undefined>; set(id: string, entry: Entry): Promise<void>; waiting(): Promise<string[]> };
export class Offline extends Error {}
/** An edit that arrived from elsewhere: how it was, and how it is now. */
export type Arrived = (id: string, before: Recipe, after: Recipe) => void;

export class Sync {
    private turns = new Map<string, Promise<unknown>>();
    private remote: Remote; private store: Store; private arrived: Arrived;
    constructor(remote: Remote, store: Store, arrived: Arrived) { this.remote = remote; this.store = store; this.arrived = arrived; }

    /** Work on one photo happens in order. */
    private turn<T>(id: string, work: () => Promise<T>): Promise<T> {
        const next = (this.turns.get(id) ?? Promise.resolve()).then(work, work), quiet = next.catch(() => undefined);
        this.turns.set(id, quiet); void quiet.then(() => { if (this.turns.get(id) === quiet) this.turns.delete(id); });
        return next;
    }

    /** The newest edit; the copy on this device when Cloud cannot be reached. */
    load(id: string): Promise<Recipe> {
        return this.turn(id, async () => {
            let entry = await this.store.get(id);
            try {
                if (entry?.local) { await this.send(id, entry); entry = await this.store.get(id); }
                else {
                    const now = await this.remote.get(id), old = entry; entry = { revision: now.revision, base: now.recipe ?? empty(), local: null }; await this.store.set(id, entry);
                    // Whoever loaded this photo earlier, such as the editor before the filmstrip, hears of it too.
                    if (old && !same(old.base, entry.base)) this.arrived(id, old.base, entry.base);
                }
            } catch (error) { if (!(error instanceof Offline) && !entry) throw error; }
            return entry ? entry.local ?? entry.base : empty();
        });
    }

    save(id: string, recipe: Recipe): Promise<'saved' | 'queued'> {
        return this.turn(id, async () => {
            const entry: Entry = { ...(await this.store.get(id) ?? { revision: 0, base: empty() }), local: recipe };
            await this.store.set(id, entry);
            try { await this.send(id, entry); return 'saved'; } catch (error) { if (error instanceof Offline) return 'queued'; throw error; }
        });
    }

    private async send(id: string, entry: Entry) {
        while (entry.local) {
            const mine = entry.local, answer = await this.remote.put(id, entry.revision, mine);
            if ('revision' in answer) entry = { revision: answer.revision, base: mine, local: null };
            else {
                const theirs = answer.conflict.recipe ?? empty(), merged = merge(entry.base, mine, theirs);
                entry = { revision: answer.conflict.revision, base: theirs, local: same(merged, theirs) ? null : merged };
                if (!same(merged, mine)) this.arrived(id, mine, merged);
            }
            await this.store.set(id, entry);
        }
    }

    /** Sends what was edited without a connection. Returns how many still wait. */
    async flush(): Promise<number> {
        let left = 0;
        for (const id of await this.store.waiting()) await this.turn(id, async () => {
            const entry = await this.store.get(id); if (!entry?.local) return;
            try { await this.send(id, entry); } catch { left++; }
        });
        return left;
    }

    /** Fetches what other devices changed in these photos. */
    async poll(ids: string[]) {
        const now = await this.remote.revisions(ids);
        await Promise.all(ids.filter((id) => now[id]).map((id) => this.turn(id, async () => {
            const entry = await this.store.get(id) ?? { revision: 0, base: empty(), local: null };
            if (now[id] <= entry.revision) return;
            if (entry.local) return this.send(id, entry);
            const newest = await this.remote.get(id), after = newest.recipe ?? empty();
            await this.store.set(id, { revision: newest.revision, base: after, local: null });
            if (!same(entry.base, after)) this.arrived(id, entry.base, after);
        })));
    }
}

/** On-device storage: edits, and copies of originals so they open without a connection. */
export async function openStore(name: string) {
    const db = await new Promise<IDBDatabase>((yes, no) => {
        const r = indexedDB.open(name, 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('edits'); r.result.createObjectStore('files'); r.result.createObjectStore('used'); };
        r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error);
    });
    const run = <T>(table: string, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((yes, no) => {
        const tx = db.transaction(table, mode), r = work(tx.objectStore(table));
        tx.oncomplete = () => yes(r.result); tx.onerror = tx.onabort = () => no(tx.error ?? r.error);
    });
    const edits: Store = {
        get: (id) => run<Entry | undefined>('edits', 'readonly', (s) => s.get(id)),
        set: async (id, entry) => { await run('edits', 'readwrite', (s) => s.put(entry, id)); },
        waiting: async () => {
            const [keys, all] = await Promise.all([run('edits', 'readonly', (s) => s.getAllKeys()), run<Entry[]>('edits', 'readonly', (s) => s.getAll())]);
            return keys.filter((_, i) => all[i]?.local).map(String);
        },
    };
    /** Files by key, the ones used longest ago dropped first. */
    const files = (limit: number) => ({
        get: async (key: string) => { const file = await run<Blob | undefined>('files', 'readonly', (s) => s.get(key)); if (file) await run('used', 'readwrite', (s) => s.put({ at: Date.now(), size: file.size }, key)); return file; },
        set: async (key: string, file: Blob) => {
            if (file.size > limit) return;
            const [keys, used] = await Promise.all([run('used', 'readonly', (s) => s.getAllKeys()), run<{ at: number; size: number }[]>('used', 'readonly', (s) => s.getAll())]);
            let total = file.size + used.reduce((n, u) => n + u.size, 0);
            for (const [k, u] of keys.map((k, i) => [String(k), used[i]] as const).sort((a, b) => a[1].at - b[1].at)) {
                if (total <= limit) break;
                total -= u.size; await run('files', 'readwrite', (s) => s.delete(k)); await run('used', 'readwrite', (s) => s.delete(k));
            }
            await run('files', 'readwrite', (s) => s.put(file, key)); await run('used', 'readwrite', (s) => s.put({ at: Date.now(), size: file.size }, key));
        },
    });
    return { edits, files };
}
