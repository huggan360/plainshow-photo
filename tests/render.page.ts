import { empty, set } from '../src/core/recipe.ts';
import type { Mask, Recipe } from '../src/core/recipe.ts';
import { outputSize, Renderer, toSource } from '../src/core/render.ts';
const out: string[] = [];
const check = (name: string, ok: boolean, info: unknown = '') => out.push(`${ok ? 'ok' : 'FAIL'} ${name} ${info}`);
void (async () => { try {
    const W = 240, H = 160, img = new ImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) img.data.set([Math.round(x / (W - 1) * 255), Math.round(y / (H - 1) * 255), 90, 255], (y * W + x) * 4);
    const r = new Renderer(new OffscreenCanvas(W, H)); r.load({ width: W, height: H, image: img });
    const px = (d: ImageData, u: number, v: number) => [...d.data.subarray((Math.min(d.height - 1, Math.floor(v * d.height)) * d.width + Math.min(d.width - 1, Math.floor(u * d.width))) * 4)].slice(0, 3);
    const e = empty(), lum = (d: ImageData, u: number, v: number) => px(d, u, v).reduce((a, b) => a + b);
    const plain = r.pixels(e); let worst = 0; for (let i = 0; i < img.data.length; i++) worst = Math.max(worst, Math.abs(img.data[i] - plain.data[i]));
    check('no edits leaves every pixel alone', worst <= 1, `max diff ${worst}`);
    for (const key of ['light.exposure', 'light.shadows', 'light.highlights', 'light.whites', 'light.blacks']) { const u = key.includes('shad') || key.includes('black') ? .1 : .7, v = u, n = key.includes('exp') ? 1 : 60; const a = lum(r.pixels(set(e, { [key]: -n })), u, v), b = lum(plain, u, v), c = lum(r.pixels(set(e, { [key]: n })), u, v); check(key + ' darkens and brightens', a < b && b < c, [a, b, c]); }
    let mono = true; const bright = r.pixels(set(e, { 'light.exposure': 3 })); for (let x = 1; x < W; x++) mono &&= bright.data[x * 4 + 80 * W * 4] >= bright.data[(x - 1) * 4 + 80 * W * 4] - 1; check('strong exposure stays smooth', mono);
    const warm = px(r.pixels(set(e, { 'wb.temp': 50 })), .5, .5), was = px(plain, .5, .5); check('warmer adds red, removes blue', warm[0] > was[0] && warm[2] < was[2], [was, warm]);
    const bw = px(r.pixels(set(e, { profile: 'mono' })), .8, .3); check('mono is grey', Math.max(...bw) - Math.min(...bw) <= 1, bw);
    check('curve lifts', lum(r.pixels(set(e, { 'curve.rgb': [[0, 0], [.5, .7], [1, 1]] })), .5, .5) > lum(plain, .5, .5));
    const geo: [string, Recipe][] = [['instant frame', set(e, { 'retro.frame': 'instant' })], ['rounded frame and crop', set(e, { 'retro.frame': 'rounded', 'geometry.crop': [.1, .1, .7, .8] })], ['crop', set(e, { 'geometry.crop': [.25, .5, .5, .25] })], ['turn 1', set(e, { 'geometry.turns': 1 })], ['turn 3 and flip', set(e, { 'geometry.turns': 3, 'geometry.flipX': true })], ['angle and perspective', set(e, { 'geometry.angle': 7, 'geometry.vertical': 30, 'geometry.crop': [.2, .2, .6, .6], 'lens.distortion': 40 })]];
    for (const [name, g] of geo) { const d = r.pixels(g), size = outputSize(g, W, H); let err = 0; for (const [u, v] of [[.2, .3], [.7, .2], [.5, .8]]) { const cu = (Math.floor(u * d.width) + .5) / d.width, cv = (Math.floor(v * d.height) + .5) / d.height, [x, y] = toSource(g, W, H, cu, cv), q = px(d, u, v); err = Math.max(err, Math.abs(q[0] / 255 - (x * W - .5) / (W - 1)), Math.abs(q[1] / 255 - (y * H - .5) / (H - 1))); } check(name + ' matches the pointer maths', err < .012 && d.width === size[0] && d.height === size[1], err.toFixed(4)); }
    const mask = (parts: Mask['parts'], settings = { exposure: 1.5 }): Recipe => ({ ...e, masks: { m: { id: 'm', name: 'm', visible: true, amount: 100, order: 0, settings, parts } } });
    const radial = { id: 'p', kind: 'radial', mode: 'add', shape: { x: .25, y: .5, rx: .2, ry: .2, feather: .2 } } as const;
    let d = r.pixels(mask([radial])); check('radial mask is local', lum(d, .25, .5) > lum(plain, .25, .5) + 60 && Math.abs(lum(d, .8, .5) - lum(plain, .8, .5)) <= 2);
    d = r.pixels(mask([radial, { id: 'q', kind: 'linear', mode: 'subtract', shape: { x0: 1, y0: 0, x1: 1.01, y1: 0 } }])); check('subtract removes', Math.abs(lum(d, .25, .5) - lum(plain, .25, .5)) <= 2);
    const half = new Uint8Array(4).fill(0); half[1] = half[3] = 255;
    d = r.pixels(mask([{ id: 'ai', kind: 'subject', mode: 'add', shape: {} }]), { bitmaps: () => ({ data: half, width: 2, height: 2, version: '1' }) }); check('AI bitmap lands on its side', lum(d, .9, .5) > lum(plain, .9, .5) + 20 && Math.abs(lum(d, .1, .5) - lum(plain, .1, .5)) <= 2);
    d = r.pixels(mask([{ id: 'ai2', kind: 'sky', mode: 'add', shape: {} }])); check('a mask still being computed changes nothing', Math.abs(lum(d, .9, .5) - lum(plain, .9, .5)) <= 2);
    for (const key of ['presence.texture', 'presence.clarity', 'presence.dehaze', 'presence.vibrance', 'presence.saturation', 'detail.noise', 'detail.colorNoise', 'effects.vignette', 'effects.grain', 'mixer.orange.lum', 'grade.midtones.lum', 'lens.vignette', 'lens.defringe']) { const q = r.pixels(set(e, { [key]: 60 })); let bad = 0; for (let i = 3; i < q.data.length; i += 4) bad += q.data[i] === 255 ? 0 : 1; check(key + ' draws', bad === 0); }
    const raw = new Uint16Array(W * H * 3).fill(20000); r.load({ width: W, height: H, linear: raw }); const q = px(r.pixels(e), .5, .5); check('linear RAW is encoded', Math.abs(q[0] - 150) <= 2, q);
    r.load({ width: W, height: H, image: img }); const t0 = performance.now(); for (let i = 0; i < 20; i++) r.pixels(set(e, { 'light.exposure': i / 20 })); check('time per frame, software GPU', true, ((performance.now() - t0) / 20).toFixed(1) + ' ms');
    const map = { data: new Uint8Array(64 * 64).map((_, i) => (i % 64) * 4), width: 64, height: 64, version: 'v' }, deep = { bitmaps: () => map };
    const differ = (a: ImageData, b: ImageData) => { let n = 0; for (let i = 0; i < a.data.length; i++) n += Math.abs(a.data[i] - b.data[i]); return n / a.data.length; };
    for (const key of ['sun', 'rays', 'bloom', 'halation', 'stars', 'dream', 'leak']) check(`fx.${key} draws`, differ(r.pixels(set(e, { ['fx.' + key]: 80 })), plain) > .15);
    for (const key of ['mist', 'relight', 'focusBlur']) { const x = set(e, { ['fx.' + key]: 80 }); check(`fx.${key} needs a depth map`, differ(r.pixels(x), plain) < .01); check(`fx.${key} draws with one`, differ(r.pixels(set(x, { 'fx.depth': 'v' }), deep), plain) > (key === 'focusBlur' ? .001 : .15)); check(`fx.${key} ignores another photo's`, differ(r.pixels(set(x, { 'fx.depth': 'other' }), deep), plain) < .01); }
    check('all effects at zero is no effect', differ(r.pixels(set(e, { 'fx.bloom': 90, 'fx.leak': 90, 'fx.amount': 0 })), plain) < .01);
    const old = r.pixels(set(e, { 'effects.vignette': -60 })), corner = (x: ImageData) => lum(x, .02, .02), side = (x: ImageData) => lum(x, .98, .5) / Math.max(1, lum(plain, .98, .5)), square = r.pixels(set(e, { 'effects.vignette': -60, 'effects.shape': -100 })), round = r.pixels(set(e, { 'effects.vignette': -60, 'effects.shape': 100 }));
    check('a square vignette reaches the sides evenly', side(square) < side(old), [side(old), side(square), side(round)].map((n) => n.toFixed(2))); check('a round one leaves the middle', Math.abs(lum(round, .5, .5) - lum(plain, .5, .5)) <= 3, corner(round));
    check('a moved middle is spared', lum(r.pixels(set(e, { 'effects.vignette': -80, 'effects.center': [.85, .5] })), .85, .5) >= lum(plain, .85, .5) - 3);
    for (const type of ['soft', 'lens', 'zoom', 'spin', 'motion']) { const b = r.pixels(set(e, { 'blur.amount': 100, 'blur.type': type })); check(`${type} blur leaves the middle`, Math.abs(lum(b, .5, .5) - lum(plain, .5, .5)) <= 2 && differ(b, plain) > .02, differ(b, plain).toFixed(2)); }
    // A ball before a wall on a floor, with the slopes only a fine map has.
    const M = 256, ball = (u: number, v: number) => { const a = Math.hypot((u - .5) * 1.5, v - .5) / .2; return a < 1 ? .5 + .2 * Math.sqrt(1 - a * a) : Math.max(.2, .2 + (v - .6) * 1.2); }, raw16 = Array.from({ length: M * M }, (_, i) => Math.round(ball((i % M + .5) / M, (Math.floor(i / M) + .5) / M) * 65535));
    const fine = { data: Uint8Array.from(raw16, (v) => v >> 8), fine: Uint8Array.from(raw16, (v) => v & 255), width: M, height: M, version: 'f' }, felt = { data: new Uint8Array(M * M).map((_, i) => (i > M * M * .62 ? 200 : 60)), width: M, height: M, version: 'f' };
    const grey = new ImageData(new Uint8ClampedArray(W * H * 4).map((_, i) => (i % 4 === 3 ? 255 : 90)), W, H), maps = { bitmaps: (p: { id: string }) => (p.id === 'surface' ? felt : fine) }, lit = (x: number, reflect: number) => r.pixels(set(e, { 'fx.lights': [{ x, y: .25, glow: 0, size: 30, rays: 0, length: 50, scene: 0, hue: 40, sat: 40, deep: 95, reflect }], 'fx.depth': 'f', 'fx.surface': 'f' }), maps);
    r.load({ width: W, height: H, image: grey }); const dark = r.pixels(e), left = lit(.05, 80), right = lit(.95, 80);
    check('no reflections change nothing', differ(lit(.05, 0), dark) < .01); check('a ball is lit from where the light is', lum(left, .42, .45) > lum(left, .58, .45) + 6 && lum(right, .58, .45) > lum(right, .42, .45) + 6, [lum(left, .42, .45), lum(left, .58, .45)]);
    check('light only adds', left.data.every((v, i) => v >= dark.data[i] - 2)); check('the light goes smoothly around it', [...Array(8)].every((_, i) => Math.abs(lum(left, .42 + i * .01, .45) - lum(left, .43 + i * .01, .45)) < 40));
    const quiet = { data: new Uint8ClampedArray(W * H * 4).fill(140), width: W, height: H, version: 'c', gain: 1 }, noisy = new ImageData(W, H); let seed = 5; for (let i = 0; i < noisy.data.length; i++) noisy.data[i] = i % 4 === 3 ? 255 : 140 + ((seed = seed * 16807 % 2147483647) % 41) - 20;
    r.load({ width: W, height: H, image: noisy }); const rough = r.pixels(e), calm = r.pixels(set(e, { 'detail.ai': 100, 'detail.aiFor': 'c' }), { bitmaps: () => quiet as never }), spread = (x: ImageData) => { let n = 0; for (let i = 4; i < x.data.length; i += 4) n += Math.abs(x.data[i] - x.data[i - 4]); return n; };
    check('AI denoise calms the noise', spread(calm) < spread(rough) * .5, [spread(rough), spread(calm)]);
    const big = new OffscreenCanvas(3200, 2133), paper = big.getContext('2d')!; paper.drawImage(await createImageBitmap(img), 0, 0, 3200, 2133); r.load({ width: 3200, height: 2133, image: big });
    const all = { 'fx.sun': 50, 'fx.rays': 50, 'fx.bloom': 50, 'fx.halation': 50, 'fx.stars': 50, 'fx.dream': 50, 'fx.mist': 50, 'fx.relight': 50, 'fx.focusBlur': 50, 'fx.depth': 'v', 'blur.amount': 60 }; r.pixels(set(e, all), { ...deep, max: 1400 });
    const t1 = performance.now(); for (let i = 0; i < 10; i++) r.pixels(set(e, { ...all, 'fx.bloom': 50 + i }), { ...deep, max: 1400 }); check('time per frame with every effect at 3200 pixels', true, ((performance.now() - t1) / 10).toFixed(1) + ' ms');
    check('no GL errors', r.gl.getError() === 0);
} catch (error) { out.push('FAIL ' + (error as Error).stack); }
document.body.textContent = 'RESULT\n' + out.join('\n') + '\nEND'; })();
