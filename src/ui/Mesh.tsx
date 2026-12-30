// The relief and the rays of the chosen light, over the photo or turned to be seen from the side.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from './i18n.ts';
import { cast, dragged, near, turned } from '../core/mesh.ts';
import type { P3, Turn, World } from '../core/mesh.ts';
export type MeshLight = { at: P3; color: string; off: boolean };
const FRONT: Turn = { yaw: 0, pitch: 0 }, VIEWS: [string, Turn][] = [['From the front', FRONT], ['From the side', { yaw: 1.45, pitch: .12 }], ['From above', { yaw: 0, pitch: 1.4 }], ['At an angle', { yaw: .6, pitch: .45 }]];
export function Mesh({ world: m, lights, chosen, turning, rays: count, detail, width, height, colors, onLight, onChoose }: { world: World; lights: MeshLight[]; chosen: number; turning: boolean; rays: number; detail: number; width: number; height: number; /** The photo, small, to color the relief with. */ colors: () => ImageData;
    onLight: (at: P3, deep: boolean, done: boolean) => void; onChoose: (i: number) => void }) {
    const canvas = useRef<HTMLCanvasElement>(null), [turn, setTurn] = useState<Turn>(VIEWS[3][1]), view = turning ? turn : FRONT, size = turning ? .78 : 1, drag = useRef<{ x: number; y: number; turn: Turn; light: P3 | null } | null>(null);
    const light = lights[chosen], key = light && !light.off ? light.at.join() : '', rays = useMemo(() => (key ? cast(m, key.split(',').map(Number) as P3, count) : []), [m, key, count]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const photo = useMemo(() => (turning ? colors() : null), [turning, m]);
    const place = (p: P3): [number, number] => { const [x, y] = turned(p, view); return [width / 2 + x * size * height, height / 2 + y * size * height]; };
    useEffect(() => {
        const c = canvas.current!, k = Math.min(2, devicePixelRatio || 1); c.width = Math.round(width * k); c.height = Math.round(height * k); const g = c.getContext('2d')!; g.scale(k, k);
        g.fillStyle = turning ? '#101418' : '#0007'; g.fillRect(0, 0, width, height);
        const across = Math.round(24 + detail * .96), down = Math.max(8, Math.round(across / m.aspect)), all: P3[] = [], on: [number, number][] = [];
        for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const x = (i / across - .5) * m.aspect, y = j / down - .5, p: P3 = [x, y, near(m, x, y)]; all.push(p); on.push(place(p)); }
        const row = across + 1, joined = (a: number, b: number) => Math.abs(all[a][2] - all[b][2]) < 4 / across + .02;
        if (photo) { // solid, from the back to the front
            const cells: [number, number][] = []; for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) { const a = j * row + i; if (joined(a, a + 1) && joined(a, a + row) && joined(a, a + row + 1)) cells.push([a, turned(all[a], view)[2]]); }
            cells.sort((a, b) => a[1] - b[1]); g.lineWidth = .6; g.strokeStyle = '#5fd0ff55';
            for (const [a] of cells) { const px = Math.min(photo.height - 1, Math.floor((all[a][1] + .5) * photo.height)) * photo.width + Math.min(photo.width - 1, Math.floor((all[a][0] / m.aspect + .5) * photo.width)); g.fillStyle = `rgb(${photo.data[px * 4]} ${photo.data[px * 4 + 1]} ${photo.data[px * 4 + 2]})`; g.beginPath(); g.moveTo(...on[a]); g.lineTo(...on[a + 1]); g.lineTo(...on[a + row + 1]); g.lineTo(...on[a + row]); g.closePath(); g.fill(); g.stroke(); }
        } else for (let near_ = 0; near_ < 5; near_++) { // what is near is drawn brighter
            g.beginPath(); for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const a = j * row + i; if (Math.min(4, Math.floor(all[a][2] * 5)) !== near_) continue; if (i < across && joined(a, a + 1)) { g.moveTo(...on[a]); g.lineTo(...on[a + 1]); } if (j < down && joined(a, a + row)) { g.moveTo(...on[a]); g.lineTo(...on[a + row]); } }
            g.lineWidth = .7; g.strokeStyle = `rgb(95 208 255 / ${.3 + near_ * .14})`; g.stroke();
        }
        const line = (a: P3, b: P3) => { g.moveTo(...place(a)); g.lineTo(...place(b)); };
        g.setLineDash([3, 4]); g.lineWidth = 1; g.strokeStyle = '#ffd23f80'; g.beginPath(); for (const r of rays) if (r.out) line(r.from, r.out); g.stroke(); g.setLineDash([]);
        g.strokeStyle = '#ffd23f50'; g.beginPath(); for (const r of rays) if (!r.hit && (!r.out || r.out !== r.to)) line(r.out ?? r.from, r.to); g.stroke();
        g.strokeStyle = '#ffd23f'; g.lineWidth = 1.2; g.beginPath(); for (const r of rays) if (r.hit) line(r.out ?? r.from, r.to); g.stroke();
        g.strokeStyle = '#ff5fa2'; g.beginPath(); for (const r of rays) if (r.on) line(r.to, r.on); g.stroke();
        g.fillStyle = '#fff'; g.beginPath(); for (const r of rays) if (r.hit) { const [x, y] = place(r.to); g.moveTo(x + 2.4, y); g.arc(x, y, 2.4, 0, 7); } g.fill();
        if (turning) lights.forEach((l, i) => { const [x, y] = place(l.at); g.beginPath(); g.arc(x, y, i === chosen ? 10 : 7, 0, 7); g.globalAlpha = l.off ? .4 : 1; g.fillStyle = l.color; g.fill(); g.lineWidth = 3; g.strokeStyle = '#000a'; g.stroke(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); g.globalAlpha = 1; });
    });
    const at = (e: React.PointerEvent): [number, number] => { const r = canvas.current!.getBoundingClientRect(); return [(e.clientX - r.left) * width / r.width, (e.clientY - r.top) * height / r.height]; };
    const move = (e: React.PointerEvent, done: boolean) => {
        const d = drag.current; if (!d) return; e.stopPropagation(); const [x, y] = at(e), dx = x - d.x, dy = y - d.y; if (done) drag.current = null;
        if (d.light) { const by = dragged(dx / height / size, dy / height / size, view), clip = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)); onLight([clip(d.light[0] + by[0], -m.aspect / 2, m.aspect / 2), clip(d.light[1] + by[1], -.5, .5), clip(d.light[2] + by[2], 0, .995)], Math.abs(by[2]) > 1e-3, done); }
        else setTurn({ yaw: Math.min(1.57, Math.max(-1.57, d.turn.yaw + dx * .008)), pitch: Math.min(1.5, Math.max(-.6, d.turn.pitch + dy * .008)) });
    };
    return <div className={`pe-mesh${turning ? ' is-turning' : ''}`} data-rays={rays.length} data-hits={rays.filter((r) => r.hit).length}>
        <canvas ref={canvas} onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); const [x, y] = at(e), hit = lights.map((l, i) => { const p = place(l.at); return [Math.hypot(p[0] - x, p[1] - y), i]; }).sort((a, b) => a[0] - b[0])[0]; const i = hit && hit[0] < 22 ? hit[1] : -1; if (i >= 0) onChoose(i); drag.current = { x, y, turn, light: i >= 0 ? lights[i].at : null }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => move(e, false)} onPointerUp={(e) => move(e, true)} onPointerCancel={(e) => move(e, true)} />
        {turning && <div className="pe-mesh__views" onPointerDown={(e) => e.stopPropagation()}>{VIEWS.map(([name, v]) => <button type="button" key={name} aria-pressed={turn.yaw === v.yaw && turn.pitch === v.pitch} onClick={() => setTurn(v)}>{t(name)}</button>)}</div>}
    </div>;
}
