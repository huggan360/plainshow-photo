import { recognise, wetness } from '../core/scene.ts';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { joinPresets } from '../core/auto.ts';
import type { Recipe } from '../core/recipe.ts';
import { cloud, cloudHost } from '../ui/cloud.ts';
import type { Ask, Cloud } from '../ui/cloud.ts';
import Editor from '../ui/Editor.tsx';
import type { Files, Host, Leaf, Photo, SaveAs } from '../ui/host.ts';
import { t, useWords } from '../ui/i18n.ts';
import type { Preset } from '../ui/presets.ts';
import { Browse, cloudPath } from './Browse.tsx';
import type { Account } from './Browse.tsx';

/** The program's own side of app://photo/ (desktop/main.cpp). */
let handing: Promise<unknown> = Promise.resolve();
async function call(path: string, body?: Blob | string): Promise<Response> {
    let url = '/api/' + path; const headers: Record<string, string> = {};
    if (body !== undefined) {
        const blob = body instanceof Blob ? body : new Blob([body]);
        if (blob.size <= 48 * 1024) {
            let text = ''; for (const byte of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(byte);
            headers['X-Body'] = btoa(text);
        } else {
            // Larger data goes over as a download into the program's private folder (see Server in
            // desktop/main.cpp). Chromium drops more than ten a second, so they take turns.
            const token = crypto.randomUUID();
            const sent = handing.then(async () => {
                const link = document.createElement('a'), pause = new Promise((r) => setTimeout(r, 125));
                link.href = URL.createObjectURL(blob); link.download = token; link.click();
                try { await fetch('/api/got/' + token); await pause; } finally { URL.revokeObjectURL(link.href); }
            });
            handing = sent.catch(() => undefined); await sent;
            url = `/api/put/${token}/${path}`;
        }
    }
    const response = await fetch(url, { headers }), status = Number(response.headers.get('X-Status') ?? 200);
    if (status !== 200) return new Response(status === 204 || status === 304 ? null : await response.blob(), { status });
    if (!response.ok) throw new Error(t('The file could not be opened. It may have been moved.'));
    return response;
}
Object.assign(window, { apiCall: call });
async function answer(path: string, body: Blob | string) {
    const result = await (await call(path, body)).json() as { ok: boolean; message?: string };
    if (!result.ok) throw new Error(t(result.message || 'The file could not be saved.'));
}
const listeners = new Map<string, (part: number, text: string) => void>();
Object.assign(window, { segmentProgress: ([job, part, text]: [string, number, string]) => listeners.get(job)?.(part, t(text)) });
const id = (photo: Photo) => encodeURIComponent(photo.id);
/** Sends the photo to a model on this computer and gives back its answer, `size` bytes. */
async function model(kind: string, image: ImageBitmap, point: [number, number] | null, progress: (part: number, text: string) => void, signal: AbortSignal, size: number, way = 0) {
    // The models look at a square; a mask is stretched back over the photo.
    const context = new OffscreenCanvas(1024, 1024).getContext('2d', { willReadFrequently: true })!, job = crypto.randomUUID();
    context.imageSmoothingQuality = 'high'; context.drawImage(image, 0, 0, 1024, 1024); image.close();
    const stop = () => void call('stop/' + job, 'x').catch(() => undefined);
    listeners.set(job, progress); signal.addEventListener('abort', stop);
    try {
        const response = await call(`segment/${job}/${kind}/${point?.[0] ?? 0}/${point?.[1] ?? 0}/${way}`, new Blob([context.getImageData(0, 0, 1024, 1024).data]));
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.length !== size) throw new Error(t((JSON.parse(new TextDecoder().decode(data)) as { message: string }).message));
        return data;
    } finally { listeners.delete(job); signal.removeEventListener('abort', stop); }
}
const segment: Host['segment'] = async (kind, image, point, progress, signal, way) => {
    const size = 1024 * 1024, all = await model(kind, image, point, progress, signal, kind === 'depth' ? size * 2 : size, way);
    return { data: all.subarray(0, size), width: 1024, height: 1024, ...(kind === 'depth' ? { fine: all.subarray(size) } : {}) };
};
const denoise: Host['denoise'] = async ({ data, width, height }, progress, signal) => {
    const job = crypto.randomUUID(), stop = () => void call('stop/' + job, 'x').catch(() => undefined); listeners.set(job, progress); signal.addEventListener('abort', stop);
    try {
        const made = new Uint8Array(await (await call(`denoise/${job}/${width}/${height}`, new Blob([data as BlobPart]))).arrayBuffer());
        if (made.length !== data.length) throw new Error(t((JSON.parse(new TextDecoder().decode(made)) as { message: string }).message)); return made;
    } finally { listeners.delete(job); signal.removeEventListener('abort', stop); }
};
const scene: Host['scene'] = async (image, progress, signal) => recognise(await model('scene', image, null, progress, signal, 512));
const wet: Host['wet'] = async (image, signal) => wetness(await model('scene', image, null, () => undefined, signal, 512));
const local: Host = {
    title: 'PlainShow Photo', places: ['copy', 'replace'], segment, denoise, scene, wet,
    photos: async () => (await call('photos')).json(),
    bytes: async (photo) => new Uint8Array(await (await call('file/' + id(photo))).arrayBuffer()),
    loadEdit: async (photo) => (await call('edit/' + id(photo))).json() as Promise<Recipe | null>,
    saveEdit: async (photo, recipe) => { await answer('edit/' + id(photo), JSON.stringify(recipe)); return 'saved'; },
    loadMask: async (photo, part) => { const file = await (await call(`mask/${id(photo)}/${part}`)).blob(); return file.size ? file : null; },
    saveMask: async (photo, part, file) => answer(`mask/${id(photo)}/${part}`, file),
    small: async (photo) => { const file = await (await call('small/' + id(photo))).blob(); if (!file.size) throw new Error('small'); return file; }, keepSmall: async (photo, file) => answer('small/' + id(photo), file),
    save: async (photo, file, as: SaveAs) => answer(`save/${id(photo)}/${as.where}/${encodeURIComponent(as.name)}`, file),
    presets: async () => (await call('presets')).json(), savePresets: async (all) => answer('presets', JSON.stringify(all)),
    open: async (folder) => { await call(folder ? 'open/folder' : 'open'); }, asViewer: async () => answer('viewer', 'x'),
};

const ask: Ask = async (app, path, init = {}) => {
    const body = init.json !== undefined ? JSON.stringify(init.json) : init.body;
    return call(cloudPath(init.method ?? 'GET', app, path), body);
};
const mine = (leaf: Leaf): Leaf => ({ ...leaf, id: 'l:' + leaf.id, ...(leaf.kind === 'photo' ? { photo: leaf.id } : {}) });
type Setup = { lang: string; theme: string; accent: string; version: string; own: boolean; words: Record<string, string> };
function dress(setup: Setup) { useWords(setup.words); Object.assign(document.documentElement, { lang: setup.lang }); Object.assign(document.documentElement.dataset, { theme: setup.theme, accent: setup.accent }); }
/**
 * One set of presets for photos on this computer and in Cloud. They live on this computer and are
 * joined with Cloud's when it can be reached, so nothing waits for a connection.
 */
function presetShelf(cloud: Cloud | null, who: string): Pick<Host, 'presets' | 'savePresets'> {
    const met = 'photo-presets:' + who, before = () => { try { return JSON.parse(localStorage.getItem(met) ?? '[]') as Preset[]; } catch { return []; } };
    const join = async (mine: Preset[]) => {
        if (!cloud) return mine;
        try {
            const theirs = await cloud.freshPresets(), all = joinPresets(before(), mine, theirs), ids = (list: Preset[]) => list.map((p) => p.id).join();
            if (ids(all) !== ids(theirs)) await cloud.savePresets(all);
            if (ids(all) !== ids(mine)) await local.savePresets(all);
            localStorage.setItem(met, JSON.stringify(all.map((p) => ({ id: p.id })))); return all;
        } catch { return mine; } // later, when Cloud answers again
    };
    return { presets: async () => join(await local.presets()), savePresets: async (all) => { await local.savePresets(all); await join(all); } };
}
type View = { at: 'local' } | { at: 'browse' } | { at: 'cloud'; ids: string[]; start?: string; album: number; name?: string };
function App({ first, setup }: { first: Account; setup: Setup }) {
    const [opened, setOpened] = useState(0), [look, setLook] = useState(false), [looks, setLooks] = useState(setup), [start, setStart] = useState<string>(), [view, setView] = useState<View>({ at: 'local' }), [account, setAccount] = useState(first), [asked, setAsked] = useState('');
    useEffect(() => { Object.assign(window, {
        openPhotos: (id: string, looking = false) => { setLook(looking); setStart(id); setOpened((n) => n + 1); setView({ at: 'local' }); },
        openCloud: (query: string) => { const q = new URLSearchParams(query), photo = q.get('photo') ?? undefined; setAsked((q.get('server') ?? '').replace(/\/$/, '')); setView(photo ? { at: 'cloud', ids: (q.get('photos') ?? photo).split(','), start: photo, album: Number(q.get('album')) || 0 } : { at: 'browse' }); },
        cloudChanged: setAccount,
    }); }, []);
    const album = view.at === 'cloud' ? view.album : 0, who = account.signedIn ? account.user + '@' + account.server : '';
    const [server, setServer] = useState<{ key: string; cloud: Cloud } | null>(null), key = who + '/' + album;
    useEffect(() => { if (!who) { setServer(null); return; } let gone = false; void cloud(who, ask, album).then((c) => { if (!gone) setServer({ key, cloud: c }); }); return () => { gone = true; }; }, [who, album]);
    const browse = useCallback(() => { setAsked(''); setView({ at: 'browse' }); }, []);
    // Folders and albums in Cloud, whichever album is open; the panel asks for nothing else.
    const [shelf, setShelf] = useState<Cloud | null>(null), at = useRef(view); at.current = view;
    useEffect(() => { if (!who) { setShelf(null); return; } let gone = false; void cloud(who, ask).then((c) => { if (!gone) setShelf(c); }); return () => { gone = true; }; }, [who]);
    const files = useMemo<Files>(() => {
        const near = new Map<string, string[]>(), id = (leaf: Leaf) => leaf.id.slice(2);
        const inside = async (leaf: Leaf): Promise<Leaf[]> => {
            if (leaf.id.startsWith('l:')) return ((await (await call('folder/' + id(leaf))).json()) as Leaf[]).map(mine);
            if (leaf.id === 'albums') return (await shelf!.read<{ id: number; name: string }[]>('/api/web/albums')).map((a) => ({ id: 'a:' + a.id, name: a.name, kind: 'folder', icon: 'bx-photo-album' }));
            const found = leaf.id.startsWith('a:') ? { folders: [], photos: (await shelf!.read<{ photos: { id: number; name: string; mime: string; mine?: boolean }[] }>('/api/web/albums/' + id(leaf))).photos.filter((p) => p.mime.startsWith('image/') && !/svg|gif/.test(p.mime) && p.mine !== false) } : await shelf!.folder(Number(id(leaf)));
            const all = found.photos.map((p) => String(p.id)); near.set(leaf.id, all);
            return [...found.folders.map((f) => ({ id: 'c:' + f.id, name: f.name, kind: 'folder' as const })), ...found.photos.map((p) => { const key = `p:${leaf.id}:${p.id}`; near.set(key, all); return { id: key, name: p.name, kind: 'photo' as const, photo: String(p.id) }; })];
        };
        return {
            ready: (place) => place === 'local' || !!shelf, signIn: browse, inside,
            roots: async (place) => (place === 'local' ? ((await (await call('places')).json()) as Leaf[]).map(mine) : [{ id: 'c:0', name: t('Files'), kind: 'folder', icon: 'bx-folder', open: true }, { id: 'albums', name: t('Albums'), kind: 'folder', icon: 'bx-photo-album', group: true }]),
            open: async (leaf, beside) => {
                if (leaf.id.startsWith('l:')) {
                    const first = (await (await call(`choose/${id(leaf)}${beside ? '/beside' : ''}`)).json() as { id: string }).id; if (!first) throw new Error(t('No photos here.'));
                    setLook(false); setStart(first); setView({ at: 'local' }); setOpened((n) => n + 1); return;
                }
                if (leaf.kind === 'folder') await inside(leaf);
                const now = at.current, all = near.get(leaf.id) ?? []; if (!all.length) throw new Error(t('No photos here.'));
                const joined = beside && now.at === 'cloud', wanted = leaf.photo ? [leaf.photo] : all, album = !joined && leaf.id.includes('a:') ? Number(/a:(\d+)/.exec(leaf.id)![1]) : 0;
                setLook(false); setOpened((n) => n + 1); setView({ at: 'cloud', ids: joined ? [...new Set([...now.ids, ...wanted])] : all, start: leaf.photo ?? all[0], album, name: album && leaf.kind === 'folder' ? leaf.name : undefined });
            },
        };
    }, [shelf, browse]);
    const program = useMemo<Partial<Host>>(() => ({
        files, ...presetShelf(shelf, who), version: looks.version, asViewer: local.asViewer,
        settings: { theme: looks.theme, accent: looks.accent, lang: looks.own ? looks.lang : '', set: async (values) => { await answer('settings', JSON.stringify(values)); const next = await (await call('setup')).json() as Setup; dress(next); setLooks(next); } },
        account: { name: account.signedIn ? `${account.user}, ${account.server.replace(/^https?:\/\//, '')}` : t('Not signed in'), signedIn: account.signedIn, change: async () => { if (account.signedIn) { await answer('sign-out', 'x'); setView({ at: 'local' }); } else browse(); } },
    }), [files, looks, account, browse, shelf, who]);
    const here = useMemo<Host>(() => ({ ...local, places: who ? ['copy', 'replace', 'cloud'] : ['copy', 'replace'], cloud: browse, ...program, save: (photo, file, as) => (as.where === 'cloud' && server ? server.cloud.upload(as.name, file) : local.save(photo, file, as)) }), [who, server, program]);
    const there = useMemo<Host | null>(() => (view.at === 'cloud' && server?.key === key ? cloudHost(server.cloud, view.ids, (name, file) => answer('download/' + encodeURIComponent(name), file), { segment, denoise, scene, wet, close: browse, cloud: browse, open: local.open, ...program }) : null), [view, server, key, program]);
    if (view.at === 'local') return <Editor key="local" host={here} start={start} opened={opened} viewer={look} />;
    // A link can point at another Cloud than the one signed in to; its ids mean nothing here.
    const elsewhere = view.at === 'cloud' && asked !== '' && account.signedIn && asked !== account.server;
    if (view.at === 'cloud' && there && !elsewhere) return <Editor key={'cloud' + album} host={there} start={view.start} album={view.name} opened={opened} />;
    return <Browse key={asked} asked={asked} elsewhere={elsewhere} account={account} server={server?.cloud ?? null} wanted={view.at === 'cloud' && !elsewhere} act={(what, text) => answer(what, text ?? 'x')} onClose={() => setView({ at: 'local' })} onOpen={(ids, at, album = 0, name) => { setLook(false); setOpened((n) => n + 1); setView({ at: 'cloud', ids, start: at, album, name }); }} />;
}
const [setup, account] = await Promise.all([call('setup').then((r) => r.json()), call('account').then((r) => r.json())]) as [Setup, Account];
dress(setup);
createRoot(document.getElementById('app')!).render(<StrictMode><App first={account} setup={setup} /></StrictMode>);
