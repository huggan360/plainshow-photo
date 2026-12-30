// The photo's depth as a solid relief: with the lights in it, or with the part of it that is sharp or free of mist.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from './i18n.ts';
import { cast, dragged, near, turned } from '../core/mesh.ts';
import { NEAR_FAR, Relief } from '../core/relief.ts';
import type { P3, Turn, World } from '../core/mesh.ts';
export type MeshLight = { at: P3; color: string; off: boolean; /** What it points at, and half the angle it opens to. */ aim?: P3; opens?: number };
/** What lies between two depths, drawn as a glass box. `at` is where its handle is. */
export type Zone = { kind: 'sharp' | 'mist'; at: number; from: number; to: number; strength: number };
const FRONT: Turn = { yaw: 0, pitch: 0 }, ANGLE: Turn = { yaw: .6, pitch: .45 };
// A cube with the side that is looked at filled in.
const FACES = { front: 'M3 8h9v9H3z', top: 'M3 8l4-4h9l-4 4z', side: 'M12 8l4-4v9l-4 4z' }, VIEWS: [string, Turn, (keyof typeof FACES)[]][] = [['Over the photo', FRONT, ['front']], ['From the side', { yaw: 1.45, pitch: .12 }, ['side']], ['From above', { yaw: 0, pitch: 1.4 }, ['top']], ['At an angle', ANGLE, ['front', 'top', 'side']]];
export function Mesh({ world: m, lights = [], chosen = 0, plain = false, zone, width, height, colors, onLight, onAim, onChoose, onZone, onAgain, onClose }: { world: World; lights?: MeshLight[]; chosen?: number; /** Without rays: clouds. */ plain?: boolean; zone?: Zone; width: number; height: number; /** The photo, small, to color the relief with. */ colors: () => ImageData;
    onLight?: (at: P3, deep: boolean, done: boolean) => void; onAim?: (at: P3, done: boolean) => void; onChoose?: (i: number) => void; onZone?: (at: number, done: boolean) => void; onAgain?: () => void; onClose: () => void }) {
    const canvas = useRef<HTMLCanvasElement>(null), solid = useRef<HTMLCanvasElement>(null), relief = useRef<Relief | null>(null), [byDepth, setByDepth] = useState(!zone), [turn, setTurn] = useState<Turn>(ANGLE), [count, setCount] = useState(60), [detail, setDetail] = useState(40), turning = turn.yaw !== 0 || turn.pitch !== 0, size = turning ? .78 : 1;
    const drag = useRef<{ x: number; y: number; turn: Turn; light: P3 | null; aim: P3 | null; zone: number | null } | null>(null), light = lights[chosen], key = light && !light.off && !plain ? light.at.join() : '', aimed = light?.aim && light.opens ? [...light.aim, light.opens].join() : '', rays = useMemo(() => { const a = aimed ? aimed.split(',').map(Number) : null; return key ? cast(m, key.split(',').map(Number) as P3, count, a && { at: a.slice(0, 3) as P3, opens: a[3] }) : []; }, [m, key, count, aimed]);
    const place = (p: P3): [number, number] => { const [x, y] = turned(p, turn); return [width / 2 + x * size * height, height / 2 + y * size * height]; }, knob = (z: Zone): P3 => [0, -.5, z.at];
    useEffect(() => { try { relief.current = new Relief(solid.current!); } catch { relief.current = null; } return () => { relief.current?.dispose(); relief.current = null; }; }, []);
    useEffect(() => { relief.current?.load(m, colors()); }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const c = canvas.current!, k = Math.min(2, devicePixelRatio || 1); c.width = Math.round(width * k); c.height = Math.round(height * k); const g = c.getContext('2d')!, accent = getComputedStyle(c).getPropertyValue('--ps-accent').trim() || '#ff5a1f'; g.scale(k, k);
        relief.current?.draw({ width, height, scale: k, size, turn, lines: 16 + detail * 1.1, byDepth: byDepth ? 1 : 0, solid: turning, zone });
        if (zone && turning) {
            const h = m.aspect / 2, frame = (d: number) => ([[-h, -.5, d], [h, -.5, d], [h, .5, d], [-h, .5, d]] as P3[]).map(place), panes = (zone.kind === 'sharp' ? [zone.from, zone.to] : [zone.at]).map(frame);
            g.strokeStyle = accent; g.lineJoin = 'round';
            for (const f of panes) { g.beginPath(); f.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.globalAlpha = .06; g.fillStyle = accent; g.fill(); g.globalAlpha = .9; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1; }
            if (panes[1]) { g.lineWidth = 1; g.globalAlpha = .6; g.beginPath(); panes[0].forEach((p, i) => { g.moveTo(...p); g.lineTo(...panes[1][i]); }); g.stroke(); g.globalAlpha = 1; }
            const [x, y] = place(knob(zone)); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = accent; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
        }
        const line = (a: P3, b: P3) => { g.moveTo(...place(a)); g.lineTo(...place(b)); }, stroke = (color: string, w: number, a: number, draw: () => void) => { g.strokeStyle = color; g.lineWidth = w; g.globalAlpha = a; g.beginPath(); draw(); g.stroke(); g.globalAlpha = 1; };
        const color = light?.color ?? '#fff';
        stroke(color, 1, .28, () => { for (const r of rays) if (!r.hit) line(r.out ?? r.from, r.to); }); stroke(color, 1, .75, () => { for (const r of rays) if (r.hit) line(r.out ?? r.from, r.to); }); stroke('#fff', 1, .4, () => { for (const r of rays) if (r.on) line(r.to, r.on); });
        g.fillStyle = '#fff'; g.beginPath(); for (const r of rays) if (r.hit) { const [x, y] = place(r.to); g.moveTo(x + 1.8, y); g.arc(x, y, 1.8, 0, 7); } g.fill();
        if (turning) lights.forEach((l, i) => {
            const [x, y] = place(l.at), R = i === chosen ? 11 : 8, under: P3 = [l.at[0], l.at[1], near(m, l.at[0], l.at[1])], [ux, uy] = place(under); g.globalAlpha = l.off ? .4 : 1;
            // Straight on to what is behind or in front of it: how far it hangs from there.
            g.setLineDash([3, 4]); g.strokeStyle = '#fff9'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(ux, uy); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(ux, uy, 3, 0, 7); g.fillStyle = '#fff'; g.fill();
            if (l.aim) { const [ax, ay] = place(l.aim); g.strokeStyle = '#000a'; g.lineWidth = 4; g.beginPath(); g.moveTo(x, y); g.lineTo(ax, ay); g.stroke(); g.strokeStyle = l.color; g.lineWidth = 2; g.stroke(); if (i === chosen) { g.beginPath(); g.arc(ax, ay, 7, 0, 7); g.fillStyle = '#0008'; g.fill(); g.strokeStyle = '#fff'; g.stroke(); g.beginPath(); g.arc(ax, ay, 2, 0, 7); g.fillStyle = '#fff'; g.fill(); } }
            const ball = g.createRadialGradient(x - R * .35, y - R * .35, 1, x, y, R); ball.addColorStop(0, '#fff'); ball.addColorStop(.55, l.color); ball.addColorStop(1, l.color); g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = ball; g.fill(); g.lineWidth = i === chosen ? 2 : 1.2; g.strokeStyle = i === chosen ? '#fff' : '#000a'; g.stroke(); g.globalAlpha = 1; });
    });
    const at = (e: React.PointerEvent): [number, number] => { const r = canvas.current!.getBoundingClientRect(); return [(e.clientX - r.left) * width / r.width, (e.clientY - r.top) * height / r.height]; }, clip = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
    const down = (e: React.PointerEvent) => {
        if (e.button) return; e.stopPropagation(); const [x, y] = at(e), far = (p: P3) => { const [a, b] = place(p); return Math.hypot(a - x, b - y); }, hit = lights.map((l, i) => [far(l.at), i]).sort((a, b) => a[0] - b[0])[0], aim = light?.aim && far(light.aim) < 18 && far(light.aim) < (hit?.[0] ?? 99) ? light.aim : null, i = !aim && hit && hit[0] < 22 ? hit[1] : -1; if (i >= 0) onChoose?.(i);
        drag.current = { x, y, turn, light: i >= 0 ? lights[i].at : null, aim, zone: zone && far(knob(zone)) < 24 ? zone.at : null }; e.currentTarget.setPointerCapture(e.pointerId);
    };
    const move = (e: React.PointerEvent, done: boolean) => {
        const d = drag.current; if (!d) return; e.stopPropagation(); const [x, y] = at(e), dx = x - d.x, dy = y - d.y, by = dragged(dx / height / size, dy / height / size, turn); if (done) drag.current = null;
        const to = (p: P3): P3 => [clip(p[0] + by[0], -m.aspect / 2, m.aspect / 2), clip(p[1] + by[1], -.5, .5), clip(p[2] + by[2], 0, .995)];
        if (d.aim) onAim?.(to(d.aim), done);
        else if (d.light) onLight?.(to(d.light), Math.abs(by[2]) > 1e-3, done);
        // It only goes along the depth, so the whole move counts, however little of the depth is seen.
        else if (d.zone !== null) { const a = place([0, -.5, 0]), b = place([0, -.5, 1]), ux = b[0] - a[0], uy = b[1] - a[1]; onZone?.(clip(d.zone + (dx * ux + dy * uy) / Math.max(ux * ux + uy * uy, 1), 0, 1), done); }
        else setTurn({ yaw: clip(d.turn.yaw + dx * .008, -1.57, 1.57), pitch: clip(d.turn.pitch + dy * .008, -.6, 1.5) });
    };
    return <div className={`pe-mesh${turning ? ' is-turning' : ''}`} data-rays={rays.length} data-hits={rays.filter((r) => r.hit).length}>
        <canvas ref={solid} className="pe-mesh__solid" /><canvas ref={canvas} className="pe-mesh__top" onPointerDown={down} onPointerMove={(e) => move(e, false)} onPointerUp={(e) => move(e, true)} onPointerCancel={(e) => move(e, true)} />
        {byDepth && <div className="pe-mesh__scale" style={{ background: `linear-gradient(0deg, ${NEAR_FAR.map((c) => `rgb(${c.join(' ')})`).join()})` }}>{lights.map((l, i) => <i key={i} className={i === chosen ? 'is-active' : ''} style={{ bottom: `${l.at[2] * 100}%`, background: l.color }} />)}{zone && <b style={{ bottom: `${zone.from * 100}%`, height: `${(Math.min(1, zone.to) - zone.from) * 100}%` }} />}</div>}
        <div className="pe-mesh__bar" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>{VIEWS.map(([name, v, faces]) => <button type="button" key={name} title={t(name)} aria-label={t(name)} aria-pressed={turn.yaw === v.yaw && turn.pitch === v.pitch} onClick={() => setTurn(v)}><svg viewBox="1 2 17 17" width="20" height="20">{Object.entries(FACES).map(([f, d]) => <path key={f} d={d} fill={faces.includes(f as never) ? 'currentColor' : 'none'} fillOpacity={faces.length > 1 ? .45 : 1} stroke="currentColor" strokeLinejoin="round" />)}</svg></button>)}
            <span className="pe-mesh__gap" /><button type="button" title={t('Depth in colors')} aria-label={t('Depth in colors')} aria-pressed={byDepth} onClick={() => setByDepth(!byDepth)}><i className="bx bx-palette" /></button>{onAgain && <button type="button" title={t('Measure the depth again')} aria-label={t('Measure the depth again')} onClick={onAgain}><i className="bx bx-refresh" /></button>}<span className="pe-mesh__gap" />
            {lights.length > 0 && !plain && <label title={t('Rays shown')}><i className="bx bx-sun" /><input type="range" aria-label={t('Rays shown')} min={0} max={300} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>}
            <label title={t('Mesh detail')}><i className="bx bx-grid-alt" /><input type="range" aria-label={t('Mesh detail')} min={0} max={100} value={detail} onChange={(e) => setDetail(Number(e.target.value))} /></label>
            <button type="button" title={t('Close')} aria-label={t('Close')} onClick={onClose}><i className="bx bx-x" /></button></div>
    </div>;
}
