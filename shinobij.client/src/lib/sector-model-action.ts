import { readSectorModelObject } from "./sector-model-object";

/** Practice and combat read the same immutable action sheets. */
export async function readModelActionImage(folder: string, name: string, travel: boolean, priority: RequestPriority) {
    const bytes = await readSectorModelObject(folder, name, ".webp", 512 * 1024, priority);
    const header = new DataView(bytes);
    const w = travel ? 1152 : 768;
    // Static transparent WebP. Bound the decoded canvas before allocating it.
    if (bytes.byteLength < 30 || header.getUint32(0) !== 0x52494646 || header.getUint32(4, true) !== bytes.byteLength - 8
        || header.getUint32(8) !== 0x57454250 || header.getUint32(12) !== 0x56503858 || header.getUint8(20) !== 16
        || (header.getUint32(24, true) & 0xffffff) !== w - 1
        || header.getUint16(27, true) !== w / 2 - 1 || header.getUint8(29)) throw Error("Invalid practice sheet");
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        if (image.naturalWidth !== w || image.naturalHeight !== w / 2) throw Error("Invalid practice canvas");
        return image;
    } finally { URL.revokeObjectURL(url); }
}
