import { empty } from '../core/recipe.ts';
import type { Recipe } from '../core/recipe.ts';
import { Offline, openStore, Sync } from '../core/sync.ts';
import type { Stored } from '../core/sync.ts';
import type { Host, Photo } from './host.ts';
import { t } from './i18n.ts';
import type { Preset } from './presets.ts';

/** A signed-in request to this extension in Cloud, or to Cloud's own app. Path starts with /api/. */
export type Ask = (app: 'photo' | 'cloud', path: string, init?: { method?: string; body?: Blob | string; json?: unknown }) => Promise<Response>;
type Folder = { folders: { id: number; name: string }[]; photos: { id: number; name: string }[] };
export type CloudPhoto = Photo & { writable: boolean };

/** Photos that live in Cloud: the web editor's whole host, and half of PlainShow Photo's. */
export async function cloud(account: string, ask: Ask, album = 0) {
    const store = await openStore('plainshow-photo-' + account), files = store.files(2 * 1024 ** 3), small = store.files(200 * 1024 ** 2);
    const listeners = new Set<Parameters<NonNullable<Host['watch']>>[1]>(), known = new Map<string, number>(), q = album ? `?album=${album}` : '';
    const call = async (path: string, init?: Parameters<Ask>[2], ok: number[] = [], app: 'photo' | 'cloud' = 'photo') => {
        let response: Response;
        try { response = await ask(app, path, init); } catch (error) { if (init?.method === undefined || error instanceof TypeError) throw new Offline(t('Cloud cannot be reached.')); throw error; }
        // Busy, restarting or under maintenance: the same as no connection, try again later.
        if (response.status >= 500 || response.status === 429) throw new Offline(t('Cloud cannot be reached.'));
        if (response.status === 401 || response.status === 412) throw new Offline(t('Sign in to Cloud again to send your edits.'));
        if (!response.ok && !ok.includes(response.status)) throw new Error(t((await response.json().catch(() => null) as { message?: string } | null)?.message ?? 'Cloud could not do that.'));
        return response;
    };
    const sync = new Sync({
        get: async (id) => { const s = await (await call(`/api/edits/${id}${q}`)).json() as Stored; known.set(id, s.revision); return { revision: s.revision, recipe: s.recipe }; },
        put: async (id, base, recipe) => {
            const response = await call('/api/edits/' + id, { method: 'PUT', json: { base, recipe: JSON.stringify(recipe) } }, [409]), body = await response.json() as Stored;
            known.set(id, body.revision); return response.status === 409 ? { conflict: { revision: body.revision, recipe: body.recipe } } : { revision: body.revision };
        },
        revisions: async (ids) => Object.fromEntries(Object.entries(await (await call('/api/states', { method: 'POST', json: { ids: ids.map(Number), album } })).json() as Record<string, { revision: number }>).map(([id, s]) => [id, s.revision])),
    }, store.edits, (id, before, after) => listeners.forEach((f) => f(id, before, after)));

    /** From this device when it is there, so photos open at once and without a connection. */
    const kept = async (shelf: typeof files, key: string, path: string) => {
        const have = await shelf.get(key).catch(() => undefined); if (have) return have;
        const file = await (await call(path)).blob(); await shelf.set(key, file).catch(() => undefined); return file;
    };
    const masks = async () => { for (const [key, file] of waitingMasks) { const [id, part] = key.split('/'); await call(`/api/edits/${id}/masks/${part}`, { method: 'PUT', body: file }); waitingMasks.delete(key); } };
    const waitingMasks = new Map<string, Blob>();
    return {
        photos: async (ids: string[]): Promise<CloudPhoto[]> => {
            const key = 'list:' + album + ':' + ids.join();
            try { const list = await (await call('/api/photos', { method: 'POST', json: { ids: ids.map(Number), album } })).json() as CloudPhoto[]; await small.set(key, new Blob([JSON.stringify(list)])).catch(() => undefined); return list; }
            catch (error) { const old = error instanceof Offline ? await small.get(key).catch(() => undefined) : undefined; if (!old) throw error; return JSON.parse(await old.text()) as CloudPhoto[]; }
        },
        bytes: async (photo: Photo) => new Uint8Array(await (await kept(files, 'photo:' + photo.id + ':' + photo.version, `/api/photos/${photo.id}?v=${photo.version}${album ? '&album=' + album : ''}`)).arrayBuffer()),
        loadEdit: async (photo: Photo): Promise<Recipe> => sync.load(photo.id),
        saveEdit: async (photo: Photo, recipe: Recipe) => { await masks().catch(() => undefined); return sync.save(photo.id, recipe); },
        loadMask: async (photo: Photo, part: string) => { const key = `mask:${photo.id}:${photo.version}:${part}`; try { return await kept(small, key, `/api/edits/${photo.id}/masks/${part}?v=${photo.version}${album ? '&album=' + album : ''}`); } catch { return null; } },
        saveMask: async (photo: Photo, part: string, file: Blob) => { await small.set(`mask:${photo.id}:${photo.version}:${part}`, file); waitingMasks.set(`${photo.id}/${part}`, file); await masks().catch((error) => { if (!(error instanceof Offline)) throw error; }); },
        /** The finished look, so galleries and phones show it without developing anything. */
        savePreview: async (photo: Photo, large: Blob, tiny: Blob) => {
            const revision = known.get(photo.id); if (!revision) return;
            await call(`/api/edits/${photo.id}/preview/${revision}?small=1`, { method: 'PUT', body: tiny }); await call(`/api/edits/${photo.id}/preview/${revision}`, { method: 'PUT', body: large });
        },
        watch: (ids: string[], arrived: (id: string, before: Recipe, after: Recipe) => void, waiting: (n: number, reached: boolean) => void) => {
            listeners.add(arrived); let stopped = false, timer: ReturnType<typeof setTimeout>, busy = false;
            const look = async () => {
                clearTimeout(timer); if (stopped || busy) return; busy = true;
                try { await masks(); const left = await sync.flush(); if (document.visibilityState === 'visible') await sync.poll(ids); waiting(left, left === 0); } catch { waiting((await store.edits.waiting()).length, false); }
                busy = false; if (!stopped) timer = setTimeout(look, document.visibilityState === 'visible' ? 3000 : 30000);
            };
            const now = () => void look(); addEventListener('online', now); document.addEventListener('visibilitychange', now); timer = setTimeout(look, 1500);
            return () => { stopped = true; clearTimeout(timer); listeners.delete(arrived); removeEventListener('online', now); document.removeEventListener('visibilitychange', now); };
        },
        replace: async (photo: Photo, file: Blob) => { await call('/api/photos/' + photo.id, { method: 'PUT', body: file }); await store.edits.set(photo.id, { revision: 0, base: empty(), local: null }); },
        copy: async (photo: Photo, name: string, file: Blob) => { await call(`/api/photos/${photo.id}/copy?name=${encodeURIComponent(name)}`, { method: 'PUT', body: file }); },
        small: (photo: Photo) => kept(small, 'small:' + photo.id + ':' + photo.version, `/api/photos/${photo.id}/small?v=${photo.version}${album ? '&album=' + album : ''}`),
        presets: async (): Promise<Preset[]> => {
            try { const text = await (await call('/api/presets')).text(); await small.set('presets', new Blob([text])).catch(() => undefined); return JSON.parse(text) as Preset[]; }
            catch (error) { const old = error instanceof Offline ? await small.get('presets').catch(() => undefined) : undefined; if (!old) throw error; return JSON.parse(await old.text()) as Preset[]; }
        },
        /** Only from the server itself, never the kept copy: for joining lists. */
        freshPresets: async () => (await (await call('/api/presets')).json()) as Preset[],
        savePresets: async (all: Preset[]) => { await call('/api/presets', { method: 'PUT', json: { presets: JSON.stringify(all) } }); await small.set('presets', new Blob([JSON.stringify(all)])).catch(() => undefined); },
        /** The person's folders, for the file panel. 0 is the top. */
        folder: async (id: number) => { const key = 'folder:' + id; try { const text = await (await call('/api/folders/' + id)).text(); await small.set(key, new Blob([text])).catch(() => undefined); return JSON.parse(text) as Folder; } catch (error) { const old = error instanceof Offline ? await small.get(key).catch(() => undefined) : undefined; if (!old) throw error; return JSON.parse(await old.text()) as Folder; } },
        upload: async (name: string, file: Blob) => { await call('/api/upload?name=' + encodeURIComponent(name), { method: 'PUT', body: file }); },
        states: async (ids: number[]) => (await call('/api/states', { method: 'POST', json: { ids, album } })).json() as Promise<Record<string, { revision: number; preview: number }>>,
        /** Something from Cloud's own app; the last answer when there is no connection. */
        read: async <T,>(path: string): Promise<T> => {
            const key = 'read:' + path;
            try { const text = await (await call(path, undefined, [], 'cloud')).text(); await small.set(key, new Blob([text])).catch(() => undefined); return JSON.parse(text) as T; }
            catch (error) { const old = error instanceof Offline ? await small.get(key).catch(() => undefined) : undefined; if (!old) throw error; return JSON.parse(await old.text()) as T; }
        },
    };
}
export type Cloud = Awaited<ReturnType<typeof cloud>>;

/** The editor's host for these photos in Cloud. `keep` saves a finished picture on this device. */
export const cloudHost = (server: Cloud, ids: string[], keep: (name: string, file: Blob) => Promise<void>, more: Partial<Host> = {}): Host => ({
    title: 'PlainShow Photo', places: ['cloud', 'replace', 'copy'], online: true,
    photos: async () => (await server.photos(ids)).filter((p) => p.writable),
    bytes: server.bytes, loadEdit: server.loadEdit, saveEdit: server.saveEdit, loadMask: server.loadMask, saveMask: server.saveMask, savePreview: server.savePreview, watch: server.watch, small: server.small, presets: server.presets, savePresets: server.savePresets,
    save: (photo, file, as) => (as.where === 'replace' ? server.replace(photo, file) : as.where === 'cloud' ? server.copy(photo, as.name, file) : keep(as.name, file)),
    ...more,
});
