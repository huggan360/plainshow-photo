import LibRaw from 'libraw-wasm';
import { decodeRaw, rawPreview } from '../src/core/raw.ts';
import type { Decoder } from '../src/core/raw.ts';
import { empty, set } from '../src/core/recipe.ts';
import { Renderer } from '../src/core/render.ts';
const name = location.hash.slice(1), out: string[] = [], make = () => new LibRaw() as unknown as Decoder;
const check = (what: string, ok: boolean, info: unknown = '') => out.push(`${ok ? 'ok' : 'FAIL'} ${name} ${what} ${info} |`);
const mean = (d: ImageData) => { let s = 0; for (let i = 0; i < d.data.length; i += 4) s += d.data[i] + d.data[i + 1] + d.data[i + 2]; return s / d.data.length * 4 / 3; };
try {
    const bytes = new Uint8Array(await (await fetch('samples/' + name)).arrayBuffer());
    let t = performance.now(); const half = await decodeRaw(make, bytes, true); check('half size', half.source.width > 500, `${half.source.width}x${half.source.height} ${Math.round(performance.now() - t)} ms, headroom ${half.source.headroom.toFixed(2)}`);
    check('camera', half.info.camera.length > 2, JSON.stringify(half.info));
    const jpeg = await rawPreview(make, bytes), r = new Renderer(new OffscreenCanvas(8, 8)); check('max texture', r.maxSize >= 4096, r.maxSize);
    r.load(half.source); const ours = r.pixels(empty(), { max: 900 });
    if (jpeg) { const b = await createImageBitmap(jpeg), c = new OffscreenCanvas(ours.width, ours.height).getContext('2d')!; c.drawImage(b, 0, 0, ours.width, ours.height); const theirs = mean(c.getImageData(0, 0, ours.width, ours.height)); check('brightness near the camera', Math.abs(mean(ours) - theirs) < 30, `${mean(ours).toFixed(0)} vs ${theirs.toFixed(0)}`); const both = new OffscreenCanvas(ours.width * 2, ours.height), g = both.getContext('2d')!; g.putImageData(ours, 0, 0); g.drawImage(b, ours.width, 0, ours.width, ours.height); const file = await both.convertToBlob({ type: 'image/jpeg', quality: .85 }), answer = await (await fetch('save/' + name + '.jpg', { method: 'POST', headers: { 'X-Size': String(file.size) }, body: file, signal: AbortSignal.timeout(5000) })).text(); check('whole file saved', answer === 'saved', file.size); } else check('has preview', true, 'none');
    check('highlights recover', mean(r.pixels(set(empty(), { 'light.highlights': -100 }), { max: 300 })) <= mean(ours) + 1);
    t = performance.now(); const full = await decodeRaw(make, bytes); check('full size', full.source.width >= half.source.width * 1.9, `${full.source.width}x${full.source.height} ${Math.round(performance.now() - t)} ms`);
} catch (error) { out.push('FAIL ' + name + ' ' + (error as Error).stack); }
document.body.textContent = 'RESULT\n' + out.join('\n') + '\nEND';
