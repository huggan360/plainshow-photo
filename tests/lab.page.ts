/** Automatic light on every photo in a folder: untouched, with what the model saw (seen.json), and without. For looking at, not a pass or fail. */
import LibRaw from 'libraw-wasm';
import { autoLight } from '../src/core/auto.ts';
import { decodeRaw } from '../src/core/raw.ts';
import type { Decoder } from '../src/core/raw.ts';
import { empty, set } from '../src/core/recipe.ts';
import type { Settings } from '../src/core/recipe.ts';
import { guess, recognise } from '../src/core/scene.ts';
import type { Kinds } from '../src/core/scene.ts';
import { Renderer } from '../src/core/render.ts';
import type { Source } from '../src/core/render.ts';
const out: string[] = [], r = new Renderer(new OffscreenCanvas(8, 8)), W = 380;
try {
    const names = (await (await fetch('list')).json()) as string[]; let turn = 0;
    const seen = (await (await fetch('seen.json')).json()) as Record<string, number[]>, loaded = names.map(() => null as null | Source), bytes = async (n: string) => new Uint8Array(await (await fetch('samples/' + n)).arrayBuffer());
    await Promise.all([0, 1, 2, 3].map(async () => { while (turn < names.length) { const i = turn++; if (/jpg$/.test(names[i])) { const image = await createImageBitmap(new Blob([await bytes(names[i])])); loaded[i] = { width: image.width, height: image.height, image }; } else loaded[i] = (await decodeRaw(() => new LibRaw() as unknown as Decoder, await bytes(names[i]), true)).source; } }));
    for (const [i, name] of names.entries()) {
        r.load(loaded[i]!); const first = r.pixels(empty(), { max: 320 }), t = performance.now(), key = name.replace(/\W+/g, '_') + '.jpg', kinds = recognise(Uint8Array.from(seen[key] ?? seen[name])), see = (s: Settings) => r.pixels(set(empty(), s), { max: 320 }), auto = autoLight(see, kinds), took = performance.now() - t, plain = autoLight(see, null);
        const all = [empty(), set(empty(), auto), set(empty(), plain)].map((e) => r.pixels(e, { max: W })), a = all[0], c = new OffscreenCanvas(a.width * 3, a.height + 48), x = c.getContext('2d')!, list = (k: Kinds) => Object.entries(k).map(([n, p]) => n + ' ' + p.toFixed(2)).join(' ');
        x.fillStyle = '#222'; x.fillRect(0, 0, c.width, c.height); all.forEach((d, k) => x.putImageData(d, k * a.width, 0)); x.fillStyle = '#fff'; x.font = '13px sans-serif';
        x.fillText(name.replace(/\.\w+$/, '') + ':  ' + list(kinds) + '   /   ' + list(guess(first)), 6, a.height + 14); [auto, plain].forEach((s, k) => x.fillText(Object.entries(s).filter(([, v]) => v).map(([k, v]) => k.split('.')[1].slice(0, 5) + ' ' + v).join(' '), 6, a.height + 29 + k * 14));
        await fetch(key, { method: 'POST', body: await c.convertToBlob({ type: 'image/jpeg', quality: .85 }) }); out.push(`ok ${name} ${Math.round(took)} ms`);
    }
} catch (e) { out.push('FAIL ' + (e as Error).stack); }
document.body.textContent = 'RESULT\n' + out.join('\n') + '\nEND';
