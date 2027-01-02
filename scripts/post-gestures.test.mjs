import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import sharp from 'sharp';
import excluded from '../shared/world-gesture-exclusions.json' with { type: 'json' };
import poses from '../shinobij.client/src/data/post-joints.json' with { type: 'json' };
import sources from '../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };

const figures = new URL('../shinobij.client/public/world-figures/', import.meta.url);
const dir = new URL('gestures/', figures);

// The pivot disk stays covered on both layers when a greeting rotates the
// upper arm away from a short cape. Test the actual atlas, including gutters.
function checkPivot(pixels, cell, layer, axis, height, file) {
    const x = (layer % 3) * cell + Math.floor(cell / 2) + axis;
    const y = Math.floor(layer / 3) * cell + 1 + height;
    let coverage = 0;
    for (let v = -2; v <= 2; v++) {
        for (let u = -2; u <= 2; u++) {
            if (u * u + v * v <= 4) coverage += pixels[((y + v) * cell * 3 + x + u) * 4 + 3];
        }
    }
    assert.ok(coverage > .85 * 13 * 255, file + ' has an exposed pivot in layer ' + layer + ' at ' + axis + ', ' + height);
}

test('the standing cast has fitted limbs, a transparent gutter and unchanged foot contact', async () => {
    const originals = new URL('v1/', figures);
    const files = (await readdir(originals)).filter(f => f.endsWith('.webp') && !excluded.includes(f.slice(0, -5))).sort();
    assert.deepEqual((await readdir(dir)).sort(), files);
    assert.deepEqual(Object.keys(poses.joints).sort(), files.map(file => file.slice(0, -5)).sort());
    const hash = createHash('sha256');
    let total = 0;
    for (const file of files) {
        const webp = await readFile(new URL(file, dir));
        const event = Object.hasOwn(sources.eventReferences, file.slice(0, -5));
        if (event) {
            // Each event costume is streamed independently. Keep the original
            // roster within its existing limit and bound each new download.
            assert.ok(webp.length <= 16 * 1024, file + ' exceeds its gesture budget');
        } else {
            total += webp.length;
        }
        hash.update(webp);
        const { data, info: { width: w, height: h } } = await sharp(await readFile(new URL(file, originals)))
            .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const { data: pixels, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const cell = h + 2;
        assert.equal(info.width, cell * 3, file);
        assert.equal(info.height, info.width, file);
        const [left, right, shoulder, elbow, hand] = poses.joints[file.slice(0, -5)];
        if (event) {
            for (const [axis, upper] of [[-left, 3], [right, 5]]) {
                checkPivot(pixels, cell, 1, axis, shoulder, file);
                checkPivot(pixels, cell, upper, axis, shoulder, file);
                checkPivot(pixels, cell, upper, axis, elbow, file);
                checkPivot(pixels, cell, upper + 1, axis, elbow, file);
            }
        }
        assert.ok(left > 0 && right > 0 && shoulder < elbow && elbow < hand && hand < h * .7, file);
        const area = Array(9).fill(0);
        for (let y = 0; y < info.height; y++) {
            for (let x = 0; x < info.width; x++) {
                const alpha = pixels[(y * info.width + x) * 4 + 3];
                if (!alpha) continue;
                if (x % cell === 0 || x % cell === cell - 1 || y % cell === 0 || y % cell === cell - 1)
                    assert.fail(file + ' bleeds into adjacent cells');
                area[Math.floor(y / cell) * 3 + Math.floor(x / cell)] += alpha;
            }
        }
        assert.ok(area.slice(0, 8).every(n => n > 255 * 16), file + ' missing painted part');
        const x0 = Math.floor(h / 2) - Math.floor(w / 2) + 1;
        for (let y = Math.floor(.8 * h); y < h; y++) {
            for (let x = 0; x < w; x++) {
                const src = (y * w + x) * 4;
                const dest = ((y + 1) * info.width + x0 + x) * 4;
                if (pixels[dest + 3] !== data[src + 3] || (data[src + 3] && pixels.readUInt32LE(dest) !== data.readUInt32LE(src)))
                    assert.fail(file + ' changes the original boots');
            }
        }
    }
    assert.equal(hash.digest('hex').slice(0, 12), poses.revision);
    assert.ok(total < 1_200_000, 'keep idle parts small enough to stream on the road');
});
