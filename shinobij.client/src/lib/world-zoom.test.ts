import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD_ZOOM_IN, worldTilePx, worldTilesAcross, worldZoomRange } from './continuous-world-renderer';
import { clampWorldZoom, sectorFrameOffset, snapHeading, steppedWorldZoom, wheelZoomFactor } from './world-zoom';

test('the default zoom draws the same scale as before', () => {
    for (const [w, h] of [[1080, 1080], [528, 528], [364, 364], [300, 300]]) {
        assert.equal(worldTilePx(w, h), w / worldTilesAcross(w));
        assert.equal(worldTilePx(w, h, steppedWorldZoom(1, w, h)), w / worldTilesAcross(w));
    }
});

test('the farthest zoom fits the whole sector with a little road around it', () => {
    // A phone (about 7 tiles across) opens out to 13; a desktop square from 12 to 13.
    const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
    near(364 / worldTilePx(364, 364, 0.01), 13);
    near(1080 / worldTilePx(1080, 1080, 0.01), 13);
    // A wide, short view is limited by its height.
    near(600 / worldTilePx(1000, 600, 0.01), 13);
});

test('the closest zoom is a little nearer than the default', () => {
    assert.equal(worldZoomRange(364, 364)[1], WORLD_ZOOM_IN);
    assert.equal(worldTilePx(1080, 1080, 9), 90 * WORLD_ZOOM_IN);
    assert.ok(WORLD_ZOOM_IN > 1 && WORLD_ZOOM_IN <= 1.5);
});

test('an empty view does not divide by zero', () => {
    assert.deepEqual(worldZoomRange(0, 0), [1, WORLD_ZOOM_IN]);
    assert.equal(worldTilePx(0, 0, 1), 0);
    assert.equal(clampWorldZoom(5, 0, 0), WORLD_ZOOM_IN);
});

test('zoom steps keep 1 exact and stay in range', () => {
    assert.equal(steppedWorldZoom(1.01, 364, 364), 1);
    assert.ok(steppedWorldZoom(1.1, 364, 364) > 1);
    assert.equal(steppedWorldZoom(4, 364, 364), WORLD_ZOOM_IN);
    assert.equal(steppedWorldZoom(0.01, 364, 364), worldZoomRange(364, 364)[0]);
});

test('scrolling down zooms out and up zooms in, per notch, bounded', () => {
    assert.ok(wheelZoomFactor(100) < 1 && wheelZoomFactor(-100) > 1);
    assert.equal(wheelZoomFactor(3, 1), wheelZoomFactor(48));
    assert.equal(wheelZoomFactor(10_000), wheelZoomFactor(300));
});

test('the camera follows the player at the default zoom and frames the sector at the farthest', () => {
    const chunk = { x: 100, y: 200 };
    const camera = { x: 101, y: 211 }; // the player at the sector's west / south edge
    // A 1080 px desktop square: 12 tiles across at zoom 1, 13 at its farthest (12/13).
    assert.deepEqual(sectorFrameOffset(camera, chunk, 1080, 1080, 1), [0, 0]);
    assert.deepEqual(sectorFrameOffset(camera, undefined, 1080, 1080, 12 / 13), [0, 0]);
    const [dx, dy] = sectorFrameOffset(camera, chunk, 1080, 1080, 12 / 13);
    const centre = { x: camera.x + dx, y: camera.y + dy };
    assert.ok(Math.abs(centre.x - 106) < 1e-9 && Math.abs(centre.y - 206) < 1e-9, JSON.stringify(centre));
    // The whole sector [100,112] x [200,212] is on screen.
    assert.ok(centre.x - 6.5 <= 100 && centre.x + 6.5 >= 112);
    assert.ok(centre.y - 6.5 <= 200 && centre.y + 6.5 >= 212);
    // On the road four tiles past the sector's east edge, the player stays on screen.
    const road = { x: 116, y: 206 };
    const [rx] = sectorFrameOffset(road, chunk, 1080, 1080, 12 / 13);
    assert.ok(Math.abs(rx) <= 6.5 - 1 + 1e-9, `player ${-rx} tiles from the centre`);
    // A phone opens out from 7 tiles to 13 and frames the same way.
    const [px, py] = sectorFrameOffset(camera, chunk, 364, 364, worldZoomRange(364, 364)[0]);
    assert.ok(Math.abs(camera.x + px - 106) < 1e-9 && Math.abs(camera.y + py - 206) < 1e-9);
    // Half way out, the camera is half way to the frame.
    const half = sectorFrameOffset(camera, chunk, 1080, 1080, (1 + 12 / 13) / 2);
    assert.ok(Math.abs(half[0]) > 0 && Math.abs(half[0]) < Math.abs(dx));
});

test('a held finger snaps to eight headings', () => {
    const east = snapHeading(10, 1), south = snapHeading(0, 10), northWest = snapHeading(-10, -9);
    assert.ok(Math.abs(east.x - 1) < 1e-9 && Math.abs(east.y) < 1e-9);
    assert.ok(Math.abs(south.y - 1) < 1e-9);
    assert.ok(northWest.x < 0 && northWest.y < 0);
});
