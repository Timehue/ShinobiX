import test from 'node:test';
import assert from 'node:assert/strict';
import { appendExpeditionStep, stepsSince } from './expedition-path.js';

test('partner motion follows turns and backtracking, skips repeats, and snaps across gaps', () => {
    let path = appendExpeditionStep(undefined, 1, 9, 10, 11);
    for (const tile of [20, 21, 20, 11]) path = appendExpeditionStep(path, 1, 9, path.tiles.at(-1)!, tile);
    assert.deepEqual(stepsSince(path, 0, 10, 11), [11, 20, 21, 20, 11]);
    assert.deepEqual(stepsSince(path, 1, 11, 11), [20, 21, 20, 11]);
    assert.deepEqual(stepsSince(path, 5, 11, 11), []);
    assert.equal(stepsSince(path, 2, 19, 11), null);
    assert.equal(stepsSince(appendExpeditionStep(path, 2, 9, 11, 12), 5, 11, 12), null);
    assert.equal(stepsSince(appendExpeditionStep(undefined, 2, 9, 8, 9), 0, 8, 9), null);
    for (let i = 0; i < 30; i++) path = appendExpeditionStep(path, 1, 9, path.tiles.at(-1)!, i % 2 ? 11 : 12);
    assert.equal(path.tiles.length, 13);
    assert.equal(stepsSince(path, 1, 11, 11), null);
});
