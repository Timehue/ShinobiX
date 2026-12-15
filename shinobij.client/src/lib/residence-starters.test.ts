import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { starterModel } from './player-model';
import { HOME_SKILLS } from '../../../shared/residence';
import { practiceEffects } from './residence-motion';

test('a changed avatar keeps the selected Home starter and old portraits still select a starter', () => {
    assert.equal(starterModel('/starter-avatar-two.webp'), 'starter-two');
    assert.equal(starterModel('/starter-avatar-one.webp', 'starter-two'), 'starter-two');
    assert.equal(starterModel('/starter-avatar-two.webp', 'starter-one'), 'starter-one');
});

test('all Starter 2 Home poses have isolated edges and a visible grounded body', async () => {
    const unique = new Set<string>();
    for (const [part, columns, rows] of [
        ['idle-v1', 4, 2], ['step-v1', 8, 2], ['walk-v1', 4, 2],
        ['practice', 4, HOME_SKILLS.length], ['reactions', 4, HOME_SKILLS.length],
    ] as const) {
        const path = fileURLToPath(new URL('../../public/residence/starter-two-' + part + '.webp', import.meta.url));
        const { data, info } = await sharp(path).raw().toBuffer({ resolveWithObject: true });
        const size = info.width / columns;
        assert.equal(info.channels, 4);
        assert.equal(info.height, rows * size);
        for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
            const stamp = createHash('sha256');
            let area = 0, foot = 0, rim = 0, yellow = 0;
            const label = part + ' row ' + r + ' column ' + c;
            for (let y = 0; y < size; y++) {
                const start = 4 * ((r * size + y) * info.width + c * size);
                stamp.update(data.subarray(start, start + 4 * size));
                for (let x = 0; x < size; x++) {
                    const i = start + 4 * x;
                    if (data[i+3]! < 40) continue;
                    if (x === 0 || y === 0 || x === size - 1 || y === size - 1) assert.fail('Clipped ' + label);
                    foot = y;
                    area++;
                    if (data[i-1]! > 60 && data[i+7]! > 60 && data[i+3-info.width*4]! > 60 && data[i+3+info.width*4]! > 60) continue;
                    rim++;
                    if (data[i]! > 170 && data[i+1]! > 125 && data[i+1]! - data[i+2]! > 44 && data[i]! - data[i+2]! > 60) yellow++;
                }
            }
            assert.ok(area > size * size * 0.15 && foot >= size - 9, label);
            assert.ok(yellow < rim * 0.01, 'Warm outline in ' + label);
            const hash = stamp.digest('hex');
            assert.ok(!unique.has(hash), 'Repeated pose in ' + label);
            unique.add(hash);
        }
    }
    assert.equal(unique.size, 104);
});

test('the fishing line starts at each painted rod tip in local coordinates', () => {
    for (const starter of ['starter-one', 'starter-two'] as const) {
        const points: number[][] = [];
        const ctx = { beginPath() {}, stroke() {}, lineTo() {}, ellipse() {}, arc() {}, fill() {},
            moveTo(x: number, y: number) { points.push([x,y]); } } as unknown as CanvasRenderingContext2D;
        for (let frame = 4; frame < 8; frame++) practiceEffects(ctx, 'fishing', frame, 0.5, '', starter);
        assert.deepEqual(points, starter === 'starter-one'
            ? [[39,166],[35,150],[46,50],[31,129]] : [[32,169],[32,149],[35,49],[31,135]]);
    }
});
