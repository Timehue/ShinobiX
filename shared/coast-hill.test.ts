import test from 'node:test';
import assert from 'node:assert/strict';
import {
    HILLS, HILL_ACTIVE_MS, HILL_WIN_POINTS, activeHillIndex, freshHillScore, hillReachedWin, hillWinner, onHill, stepHill, type HillScore,
} from './coast-hill.js';

const none = { challenger: 0, defender: 0 };
const run = (score: HillScore, hill: number, present: typeof none, ms: number, step = 1_000) => {
    let next = score;
    for (let t = 0; t < ms; t += step) next = stepHill(next, hill, present, step);
    return next;
};

test('the hills are the painted markers and a touching tile counts as on the hill', () => {
    assert.deepEqual(HILLS.map((hill) => hill.tile), [26, 45, 116]);
    assert.equal(onHill(HILLS[0]!, 27), true, 'the approach tile');
    assert.equal(onHill(HILLS[0]!, 26 + 13), true, 'a diagonal neighbour');
    assert.equal(onHill(HILLS[0]!, 29), false);
    assert.equal(onHill(HILLS[1]!, 47), false);
    assert.equal(onHill(HILLS[0]!, undefined), false);
});

test('each hill is active for three minutes in turn', () => {
    assert.equal(activeHillIndex(0), 0);
    assert.equal(activeHillIndex(HILL_ACTIVE_MS - 1), 0);
    assert.equal(activeHillIndex(HILL_ACTIVE_MS), 1);
    assert.equal(activeHillIndex(2 * HILL_ACTIVE_MS + 5), 2);
    assert.equal(activeHillIndex(10 * HILL_ACTIVE_MS), 2);
});

test('five seconds alone captures, then a point every five seconds while held alone', () => {
    let score = run(freshHillScore(), 0, { challenger: 1, defender: 0 }, 4_000);
    assert.equal(score.holder, null);
    assert.equal(score.capturing?.ms, 4_000);
    score = run(score, 0, { challenger: 2, defender: 0 }, 1_000);
    assert.equal(score.holder, 'challenger');
    assert.equal(score.points.challenger, 0);
    score = run(score, 0, { challenger: 1, defender: 0 }, 10_000);
    assert.equal(score.points.challenger, 2);
});

test('a contested hill scores nothing and an empty one keeps its holder', () => {
    let score = run(freshHillScore(), 0, { challenger: 1, defender: 0 }, 10_000);
    assert.equal(score.points.challenger, 1);
    score = run(score, 0, { challenger: 1, defender: 3 }, 30_000);
    assert.equal(score.points.challenger, 1, 'contested');
    assert.equal(score.points.defender, 0);
    score = run(score, 0, none, 30_000);
    assert.equal(score.holder, 'challenger');
    assert.equal(score.points.challenger, 1, 'empty');
});

test('the other side takes the hill by standing on it alone for five seconds', () => {
    let score = run(freshHillScore(), 0, { challenger: 1, defender: 0 }, 6_000);
    score = run(score, 0, { challenger: 0, defender: 1 }, 3_000);
    assert.equal(score.holder, 'challenger');
    score = run(score, 0, { challenger: 1, defender: 1 }, 1_000);
    assert.equal(score.capturing, null, 'contesting resets the capture');
    score = run(score, 0, { challenger: 0, defender: 1 }, 5_000);
    assert.equal(score.holder, 'defender');
});

test('a new active hill starts neutral', () => {
    let score = run(freshHillScore(), 0, { challenger: 1, defender: 0 }, 20_000);
    score = stepHill(score, 1, none, 1_000);
    assert.equal(score.hill, 1);
    assert.equal(score.holder, null);
});

test('one step credits at most five seconds, and points stop at 60', () => {
    const held: HillScore = { ...freshHillScore(), holder: 'defender' };
    assert.equal(stepHill(held, 0, { challenger: 0, defender: 1 }, 60_000).points.defender, 1);
    const near: HillScore = { ...held, points: { challenger: 0, defender: HILL_WIN_POINTS - 1 } };
    const done = stepHill(stepHill(near, 0, { challenger: 0, defender: 1 }, 5_000), 0, { challenger: 0, defender: 1 }, 5_000);
    assert.equal(done.points.defender, HILL_WIN_POINTS);
    assert.equal(hillReachedWin(done), true);
    assert.equal(hillWinner(done), 'defender');
    assert.equal(hillWinner(freshHillScore()), 'draw');
});
