// What fog and clouds are made of: a block of noise that repeats without a seam. The first channel is billows, the
// second one the small wisps that eat into their edges. Made once, in a fraction of a second.
export const BLOCK = 64;
let made: Uint8Array | undefined;
export function vapour(): Uint8Array {
    if (made) return made;
    const N = BLOCK, all = N ** 3; let state = 7; const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
    /** How close the nearest of n x n x n scattered points is, which gives round, billowing shapes. */
    const cells = (n: number) => {
        const p = Float32Array.from({ length: n ** 3 * 3 }, random), out = new Float32Array(all);
        for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
            const X = x * n / N, Y = y * n / N, Z = z * n / N, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z); let near = 9;
            for (let c = k - 1; c <= k + 1; c++) for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
                const at = (((c + n) % n) * n * n + ((b + n) % n) * n + (a + n) % n) * 3, dx = a + p[at] - X, dy = b + p[at + 1] - Y, dz = c + p[at + 2] - Z, d = dx * dx + dy * dy + dz * dz; if (d < near) near = d;
            }
            out[o] = 1 - Math.min(1, Math.sqrt(near));
        }
        return out;
    };
    /** Soft hills between random values on a grid. */
    const hills = (n: number) => {
        const v = Float32Array.from({ length: n ** 3 }, random), out = new Float32Array(all), ease = (t: number) => t * t * (3 - 2 * t);
        for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
            const X = x * n / N, Y = y * n / N, Z = z * n / N, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z), a = ease(X - i), b = ease(Y - j), c = ease(Z - k), g = (p: number, q: number, r: number) => v[((k + r) % n) * n * n + ((j + q) % n) * n + (i + p) % n];
            const row = (q: number, r: number) => g(0, q, r) * (1 - a) + g(1, q, r) * a; out[o] = (row(0, 0) * (1 - b) + row(1, 0) * b) * (1 - c) + (row(0, 1) * (1 - b) + row(1, 1) * b) * c;
        }
        return out;
    };
    const c4 = cells(4), c8 = cells(8), c16 = cells(16), h4 = hills(4), h8 = hills(8), h16 = hills(16);
    const channel = (f: (i: number) => number) => { const v = new Float32Array(all); let sum = 0, two = 0; for (let i = 0; i < all; i++) { v[i] = f(i); sum += v[i]; two += v[i] ** 2; } const mean = sum / all, wide = Math.sqrt(two / all - mean ** 2) || 1; return (i: number) => Math.max(0, Math.min(255, Math.round((.5 + (v[i] - mean) / wide * .2) * 255))); };
    const big = channel((i) => (h4[i] * .55 + h8[i] * .3 + h16[i] * .15) * .8 + c4[i] * .55 + c8[i] * .28), fine = channel((i) => c8[i] * .6 + c16[i] * .4);
    made = new Uint8Array(all * 2); for (let i = 0; i < all; i++) { made[i * 2] = big(i); made[i * 2 + 1] = fine(i); } return made;
}
