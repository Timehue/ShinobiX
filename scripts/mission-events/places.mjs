// node scripts/mission-events/places.mjs
// Register the change paintings against the undamaged map cutouts. The two
// original WebPs in the source folder pin the exact gate and marker pixels.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const client = new URL('../../shinobij.client/', import.meta.url);
const source = name => readFile(new URL('art/mission-events/places/' + name + '.webp', client));
const output = name => new URL('public/world-figures/v1/' + name + '.webp', client);
const unit = x => Math.min(1, Math.max(0, x));

function sample(knots, x) {
    for (let i = 1; i < knots.length; i++) {
        const [end, b] = knots[i];
        if (x > end) continue;
        const [start, a] = knots[i - 1];
        return a + (b - a) * unit((x - start) / (end - start));
    }
    return knots.at(-1)[1];
}

// Interpolate the feather in premultiplied alpha. The changes are authored
// in 3x registered paintings, so no hard cell edge ever appears on the map.
async function register(base, name, apply) {
    const { data, info: raw } = await sharp(await source(base)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = raw.width, h = raw.height;
    const layer = await apply(w, h);
    const paint = await sharp(layer.input).ensureAlpha().raw().toBuffer();
    if (paint.length !== data.length) throw Error('Registration mismatch for ' + name);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const k = (y * w + x) * 4;
            const f = unit(layer.mix(x, y));
            if (!f) continue;
            const a = paint[k + 3] * f;
            const b = data[k + 3] * (1 - f);
            for (let c = 0; c < 3; c++) {
                const color = (paint[k + c] * layer.light * a + data[k + c] * b) / (a + b || 1);
                data[k + c] = Math.round(Math.min(255, color));
            }
            data[k + 3] = Math.round(a + b);
        }
    }
    const bytes = await sharp(data, { raw }).webp({ lossless: true, effort: 6 }).toBuffer();
    await writeFile(output(name), bytes);
    console.log(name, w, h, bytes.length);
}

// The seam follows the tops of the original foreground stakes. Everything
// below it, including both gate hinges, stays in place until the gates open.
const stakes = [[0, 72], [14, 98], [17, 99], [23, 108], [32, 104], [39, 111], [47, 115],
    [54, 117], [60, 106], [67, 121], [99, 121], [112, 124], [121, 113], [131, 121], [142, 118],
    [154, 120], [168, 101], [179, 93], [187, 88]];
const tents = [[95, 106], [103, 111], [112, 103], [121, 96], [134, 101], [144, 104], [158, 112], [187, 92]];
for (const phase of ['tower-down', 'wrecked', 'ruin']) {
    const name = 'bandit-holdout-' + phase;
    const ruin = phase === 'ruin';
    await register('bandit-holdout', name, async (w, h) => {
        const top = ruin ? 61 : 54;
        const image = await source(name);
        // Register the open gate by its two charred hinge posts. The
        // fallen timbers outside them retain the width of the footprint.
        const layer = ruin ? await columnsAt(image, w, h - top, [[0, 0], [60, 59], [122, 132], [w, w]]) : image;
        const input = await sharp(layer).resize(w, h - top, { fit: 'fill' })
            .extend({ top, background: '#0000' }).png().toBuffer();
        return {
            input, light: ruin ? .93 : .86,
            mix(x, y) {
                if (ruin) return 1;
                const wall = unit((sample(stakes, x) - y) / 3);
                if (phase === 'wrecked') return wall * unit((x - 8) / 8);
                const left = sample([[0, 97], [55, 101], [88, 105], [109, 94]], y);
                return wall * unit((x - left) / 6) * unit((sample(tents, x) - y) / 3);
            },
        };
    });
}

async function columnsAt(input, w, h, columns) {
    const width = 3 * w, height = 3 * h;
    const { data, info: raw } = await sharp(input)
        .resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const aligned = Buffer.alloc(data.length);
    for (let x = 0; x < width; x++) {
        const u = Math.min(width - 1, Math.round(3 * sample(columns, x / 3)));
        for (let y = 0; y < height; y++) {
            aligned.writeUInt32LE(data.readUInt32LE((y * width + u) * 4), (y * width + x) * 4);
        }
    }
    return sharp(aligned, { raw }).png().toBuffer();
}

// The repaired flagstones fill the inside only. The original rope, stones,
// perimeter grass and earth remain identical in both states.
const far = [[43, 73], [65, 58], [78, 45], [96, 51], [118, 42], [141, 35], [156, 51], [188, 62], [207, 84]];
const near = [[43, 75], [55, 89], [75, 113], [97, 132], [127, 145], [151, 148], [171, 138], [194, 124], [207, 106]];
for (const phase of ['closing', 'narrow']) {
    const name = 'rift-mouth-' + phase;
    await register('rift-mouth', name, async (w, h) => {
        const columns = [[0, 0], [55, 55], [80, 94], [116, 117], [161, 145], [187, 165], [208, 208], [w, w]];
        const input = await sharp(await columnsAt(await source(name), w, h, columns)).resize(w, h).png().toBuffer();
        return {
            input, light: .89,
            mix: (x, y) => Math.min(x - 43, 207 - x, y - sample(far, x), sample(near, x) - y) / 6,
        };
    });
}

for (const [name, height] of [['weekly-camp', 190], ['relay-post', 110]]) {
    const bytes = await sharp(await source(name)).resize({ height })
        .webp({ quality: 90, alphaQuality: 100, smartSubsample: true, effort: 6 }).toBuffer();
    await writeFile(output(name), bytes);
    console.log(name, height, bytes.length);
}
