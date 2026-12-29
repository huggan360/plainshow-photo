/** Automatic light on every RAW in a folder, side by side: untouched, automatic. For looking at, not a pass or fail. */
import LibRaw from 'libraw-wasm';
import { autoLight } from '../src/core/auto.ts';
import { decodeRaw } from '../src/core/raw.ts';
import type { Decoder } from '../src/core/raw.ts';
import { empty, set } from '../src/core/recipe.ts';
import type { Settings } from '../src/core/recipe.ts';
import { Renderer } from '../src/core/render.ts';
const out: string[] = [], r = new Renderer(new OffscreenCanvas(8, 8)), W = 420;
try {
    const names = (await (await fetch('list')).json()) as string[]; let turn = 0;
    const loaded = names.map(() => null as null | Awaited<ReturnType<typeof decodeRaw>>);
    await Promise.all([0, 1, 2, 3].map(async () => { while (turn < names.length) { const i = turn++; loaded[i] = await decodeRaw(() => new LibRaw() as unknown as Decoder, new Uint8Array(await (await fetch('samples/' + names[i])).arrayBuffer()), true); } }));
    for (const [i, name] of names.entries()) {
        r.load(loaded[i]!.source); const t = performance.now(), auto = autoLight((s: Settings) => r.pixels(set(empty(), s), { max: 320 })), took = performance.now() - t;
        const a = r.pixels(empty(), { max: W }), b = r.pixels(set(empty(), auto), { max: W }), c = new OffscreenCanvas(a.width * 2, a.height + 34), x = c.getContext('2d')!;
        x.fillStyle = '#222'; x.fillRect(0, 0, c.width, c.height); x.putImageData(a, 0, 0); x.putImageData(b, a.width, 0); x.fillStyle = '#fff'; x.font = '13px sans-serif';
        x.fillText(name.replace(/\.\w+$/, ''), 6, a.height + 14); x.fillText(Object.entries(auto).filter(([, v]) => v).map(([k, v]) => k.split('.')[1].slice(0, 6) + ' ' + v).join('  '), 6, a.height + 29);
        await fetch(name.replace(/\W+/g, '_') + '.jpg', { method: 'POST', body: await c.convertToBlob({ type: 'image/jpeg', quality: .85 }) }); out.push(`ok ${name} ${Math.round(took)} ms`);
    }
} catch (e) { out.push('FAIL ' + (e as Error).stack); }
document.body.textContent = 'RESULT\n' + out.join('\n') + '\nEND';
