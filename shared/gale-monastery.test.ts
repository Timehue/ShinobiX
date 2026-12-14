import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atSummit, climb, galeTrials, gustAt, monastery, monasteryChart, mountainRoute, validAscent } from './gale-monastery.js';
import { elementalDungeonFloor, elementalFloorWalkable } from './elemental-dungeon-floor.js';

test('10,000 seeds cover all 192 climbs and every forecast has an affordable route', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10000; i++) {
        const token = i.toString(16).padStart(32, '0');
        for (let phase = 0; phase < galeTrials.length; phase++) {
            const board = monastery(token, phase);
            const key = [phase, board.layout, board.summit, ...board.gusts].join('/');
            if (seen.has(key)) continue;
            seen.add(key);
            const steps = mountainRoute(board)!;
            assert.ok(steps.length >= 7);
            assert.ok(validAscent(token, phase, steps));
            assert.ok(!validAscent(token, phase, steps.slice(0, -1)));
            assert.ok(!validAscent(token, phase, [...steps, board.summit]));
            if (phase > 0) assert.ok(!validAscent(token, phase, [...Array(4).fill(board.start.at), ...steps]));
            let state = board.start;
            for (const to of steps) {
                const next = climb(board, state, to)!;
                if (next.flags !== state.flags && board.reverse) assert.equal(gustAt(board, next), gustAt(board, state, 3));
                state = next;
            }
            assert.ok(atSummit(board, state));
        }
    }
    assert.equal(seen.size, 192);
    for (const invalid of [null, [], [99], ['1'], [-1], [2.5], [13, 0], Array(129).fill(13)]) {
        assert.equal(validAscent('mountain', 0, invalid), false);
    }
    assert.equal(validAscent('wind', galeTrials.length, [1]), false);
});

test('headwinds stop a crossing, silk needs a tailwind and waiting needs a roof', () => {
    const board = monasteryChart(0, false, 0, 2);
    assert.equal(climb(board, board.start, 13)?.beat, 1);
    assert.equal(climb(board, { ...board.start, at: 14 }, 14), null);
    assert.equal(climb(board, { ...board.start, at: 12 }, 8), null);
    assert.equal(climb(board, { ...board.start, at: 12, beat: 1 }, 8)?.at, 8);
    assert.equal(climb(board, { ...board.start, at: 9, beat: 1 }, 5), null);
    assert.equal(climb(board, { ...board.start, at: 9, beat: 2 }, 5)?.at, 5);
    assert.equal(atSummit(board, { ...board.start, at: board.summit }), false);
});

test('all six spans are party-stable, continuous, isolated from the Sanctum and absent on old runs', () => {
    const variants = new Set<string>();
    for (let pattern = 0; pattern < 24; pattern++) {
        const board = elementalDungeonFloor('mountain', 2, true, pattern, 'monastery');
        const hidden = board.monastery!;
        const path = board.secretPath!;
        const closed = elementalDungeonFloor('mountain', 2, true, pattern);
        assert.equal(closed.tiles[hidden.anchor]!.kind, 'wall');
        assert.equal(elementalDungeonFloor('mountain', 1, true, pattern, 'monastery').monastery, undefined);
        assert.deepEqual(path, elementalDungeonFloor('other', 2, false, pattern, 'monastery').secretPath);
        assert.equal(path[0], board.spawn);
        assert.equal(path.at(-1), hidden.anchor);
        const turn = path.findIndex((tile, i) => i > 0 && Math.abs(tile - path[i-1]!) === board.width);
        variants.add(Math.abs(hidden.y - board.rooms.gate.y) + '/' + (path[turn]! % board.width - hidden.x));
        for (const [i, tile] of path.entries()) {
            assert.equal(elementalFloorWalkable(board, tile, false), true);
            if (i) assert.ok([1, board.width].includes(Math.abs(tile - path[i-1]!)));
        }
        const seen = new Set([board.spawn]);
        for (const i of seen) for (const n of [i-1, i+1, i-board.width, i+board.width]) {
            if (elementalFloorWalkable(board, n, false)) seen.add(n);
        }
        assert.equal(seen.has(board.rooms.sanctum.anchor), false);
        assert.ok(seen.has(board.rooms.side.anchor));
        assert.ok(seen.has(hidden.anchor));
    }
    assert.equal(variants.size, 6);
});
