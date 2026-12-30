import { useEffect, useRef, useState } from 'react';
import type { ReactNode, PointerEvent } from 'react';
import { t } from './i18n.ts';
import { curveTable } from '../core/render.ts';

export function Slider({ label, value, min = -100, max = 100, step = 1, base = 0, track, onChange }: { label: string; value: number; min?: number; max?: number; step?: number; base?: number; track?: string; onChange: (value: number, done: boolean) => void }) {
    const [typed, setTyped] = useState<string | null>(null), digits = step >= 1 ? 0 : step >= .1 ? 1 : 2;
    const at = (v: number) => (v - min) / (max - min) * 100, low = Math.min(at(value), at(base));
    const finish = () => { if (typed !== null) { const n = Number(typed.replace(',', '.')); if (typed.trim() && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)), true); } setTyped(null); };
    return (
        <div className="pe-slider">
            <button type="button" className="pe-slider__label" tabIndex={-1} title={t('Double-click to reset')} onDoubleClick={() => onChange(base, true)}>{label}</button>
            <input className="pe-slider__value" aria-label={label} value={typed ?? (value > 0 && min < 0 ? '+' : '') + value.toFixed(digits)} onFocus={(e) => { setTyped(String(value)); e.target.select(); }} onChange={(e) => setTyped(e.target.value)} onBlur={finish} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }} />
            <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--from': `${low}%`, '--to': `${Math.max(at(value), at(base))}%`, ...(track ? { '--track': track } : {}) } as never}
                onChange={(e) => onChange(Number(e.target.value), false)} onPointerUp={(e) => onChange(Number(e.currentTarget.value), true)} onKeyUp={(e) => onChange(Number(e.currentTarget.value), true)} onDoubleClick={() => onChange(base, true)} />
        </div>
    );
}

/** Two ends of a range on one track. */
export function Range({ label, low, high, min = 0, max = 100, track, onChange }: { label: string; low: number; high: number; min?: number; max?: number; track?: string; onChange: (low: number, high: number, done: boolean) => void }) {
    const at = (v: number) => (v - min) / (max - min) * 100, put = (end: 0 | 1, v: number, done: boolean) => (end ? onChange(low, Math.max(low, v), done) : onChange(Math.min(high, v), high, done));
    const thumb = (end: 0 | 1) => <input type="range" aria-label={`${label}, ${t(end ? 'To' : 'From')}`} min={min} max={max} value={end ? high : low} onChange={(e) => put(end, Number(e.target.value), false)} onPointerUp={(e) => put(end, Number(e.currentTarget.value), true)} onKeyUp={(e) => put(end, Number(e.currentTarget.value), true)} />;
    return <div className="pe-slider pe-range"><button type="button" className="pe-slider__label" tabIndex={-1} title={t('Double-click to reset')} onDoubleClick={() => onChange(min, max, true)}>{label}</button><span className="pe-range__value">{low} - {high}</span>
        <div className="pe-range__track" style={{ '--from': `${at(low)}%`, '--to': `${at(high)}%`, ...(track ? { '--track': track } : {}) } as never}>{thumb(0)}{thumb(1)}</div></div>;
}

export function Section({ title, edited, open: start = false, onReset, extra, children }: { title: string; edited?: boolean; open?: boolean; onReset?: () => void; /** Tools beside the reset. */ extra?: ReactNode; children: ReactNode }) {
    const [open, setOpen] = useState(start);
    return (
        <section className={`pe-section${open ? ' is-open' : ''}`}>
            <header><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><i className="bx bx-chevron-right" />{title}{edited && <span className="pe-dot" />}</button>
                {extra}{edited && onReset && <button type="button" className="pe-tool" title={t('Reset')} aria-label={t('Reset {name}', { name: title })} onClick={onReset}><i className="bx bx-reset" /></button>}</header>
            {open && <div className="pe-section__body">{children}</div>}
        </section>
    );
}

export function Curve({ points, color, onChange }: { points: number[][]; color: string; onChange: (points: number[][], done: boolean) => void }) {
    const svg = useRef<SVGSVGElement>(null), held = useRef(-1), latest = useRef(points); latest.current = points;
    const at = (e: PointerEvent) => { const r = svg.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))]; };
    const down = (e: PointerEvent) => {
        const p = at(e); let list = points, i = points.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < .06);
        if (i < 0) { list = [...points, p].sort((a, b) => a[0] - b[0]); i = list.indexOf(p); onChange(list, false); }
        held.current = i; svg.current!.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
        const i = held.current, list = latest.current; if (i < 0) return;
        const p = at(e), low = i ? list[i - 1][0] + .01 : 0, high = i < list.length - 1 ? list[i + 1][0] - .01 : 1;
        onChange(list.map((q, k) => (k === i ? [Math.min(high, Math.max(low, p[0])), p[1]] : q)), false);
    };
    const path = curvePath(points);
    return (
        <svg ref={svg} className="pe-curve" viewBox="0 0 100 100" onPointerDown={down} onPointerMove={move} onPointerUp={() => { if (held.current >= 0) { held.current = -1; onChange(latest.current, true); } }}>
            <path className="pe-curve__grid" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100M0 100L100 0" /><path d={path} stroke={color} fill="none" strokeWidth="1.6" />
            {points.map((p, i) => <circle key={i} cx={p[0] * 100} cy={100 - p[1] * 100} r="2.6" fill={color} onDoubleClick={(e) => { e.stopPropagation(); if (i && i < points.length - 1) onChange(points.filter((_, k) => k !== i), true); }} />)}
        </svg>
    );
}
const curvePath = (points: number[][]) => [...curveTable(points, 65)].map((y, i) => `${i ? 'L' : 'M'}${(i / 64 * 100).toFixed(2)} ${(100 - y * 100).toFixed(2)}`).join('');

export function Wheel({ label, hue, sat, onChange }: { label: string; hue: number; sat: number; onChange: (hue: number, sat: number, done: boolean) => void }) {
    const box = useRef<HTMLDivElement>(null), a = hue * Math.PI / 180;
    const pick = (e: PointerEvent, done: boolean) => { const r = box.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; onChange(Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360), Math.round(Math.min(1, Math.hypot(x, y)) * 100), done); };
    return <div className="pe-wheel"><div ref={box} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e, false); }} onPointerMove={(e) => { if (e.buttons) pick(e, false); }} onPointerUp={(e) => pick(e, true)} onDoubleClick={() => onChange(0, 0, true)}><i style={{ left: `${50 + Math.cos(a) * sat / 2}%`, top: `${50 + Math.sin(a) * sat / 2}%` }} /></div><span>{label}</span></div>;
}

export function Histogram({ data }: { data: ImageData | null }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const c = canvas.current!.getContext('2d')!; c.clearRect(0, 0, 256, 80);
        if (!data) return;
        const bins = [0, 1, 2].map(() => new Float32Array(256));
        for (let i = 0; i < data.data.length; i += 4) for (let k = 0; k < 3; k++) bins[k][data.data[i + k]]++;
        const top = Math.max(1, ...bins.flatMap((b) => [...b.slice(2, 254)])); c.globalCompositeOperation = 'screen';
        bins.forEach((b, k) => { c.fillStyle = ['#d8453f', '#48a860', '#4478d8'][k]; c.beginPath(); c.moveTo(0, 80); b.forEach((n, x) => c.lineTo(x, 80 - Math.min(1, Math.sqrt(n / top)) * 76)); c.lineTo(255, 80); c.fill(); }); c.globalCompositeOperation = 'source-over';
    }, [data]);
    return <canvas ref={canvas} className="pe-histogram" width="256" height="80" aria-label={t('Histogram')} />;
}

export function Dialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => { ref.current?.showModal(); }, []);
    return <dialog ref={ref} className="pe-dialog" onClose={onClose} onKeyDown={(e) => e.stopPropagation()}><header><h2>{title}</h2><button type="button" className="pe-tool" aria-label={t('Close')} onClick={() => ref.current?.close()}><i className="bx bx-x" /></button></header><div className="pe-dialog__body">{children}</div><footer>{footer}</footer></dialog>;
}
