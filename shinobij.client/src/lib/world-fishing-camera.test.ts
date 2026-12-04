import assert from 'node:assert/strict';
import test from 'node:test';
import { createFishingCameraLimit } from './world-fishing-camera';

test('both Jade River fishing targets retain 44 px of clearance on the bridge', () => {
    const limit = createFishingCameraLimit([{ sector: 18, size: 12, x: 100, y: 200 }]);
    const player = { x: 104.5, y: 205.5 };
    for (const aim of [[-2, -2], [2, 2]]) {
        const [x, y] = limit(aim, 18, player, 368, 368, 52);
        for (const row of [2.5, 8.5]) {
            const cx = 184 + (102.5 - player.x - x) * 52;
            const cy = 184 + (200 + row - player.y - y) * 52;
            assert(cx >= 22 && cx <= 346 && cy >= 22 && cy <= 346);
        }
    }
});

test('a speaker near North Docks cannot push the Dockside shoal behind the HUD', () => {
    const limit = createFishingCameraLimit([{ sector: 2, size: 12, x: 0, y: 0 }]);
    const player = { x: 2.5, y: 6.5 };
    const [x, y] = limit([-1.5, -1.76], 2, player, 368, 368, 52);
    assert.equal(x, -1.5);
    assert.equal(Math.round(184 + (2 - y) * 52), 346);
    assert.deepEqual(limit([0, 0], 2, player, 368, 368, 52), [0, 0]);
    assert.deepEqual(limit([-1.5, -1.76], 42, player, 368, 368, 52), [-1.5, -1.76]);
});
