import test from 'node:test';
import assert from 'node:assert/strict';
import { isWalkableTile, nearestInMask, nearestWalkableTile, pathInMask, tileNeighbors, walkableTiles, walkPath } from './sector-walk-mask.js';
import { SECTOR_FLOOR_LAYOUTS } from './sector-floor-layouts.js';

test('unmasked sectors preserve all valid tiles, including boundary tiles', () => {
    assert.deepEqual(walkableTiles(31, false), Array.from({ length: 144 }, (_, tile) => tile));
    for (const tile of [-1, 144, .5, NaN]) assert.equal(isWalkableTile(31, tile), false);
    assert.deepEqual(tileNeighbors(11), [10, 23]);
});

test('paths go around a solid footprint using cardinal steps, without row wrapping', () => {
    const mask = Array.from({ length: 12 }, () => '............');
    mask[5] = '....BBBB....';
    const path = pathInMask(mask, 63, 68)!;
    assert.ok(path.length > 6);
    assert.equal(path[0], 63); assert.equal(path.at(-1), 68);
    for (let index = 1; index < path.length; index++) assert.ok(tileNeighbors(path[index - 1]!).includes(path[index]!));
    assert.equal(pathInMask(mask, 64, 68), null);
});

test('painted foundations, annexes and garden water block feet while their approaches remain open', () => {
    const landmarks = [
        { sector: 7, solid: [30, 32, 33, 34, 35, 39, 40, 49, 50, 51, 52], open: [27, 28, 29, 31, 41, 43, 64] },
        { sector: 31, solid: [16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 40, 41, 74, 75, 80, 81, 98, 99, 104, 105], open: [5, 39, 62, 68, 109, 111, 117] },
        { sector: 43, solid: [91, 92, 97, 98], open: [56, 68, 79, 80, 85, 86, 93, 104] },
        { sector: 45, solid: [20, 32, 35, 55, 67, 105, 117, 129], open: [43, 44, 45, 80, 102, 128] },
        { sector: 47, solid: [74, 86, 97, 98, 99, 110, 121, 126, 127, 128, 129, 130], open: [124] },
        { sector: 49, solid: [91, 92, 103, 104, 105, 115, 116, 117], open: [65, 77] },
        { sector: 68, solid: [57, 69, 81], open: [] },
        { sector: 70, solid: [33, 42, 45], open: [] },
        { sector: 71, solid: [34, 46], open: [] },
        { sector: 73, solid: [93, 94], open: [137, 138] },
        { sector: 74, solid: [9, 21, 38, 44, 56, 80], open: [5, 52, 67, 68, 69, 71] },
    ];
    for (const {sector, solid, open} of landmarks) {
        for (const tile of solid) assert.equal(isWalkableTile(sector, tile), false, `solid ${sector}:${tile}`);
        for (const tile of open) assert.equal(isWalkableTile(sector, tile), true, `passage ${sector}:${tile}`);
    }
});

test('blocked destinations snap deterministically, and disconnected islands have no path', () => {
    const mask = Array.from({ length: 12 }, () => '############');
    mask[4] = '.....#......'; mask[5] = '.....#......';
    assert.equal(nearestInMask(mask, 65), 64);
    assert.equal(pathInMask(mask, 64, 66), null);
    assert.equal(nearestInMask(undefined, 143), 143);
});

test('every tile tap in every admitted sector resolves to reachable open ground', () => {
    for (const layout of Object.values(SECTOR_FLOOR_LAYOUTS)) {
        const start = walkableTiles(layout.sector)[0]!;
        for (let tile = 0; tile < 144; tile++) {
            const destination = nearestWalkableTile(layout.sector, tile);
            assert.ok(isWalkableTile(layout.sector, destination), `${layout.sector}:${tile}`);
            assert.ok(walkPath(layout.sector, start, destination), `${layout.sector}:${tile} unreachable`);
            assert.equal(nearestWalkableTile(layout.sector, tile, false), tile);
        }
    }
});
