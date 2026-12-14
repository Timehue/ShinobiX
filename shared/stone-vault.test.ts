import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pressed, shiftStone, stoneVault, validVault, vaultPlan, vaultRoute, vaultSolved, vaultTrials } from './stone-vault.js';
import { dungeonPattern, elementalDungeonFloor, elementalFloorWalkable } from './elemental-dungeon-floor.js';

test('10,000 Earth seeds cover all 96 rotations and six switchbacks, with no Sanctum bypass', () => {
    const boards = new Set<string>(), patterns = new Set<number>(), profiles = new Set<string>();
    for (let seed = 0; seed < 10000; seed++) {
        const token = seed.toString(16).padStart(32, '0');
        for (let phase = 0; phase < vaultTrials.length; phase++) {
            const board = stoneVault(token, phase);
            const key = JSON.stringify(board);
            if (boards.has(key)) continue;
            boards.add(key);
            const route = vaultRoute(board);
            assert.ok(route && route.length >= [5, 11, 10, 21][phase]!, key);
            assert.ok(validVault(token, phase, route));
            assert.ok(!validVault(token, phase, route.slice(0, -1)));
            assert.ok(!validVault(token, phase, [...route, route.at(-1)]));
            let state = board.start;
            for (const to of route) {
                const next = shiftStone(board, state, to)!;
                if (to === board.gate || next.stones.includes(board.gate)) assert.ok(pressed(board, state, 0));
                state = next;
            }
            assert.ok(vaultSolved(board, state));
        }
        const pattern = dungeonPattern(token);
        const floor = elementalDungeonFloor(token, 2, true, undefined, 'vault');
        const path = floor.secretPath!, room = floor.vault!;
        assert.equal(path[0], floor.spawn);
        assert.equal(path.at(-1), room.anchor);
        if (patterns.has(pattern)) continue;
        patterns.add(pattern);
        assert.deepEqual(elementalDungeonFloor('guest', 2, true, pattern, 'vault').secretPath, path);
        assert.equal(elementalDungeonFloor(token, 1, true, pattern, 'vault').vault, undefined);
        assert.equal(elementalDungeonFloor(token, 2, true).tiles[room.anchor]!.kind, 'wall');
        const bend = path.findIndex((t, i) => i && Math.abs(t - path[i - 1]!) === floor.width);
        profiles.add(Math.abs(room.y - floor.rooms.gate.y) + '/' + (path[bend]! % floor.width - room.x));
        for (const [i, t] of path.entries()) {
            assert.ok(elementalFloorWalkable(floor, t, false));
            if (i) assert.ok([1, floor.width].includes(Math.abs(t - path[i - 1]!)));
        }
        const reachable = new Set([floor.spawn]);
        for (const i of reachable) for (const j of [i - 1, i + 1, i - floor.width, i + floor.width]) {
            if (elementalFloorWalkable(floor, j, false)) reachable.add(j);
        }
        assert.ok(reachable.has(room.anchor));
        assert.ok(!reachable.has(floor.rooms.sanctum.anchor));
    }
    assert.equal(patterns.size, 24);
    assert.equal(boards.size, 96);
    assert.equal(profiles.size, 6);
});

test('masonry, edges, wrong carvings, stacked blocks and closed gates stop a push', () => {
    const board = vaultPlan(3, 0, 0);
    assert.equal(shiftStone(board, { at: 15, stones: [16, 6, 18] }, 16), null);
    assert.equal(shiftStone(board, { at: 15, stones: [6, 16, 18] }, 16), null);
    assert.equal(shiftStone(board, { at: 15, stones: [6, 16, 21] }, 16), null);
    assert.equal(shiftStone(board, { at: 11, stones: [16, 6, 21] }, 16), null);
    assert.equal(shiftStone(board, { at: 9, stones: [16, 6, 18] }, 10), null);
    assert.equal(shiftStone(board, board.start, 12), null);
    assert.equal(vaultSolved(board, { at: 0, stones: [21, 9, 4] }), false);
    assert.equal(vaultRoute(board, { at: 5, stones: [0, 18, 6] }), null);
    for (const invalid of [null, [], [1.5], ['4'], [99], [-1], [0, 5, 6], Array(257).fill(0)]) {
        assert.equal(validVault('stone', 0, invalid), false);
    }
    assert.equal(validVault('stone', 4, [1]), false);
});
