import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import { joints } from './registration.mjs';
import { costume } from './wardrobe.mjs';
import { npcCell, paintedNpcModel } from '../../shinobij.client/src/lib/painted-npc.ts';
import sources from '../../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };

const pages = new URL('../../shinobij.client/public/world-figures/painted/', import.meta.url);

// Trace opaque cloth outward from the torso. A one-pixel thread of antialiasing
// at a shoulder cannot join a loose sleeve to the body in this check.
function connected(alpha, side) {
    const seen = new Uint8Array(alpha.length);
    const queue = new Int32Array(alpha.length);
    let head = 0, count = 0;
    const start = Math.floor(side * .46) * side + side / 2;
    queue[count++] = start;
    seen[start] = 1;
    while (head < count) {
        const at = queue[head++];
        for (const p of [at - 1, at + 1, at - side, at + side]) {
            if (p < side || p >= alpha.length - side || p % side === 0 || p % side === side - 1) continue;
            if (seen[p] || alpha[p] < 140 || alpha[p - 1] < 80 || alpha[p + 1] < 80 ||
                alpha[p - side] < 80 || alpha[p + side] < 80) continue;
            seen[p] = 1;
            queue[count++] = p;
        }
    }
    return seen;
}

function checkPose(alpha, side, pose, view, fit, wrist, label) {
    const body = connected(alpha, side);
    const scale = side / 144;
    const width = 1 + (fit.wide - 1) * (view === 2 ? .76 : 1);
    const landmarks = wrist ? [...pose, ...wrist] : pose;
    for (let i = 3; i < landmarks.length; i += 2) {
        const x = Math.round((72 + (landmarks[i] - 72) * width) * scale);
        const y = Math.round((139 + (landmarks[i + 1] - 139) * fit.tall) * scale);
        if (i === pose.length) assert.ok(alpha[y * side + x] > 170, label + ' lost the raised fist');
        const radius = Math.ceil(5 * scale);
        let pixels = 0;
        for (let v = y - radius; v <= y + radius; v++)
            for (let u = x - radius; u <= x + radius; u++)
                pixels += body[v * side + u];
        assert.ok(pixels >= 4, label + ' disconnected arm near ' + x + ', ' + y);
    }
}

// These wrists rise past the scarf line, outside the near-arm registration.
// In particular, trimming the previous collar must not cut the far fist off.
const raisedFists = { 9: [114, 56], 10: [110, 67], 16: [109, 57] };

test('the new field cast keeps shoulder, elbow and hand joined through every turn and stride', async () => {
    for (const id of Object.keys(sources.eventReferences)) {
        const fit = costume(id);
        for (const tier of ['idle', 'motion', 'motion-1x']) {
            const bytes = await readFile(new URL(tier + '/' + id + '.webp', pages));
            const { data, info } = await sharp(bytes).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
            const side = tier === 'motion-1x' ? 96 : 144;
            const alpha = Buffer.alloc(side * side);
            const cols = info.width / side;
            for (let i = 0; i < data.length / alpha.length; i++) {
                const view = tier === 'idle' ? i : Math.floor(i / 16);
                const frame = tier === 'idle' ? 0 : 1 + i % 16;
                for (let y = 0; y < side; y++) {
                    const offset = (Math.floor(i / cols) * side + y) * info.width + i % cols * side;
                    data.copy(alpha, y * side, offset, offset + side);
                }
                const pose = joints[view][frame];
                const wrist = view === 2 && raisedFists[frame];
                checkPose(alpha, side, pose, view, fit, wrist, id + '/' + tier + '/' + i);
            }
        }
    }
});

// Follow the boot out of its cell and onto the road. A common solid patch
// must stay grounded on each half-cycle, including the reflected left step.
// Testing the cell baseline alone does not detect a foot sliding backwards.
test('event walk contacts hold their patch of road at the live stride length', async () => {
    for (const id of Object.keys(sources.eventReferences)) {
        for (const tier of ['motion', 'motion-1x']) {
            const model = paintedNpcModel(id, false, tier === 'motion-1x');
            const bytes = await readFile(new URL(tier + '/' + id + '.webp', pages));
            const { data, info } = await sharp(bytes).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
            for (const direction of [2, 6]) {
                const clip = model.banks[direction].walk;
                const side = info.width / clip.cols;
                const scale = side / clip.cell[0];
                const stride = clip.speed * clip.period * scale / clip.count;
                const mirror = direction === 6;
                for (const start of [0, 4]) {
                    const support = new Uint8Array(side);
                    for (let i = 0; i < 4; i++) {
                        const cell = npcCell(clip.firstCell, start + i, clip.count, mirror);
                        const top = Math.floor(cell / clip.cols) * side, left = cell % clip.cols * side;
                        const offset = Math.round(i * stride) * (mirror ? -1 : 1);
                        for (let x = 0; x < side; x++) {
                            const road = (mirror ? side - 1 - x : x) + offset;
                            if (road < 0 || road >= side) continue;
                            for (let y = Math.floor(135 * scale); y < side; y++) {
                                if (data[(top + y) * info.width + left + x] >= 128) {
                                    support[road]++;
                                    break;
                                }
                            }
                        }
                    }
                    let run = 0, planted = 0;
                    for (const count of support) {
                        run = count === 4 ? run + 1 : 0;
                        planted = Math.max(planted, run);
                    }
                    assert.ok(planted >= 8 * scale, [id, tier, direction, start, planted].join('/'));
                }
            }
        }
    }
});
