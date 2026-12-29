import type { Source } from './render.ts';

export const RAW_FILE = /\.(3fr|arw|cr2|cr3|crw|dcr|dng|erf|fff|iiq|k25|kdc|mef|mos|mrw|nef|nrw|orf|pef|raf|raw|rw2|rwl|sr2|srf|srw|x3f)$/i;
export const isRaw = (name: string, mime = '') => RAW_FILE.test(name) || mime === 'image/x-dcraw';

export type RawInfo = { camera: string; lens: string; iso: number; aperture: number; shutter: number; focal: number; taken: number | null };
export type RawPhoto = { source: Source & { linear: Uint16Array; headroom: number; base: number[][] }; info: RawInfo };

/** The part of libraw-wasm used here. */
export type Decoder = {
    open(bytes: Uint8Array, settings: object): Promise<unknown>; metadata(full?: boolean): Promise<Record<string, any>>;
    imageData(): Promise<{ width: number; height: number; data: Uint8Array | Uint16Array }>; thumbnailData(): Promise<any>; dispose(): void;
};

/**
 * Linear light in sRGB primaries with the camera's white balance. Highlights
 * are scaled to fit instead of clipped; `headroom` scales them back, so what
 * lies above white is still there for the Highlights slider.
 */
const SETTINGS = { useCameraWb: true, useCameraMatrix: 1, outputColor: 1, outputBps: 16, gamm: [1, 1], noAutoBright: true, highlight: 2, userQual: 3 };

export async function decodeRaw(make: () => Decoder, bytes: Uint8Array, half = false): Promise<RawPhoto> {
    const raw = make();
    try {
        // The worker takes the buffer over, so hand it a copy.
        await raw.open(bytes.slice(), { ...SETTINGS, halfSize: half });
        const meta = await raw.metadata(true);
        const image = await raw.imageData();
        if (!image?.width) throw new Error('This RAW file could not be read.');
        const linear = image.data instanceof Uint16Array ? image.data : new Uint16Array(image.data.buffer, image.data.byteOffset, image.data.byteLength >> 1);
        if (linear.length !== image.width * image.height * 3) throw new Error('This RAW file has an unexpected layout.');
        const multipliers = ((meta.color_data?.cam_mul ?? []) as number[]).slice(0, 3).filter((n) => n > 0);
        const spread = multipliers.length === 3 ? Math.min(4, Math.max(...multipliers) / Math.min(...multipliers)) : 1;
        const preview = await embedded(raw).catch(() => null);
        const { gain, base } = preview ? await matchCamera(linear, spread, preview) : PLAIN;
        return { source: { width: image.width, height: image.height, linear, headroom: spread * gain, base }, info: describe(meta) };
    } finally { raw.dispose(); }
}

/** The camera's own JPEG, for thumbnails and to show something at once. */
export async function rawPreview(make: () => Decoder, bytes: Uint8Array): Promise<Blob | null> {
    const raw = make();
    try { await raw.open(bytes.slice(), { ...SETTINGS, halfSize: true }); return await embedded(raw); } finally { raw.dispose(); }
}

async function embedded(raw: Decoder): Promise<Blob | null> {
    const thumb = await raw.thumbnailData(), data: Uint8Array | undefined = thumb?.data ?? (thumb instanceof Uint8Array ? thumb : undefined);
    return data && data[0] === 0xff && data[1] === 0xd8 ? new Blob([data.slice()], { type: 'image/jpeg' }) : null;
}

/** For RAW files without a camera JPEG: a little brighter, with a gentle toe. */
const PLAIN = { gain: 1.6, base: [[0, 0], [.2, .15], [.5, .5], [.8, .85], [1, 1]] };

/**
 * The starting point every RAW needs: exposure and a tone curve that give the
 * same spread of tones as the camera's JPEG. Tones are compared by rank, so
 * the two pictures need not line up exactly.
 */
async function matchCamera(linear: Uint16Array, spread: number, preview: Blob): Promise<{ gain: number; base: number[][] }> {
    const SIZE = 192, bitmap = await createImageBitmap(preview, { resizeWidth: SIZE, resizeHeight: SIZE });
    const context = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0); bitmap.close();
    const drawn = context.getImageData(0, 0, SIZE, SIZE).data, theirs: number[] = [], ours: number[] = [];
    const decode = (v: number) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), encode = (v: number) => (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
    for (let i = 0; i < drawn.length; i += 4) theirs.push((.2126 * drawn[i] + .7152 * drawn[i + 1] + .0722 * drawn[i + 2]) / 255);
    const step = Math.max(1, Math.floor(linear.length / 3 / 39989)) * 3;
    for (let i = 0; i + 2 < linear.length; i += step) ours.push((.2126 * linear[i] + .7152 * linear[i + 1] + .0722 * linear[i + 2]) / 65535 * spread);
    theirs.sort((a, b) => a - b); ours.sort((a, b) => a - b);
    const at = (list: number[], q: number) => list[Math.min(list.length - 1, Math.floor(q * list.length))];
    // Exposure comes from bright tones that the camera did not clip.
    let anchor = .9;
    while (anchor > .3 && at(theirs, anchor) > .85) anchor -= .05;
    const gain = Math.min(8, Math.max(.5, decode(at(theirs, anchor)) / Math.max(1e-5, at(ours, anchor))));
    if (!Number.isFinite(gain)) return PLAIN;
    const base: number[][] = [[0, 0]];
    for (const q of [.05, .2, .35, .5, .65, .8, .9, .97]) {
        const x = Math.min(1, encode(at(ours, q) * gain)), last = base[base.length - 1];
        // Never flatter or steeper than a tone curve should be.
        const y = Math.min(.995, Math.max(last[1] + (x - last[0]) * .3, Math.min(last[1] + (x - last[0]) * 2.5, at(theirs, q))));
        if (x > last[0] + .04 && x < .93) base.push([x, y]);
    }
    return { gain, base: [...base, [1, 1]] };
}

function describe(meta: Record<string, any>): RawInfo {
    const taken = meta.timestamp instanceof Date ? meta.timestamp.getTime() : 0;
    return { camera: [meta.camera_make, meta.camera_model].filter(Boolean).join(' '), lens: meta.lens?.Lens || meta.lens?.makernotes?.Lens || '', iso: meta.iso_speed ?? 0, aperture: meta.aperture ?? 0, shutter: meta.shutter ?? 0, focal: meta.focal_len ?? 0, taken: taken > 0 ? taken : null };
}
