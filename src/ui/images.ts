import LibRaw from 'libraw-wasm';
import { decodeRaw, isRaw, rawPreview } from '../core/raw.ts';
import type { Decoder, RawInfo } from '../core/raw.ts';
import { empty, isEdited } from '../core/recipe.ts';
import type { AiKind, Recipe } from '../core/recipe.ts';
import { Renderer } from '../core/render.ts';
import type { Bitmaps, Source } from '../core/render.ts';
import type { Bitmap, Host, Photo } from './host.ts';

const decoder = () => new LibRaw() as unknown as Decoder;
/** Editing works on a picture this large; exports always use the whole original. */
export const WORKING = 3200;

export async function open(bytes: Uint8Array, photo: Photo, full: boolean, limit: number): Promise<{ source: Source; info: RawInfo | null }> {
    if (isRaw(photo.name, photo.mime)) return decodeRaw(decoder, bytes, !full);
    const blob = new Blob([bytes as BlobPart], { type: photo.mime });
    let image = await createImageBitmap(blob, { colorSpaceConversion: 'default', premultiplyAlpha: 'none' });
    const scale = Math.min(1, (full ? limit : Math.min(limit, WORKING)) / Math.max(image.width, image.height));
    if (scale < 1) { const small = await createImageBitmap(image, { resizeWidth: Math.round(image.width * scale), resizeHeight: Math.round(image.height * scale), resizeQuality: 'high' }); image.close(); image = small; }
    return { source: { width: image.width, height: image.height, image }, info: null };
}

/** A picture no wider than this. A small one stays as it is. */
async function smaller(blob: Blob, width: number): Promise<ImageBitmap> {
    const image = await createImageBitmap(blob); if (image.width <= width) return image;
    const small = await createImageBitmap(image, { resizeWidth: width, resizeQuality: 'medium' }); image.close(); return small;
}
/** Filmstrip pictures: a small copy of each photo, developed with its edits, one at a time. */
export class Thumbnails {
    private small = new Map<string, Promise<ImageBitmap | null>>();
    private renderer?: Renderer; private tail: Promise<unknown> = Promise.resolve();
    constructor(private host: Host) {}
    private queue<T>(work: () => Promise<T>): Promise<T> { const next = this.tail.then(work, work); this.tail = next.catch(() => undefined); return next; }
    private original(photo: Photo) {
        const key = photo.id + photo.version;
        if (!this.small.has(key)) this.small.set(key, (async () => {
            const small = await this.host.small?.(photo).then((b) => smaller(b, 320)).catch(() => null);
            if (small) return small; // otherwise from the photo itself
            const bytes = await this.host.bytes(photo);
            const blob = isRaw(photo.name, photo.mime) ? await rawPreview(decoder, bytes) : new Blob([bytes as BlobPart], { type: photo.mime });
            const image = blob ? await smaller(blob, 480) : await this.develop(bytes);
            if (image && this.host.keepSmall) { const c = new OffscreenCanvas(image.width, image.height); c.getContext('2d')!.drawImage(image, 0, 0); void c.convertToBlob({ type: 'image/jpeg', quality: .84 }).then((file) => this.host.keepSmall!(photo, file)).catch(() => undefined); }
            return image;
        })().catch(() => null));
        return this.small.get(key)!;
    }
    /** A RAW file without a picture inside (many DNG files) is developed for its small copy. */
    private async develop(bytes: Uint8Array) {
        const { source } = await decodeRaw(decoder, bytes, true);
        this.renderer ??= new Renderer(new OffscreenCanvas(1, 1)); this.renderer.load(source);
        return createImageBitmap(this.renderer.pixels(empty(), { max: 480 }));
    }
    draw(photo: Photo, recipe: Recipe | null, bitmaps?: Bitmaps): Promise<string | null> {
        return this.queue(async () => {
            const image = await this.original(photo);
            if (!image) return null;
            const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d')!;
            if (recipe && isEdited(recipe)) {
                this.renderer ??= new Renderer(new OffscreenCanvas(1, 1));
                this.renderer.load({ width: image.width, height: image.height, image });
                const done = this.renderer.pixels(recipe, { bitmaps });
                canvas.width = done.width; canvas.height = done.height; context.putImageData(done, 0, 0);
            } else context.drawImage(image, 0, 0);
            return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: .8 }));
        });
    }
    dispose() { this.renderer?.dispose(); this.small.forEach((p) => void p.then((i) => i?.close())); this.small.clear(); }
}

/** Brush strokes as a picture, in the original's frame. */
export type Stroke = { size: number; soft: number; /** 0 to 1; missing means full. */ strength?: number; erase?: boolean; points: [number, number][] };
export function paint(strokes: Stroke[], aspect: number) {
    const W = aspect >= 1 ? 1024 : Math.round(1024 * aspect), H = aspect >= 1 ? Math.round(1024 / aspect) : 1024;
    const context = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
    context.fillRect(0, 0, W, H); context.lineCap = context.lineJoin = 'round';
    for (const stroke of strokes) {
        const width = Math.max(1, stroke.size * H), soft = width * stroke.soft * .5;
        context.globalAlpha = stroke.strength ?? 1;
        context.filter = soft > .5 ? `blur(${soft / 2}px)` : 'none';
        context.strokeStyle = stroke.erase ? '#000' : '#fff'; context.lineWidth = Math.max(1, width - soft);
        context.beginPath(); stroke.points.forEach(([x, y], i) => (i ? context.lineTo(x * W, y * H) : context.moveTo(x * W, y * H)));
        if (stroke.points.length === 1) context.lineTo(stroke.points[0][0] * W + .01, stroke.points[0][1] * H);
        context.stroke();
    }
    const rgba = context.getImageData(0, 0, W, H).data, data = new Uint8Array(W * H);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
    return { data, width: W, height: H };
}

/** A mask as a small grey picture for storage, and back. */
/** Asks a model on this computer about the photo in `r`. */
export async function search(host: Host, r: Renderer, kind: AiKind, point: [number, number] | null, step: (part: number, text: string) => void, signal: AbortSignal, way = 0): Promise<Omit<Bitmap, 'version'>> {
    if (kind === 'surface') { // the ground reflects as much as it is wet
        const wet = await host.wet!(await createImageBitmap(r.pixels(empty(), { max: 768 })), signal).catch(() => 0), seen = () => createImageBitmap(r.pixels(empty(), { max: 1536 })), found = await host.segment!(kind, await seen(), null, (part, text) => step(part * .5, text), signal);
        // Surfaces and depth are seen roughly. The subject's own outline, kept beside them, says where it ends.
        const cut = await host.segment!('subject', await seen(), null, (part, text) => step(.5 + part * .5, text), signal).catch((error) => { if (signal.aborted) throw error; return null; });
        return { ...found, fine: cut?.data ?? new Uint8Array(found.data.length), data: found.data.map((v) => (v > 127 && v < 247 ? 128 + Math.round((v - 128) * (.4 + .6 * wet)) : v)) };
    }
    if (kind !== 'clean') return host.segment!(kind, await createImageBitmap(r.pixels(empty(), { max: 1536 })), point, step, signal, way);
    const { gain, ...picture } = r.forModel(); return { data: await host.denoise!(picture, step, signal), width: picture.width, height: picture.height, gain };
}
/** A clean photo is kept as JPEG, whose readers ignore what stands after the picture: there is its gain. */
const MARK = [80, 83, 71];
export async function packMask(mask: Omit<Bitmap, 'version'>): Promise<Blob> {
    if (mask.gain) {
        const canvas = new OffscreenCanvas(mask.width, mask.height); canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(mask.data.buffer as ArrayBuffer, mask.data.byteOffset, mask.data.length), mask.width, mask.height), 0, 0);
        return new Blob([await canvas.convertToBlob({ type: 'image/jpeg', quality: .95 }), new Uint8Array([...MARK, mask.gain])], { type: 'image/jpeg' });
    }
    const image = new ImageData(mask.width, mask.height);
    for (let i = 0; i < mask.data.length; i++) { image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = mask.data[i]; image.data[i * 4 + 3] = 255; }
    // A finer map has its second byte in green. Blue is turned around, which tells it from a grey one.
    if (mask.fine) for (let i = 0; i < mask.data.length; i++) { image.data[i * 4 + 1] = mask.fine[i]; image.data[i * 4 + 2] = 255 - mask.data[i]; }
    const canvas = new OffscreenCanvas(mask.width, mask.height); canvas.getContext('2d')!.putImageData(image, 0, 0);
    return canvas.convertToBlob({ type: 'image/png' });
}
export async function unpackMask(file: Blob): Promise<Omit<Bitmap, 'version'>> {
    const end = new Uint8Array(await file.slice(-4).arrayBuffer()), gain = MARK.every((v, i) => end[i] === v) ? end[3] : 0;
    const image = await createImageBitmap(file, { colorSpaceConversion: 'none' }), { width, height } = image, context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0); image.close();
    const rgba = context.getImageData(0, 0, width, height).data; if (gain) return { data: new Uint8Array(rgba.buffer), width, height, gain };
    const data = new Uint8Array(width * height);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
    if (rgba[2] !== 255 - rgba[0]) return { data, width, height };
    const fine = new Uint8Array(data.length); for (let i = 0; i < fine.length; i++) fine[i] = rgba[i * 4 + 1]; return { data, width, height, fine };
}

/** The finished look of a photo, for galleries. */
export async function finished(renderer: Renderer, recipe: Recipe, bitmaps: Bitmaps): Promise<[Blob, Blob]> {
    const pixels = renderer.pixels(recipe, { bitmaps, max: 2048 }), canvas = new OffscreenCanvas(pixels.width, pixels.height); canvas.getContext('2d')!.putImageData(pixels, 0, 0);
    const scale = Math.min(1, 512 / Math.max(pixels.width, pixels.height)), tiny = new OffscreenCanvas(Math.max(1, Math.round(pixels.width * scale)), Math.max(1, Math.round(pixels.height * scale))), context = tiny.getContext('2d')!;
    context.imageSmoothingQuality = 'high'; context.drawImage(canvas, 0, 0, tiny.width, tiny.height);
    return Promise.all([canvas.convertToBlob({ type: 'image/jpeg', quality: .88 }), tiny.convertToBlob({ type: 'image/jpeg', quality: .82 })]);
}
