/** Carries a JPEG's camera details (date, lens, place) over to an exported JPEG. */
export function exifOf(jpeg: Uint8Array): Uint8Array | null {
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
    for (let i = 2; i + 4 < jpeg.length && jpeg[i] === 0xff && jpeg[i + 1] !== 0xda;) {
        const size = (jpeg[i + 2] << 8) | jpeg[i + 3];
        if (size < 2) return null;
        if (jpeg[i + 1] === 0xe1 && size >= 16 && String.fromCharCode(...jpeg.subarray(i + 4, i + 8)) === 'Exif') return upright(jpeg.slice(i, i + 2 + size));
        i += 2 + size;
    }
    return null;
}
/** The exported picture is already turned the right way: Orientation becomes 1. */
function upright(segment: Uint8Array): Uint8Array {
    const view = new DataView(segment.buffer, segment.byteOffset, segment.byteLength), tiff = 10, little = view.getUint16(tiff) === 0x4949;
    const ifd = tiff + view.getUint32(tiff + 4, little);
    if (ifd + 2 > segment.length) return segment;
    for (let k = 0, n = view.getUint16(ifd, little); k < n; k++) { const at = ifd + 2 + k * 12; if (at + 12 > segment.length) break; if (view.getUint16(at, little) === 0x0112) view.setUint16(at + 8, 1, little); }
    return segment;
}
export function withExif(jpeg: Uint8Array, exif: Uint8Array | null): Uint8Array {
    if (!exif) return jpeg;
    const out = new Uint8Array(jpeg.length + exif.length);
    out.set(jpeg.subarray(0, 2)); out.set(exif, 2); out.set(jpeg.subarray(2), 2 + exif.length);
    return out;
}
