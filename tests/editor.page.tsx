import { createRoot } from 'react-dom/client';
import type { Recipe } from '../src/core/recipe.ts';
import Editor from '../src/ui/Editor.tsx';
import type { Host } from '../src/ui/host.ts';
const masks = new Map<string, Blob>(), edits = new Map<string, Recipe>(), names = ['sony.ARW', 'canon.CR2', 'nikon.NEF', 'view.jpg'];
const host: Host = {
    title: 'PlainShow Photo', presets: async () => [], savePresets: async () => undefined, places: ['copy', 'replace'], photos: async () => names.map((name) => ({ id: name, name, mime: name.endsWith('jpg') ? 'image/jpeg' : 'image/x-dcraw', version: '1' })),
    bytes: async (p) => new Uint8Array(await (await fetch('samples/' + p.name)).arrayBuffer()), loadEdit: async (p) => edits.get(p.id) ?? null, saveEdit: async (p, r) => { edits.set(p.id, r); return 'saved'; }, save: async (_p, file, as) => { (window as never as { savedFile: unknown }).savedFile = { size: file.size, name: as.name }; },
    loadMask: async (_p, part) => masks.get(part) ?? null, saveMask: async (_p, part, file) => { masks.set(part, file); },
    segment: async (_k, image, _p, progress) => { for (let i = 1; i <= 4; i++) { progress(i / 5, 'Finding the subject'); await new Promise((r) => setTimeout(r, 30)); } const data = new Uint8Array(64 * 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) data[y * 64 + x] = Math.hypot(x - 32, y - 32) < 18 ? 255 : 0; image.close(); return { data, width: 64, height: 64 }; },
};
document.documentElement.dataset.theme = 'dark'; document.documentElement.dataset.accent = 'orange'; Object.assign(window, { edits });
createRoot(document.getElementById('app')!).render(<Editor host={host} />);
