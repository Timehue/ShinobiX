import sharp from 'sharp';

// The front view is the first cell. Keep the same centre even with a pack,
// ponytail or tails on one side. The gesture rig works in these 112 px units.
export async function standingPose(idle) {
    const { data, info } = await sharp(idle)
        .extract({ left: 0, top: 0, width: 144, height: 144 })
        .resize(112, 112)
        .raw()
        .toBuffer({ resolveWithObject: true });
    let left = 56,
        top = 112,
        bottom = 0;
    for (let y = 0; y < 112; y++) {
        for (let x = 0; x < 112; x++) {
            if (data[(y * 112 + x) * 4 + 3] < 12) continue;
            left = Math.min(left, x, 111 - x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    const crop = { left, top, width: 112 - 2 * left, height: bottom - top + 1 };
    const bytes = await sharp(data, { raw: info }).extract(crop).webp({ quality: 87, effort: 6 }).toBuffer();
    if (bytes.length >= 8192) throw Error('Oversize standing pose');
    return bytes;
}
