import assert from 'node:assert/strict';
import test from 'node:test';
import { easeLean, recordLean, type LeanView } from './world-camera-ease';

const frame = 1 / 60;
const standing = { walked: false, moving: false, placed: false, pressed: false };
const settle = (state: typeof standing, frames: number, dt = frame) => {
    let lean = [0, 0], largest = 0;
    for (let i = 0; i < frames; i++) {
        const next = easeLean(lean, [.6, -1.6], dt, state);
        largest = Math.max(largest, Math.hypot(next[0] - lean[0], next[1] - lean[1]));
        lean = next;
    }
    return { lean, largest };
};

test('a sector opens already framed', () => {
    assert.deepEqual(easeLean([0, 0], [.6, -1.6], frame, { ...standing, placed: true }), [.6, -1.6]);
});

test('a resident loading after arrival glides the view instead of jumping it', () => {
    const { lean, largest } = settle(standing, 60);
    assert.ok(largest < .25, `moved ${largest} tiles in one frame`);
    assert.deepEqual(lean, [.6, -1.6], 'and it is settled within a second');
});

test('one slow frame is not a jump for a standing player, whether or not they walked before', () => {
    assert.ok(settle(standing, 1, .5).largest < .5);
    assert.ok(settle({ ...standing, walked: true }, 1, .5).largest < .5);
});

test('a press holds the view of a standing player', () => {
    const lean = [.2, -.3];
    assert.equal(easeLean(lean, [.6, -1.6], frame, { ...standing, pressed: true }), lean);
    assert.equal(easeLean(lean, [.6, -1.6], frame, { ...standing, walked: true, pressed: true }), lean);
});

test('walking keeps its own ease and settles exactly', () => {
    const walking = { ...standing, walked: true, moving: true };
    assert.deepEqual(easeLean([0, 0], [1, 0], .1, walking), [.4, 0]);
    assert.deepEqual(easeLean([.995, 0], [1, 0], frame, walking), [1, 0]);
    // Aiming again on the way does not snap the view.
    assert.deepEqual(easeLean([0, 0], [1, 0], .1, { ...walking, placed: true }), [.4, 0]);
});

test('the first recorded lean is what the player saw when they aimed', () => {
    const views: LeanView[] = [];
    for (let at = 0; at <= 1000; at += 10) recordLean(views, at, [at < 500 ? 0 : Math.min(1, (at - 500) / 100), 0]);
    assert.deepEqual(views, [{ at: 600, lean: [1, 0] }], 'an idle camera keeps one entry');
    recordLean(views, 1010, [1.5, 0]);
    recordLean(views, 1200, [2, 0]);
    assert.deepEqual(views[0].lean, [1, 0], 'a tap 190 ms into a glide was aimed before it');
    recordLean(views, 1320, [2, 0]);
    assert.deepEqual(views[0].lean, [1.5, 0]);
    recordLean(views, 1600, [2, 0]);
    assert.deepEqual(views[0].lean, [2, 0], 'and long after it, at the view on screen');
});
