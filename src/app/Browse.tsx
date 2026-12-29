import { useEffect, useState } from 'react';
import type { MouseEvent } from 'react';
import { isRaw } from '../core/raw.ts';
import type { Cloud } from '../ui/cloud.ts';
import { t } from '../ui/i18n.ts';

export type Account = { server: string; user: string; signedIn: boolean; waiting: boolean; problem: string };
type Shot = { id: number; name: string; mime: string; etag: string; taken: number; mine?: boolean };
type Album = { id: number; name: string; count: number; cover: number | null; mine: boolean };
type States = Record<string, { revision: number; preview: number }>;

/** Where the program passes a request on to Cloud (desktop/cloud.h). */
export const cloudPath = (method: string, app: 'photo' | 'cloud' | 'core', path: string) => `cloud/${method}/${encodeURIComponent({ photo: '/index.php/apps/plainshow_photo', cloud: '/index.php/apps/plainshow', core: '/index.php/core' }[app] + path)}`;
const picture = (app: 'photo' | 'cloud' | 'core', path: string) => '/api/' + cloudPath('GET', app, path);
const editable = (s: Shot) => s.mime.startsWith('image/') && !/svg|gif/.test(s.mime) && s.mine !== false;

/** Signing in, then the photos and albums in Cloud. */
export function Browse({ asked, elsewhere, account, server, wanted, act, onClose, onOpen }: { /** The Cloud a link points at. */ asked: string; elsewhere: boolean; account: Account; server: Cloud | null; /** A photo is waiting to open. */ wanted: boolean; act: (what: string, text?: string) => Promise<void>; onClose: () => void; onOpen: (ids: string[], start?: string, album?: number, name?: string) => void }) {
    const [address, setAddress] = useState((asked || account.server).replace(/^https:\/\//, '')), [tab, setTab] = useState<'photos' | 'albums'>('photos'), [album, setAlbum] = useState<Album | null>(null);
    const [shots, setShots] = useState<Shot[] | null>(null), [next, setNext] = useState<string | null>(null), [albums, setAlbums] = useState<Album[] | null>(null), [states, setStates] = useState<States>({}), [error, setError] = useState(''), [chosen, setChosen] = useState<Set<number>>(new Set());
    const oops = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
    const load = async (before: string | null) => {
        if (!server) return; if (!before) { setShots(null); setNext(null); setChosen(new Set()); } setError('');
        const page = album ? { items: (await server.read<{ photos: Shot[] }>('/api/web/albums/' + album.id)).photos, next: null } : await server.read<{ items: Shot[]; next: string | null }>('/api/web/photos?limit=240' + (before ? '&before=' + encodeURIComponent(before) : ''));
        const items = page.items.filter((s) => s.mime.startsWith('image/')); setShots((all) => (before ? [...(all ?? []), ...items] : items)); setNext(page.next);
        const own = items.filter(editable).map((s) => s.id); if (own.length) { const found = await server.states(own).catch(() => ({})); setStates((all) => ({ ...all, ...found })); }
    };
    useEffect(() => { if (!server || wanted) return; if (tab === 'albums' && !album) server.read<Album[]>('/api/web/albums').then(setAlbums).catch(oops); else load(null).catch(oops); }, [server, tab, album, wanted]);
    const thumb = (s: Shot) => (states[s.id]?.preview ? picture('photo', `/api/edits/${s.id}/preview?small=1&v=${states[s.id].preview}`) : album && s.mine === false ? picture('cloud', `/api/web/albums/${album.id}/photos/${s.id}?size=256`) : picture('core', `/preview?fileId=${s.id}&x=256&y=256&a=0&c=${s.etag}`));
    const open = (list: Shot[], at?: Shot) => { const own = list.filter(editable); if (own.length) onOpen(own.map((s) => String(s.id)), String((at && own.includes(at) ? at : own[0]).id), album?.id, album?.name); };
    const pick = (e: MouseEvent, s: Shot) => { if (e.ctrlKey || e.metaKey || e.shiftKey || chosen.size) setChosen((c) => { const n = new Set(c); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; }); else open(shots!, s); };
    const picked = (shots ?? []).filter((s) => chosen.has(s.id));

    return <div className="pe pb">
        <header className="pe-bar">
            <button type="button" className="pe-tool" title={t('Back')} aria-label={t('Back')} onClick={album ? () => setAlbum(null) : onClose}><i className="bx bx-left-arrow-alt" /></button>
            <strong className="pe-bar__title">{album?.name ?? t('Photos in Cloud')}</strong>
            {account.signedIn && !album && <div className="pe-tabs pb-tabs">{(['photos', 'albums'] as const).map((k) => <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t(k === 'photos' ? 'Photos' : 'Albums')}</button>)}</div>}
            <span className="pe-bar__name">{account.signedIn && `${account.user}, ${account.server.replace(/^https?:\/\//, '')}`}</span>
            {picked.length > 0 && <><button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => setChosen(new Set())}>{t('Clear')}</button><button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={() => open(picked)}><i className="bx bx-pencil" />{t('Edit {n} photos', { n: picked.length })}</button></>}
            {album && !picked.length && shots?.some(editable) && <button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={() => open(shots)}><i className="bx bx-pencil" />{t('Edit album')}</button>}
            {account.signedIn && <button type="button" className="pe-tool" title={t('Sign out')} aria-label={t('Sign out')} onClick={() => void act('sign-out').catch(oops)}><i className="bx bx-log-out" /></button>}
        </header>
        {!account.signedIn ? <form className="pb-sign" onSubmit={(e) => { e.preventDefault(); void act('sign-in', address).catch(oops); }}>
            <i className="bx bx-cloud" /><h1>{t('Connect to PlainShow Cloud')}</h1>
            {account.waiting ? <><p>{t('Approve PlainShow Photo in your browser. This page continues by itself.')}</p><span className="ps-loader" /><button type="button" className="ps-btn" onClick={() => void act('sign-cancel').then(() => location.reload())}>{t('Cancel')}</button></>
                : <><p>{t('Edit your Cloud photos here and see the edits on all your devices.')}</p><input className="ps-input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="cloud.example.com" aria-label={t('Cloud address')} autoFocus required /><button type="submit" className="ps-btn ps-btn--primary">{t('Sign in')}</button></>}
            {(account.problem || error) && <p className="pb-problem" role="alert">{t(account.problem || error)}</p>}
        </form>
        : <main className="pb-body">
            {error && <p className="pb-problem" role="alert">{t(error)}</p>}
            {elsewhere && <p className="pb-problem" role="alert">{t('Those photos are in {name}. Sign out here and sign in there to edit them.', { name: asked.replace(/^https?:\/\//, '') })}</p>}
            {tab === 'albums' && !album ? (albums === null ? !error && <span className="ps-loader" /> : albums.length === 0 ? <p className="pe-help">{t('No albums yet. Make them in Cloud, under Photos.')}</p> : <div className="pb-grid pb-grid--albums">{albums.map((a) => <button type="button" key={a.id} className="pb-album" onClick={() => setAlbum(a)}><span className="pb-tile">{a.cover ? <img alt="" loading="lazy" src={a.mine ? picture('core', `/preview?fileId=${a.cover}&x=512&y=512&a=0`) : picture('cloud', `/api/web/albums/${a.id}/photos/${a.cover}?size=512`)} /> : <i className="bx bx-photo-album" />}</span><strong>{a.name}</strong><span>{t('{n} photos', { n: a.count })}</span></button>)}</div>)
                : shots === null ? !error && <span className="ps-loader" /> : shots.length === 0 ? <p className="pe-help">{t('No photos here yet.')}</p> : <>
                    <div className="pb-grid">{shots.map((s) => <button type="button" key={s.id} className={`pb-tile${chosen.has(s.id) ? ' is-chosen' : ''}`} title={s.name} aria-label={s.name} disabled={!editable(s)} onClick={(e) => pick(e, s)}><img alt="" loading="lazy" src={thumb(s)} />{isRaw(s.name, s.mime) && <b className="pe-raw">RAW</b>}{states[s.id]?.preview > 0 && <i className="bx bx-slider-alt pe-thumb__edited" title={t('Edited')} />}</button>)}</div>
                    {next && <button type="button" className="ps-btn pb-more" onClick={() => void load(next).catch(oops)}>{t('Show older')}</button>}
                </>}
        </main>}
    </div>;
}
