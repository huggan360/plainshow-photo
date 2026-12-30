// The photo's depth as a relief: with the rays of a light, or with the part of it that is sharp or free of mist.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from './i18n.ts';
import { cast, dragged, near, turned } from '../core/mesh.ts';
import type { P3, Turn, World } from '../core/mesh.ts';
export type MeshLight = { at: P3; color: string; off: boolean };
/** What lies between two depths, drawn as a glass box. `at` is where its handle is. */
export type Zone = { kind: 'sharp' | 'mist'; at: number; from: number; to: number; strength: number };
const FRONT: Turn = { yaw: 0, pitch: 0 }, ANGLE: Turn = { yaw: .6, pitch: .45 };
// A cube with the side that is looked at filled in.
const FACES = { front: 'M3 8h9v9H3z', top: 'M3 8l4-4h9l-4 4z', side: 'M12 8l4-4v9l-4 4z' }, VIEWS: [string, Turn, (keyof typeof FACES)[]][] = [['Over the photo', FRONT, ['front']], ['From the side', { yaw: 1.45, pitch: .12 }, ['side']], ['From above', { yaw: 0, pitch: 1.4 }, ['top']], ['At an angle', ANGLE, ['front', 'top', 'side']]];
export function Mesh({ world: m, lights = [], chosen = 0, zone, width, height, colors, onLight, onChoose, onZone, onClose }: { world: World; lights?: MeshLight[]; chosen?: number; zone?: Zone; width: number; height: number; /** The photo, small, to color the relief with. */ colors: () => ImageData;
    onLight?: (at: P3, deep: boolean, done: boolean) => void; onChoose?: (i: number) => void; onZone?: (at: number, done: boolean) => void; onClose: () => void }) {
    const canvas = useRef<HTMLCanvasElement>(null), [turn, setTurn] = useState<Turn>(ANGLE), [count, setCount] = useState(120), [detail, setDetail] = useState(50), turning = turn.yaw !== 0 || turn.pitch !== 0, size = turning ? .78 : 1;
    const drag = useRef<{ x: number; y: number; turn: Turn; light: P3 | null; zone: number | null } | null>(null), light = lights[chosen], key = light && !light.off ? light.at.join() : '', rays = useMemo(() => (key ? cast(m, key.split(',').map(Number) as P3, count) : []), [m, key, count]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const photo = useMemo(() => (turning ? colors() : null), [turning, m]);
    const place = (p: P3): [number, number] => { const [x, y] = turned(p, turn); return [width / 2 + x * size * height, height / 2 + y * size * height]; }, knob = (z: Zone): P3 => [0, -.5, z.at];
    useEffect(() => {
        const c = canvas.current!, k = Math.min(2, devicePixelRatio || 1); c.width = Math.round(width * k); c.height = Math.round(height * k); const g = c.getContext('2d')!, accent = getComputedStyle(c).getPropertyValue('--ps-accent').trim() || '#ff5a1f'; g.scale(k, k);
        g.fillStyle = turning ? '#101418' : '#0007'; g.fillRect(0, 0, width, height);
        const across = Math.round(24 + detail * .96), down = Math.max(8, Math.round(across / m.aspect)), all: P3[] = [], on: [number, number][] = [], within = (d: number) => !zone || (d >= zone.from && d <= zone.to);
        for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const x = (i / across - .5) * m.aspect, y = j / down - .5, p: P3 = [x, y, near(m, x, y)]; all.push(p); on.push(place(p)); }
        const row = across + 1, joined = (a: number, b: number) => Math.abs(all[a][2] - all[b][2]) < 4 / across + .02;
        if (photo) { // solid, from the back to the front
            const cells: [number, number][] = []; for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) { const a = j * row + i; if (joined(a, a + 1) && joined(a, a + row) && joined(a, a + row + 1)) cells.push([a, turned(all[a], turn)[2]]); }
            cells.sort((a, b) => a[1] - b[1]);
            const fill = (to: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, some: [number, number][], lines: string) => { to.lineWidth = .6; for (const [a] of some) {
                const px = Math.min(photo.height - 1, Math.floor((all[a][1] + .5) * photo.height)) * photo.width + Math.min(photo.width - 1, Math.floor((all[a][0] / m.aspect + .5) * photo.width)), air = zone?.kind === 'mist' ? Math.min(.92, Math.max(0, (zone.at - all[a][2]) / Math.max(zone.at, .05)) ** .7 * (.35 + zone.strength * .6)) : 0;
                to.fillStyle = `rgb(${[0, 1, 2].map((n) => Math.round(photo.data[px * 4 + n] * (1 - air) + 226 * air)).join(' ')})`; to.beginPath(); to.moveTo(...on[a]); to.lineTo(...on[a + 1]); to.lineTo(...on[a + row + 1]); to.lineTo(...on[a + row]); to.closePath(); to.fill(); to.strokeStyle = lines || to.fillStyle; to.stroke(); } };
            if (zone?.kind === 'sharp') { // what is out of focus looks it
                const soft = (some: [number, number][]) => { if (!some.length) return; const o = new OffscreenCanvas(c.width, c.height), to = o.getContext('2d')!; to.scale(k, k); fill(to, some, ''); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.filter = `blur(${(2.5 + zone.strength * 4) * k}px)`; g.drawImage(o, 0, 0); g.restore(); };
                soft(cells.filter(([a]) => all[a][2] < zone.from)); fill(g, cells.filter(([a]) => within(all[a][2])), '#ffffff40'); soft(cells.filter(([a]) => all[a][2] > zone.to));
            } else fill(g, cells, '#5fd0ff55');
        } else for (let step = 0; step < 5; step++) for (const inside of zone ? [false, true] : [true]) { // what is near is drawn brighter
            g.beginPath(); for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const a = j * row + i; if (Math.min(4, Math.floor(all[a][2] * 5)) !== step || within(all[a][2]) !== inside) continue; if (i < across && joined(a, a + 1)) { g.moveTo(...on[a]); g.lineTo(...on[a + 1]); } if (j < down && joined(a, a + row)) { g.moveTo(...on[a]); g.lineTo(...on[a + row]); } }
            g.lineWidth = zone && inside ? 1.1 : .7; g.strokeStyle = zone && inside ? accent : `rgb(95 208 255 / ${(.3 + step * .14) * (inside ? 1 : .6)})`; g.stroke();
        }
        if (zone && turning) {
            const h = m.aspect / 2, frame = (d: number) => ([[-h, -.5, d], [h, -.5, d], [h, .5, d], [-h, .5, d]] as P3[]).map(place), panes = (zone.kind === 'sharp' ? [zone.from, zone.to] : [zone.at]).map(frame);
            g.strokeStyle = accent; g.shadowColor = accent; g.lineJoin = 'round';
            for (const f of panes) { g.beginPath(); f.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.shadowBlur = 0; g.globalAlpha = .05; g.fillStyle = accent; g.fill(); g.globalAlpha = 1; g.shadowBlur = 16 * k; g.lineWidth = 2; g.stroke(); }
            if (panes[1]) { g.lineWidth = 1; g.globalAlpha = .6; g.beginPath(); panes[0].forEach((p, i) => { g.moveTo(...p); g.lineTo(...panes[1][i]); }); g.stroke(); g.globalAlpha = 1; }
            g.shadowBlur = 0; const [x, y] = place(knob(zone)); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = accent; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
        }
        const line = (a: P3, b: P3) => { g.moveTo(...place(a)); g.lineTo(...place(b)); };
        g.setLineDash([3, 4]); g.lineWidth = 1; g.strokeStyle = '#ffd23f80'; g.beginPath(); for (const r of rays) if (r.out) line(r.from, r.out); g.stroke(); g.setLineDash([]);
        g.strokeStyle = '#ffd23f50'; g.beginPath(); for (const r of rays) if (!r.hit && (!r.out || r.out !== r.to)) line(r.out ?? r.from, r.to); g.stroke();
        g.strokeStyle = '#ffd23f'; g.lineWidth = 1.2; g.beginPath(); for (const r of rays) if (r.hit) line(r.out ?? r.from, r.to); g.stroke();
        g.strokeStyle = '#ff5fa2'; g.beginPath(); for (const r of rays) if (r.on) line(r.to, r.on); g.stroke();
        g.fillStyle = '#fff'; g.beginPath(); for (const r of rays) if (r.hit) { const [x, y] = place(r.to); g.moveTo(x + 2.4, y); g.arc(x, y, 2.4, 0, 7); } g.fill();
        if (turning) lights.forEach((l, i) => { const [x, y] = place(l.at); g.beginPath(); g.arc(x, y, i === chosen ? 10 : 7, 0, 7); g.globalAlpha = l.off ? .4 : 1; g.fillStyle = l.color; g.fill(); g.lineWidth = 3; g.strokeStyle = '#000a'; g.stroke(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); g.globalAlpha = 1; });
    });
    const at = (e: React.PointerEvent): [number, number] => { const r = canvas.current!.getBoundingClientRect(); return [(e.clientX - r.left) * width / r.width, (e.clientY - r.top) * height / r.height]; }, clip = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
    const down = (e: React.PointerEvent) => {
        if (e.button) return; e.stopPropagation(); const [x, y] = at(e), far = (p: P3) => { const [a, b] = place(p); return Math.hypot(a - x, b - y); }, hit = lights.map((l, i) => [far(l.at), i]).sort((a, b) => a[0] - b[0])[0], i = hit && hit[0] < 22 ? hit[1] : -1; if (i >= 0) onChoose?.(i);
        drag.current = { x, y, turn, light: i >= 0 ? lights[i].at : null, zone: zone && far(knob(zone)) < 24 ? zone.at : null }; e.currentTarget.setPointerCapture(e.pointerId);
    };
    const move = (e: React.PointerEvent, done: boolean) => {
        const d = drag.current; if (!d) return; e.stopPropagation(); const [x, y] = at(e), dx = x - d.x, dy = y - d.y, by = dragged(dx / height / size, dy / height / size, turn); if (done) drag.current = null;
        if (d.light) onLight?.([clip(d.light[0] + by[0], -m.aspect / 2, m.aspect / 2), clip(d.light[1] + by[1], -.5, .5), clip(d.light[2] + by[2], 0, .995)], Math.abs(by[2]) > 1e-3, done);
        // It only goes along the depth, so the whole move counts, however little of the depth is seen.
        else if (d.zone !== null) { const a = place([0, -.5, 0]), b = place([0, -.5, 1]), ux = b[0] - a[0], uy = b[1] - a[1]; onZone?.(clip(d.zone + (dx * ux + dy * uy) / Math.max(ux * ux + uy * uy, 1), 0, 1), done); }
        else setTurn({ yaw: clip(d.turn.yaw + dx * .008, -1.57, 1.57), pitch: clip(d.turn.pitch + dy * .008, -.6, 1.5) });
    };
    return <div className={`pe-mesh${turning ? ' is-turning' : ''}`} data-rays={rays.length} data-hits={rays.filter((r) => r.hit).length}>
        <canvas ref={canvas} onPointerDown={down} onPointerMove={(e) => move(e, false)} onPointerUp={(e) => move(e, true)} onPointerCancel={(e) => move(e, true)} />
        <div className="pe-mesh__bar" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>{VIEWS.map(([name, v, faces]) => <button type="button" key={name} title={t(name)} aria-label={t(name)} aria-pressed={turn.yaw === v.yaw && turn.pitch === v.pitch} onClick={() => setTurn(v)}><svg viewBox="1 2 17 17" width="20" height="20">{Object.entries(FACES).map(([f, d]) => <path key={f} d={d} fill={faces.includes(f as never) ? 'currentColor' : 'none'} fillOpacity={faces.length > 1 ? .45 : 1} stroke="currentColor" strokeLinejoin="round" />)}</svg></button>)}
            {lights.length > 0 && <label title={t('Rays shown')}><i className="bx bx-sun" /><input type="range" aria-label={t('Rays shown')} min={0} max={400} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>}
            <label title={t('Mesh detail')}><i className="bx bx-grid-alt" /><input type="range" aria-label={t('Mesh detail')} min={0} max={100} value={detail} onChange={(e) => setDetail(Number(e.target.value))} /></label>
            <button type="button" title={t('Close')} aria-label={t('Close')} onClick={onClose}><i className="bx bx-x" /></button></div>
    </div>;
}
