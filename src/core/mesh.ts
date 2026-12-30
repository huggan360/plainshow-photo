// The photo as a relief, to look at: what the depth map says stands where, and where the rays of a light land.
// A point is [x, y, d]: from the middle of the picture in its heights, and nearness from 0 to 1. As d is one over the
// distance, straight lines in the world are straight here too, and seen from the front it covers the photo exactly.
export type P3 = [number, number, number];
type Map8 = { data: Uint8Array; width: number; height: number; fine?: Uint8Array };
export type World = { w: number; h: number; aspect: number; d: Float32Array; shine: Uint8Array | null };
/** Added to nearness so that nothing is infinitely far away, as in the shaders. */
const B = .04;
export function world(depth: Map8, surface: Map8 | null, aspect: number, source: (u: number, v: number) => [number, number]): World {
    const w = 360, h = Math.max(8, Math.round(w / aspect)), d = new Float32Array(w * h), shine = surface && new Uint8Array(w * h);
    const read = (m: Map8, x: number, y: number) => Math.min(m.height - 1, Math.max(0, Math.floor(y * m.height))) * m.width + Math.min(m.width - 1, Math.max(0, Math.floor(x * m.width)));
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const [x, y] = source((i + .5) / w, (j + .5) / h), k = read(depth, x, y); d[j * w + i] = depth.fine ? (depth.data[k] * 256 + depth.fine[k]) / 65535 : depth.data[k] / 255;
        if (shine) { const s = surface.data[read(surface, x, y)]; shine[j * w + i] = (s & 127) * 2; }
    }
    return { w, h, aspect, d: firm(d, w, h), shine };
}
/** At an outline the map runs from one thing to the other. Each point there goes to the one it is closest to. A steep but even slope is left alone. */
function firm(d: Float32Array, w: number, h: number): Float32Array {
    const out = d.slice(), R = 3; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        let low = 9, high = -9, step = 0; const v = d[j * w + i]; for (let y = Math.max(0, j - R); y <= Math.min(h - 1, j + R); y++) for (let x = Math.max(0, i - R); x <= Math.min(w - 1, i + R); x++) { const e = d[y * w + x]; if (e < low) low = e; if (e > high) high = e; if (x > i - R && x > 0) step = Math.max(step, Math.abs(e - d[y * w + x - 1])); if (y > j - R && y > 0) step = Math.max(step, Math.abs(e - d[(y - 1) * w + x])); }
        if (high - low > .09 && step > (high - low) * .34) { const up = v - low > high - v; let sum = 0, n = 0; for (let y = Math.max(0, j - R); y <= Math.min(h - 1, j + R); y++) for (let x = Math.max(0, i - R); x <= Math.min(w - 1, i + R); x++) { const e = d[y * w + x]; if (up ? e > high - (high - low) * .25 : e < low + (high - low) * .25) { sum += e; n++; } } out[j * w + i] = n ? sum / n : v; }
    }
    // The middle one of each nine takes the teeth off the outlines.
    const even = out.slice(), nine = new Float32Array(9); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { let n = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) nine[n++] = out[(j + y) * w + i + x]; even[j * w + i] = nine.sort()[4]; }
    return even;
}
const cell = (m: World, x: number, y: number) => Math.min(m.h - 1, Math.max(0, Math.floor((y + .5) * m.h))) * m.w + Math.min(m.w - 1, Math.max(0, Math.floor((x / m.aspect + .5) * m.w)));
/** Nearness at a place, even between the points of the map. */
export function near(m: World, x: number, y: number): number {
    const u = Math.min(m.w - 1.001, Math.max(0, (x / m.aspect + .5) * m.w - .5)), v = Math.min(m.h - 1.001, Math.max(0, (y + .5) * m.h - .5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * m.w + i;
    return (m.d[k] * (1 - a) + m.d[k + 1] * a) * (1 - b) + (m.d[k + m.w] * (1 - a) + m.d[k + m.w + 1] * a) * b;
}
export type Ray = { from: P3; /** Where it comes out from behind something, when it starts there. */ out: P3 | null; to: P3; hit: boolean; /** Where it goes on to from something that shines. */ on: P3 | null };
/** Rays evenly in all directions from a light, each until it lands on something or leaves the picture. */
export function cast(m: World, from: P3, count: number, beam: { at: P3; opens: number } | null = null): Ray[] {
    const real = ([x, y, d]: P3): P3 => [x / (d + B), y / (d + B), 1 / (d + B)], unit = (v: P3): P3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, S = real(from), T = beam && real(beam.at), A = T && unit([T[0] - S[0], T[1] - S[1], T[2] - S[2]]), side = A && unit(Math.abs(A[1]) < .9 ? [A[2], 0, -A[0]] : [0, -A[2], A[1]]), up: P3 | null = A && side && [A[1] * side[2] - A[2] * side[1], A[2] * side[0] - A[0] * side[2], A[0] * side[1] - A[1] * side[0]];
    const rays: Ray[] = [], STEP = .008, half = m.aspect / 2;
    for (let n = 0; n < count; n++) {
        const z = 1 - 2 * (n + .5) / count, r = Math.sqrt(1 - z * z), a = n * 2.39996; let dir: P3 = [r * Math.cos(a), r * Math.sin(a), z];
        if (A && side && up) { // within the beam: a straight way in the world is straight here too, so two points on it are enough
            const c = 1 - (1 - Math.cos(beam!.opens)) * (n + .5) / count, q = Math.sqrt(1 - c * c), way = A.map((v, i) => v * c + (side[i] * Math.cos(a) + up[i] * Math.sin(a)) * q), k = .05 * S[2], on = [S[0] + way[0] * k, S[1] + way[1] * k, S[2] + way[2] * k]; dir = unit([on[0] / on[2] - from[0], on[1] / on[2] - from[1], 1 / on[2] - B - from[2]]);
        }
        let was = from[2] - near(m, from[0], from[1]), to = from, hit = false, out: P3 | null = null; const hidden = was <= 0;
        for (let k = 1; k < 400; k++) {
            const p: P3 = [from[0] + dir[0] * STEP * k, from[1] + dir[1] * STEP * k, from[2] + dir[2] * STEP * k]; if (Math.abs(p[0]) > half || Math.abs(p[1]) > .5 || p[2] < 0 || p[2] > 1.15) break;
            const now = p[2] - near(m, p[0], p[1]); to = p; if (hidden && !out && now > 0) out = p;
            // Much nearer things have a back: the ray goes on behind them.
            if (was > 0 && now <= 0 && now > -.4) { const back = STEP * now / (was - now); to = [p[0] + dir[0] * back, p[1] + dir[1] * back, p[2] + dir[2] * back]; hit = true; break; }
            was = now;
        }
        rays.push({ from, out: hidden ? out ?? to : null, to, hit, on: hit && m.shine && m.shine[cell(m, to[0], to[1])] > 70 ? thrown(m, from, to) : null });
    }
    return rays;
}
/** Where a ray goes from a surface, by the way that faces in the world. */
function thrown(m: World, from: P3, to: P3): P3 | null {
    const s = 2 / m.h, gx = (near(m, to[0] + s, to[1]) - near(m, to[0] - s, to[1])) / 2 / s, gy = (near(m, to[0], to[1] + s) - near(m, to[0], to[1] - s)) / 2 / s, D = to[2] + B;
    const real = ([x, y, d]: P3): P3 => [x / (d + B), y / (d + B), 1 / (d + B)], unit = (v: P3): P3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const N = unit([-gx, -gy, -(D - gx * to[0] - gy * to[1])]), a = real(from), b = real(to), I = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), dot = I[0] * N[0] + I[1] * N[1] + I[2] * N[2]; if (dot >= 0) return null;
    const R = I.map((v, i) => v - 2 * dot * N[i]), far = .22 * b[2], z = b[2] + R[2] * far; if (z < .5) return null; return [(b[0] + R[0] * far) / z, (b[1] + R[1] * far) / z, 1 / z - B];
}
/** The relief turned: [across, down, towards the eye]. */
export type Turn = { yaw: number; pitch: number };
const PIVOT = .4;
export const turned = ([x, y, d]: P3, { yaw, pitch }: Turn): P3 => { const c = Math.cos(yaw), s = Math.sin(yaw), z = -x * s + (d - PIVOT) * c; return [x * c + (d - PIVOT) * s, y * Math.cos(pitch) + z * Math.sin(pitch), z * Math.cos(pitch) - y * Math.sin(pitch)]; };
/** The move in the relief that a drag across the turned view means: only along what is seen, never towards the eye. */
export const dragged = (dx: number, dy: number, { yaw, pitch }: Turn): P3 => [dx * Math.cos(yaw) - dy * Math.sin(yaw) * Math.sin(pitch), dy * Math.cos(pitch), dx * Math.sin(yaw) + dy * Math.cos(yaw) * Math.sin(pitch)];
