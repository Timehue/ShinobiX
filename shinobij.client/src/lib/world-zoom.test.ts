import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD_ZOOM_IN, worldTilePx, worldTilesAcross, worldZoomRange } from './continuous-world-renderer';
import { clampWorldZoom, snapHeading, steppedWorldZoom, wheelZoomFactor } from './world-zoom';

test('the default zoom draws the same scale as before', () => {
    for (const [w, h] of [[1080, 1080], [528, 528], [364, 364], [300, 300]]) {
        assert.equal(worldTilePx(w, h), w / worldTilesAcross(w));
        assert.equal(worldTilePx(w, h, steppedWorldZoom(1, w, h)), w / worldTilesAcross(w));
    }
});

test('the farthest zoom shows a little more than a 12-tile sector', () => {
    // A phone (about 7 tiles across) opens out to 15; a desktop square from 12 to 15.
    const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
    near(364 / worldTilePx(364, 364, 0.01), 15);
    near(1080 / worldTilePx(1080, 1080, 0.01), 15);
    // A wide, short view is limited by its height.
    near(600 / worldTilePx(1000, 600, 0.01), 15);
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

test('a held finger snaps to eight headings', () => {
    const east = snapHeading(10, 1), south = snapHeading(0, 10), northWest = snapHeading(-10, -9);
    assert.ok(Math.abs(east.x - 1) < 1e-9 && Math.abs(east.y) < 1e-9);
    assert.ok(Math.abs(south.y - 1) < 1e-9);
    assert.ok(northWest.x < 0 && northWest.y < 0);
});
