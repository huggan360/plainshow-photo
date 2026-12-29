import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog, Section } from './controls.tsx';
import { t } from './i18n.ts';
import { abilities, CATEGORIES, LOOKS, MINE, needsProgram } from './presets.ts';
import type { Preset } from './presets.ts';

const own = (category: string) => !CATEGORIES.includes(category) && category !== MINE;
/** Built-in categories are translated, a person's own are shown as they wrote them. */
export const categoryName = (category: string) => (own(category) ? category : t(category));
/** Every category a preset can be put in. */
export const categoriesOf = (mine: Preset[]) => [MINE, ...new Set(mine.map((p) => p.category ?? MINE).filter(own)), ...CATEGORIES];

/** What a preset does by itself, as small icons that say so when pointed at. */
function Marks({ preset }: { preset: Preset }) {
    const a = abilities(preset), all: [string, string, boolean][] = [['bx-user-check', 'Finds parts of the photo with AI', a.ai.length > 0], ['bx-layer', 'Measures the depth with AI', a.depth], ['bx-sun', 'Sets the light for each photo', a.light], ['bxs-magic-wand', 'Uses effects', a.effects]];
    return <span className="pe-marks">{all.filter((m) => m[2]).map(([icon, name]) => <i key={icon} className={`bx ${icon}`} role="img" title={t(name)} aria-label={t(name)} />)}</span>;
}

function Tile({ preset, name, turn, draw, onPeek, onUse, onEdit }: { preset: Preset; name: string; turn: string; draw: (p: Preset) => Promise<string | null>; onPeek: (p: Preset | null) => void; onUse: () => void; onEdit?: () => void }) {
    const [url, setUrl] = useState<string | null>(null), last = useRef<string | null>(null);
    useEffect(() => { let here = true; void draw(preset).then((next) => { if (!here) { if (next) URL.revokeObjectURL(next); return; } if (last.current) URL.revokeObjectURL(last.current); last.current = next; setUrl(next); }); return () => { here = false; }; }, [turn, preset]);
    useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
    return <div className="pe-preset"><button type="button" className="pe-preset__use" onPointerEnter={(e) => { if (e.pointerType === 'mouse') onPeek(preset); }} onPointerLeave={() => onPeek(null)} onClick={onUse}><span className="pe-preset__look">{url ? <img src={url} alt="" draggable={false} /> : <i className="bx bx-image" />}<Marks preset={preset} /></span><span className="pe-preset__name">{name}</span></button>
        {onEdit && <button type="button" className="pe-tool pe-preset__edit" title={t('Change preset')} aria-label={t('Change preset')} onClick={onEdit}><i className="bx bx-dots-horizontal-rounded" /></button>}</div>;
}

/** The Presets tab: previews of this photo, by category. */
export function PresetsPanel({ mine, keep, program, canSave, turn, draw, onKeep, onPeek, onUse, onSave, onMine }: {
    mine: Preset[]; /** Settings a preset says nothing about stay. */ keep: boolean; /** Models can run here. */ program: boolean; canSave: boolean;
    /** Changes when the previews no longer fit. */ turn: string; draw: (p: Preset) => Promise<string | null>; onKeep: (keep: boolean) => void; onPeek: (p: Preset | null) => void; onUse: (p: Preset) => void; onSave: () => void; onMine: (work: (all: Preset[]) => Preset[]) => void;
}) {
    const [adding, setAdding] = useState(false), [editing, setEditing] = useState<Preset | null>(null), [renaming, setRenaming] = useState<string | null>(null);
    const add = (name: string) => { setAdding(false); if (name && !categoriesOf(mine).includes(name)) onMine((all) => [...all, { id: crypto.randomUUID().slice(0, 13), name: '', category: name, holder: true, clip: { groups: [], settings: {}, masks: [] } }]); };
    const tool = (icon: string, name: string, act: () => void): ReactNode => <button type="button" className="pe-tool" title={t(name)} aria-label={t(name)} onClick={act}><i className={`bx ${icon}`} /></button>;
    const shown = categoriesOf(mine).map((category) => ({ category, own: mine.filter((p) => !p.holder && (p.category ?? MINE) === category), given: LOOKS.filter((p) => p.category === category) })).filter((c) => own(c.category) || c.own.length || c.given.length);
    return <div className="pe-presets">
        <div className="pe-tabs">{[false, true].map((k) => <button type="button" key={String(k)} aria-pressed={keep === k} title={t(k ? 'Only what the preset changes is replaced.' : 'The photo gets the look of the preset and nothing else.')} onClick={() => onKeep(k)}>{t(k ? 'Keep my other edits' : 'Replace my edits')}</button>)}</div>
        <div className="pe-row"><button type="button" className="ps-btn ps-btn--sm" disabled={!canSave} onClick={onSave}><i className="bx bx-bookmark-plus" />{t('Save as preset')}</button><button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => setAdding(true)}><i className="bx bx-folder-plus" />{t('New category')}</button></div>
        {adding && <input className="ps-input" autoFocus maxLength={40} placeholder={t('Name of the category')} aria-label={t('Name of the category')} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = ''; setAdding(false); } }} onBlur={(e) => add(e.target.value.trim())} />}
        {!program && <p className="pe-help">{t('Presets with a person or layers icon need AI. That part is made when you open the photo in PlainShow Photo on a computer.')}</p>}
        {shown.map((c, i) => <Section key={c.category} title={categoryName(c.category)} open={i < 2} extra={own(c.category) ? <>{tool('bx-pencil', 'Rename category', () => setRenaming(c.category))}{tool('bx-trash', 'Delete category', () => onMine((all) => all.filter((p) => !(p.holder && p.category === c.category)).map((p) => (p.category === c.category ? { ...p, category: undefined } : p))))}</> : undefined}>
            {c.own.length + c.given.length ? <div className="pe-preset-grid">{[...c.own, ...c.given].map((p) => <Tile key={p.id} preset={p} name={c.own.includes(p) ? p.name : t(p.name)} turn={turn} draw={draw} onPeek={onPeek} onUse={() => onUse(p)} onEdit={c.own.includes(p) ? () => setEditing(p) : undefined} />)}</div> : <p className="pe-help">{t('Nothing here yet. Save a preset and choose this category.')}</p>}</Section>)}
        {editing && <EditPreset preset={editing} mine={mine} onClose={() => setEditing(null)} onChange={(next) => { setEditing(null); onMine((all) => (next ? all.map((p) => (p.id === next.id ? next : p)) : all.filter((p) => p.id !== editing.id))); }} />}
        {renaming !== null && <NameDialog title={t('Rename category')} name={renaming} onClose={() => setRenaming(null)} onName={(name) => { const from = renaming; setRenaming(null); onMine((all) => all.map((p) => (p.category === from ? { ...p, category: name } : p))); }} />}
    </div>;
}

function NameDialog({ title, name, onClose, onName }: { title: string; name: string; onClose: () => void; onName: (name: string) => void }) {
    const [now, setNow] = useState(name);
    return <Dialog title={title} onClose={onClose} footer={<><button type="button" className="ps-btn ps-btn--ghost" onClick={onClose}>{t('Cancel')}</button><button type="button" className="ps-btn ps-btn--primary" disabled={!now.trim()} onClick={() => onName(now.trim())}>{t('Save')}</button></>}><label className="pe-field"><span>{t('Name')}</span><input className="ps-input" autoFocus maxLength={40} value={now} onChange={(e) => setNow(e.target.value)} /></label></Dialog>;
}

/** Name, category and automatic light: the same three things when saving a preset and when changing one. */
export function PresetFields({ value, mine, onChange }: { value: { name: string; category?: string; auto?: boolean }; mine: Preset[]; onChange: (next: { name: string; category?: string; auto?: boolean }) => void }) {
    return <><label className="pe-field"><span>{t('Name')}</span><input className="ps-input" autoFocus maxLength={60} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></label>
        <label className="pe-field"><span>{t('Category')}</span><select className="ps-select" value={value.category ?? MINE} onChange={(e) => onChange({ ...value, category: e.target.value === MINE ? undefined : e.target.value })}>{categoriesOf(mine).map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}</select></label>
        <label className="pe-check"><input type="checkbox" checked={!!value.auto} onChange={(e) => onChange({ ...value, auto: e.target.checked })} /><span>{t('Set the light automatically for each photo first')}</span></label></>;
}

function EditPreset({ preset, mine, onClose, onChange }: { preset: Preset; mine: Preset[]; onClose: () => void; onChange: (next: Preset | null) => void }) {
    const [now, setNow] = useState<{ name: string; category?: string; auto?: boolean }>({ name: preset.name, category: preset.category, auto: preset.auto });
    return <Dialog title={t('Change preset')} onClose={onClose} footer={<><button type="button" className="ps-btn ps-btn--danger" onClick={() => onChange(null)}>{t('Delete preset')}</button><button type="button" className="ps-btn ps-btn--primary" disabled={!now.name.trim()} onClick={() => onChange({ ...preset, ...now, name: now.name.trim() })}>{t('Save')}</button></>}><PresetFields value={now} mine={mine} onChange={setNow} />{needsProgram(preset) && <p className="pe-help">{t('This preset finds parts of the photo with AI, which needs PlainShow Photo on a computer.')}</p>}</Dialog>;
}
