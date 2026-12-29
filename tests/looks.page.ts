/** Every built-in preset on some RAW photos, by category. For looking at, not a pass or fail. AI parts are left out. */
import LibRaw from 'libraw-wasm';
import { autoLight, mood } from '../src/core/auto.ts';
import { decodeRaw } from '../src/core/raw.ts';
import type { Decoder } from '../src/core/raw.ts';
import { empty, look, set } from '../src/core/recipe.ts';
import type { Settings } from '../src/core/recipe.ts';
import { Renderer } from '../src/core/render.ts';
import { LOOKS } from '../src/ui/presets.ts';
const out: string[] = [], r = new Renderer(new OffscreenCanvas(8, 8)), W = 230;
try {
    const names = ((await (await fetch('list')).json()) as string[]).filter((n) => /7705|coast|road 8|autumn/.test(n));
    for (const name of names) {
        const { source } = await decodeRaw(() => new LibRaw() as unknown as Decoder, new Uint8Array(await (await fetch('samples/' + name)).arrayBuffer()), true); r.load(source);
        const see = (s: Settings) => r.pixels(set(empty(), s), { max: 320 }), light = autoLight(see), first = r.pixels(set(empty(), light), { max: W }), all = [{ name: 'Automatic light', image: first }, ...LOOKS.map((p) => ({ name: p.name, image: r.pixels(look(empty(), p.clip, { light: p.auto ? light : undefined, effects: p.fit ? mood(p.fit, see(light), false) : undefined }), { max: W }) }))];
        const h = first.height + 18, c = new OffscreenCanvas(first.width * 10, h * Math.ceil(all.length / 10)), x = c.getContext('2d')!; x.fillStyle = '#222'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#fff'; x.font = '12px sans-serif';
        all.forEach((a, i) => { x.putImageData(a.image, i % 10 * first.width, Math.floor(i / 10) * h); x.fillText(a.name, i % 10 * first.width + 4, Math.floor(i / 10) * h + h - 5); });
        await fetch('looks_' + name.replace(/\W+/g, '_') + '.jpg', { method: 'POST', body: await c.convertToBlob({ type: 'image/jpeg', quality: .9 }) }); out.push('ok ' + name);
    }
} catch (e) { out.push('FAIL ' + (e as Error).stack); }
document.body.textContent = 'RESULT\n' + out.join('\n') + '\nEND';
