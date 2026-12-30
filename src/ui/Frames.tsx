import { useEffect, useRef, useState } from 'react';
import { FRAMES } from '../core/frames.ts';
import type { Frame } from '../core/frames.ts';
import { Section, Slider } from './controls.tsx';
import { t } from './i18n.ts';

const NONE = 'none', CATEGORIES = [...new Set(FRAMES.map((f) => f.category))], PAINTS = ['#f8f7f3', '#efe6d2', '#8d8c89', '#0c0b0b', '#24362d', '#47171c', '#22324a'];

function Tile({ frame, on, turn, draw, onPeek, onUse }: { frame: Frame | null; on: boolean; turn: string; draw: (id: string) => Promise<string | null>; onPeek: (id: string | null) => void; onUse: () => void }) {
    const [url, setUrl] = useState<string | null>(null), last = useRef<string | null>(null), id = frame?.id ?? NONE, name = t(frame?.name ?? 'No frame');
    useEffect(() => { let here = true; void draw(id).then((next) => { if (!here) { if (next) URL.revokeObjectURL(next); return; } if (!next) return; if (last.current) URL.revokeObjectURL(last.current); last.current = next; setUrl(next); }); return () => { here = false; }; }, [turn, id]);
    useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
    return <button type="button" className="pe-preset__use pe-frame" aria-pressed={on} onPointerEnter={(e) => { if (e.pointerType === 'mouse') onPeek(id); }} onPointerLeave={() => onPeek(null)} onClick={onUse}><span className="pe-preset__look">{url ? <img src={url} alt="" draggable={false} /> : <i className="bx bx-image" />}</span><span className="pe-preset__name">{name}</span></button>;
}

/** The Frames tab: this photo in every frame, by category. */
export function FramesPanel({ now, width, paint, turn, draw, onPeek, onUse, onWidth, onPaint }: {
    now: string; width: number; /** A color of one's own, or nothing for the frame's. */ paint: string;
    /** Changes when the previews no longer fit. */ turn: string; draw: (id: string) => Promise<string | null>; onPeek: (id: string | null) => void; onUse: (id: string) => void; onWidth: (width: number, done: boolean) => void; onPaint: (paint: string, done: boolean) => void;
}) {
    const chosen = FRAMES.find((f) => f.id === now), paints = !!chosen && chosen.kind !== 'blurred' && chosen.kind !== 'color';
    const tile = (f: Frame | null) => <Tile key={f?.id ?? NONE} frame={f} on={f ? f.id === now : !chosen} turn={turn} draw={draw} onPeek={onPeek} onUse={() => onUse(f?.id ?? NONE)} />;
    return <div className="pe-presets">
        {chosen && <div className="pe-worn"><Slider label={t('Width')} min={30} max={250} base={100} value={width} onChange={onWidth} />
            {paints && <div className="pe-swatches pe-paints"><button type="button" title={t('Its own color')} aria-label={t('Its own color')} aria-pressed={!paint} onClick={() => onPaint('', true)}><i className="bx bx-reset" /></button>{PAINTS.map((c) => <button type="button" key={c} aria-label={c} aria-pressed={paint === c} style={{ background: c }} onClick={() => onPaint(c, true)} />)}
                <label title={t('Choose a color')} className={paint && !PAINTS.includes(paint) ? 'is-on' : ''}><i className="bx bxs-color-fill" /><input type="color" aria-label={t('Choose a color')} value={paint || '#ffffff'} onChange={(e) => onPaint(e.target.value, false)} onBlur={(e) => { if (paint) onPaint(e.target.value, true); }} /></label></div>}</div>}
        {CATEGORIES.map((category, i) => <Section key={category} title={t(category)} open={i < 3}><div className="pe-preset-grid">{i === 0 && tile(null)}{FRAMES.filter((f) => f.category === category).map(tile)}</div></Section>)}
    </div>;
}
