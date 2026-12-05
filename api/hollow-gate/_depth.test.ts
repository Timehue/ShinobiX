import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyHollowGateDepthReached } from './_depth.js';
import { HOLLOW_GATE_DEPTH_BOARD_MAX, mergeHollowGateDepthBoard, upsertHollowGateDepthBoard } from './_depth-board.js';

test('reaching a floor raises the Deepest Floor record and never lowers it', () => {
    const first = applyHollowGateDepthReached({ hollowGateDeepestFloor: 3 }, 7);
    assert.equal(first.character.hollowGateDeepestFloor, 7);
    assert.equal(first.milestone, null);
    const shallower = applyHollowGateDepthReached({ hollowGateDeepestFloor: 12 }, 6);
    assert.equal(shallower.character.hollowGateDeepestFloor, 12);
});

test('a depth milestone pays once, on first arrival only', () => {
    const start = { fateShards: 5, hollowShards: 40 };
    const paid = applyHollowGateDepthReached(start, 10);
    assert.deepEqual(paid.milestone, { floor: 10, fateShards: 10, hollowShards: 150 });
    assert.equal(paid.character.fateShards, 15);
    assert.equal(paid.character.hollowShards, 190);
    assert.deepEqual(paid.character.hollowGateDepthMilestones, [10]);

    const again = applyHollowGateDepthReached(paid.character, 10);
    assert.equal(again.milestone, null, 'a second run reaching floor 10 pays nothing');
    assert.equal(again.character.fateShards, 15);
    assert.equal(again.character.hollowShards, 190);

    const deeper = applyHollowGateDepthReached(again.character, 20);
    assert.deepEqual(deeper.milestone, { floor: 20, fateShards: 25, hollowShards: 400 });
    assert.deepEqual(deeper.character.hollowGateDepthMilestones, [10, 20]);
});

test('non-milestone floors pay nothing', () => {
    for (const floor of [1, 5, 6, 11, 19]) {
        const result = applyHollowGateDepthReached({ fateShards: 1 }, floor);
        assert.equal(result.milestone, null, `floor ${floor}`);
        assert.equal(result.character.fateShards, 1);
    }
});

test('the weekly board keeps each player\'s best, deepest first, earliest breaking ties', () => {
    let board = mergeHollowGateDepthBoard(null, { slug: 'a', name: 'A', floor: 8, at: 100 });
    board = mergeHollowGateDepthBoard(board, { slug: 'b', name: 'B', floor: 12, at: 200 });
    board = mergeHollowGateDepthBoard(board, { slug: 'c', name: 'C', floor: 8, at: 50 });
    board = mergeHollowGateDepthBoard(board, { slug: 'a', name: 'A', floor: 6, at: 300 });
    assert.deepEqual(board.map((row) => [row.slug, row.floor]), [['b', 12], ['c', 8], ['a', 8]]);
    board = mergeHollowGateDepthBoard(board, { slug: 'a', name: 'A', floor: 15, at: 400 });
    assert.deepEqual(board.map((row) => row.slug), ['a', 'b', 'c']);
    assert.equal(mergeHollowGateDepthBoard([{ junk: true }, null], { slug: 'z', name: 'Z', floor: 1, at: 1 }).length, 1);
});

test('the weekly board is capped', () => {
    let board = mergeHollowGateDepthBoard([], { slug: 's0', name: 'S', floor: 1, at: 0 });
    for (let i = 1; i <= HOLLOW_GATE_DEPTH_BOARD_MAX + 20; i += 1) board = mergeHollowGateDepthBoard(board, { slug: `s${i}`, name: 'S', floor: 1 + (i % 20), at: i });
    assert.equal(board.length, HOLLOW_GATE_DEPTH_BOARD_MAX);
});

test('a board write failure never reaches the descend that caused it', async () => {
    const failing = { get: async () => { throw new Error('store down'); }, set: async () => undefined };
    await assert.doesNotReject(upsertHollowGateDepthBoard({ slug: 'a', name: 'A', floor: 6, at: 1 }, '2026-W49',
        { kv: failing as never, lock: async (_key, fn) => fn() }));
    const stored = new Map<string, unknown>();
    const memory = { get: async <T>(key: string) => (stored.get(key) ?? null) as T | null, set: async (key: string, value: unknown) => { stored.set(key, value); } };
    await upsertHollowGateDepthBoard({ slug: 'a', name: 'A', floor: 6, at: 1 }, '2026-W49', { kv: memory, lock: async (_key, fn) => fn() });
    assert.deepEqual(stored.get('hollow-gate-depth-lb:2026-W49'), [{ slug: 'a', name: 'A', floor: 6, at: 1 }]);
});
