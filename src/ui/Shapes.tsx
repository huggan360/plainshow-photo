import type { PointerEvent } from 'react';
import type { MaskPart, Recipe, Settings } from '../core/recipe.ts';
import { fromSource } from '../core/render.ts';
import type { Spot } from '../core/render.ts';
import { t } from './i18n.ts';

type Point = [number, number];
type Picture = { recipe: Recipe; /** Of the original. */ size: [number, number]; /** Where the pointer is in the original. */ at: (e: { clientX: number; clientY: number }) => Point };
const n = (shape: Settings, key: string, other: number) => (typeof shape[key] === 'number' ? shape[key] as number : other);
/** Places in the original as places on the picture, which may be cropped, turned or bent. */
const onto = ({ recipe, size }: Picture) => (p: Point) => fromSource(recipe, size[0], size[1], ...p) as Point;
const line = (points: Point[], closed = false) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * 100).toFixed(3)} ${(y * 100).toFixed(3)}`).join('') + (closed ? 'Z' : '');

/** Something to drag on the picture. The last call has `done`, so one drag is one step to undo. */
function Handle({ at, name, icon, small, picture, onDrag, onPick }: { at: Point; name: string; icon?: string; small?: boolean; picture: Picture; onDrag: (to: Point, done: boolean) => void; onPick?: () => void }) {
    const held = (e: PointerEvent<HTMLButtonElement>) => e.currentTarget.hasPointerCapture(e.pointerId);
    return <button type="button" className={`pe-handle${small ? ' pe-handle--small' : ''}`} title={t(name)} aria-label={t(name)} style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }} onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); onPick?.(); }}
        onPointerMove={(e) => { if (held(e) && e.buttons) onDrag(picture.at(e), false); }}
        onPointerUp={(e) => { if (held(e)) onDrag(picture.at(e), true); }}>{icon && <i className={`bx ${icon}`} />}</button>;
}

/** The parts of the chosen mask that have a shape, drawn on the picture with handles to change them. */
export function Shapes({ parts, picture, onShape }: { parts: MaskPart[]; picture: Picture; onShape: (part: MaskPart, shape: Settings, done: boolean) => void }) {
    const to = onto(picture), aspect = picture.size[0] / picture.size[1], lines: { d: string; faint?: boolean }[] = [], handles = parts.flatMap((part) => {
        const s = part.shape, put = (next: Settings, done: boolean) => onShape(part, { ...s, ...next }, done), grip = (key: string, name: string, at: Point, drag: (p: Point, done: boolean) => void, icon?: string) => <Handle key={part.id + key} name={name} at={to(at)} icon={icon} small={!icon} picture={picture} onDrag={drag} />;
        if (part.kind === 'linear') {
            const a: Point = [n(s, 'x0', .5), n(s, 'y0', 0)], b: Point = [n(s, 'x1', .5), n(s, 'y1', .5)], mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            // The edges of the gradient lie across the line between its ends.
            const dx = (b[0] - a[0]) * aspect, dy = b[1] - a[1], long = Math.hypot(dx, dy) || 1, across = (p: Point): Point[] => [[p[0] - dy / long * 3 / aspect, p[1] + dx / long * 3], [p[0] + dy / long * 3 / aspect, p[1] - dx / long * 3]];
            lines.push({ d: line([to(a), to(b)]) }, { d: line(across(a).map(to)) }, { d: line(across(mid).map(to)), faint: true }, { d: line(across(b).map(to)) });
            return [grip('a', 'Full strength from here', a, (p, done) => put({ x0: p[0], y0: p[1] }, done)), grip('b', 'Fades out here', b, (p, done) => put({ x1: p[0], y1: p[1] }, done)),
                grip('m', 'Move the gradient', mid, (p, done) => { const x = p[0] - mid[0], y = p[1] - mid[1]; put({ x0: a[0] + x, y0: a[1] + y, x1: b[0] + x, y1: b[1] + y }, done); }, 'bx-move')];
        }
        if (part.kind === 'radial') {
            const c: Point = [n(s, 'x', .5), n(s, 'y', .5)], rx = n(s, 'rx', .3), ry = n(s, 'ry', .3), angle = n(s, 'angle', 0), cos = Math.cos(angle), sin = Math.sin(angle);
            const out = (u: number, v: number): Point => [c[0] + (cos * u - sin * v) / aspect, c[1] + sin * u + cos * v], back = (p: Point): Point => { const x = (p[0] - c[0]) * aspect, y = p[1] - c[1]; return [cos * x + sin * y, -sin * x + cos * y]; };
            const ring = (k: number) => line(Array.from({ length: 64 }, (_, i) => to(out(Math.cos(i / 32 * Math.PI) * rx * k, Math.sin(i / 32 * Math.PI) * ry * k))), true), inner = 1 - n(s, 'feather', .5);
            lines.push({ d: ring(1) }); if (inner > .03) lines.push({ d: ring(inner), faint: true });
            const wide = (p: Point, done: boolean) => put({ rx: Math.max(.01, Math.abs(back(p)[0])) }, done), tall = (p: Point, done: boolean) => put({ ry: Math.max(.01, Math.abs(back(p)[1])) }, done);
            return [grip('e', 'Width', out(rx, 0), wide), grip('w', 'Width', out(-rx, 0), wide), grip('s', 'Height', out(0, ry), tall), grip('n', 'Height', out(0, -ry), tall),
                grip('r', 'Turn', out(rx + .05, 0), (p, done) => put({ angle: Math.atan2(p[1] - c[1], (p[0] - c[0]) * aspect) }, done), 'bx-rotate-right'),
                grip('c', 'Move the gradient', c, (p, done) => put({ x: p[0], y: p[1] }, done), 'bx-move')];
        }
        if (part.kind === 'object' && Array.isArray(s.point)) return [grip('p', 'Drag to another object', s.point as Point, (p, done) => put({ point: p }, done), 'bx-pointer')];
        return [];
    });
    return <><svg className="pe-shapes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{lines.map((l, i) => <g key={i} className={l.faint ? 'is-faint' : ''}><path d={l.d} /><path d={l.d} /></g>)}</svg>{handles}</>;
}

/** Healed spots: a ring where something is covered, joined to the ring it is covered with. */
export function Spots({ spots, chosen, picture, onChoose, onSpots }: { spots: Spot[]; chosen: number; picture: Picture; onChoose: (index: number) => void; onSpots: (spots: Spot[], done: boolean) => void }) {
    const to = onto(picture), aspect = picture.size[0] / picture.size[1], ring = (x: number, y: number, r: number) => line(Array.from({ length: 40 }, (_, i) => to([x + Math.cos(i / 20 * Math.PI) * r / aspect, y + Math.sin(i / 20 * Math.PI) * r])), true);
    const put = (i: number, next: Partial<Spot>, done: boolean) => onSpots(spots.map((s, k) => (k === i ? { ...s, ...next } : s)), done);
    return <><svg className="pe-shapes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{spots.map((s, i) => { const all = i === chosen ? [ring(s.x, s.y, s.r), ring(s.sx, s.sy, s.r), line([to([s.sx, s.sy]), to([s.x, s.y])])] : [ring(s.x, s.y, s.r)]; return <g key={i} className={i === chosen ? '' : 'is-faint'}>{all.map((d, k) => [<path key={k} d={d} />, <path key={k + 'b'} d={d} />])}</g>; })}</svg>
        {spots.map((s, i) => <Handle key={i} small={i !== chosen} icon={i === chosen ? 'bx-band-aid' : undefined} name="Move the spot" at={to([s.x, s.y])} picture={picture} onPick={() => onChoose(i)} onDrag={(p, done) => put(i, { x: p[0], y: p[1] }, done)} />)}
        {spots[chosen] && <Handle small name="Take from here" at={to([spots[chosen].sx, spots[chosen].sy])} picture={picture} onDrag={(p, done) => put(chosen, { sx: Math.min(1, Math.max(0, p[0])), sy: Math.min(1, Math.max(0, p[1])) }, done)} />}</>;
}
