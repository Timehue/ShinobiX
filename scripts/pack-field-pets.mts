// Pack transparent paintings with node --import tsx scripts/pack-field-pets.mts <source folder>.
// Plates 0–19 follow the catalog (excluding the separately painted Ember Ocelot).
// Each has eight species rows and six columns: rest, alert, two strides, two rear strides.
// Dedicated species sheets have four frames per row: front idle, rear idle, front walk, rear walk.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { PET_TACTICS_IDENTITIES } from '../shared/pet-tactics-catalog';
import { wildSheetName } from '../shared/first-pact-meadows';

const source = process.argv[2];
if (!source) throw Error('Supply the directory of painted plates');
const catalog = PET_TACTICS_IDENTITIES.map(([id]) => id).filter(id => id !== 'rare-26');
const size = 88;
const output = 'shinobij.client/src/assets/first-pact/journey';

// Locate the transparent gutters near each nominal cell boundary. The painted
// grid can drift several pixels, especially around ears and tails.
async function cells(file: string, cols: number, rows: number) {
    const { data, info: { width, height } } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3];
    function gutter(center: number, pitch: number, start: number, end: number, vertical: boolean) {
        let best = Infinity, cut = Math.round(center);
        for (let i = Math.floor(center - pitch * .22); i < center + pitch * .22; i++) {
            let cost = Math.abs(i - center) / pitch;
            for (let j = start; j < end; j++) cost += (vertical ? alpha(i, j) : alpha(j, i)) / 255;
            if (cost < best) { best = cost; cut = i; }
        }
        return cut;
    }
    const result: Buffer[] = [];
    const dx = width / cols, dy = height / rows;
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const x0 = Math.round(col * dx), x1 = Math.round((col + 1) * dx);
            const y0 = Math.round(row * dy), y1 = Math.round((row + 1) * dy);
            const left = col ? gutter(x0, dx, y0, y1, true) : 0;
            const right = col + 1 < cols ? gutter(x1, dx, y0, y1, true) : width;
            const top = row ? gutter(y0, dy, left, right, false) : 0;
            const bottom = row + 1 < rows ? gutter(y1, dy, left, right, false) : height;
            const w = right - left, h = bottom - top;
            const rgba = Buffer.alloc(w * h * 4);
            const seen = new Uint8Array(w * h);
            let l = w, r = 0, t = h, b = 0;
            // Only keep the animal, excluding detached flecks from adjacent cells.
            let body: number[] = [];
            for (let seed = 0; seed < seen.length; seed++) {
                if (seen[seed]) continue;
                const queue = [seed];
                seen[seed] = 1;
                for (let i = 0; i < queue.length; i++) {
                    const p = queue[i], x = p % w, y = Math.floor(p / w);
                    if (alpha(left + x, top + y) < 24) continue;
                    for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
                        if (q < 0 || q >= seen.length || seen[q]) continue;
                        seen[q] = 1;
                        queue.push(q);
                    }
                }
                if (queue.length > body.length) body = queue;
            }
            if (body.length < .05 * w * h) throw Error('Empty pose ' + file + ' ' + row + '/' + col);
            for (const p of body) {
                const x = p % w, y = Math.floor(p / w);
                const offset = ((top + y) * width + left + x) * 4;
                data.copy(rgba, 4 * p, offset, offset + 4);
                l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
            }
            result.push(await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
                .extract({ left: l, top: t, width: r - l + 1, height: b - t + 1 }).png().toBuffer());
        }
    }
    return result;
}

async function pack(id: string, frames: Buffer[], order: number[]) {
    const bounds = await Promise.all(frames.map(frame => sharp(frame).metadata()));
    const factor = (size - 4) / Math.max(...bounds.flatMap(b => [b.width, b.height]));
    const scaled = await Promise.all(frames.map((frame, i) => {
        const w = Math.round(bounds[i].width * factor), h = Math.round(bounds[i].height * factor);
        return sharp(frame).resize(w, h).png().toBuffer({ resolveWithObject: true });
    }));
    const layers = order.map((index, i) => {
        const { data, info } = scaled[index];
        return { input: data, left: i % 4 * size + Math.floor((size - info.width) / 2),
            top: (Math.floor(i / 4) + 1) * size - info.height - 2 };
    });
    await sharp({ create: { width: size * 4, height: size * 4, channels: 4, background: '#0000' } })
        .composite(layers).webp({ quality: 88, alphaQuality: 96 }).toFile(join(output, wildSheetName(id) + '.webp'));
}

const pairedFrames = [0,0,1,1, 4,4,5,5, 2,3,2,3, 4,5,4,5];
for (let i = 0; i < catalog.length; i += 8) {
    const file = join(source, i / 8 + '.png');
    if (!existsSync(file)) continue;
    const poses = await cells(file, 6, 8);
    for (let j = 0; j < 8; j++) {
        await pack(catalog[i + j], poses.slice(j * 6, j * 6 + 6), pairedFrames);
    }
}
const revisions = join(source, 'revisions.png');
if (existsSync(revisions)) {
    const poses = await cells(revisions, 6, 4);
    // The crow has a dedicated flight cycle below.
    for (const [row, id] of ['standard-11', 'rare-6', 'rare-7'].entries()) {
        await pack(id, poses.slice(6 * (row + 1), 6 * (row + 2)), pairedFrames);
    }
}
for (const [id] of PET_TACTICS_IDENTITIES) {
    const file = join(source, id + '.png');
    if (existsSync(file)) await pack(id, await cells(file, 4, 4), Array.from({ length: 16 }, (_, i) => i));
}
