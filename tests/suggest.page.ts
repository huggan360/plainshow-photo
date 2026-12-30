/** The first suggestions for every photo in a folder, beside the untouched one. For looking at, not a pass or fail. Areas are left out. */
import LibRaw from 'libraw-wasm';
import { decodeRaw } from '../src/core/raw.ts';
import type { Decoder } from '../src/core/raw.ts';
import { autoLight } from '../src/core/auto.ts';
import { empty, look, set } from '../src/core/recipe.ts';
import { recognise } from '../src/core/scene.ts';
import { choices, noiseOf, suggest } from '../src/core/suggest.ts';
import { Renderer } from '../src/core/render.ts';
import type { Source } from '../src/core/render.ts';
const out: string[] = [], r = new Renderer(new OffscreenCanvas(8, 8)), W = 330;
try {
    const [part, of] = (location.search.slice(1) || '0/1').split('/').map(Number), names = ((await (await fetch('list')).json()) as string[]).filter((_, i) => i % of === part); let turn = 0;
    const seen = (await (await fetch('seen.json')).json()) as Record<string, number[]>, loaded = names.map(() => null as null | [Source, number | undefined]), bytes = async (n: string) => new Uint8Array(await (await fetch('samples/' + n)).arrayBuffer());
    await Promise.all([0, 1, 2, 3].map(async () => { while (turn < names.length) { const i = turn++; if (/jpg$/.test(names[i])) { const image = await createImageBitmap(new Blob([await bytes(names[i])])); loaded[i] = [{ width: image.width, height: image.height, image }, 0]; } else { const raw = await decodeRaw(() => new LibRaw() as unknown as Decoder, await bytes(names[i]), true); loaded[i] = [raw.source, raw.info?.iso]; } } }));
    for (const [i, name] of names.entries()) {
        r.load(loaded[i]![0]); const key = name.replace(/\W+/g, '_') + '.jpg', kinds = recognise(Uint8Array.from(seen[key] ?? seen[name])), model = r.forModel(), t0 = performance.now(), noise = noiseOf(model), t = performance.now(), see = (s: object) => r.pixels(set(empty(), s as never), { max: 320 }), facts = { look: see, light: autoLight(see, kinds), kinds, noise, sky: .3, models: true };
        const some = choices(facts, 0).map((id) => suggest(facts, id)), all = [empty(), ...some.map((s) => look(empty(), { ...s.clip, masks: [] }, { light: s.light }))].map((e) => r.pixels(e, { max: W })), a = all[0], c = new OffscreenCanvas(a.width * 7, a.height + 34), x = c.getContext('2d')!;
        x.fillStyle = '#222'; x.fillRect(0, 0, c.width, c.height); all.forEach((d, k) => x.putImageData(d, k * a.width, 0)); x.fillStyle = '#fff'; x.font = '13px sans-serif'; some.forEach((s, k) => x.fillText(s.name + '  ai ' + (s.clip.settings['detail.ai'] ?? '-') + ' n ' + (s.clip.settings['detail.noise'] ?? '-'), 6 + a.width * (k + 1), a.height + 14));
        x.fillText(name.replace(/\.\w+$/, '').slice(0, 26) + `  ISO ${loaded[i]![1]}`, 6, a.height + 14); x.fillText(`noise ${noise.light.toFixed(1)} color ${noise.color.toFixed(1)} gain ${model.gain}`, 6, a.height + 29);
        await fetch(key, { method: 'POST', body: await c.convertToBlob({ type: 'image/jpeg', quality: .88 }) }); out.push(`ok ${name.replace(/ /g, '_')} noise ${Math.round(t - t0)}, six ${Math.round(performance.now() - t)} ms`);
    }
} catch (e) { out.push('FAIL ' + (e as Error).stack); }
document.body.textContent = 'RESULT\n' + out.join('\n') + '\nEND';
