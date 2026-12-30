import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import mark from '../../assets/mark.webp';
import { isRaw } from '../core/raw.ts';
import { Dialog } from './controls.tsx';
import type { Files, Host, Leaf, Place, SaveState } from './host.ts';
import { t } from './i18n.ts';

/** Something about the window that this device remembers. */
export function usePref<T extends string | number | boolean>(key: string, first: T) {
    const [value, setValue] = useState<T>(() => { try { return JSON.parse(localStorage.getItem('photo-' + key) ?? 'null') ?? first; } catch { return first; } });
    return [value, useCallback((next: T) => { setValue(next); try { localStorage.setItem('photo-' + key, JSON.stringify(next)); } catch { /* private window */ } }, [key])] as const;
}

export type Item = { icon: string; name: string; act: () => void; key?: string; off?: boolean; /** Shows a tick when true, and room for one when false. */ on?: boolean } | '-';
export type Menu = { name: string; items: Item[] };

/** The mark and the menus, as in PlainShow LaTeX. */
export function Menubar({ menus, home }: { menus: Menu[]; /** Where the mark leads; without it, it opens the first menu. */ home?: () => void }) {
    const [open, setOpen] = useState<number | null>(null), box = useRef<HTMLElement>(null);
    useEffect(() => {
        if (open === null) return;
        const away = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) setOpen(null); };
        addEventListener('pointerdown', away, true); return () => removeEventListener('pointerdown', away, true);
    }, [open]);
    const keys = (e: React.KeyboardEvent) => {
        if (open === null) return; const list = [...box.current!.querySelectorAll<HTMLButtonElement>('.pe-drop button:not(:disabled)')], at = list.indexOf(document.activeElement as HTMLButtonElement);
        const act = { Escape: () => { setOpen(null); (box.current!.querySelectorAll('.pe-menus > div > button')[open] as HTMLElement).focus(); }, ArrowDown: () => list[(at + 1) % list.length]?.focus(), ArrowUp: () => list[(at - 1 + list.length) % list.length]?.focus(), ArrowRight: () => setOpen((open + 1) % menus.length), ArrowLeft: () => setOpen((open - 1 + menus.length) % menus.length) }[e.key];
        if (act) { e.preventDefault(); act(); } e.stopPropagation();
    };
    return <nav className="pe-menus" ref={box} aria-label={t('Menu')} onKeyDown={keys}>
        <button type="button" className="pe-mark" title={home ? t('Back') : 'PlainShow Photo'} aria-label={home ? t('Back') : 'PlainShow Photo'} onClick={home ?? (() => setOpen(open === null ? 0 : null))}><img src={mark} alt="" draggable={false} /></button>
        {menus.map((menu, i) => <div key={menu.name}>
            <button type="button" aria-haspopup="menu" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} onPointerEnter={(e) => { if (open !== null && e.pointerType === 'mouse') setOpen(i); }}>{t(menu.name)}</button>
            {open === i && <div className="pe-drop" role="menu">{menu.items.map((item, k) => (item === '-' ? <hr key={k} /> : <button type="button" role="menuitem" key={item.name} disabled={item.off} className={item.on ? 'is-on' : ''} onClick={() => { setOpen(null); item.act(); }}><i className={`bx ${item.icon}`} />{t(item.name)}{item.key && <kbd>{item.key}</kbd>}</button>))}</div>}
        </div>)}
    </nav>;
}

/** What happens to the edits: being kept, sent, waiting for a connection, or safe, and since when. */
export function SyncState({ state, online, reached, at }: { state: SaveState | 'saving'; online: boolean; reached: boolean; at: number | null }) {
    const [, tick] = useState(0);
    useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 10000); return () => clearInterval(timer); }, []);
    const gone = at === null ? 0 : Math.floor((Date.now() - at) / 60000), when = gone < 1 ? t('just now') : gone < 60 ? t('{n} minutes ago', { n: gone }) : t('{n} hours ago', { n: Math.floor(gone / 60) });
    const [icon, text] = state === 'saving' ? ['bx-loader-alt bx-spin', online ? t('Syncing') : t('Saving')]
        : state === 'queued' ? ['bx-cloud-upload', t('Saved here, syncs when online')]
        : online && !reached ? ['bx-wifi-off', t('Offline')]
        : at === null ? [online ? 'bx-cloud' : 'bx-check', online ? t('Synced') : t('All edits saved')]
        : [online ? 'bx-cloud' : 'bx-check', t(online ? 'Synced {when}' : 'Saved {when}', { when })];
    return <span className={`pe-sync pe-sync--${state === 'saved' && online && !reached ? 'offline' : state}`} role="status" title={at === null ? text : text + ', ' + new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}><i className={`bx ${icon}`} /><span>{text}</span></span>;
}

/** Dragged to make the panel beside it wider or narrower. Double-click puts it back. */
export function Grip({ side, width, usual, onWidth }: { /** Where its panel is. */ side: 'left' | 'right'; width: number; usual: number; onWidth: (n: number) => void }) {
    const from = useRef<[number, number] | null>(null), limit = (n: number) => Math.round(Math.min(Math.max(320, innerWidth * .45), Math.max(220, n)));
    return <div className="pe-grip" role="separator" aria-orientation="vertical" aria-label={t('Panel width')} aria-valuenow={width} tabIndex={0} title={t('Drag to change the width')} onDoubleClick={() => onWidth(usual)}
        onPointerDown={(e: PointerEvent<HTMLElement>) => { from.current = [e.clientX, width]; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
        onPointerMove={(e) => { if (from.current) onWidth(limit(from.current[1] + (e.clientX - from.current[0]) * (side === 'left' ? 1 : -1))); }}
        onKeyDown={(e) => { const by = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); onWidth(limit(width + by * (side === 'left' ? 1 : -1))); } }} />;
}

// Kept outside the component: the panel is made anew when photos from another place open.
const seen = { inside: new Map<string, Leaf[]>(), open: new Map<string, boolean>() };

/** Folders and photos, on this computer or in Cloud. */
export function FilePanel({ files, place, current, turn, beside, onError }: { files: Files; place: Place; /** The open photo. */ current: string | null; /** Changes when other photos were opened. */ turn: unknown; /** Photos from here can join those that are open. */ beside: boolean; onError: (e: unknown) => void }) {
    const [roots, setRoots] = useState<Leaf[] | null>(null), [busy, setBusy] = useState(''), [, redraw] = useState(0), ready = files.ready(place);
    const look = async (leaf: Leaf) => { try { seen.inside.set(leaf.id, await files.inside(leaf)); redraw((n) => n + 1); } catch (e) { seen.open.set(leaf.id, false); redraw((n) => n + 1); onError(e); } };
    useEffect(() => { let gone = false; setRoots(null); if (!ready) return; files.roots(place).then((all) => { if (gone) return; setRoots(all); for (const leaf of all) { if (leaf.open && !seen.open.has(leaf.id)) seen.open.set(leaf.id, true); } for (const [id, on] of seen.open) if (on) { const leaf = all.find((l) => l.id === id); if (leaf) void look(leaf); } }).catch((e) => { if (!gone) { setRoots([]); onError(e); } }); return () => { gone = true; }; }, [files, place, ready, turn]);
    const toggle = (leaf: Leaf) => { const on = !seen.open.get(leaf.id); seen.open.set(leaf.id, on); redraw((n) => n + 1); if (on) void look(leaf); };
    const open = async (leaf: Leaf, add: boolean) => { setBusy(leaf.id); try { await files.open(leaf, add); } catch (e) { onError(e); } finally { setBusy(''); } };
    const row = (leaf: Leaf, depth: number): ReactNode => {
        const on = !!seen.open.get(leaf.id), list = seen.inside.get(leaf.id), folder = leaf.kind === 'folder';
        return <li key={leaf.id} role="treeitem" aria-expanded={folder ? on : undefined} aria-selected={!!leaf.photo && leaf.photo === current}>
            <div className={`pe-leaf${leaf.photo && leaf.photo === current ? ' is-current' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
                <button type="button" title={leaf.name} onClick={() => (folder ? toggle(leaf) : void open(leaf, false))} onDoubleClick={() => { if (folder) void open(leaf, false); }}>
                    {folder ? <i className={`bx bx-chevron-right pe-leaf__arrow${on ? ' is-open' : ''}`} /> : <span className="pe-leaf__arrow" />}<i className={`bx ${leaf.icon ?? (folder ? (on ? 'bx-folder-open' : 'bx-folder') : 'bx-image')}`} /><span>{leaf.name}</span>{!folder && isRaw(leaf.name, '') && <b className="pe-raw">RAW</b>}</button>
                {busy === leaf.id ? <span className="ps-loader pe-spin" /> : <>{folder && !leaf.group && <button type="button" className="pe-leaf__more" title={t('Open every photo here')} aria-label={t('Open every photo here')} onClick={() => void open(leaf, false)}><i className="bx bx-images" /></button>}{beside && !leaf.group && <button type="button" className="pe-leaf__more" title={t('Add to the open photos')} aria-label={t('Add to the open photos')} onClick={() => void open(leaf, true)}><i className="bx bx-plus" /></button>}</>}
            </div>
            {folder && on && (list ? list.length ? <ul role="group">{list.map((x) => row(x, depth + 1))}</ul> : <p className="pe-help" style={{ paddingLeft: 38 + depth * 14 }}>{t('No photos here.')}</p> : <span className="ps-loader pe-spin" style={{ marginLeft: 38 + depth * 14 }} />)}
        </li>;
    };
    if (!ready) return <div className="pe-files__empty"><i className="bx bx-cloud" /><p>{t('Sign in to see your Cloud folders here.')}</p><button type="button" className="ps-btn ps-btn--sm" onClick={files.signIn}>{t('Sign in')}</button></div>;
    return roots === null ? <span className="ps-loader pe-spin pe-files__wait" /> : <ul className="pe-tree" role="tree">{roots.map((leaf) => row(leaf, 0))}</ul>;
}

const KEYS: [string, [string, string][]][] = [
    ['Photos', [['Left, Right', 'Previous and next photo'], ['Ctrl O', 'Open photos'], ['Ctrl A', 'Select all'], ['Ctrl S', 'Save as']]],
    ['Editing', [['E', 'Light and color'], ['P', 'Presets'], ['G', 'Effects'], ['R', 'Crop'], ['Q', 'Healing'], ['W', 'Masking'], ['Ctrl Z', 'Undo'], ['Ctrl Y', 'Redo'], ['Ctrl C', 'Copy edits'], ['Ctrl V', 'Paste edits']]],
    ['Masks', [['O', 'Show overlay'], ['[ and ]', 'Brush size'], ['Alt', 'Erase while painting'], ['Delete', 'Delete mask']]],
    ['View', [['V', 'Only the picture'], ['F', 'Full screen'], ['Z', 'Actual size'], ['\\', 'Before and after'], ['Y', 'Compare side by side'], ['Right mouse button', 'Hold to see the photo without edits'], ['Mouse wheel', 'Zoom where the mouse is']]]];
export const Shortcuts = ({ onClose }: { onClose: () => void }) => <Dialog title={t('Keyboard shortcuts')} onClose={onClose} footer={null}><div className="pe-keys">{KEYS.map(([name, list]) => <section key={name}><h3>{t(name)}</h3>{list.map(([key, what]) => <p key={key}><span>{t(what)}</span><kbd>{key}</kbd></p>)}</section>)}</div></Dialog>;

export function SettingsDialog({ host, looking, setLooking, onViewer, onClose, onError }: { host: Host; looking: boolean; setLooking: (on: boolean) => void; onViewer?: () => void; onClose: () => void; onError: (e: unknown) => void }) {
    const s = host.settings, set = (values: Parameters<NonNullable<Host['settings']>['set']>[0]) => void s!.set(values).catch(onError);
    return <Dialog title={t('Settings')} onClose={onClose} footer={<button type="button" className="ps-btn ps-btn--primary" onClick={onClose}>{t('Done')}</button>}>
        {s && <><h3 className="pe-head">{t('Appearance')}</h3>
            <div className="pe-field"><span>{t('Theme')}</span><div className="pe-tabs">{(['dark', 'light'] as const).map((k) => <button type="button" key={k} aria-pressed={s.theme === k} onClick={() => set({ theme: k })}>{t(k === 'dark' ? 'Dark theme' : 'Light theme')}</button>)}</div></div>
            <div className="pe-field"><span>{t('Accent color')}</span><div className="pe-accents">{(['orange', 'red', 'yellow', 'teal', 'indigo'] as const).map((k) => <button type="button" key={k} data-accent={k} title={t({ orange: 'Orange', red: 'Red', yellow: 'Yellow', teal: 'Teal', indigo: 'Indigo' }[k])} aria-label={t({ orange: 'Orange', red: 'Red', yellow: 'Yellow', teal: 'Teal', indigo: 'Indigo' }[k])} aria-pressed={s.accent === k} onClick={() => set({ accent: k })} />)}</div></div>
            <label className="pe-field"><span>{t('Language')}</span><select className="ps-select" value={s.lang} onChange={(e) => set({ lang: e.target.value })}><option value="">{t('Same as the computer')}</option><option value="en">English</option><option value="sv">Svenska</option><option value="nl">Nederlands</option></select></label></>}
        {host.asViewer && <><h3 className="pe-head">{t('Picture viewer')}</h3>
            <label className="pe-check"><input type="checkbox" checked={looking} onChange={(e) => setLooking(e.target.checked)} /><span>{t('Show only the picture when one is opened from a folder on the computer')}</span></label>
            {onViewer && <div className="pe-field"><span>{t('Open pictures here')}</span><button type="button" className="ps-btn ps-btn--sm" onClick={onViewer}>{t('Use as picture viewer')}</button></div>}</>}
        {host.account && <><h3 className="pe-head">PlainShow Cloud</h3><div className="pe-field"><span className="pe-field__long">{host.account.name}</span>{host.account.signedIn ? <button type="button" className="ps-btn ps-btn--sm" onClick={() => void host.account!.change().catch(onError)}>{t('Sign out')}</button> : <button type="button" className="ps-btn ps-btn--sm" onClick={() => { onClose(); void host.account!.change().catch(onError); }}>{t('Sign in')}</button>}</div></>}
        {host.version && <p className="pe-help">PlainShow Photo {host.version}</p>}
    </Dialog>;
}
