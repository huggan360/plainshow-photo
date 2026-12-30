import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { t } from './i18n.ts';

/** The photo without edits over the left part of the picture, with a line to drag. */
export function Compare({ turn, draw }: { /** Changes when the photo or its shape does. */ turn: string; draw: () => ImageData }) {
    const [at, setAt] = useState(50), canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
    useEffect(() => { const wait = setTimeout(() => { const c = canvas.current; if (!c) return; try { const d = draw(); c.width = d.width; c.height = d.height; c.getContext('2d')!.putImageData(d, 0, 0); } catch { /* the photo changed */ } }, 40); return () => clearTimeout(wait); }, [turn]);
    const move = (e: PointerEvent) => { const r = box.current!.getBoundingClientRect(); setAt(Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100))); };
    const key = (e: KeyboardEvent) => { const by = { ArrowLeft: -2, ArrowRight: 2 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); setAt((n) => Math.min(100, Math.max(0, n + by))); } };
    return <div className="pe-compare" ref={box}>
        <canvas ref={canvas} style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
        {at > 12 && <span className="pe-compare__name">{t('Before')}</span>}{at < 88 && <span className="pe-compare__name pe-compare__name--after">{t('After')}</span>}
        <div className="pe-compare__line" role="slider" tabIndex={0} aria-label={t('Compare side by side')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at)} style={{ left: at + '%' }} onKeyDown={key}
            onPointerDown={(e) => { e.stopPropagation(); if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.buttons & 1) { e.stopPropagation(); move(e); } }} onDoubleClick={(e) => { e.stopPropagation(); setAt(50); }}><i className="bx bx-move-horizontal" /></div>
    </div>;
}
