import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgePhases, furnaceBoard, furnaceHeat, rotateStone, validFurnaceTurns } from '../../../shared/fox-furnace';
import { furnaceRoute, practiceTurns } from './furnace-guide';

test('forge suggestions work on partially turned stones and respect both dark and lit flues', () => {
    for (const [phase, round] of forgePhases.entries()) for (let seed = 0; seed < 24; seed++) {
        const token = String(seed);
        const stones = furnaceBoard(token, phase);
        const before = stones.slice();
        const limit = round.limit || 36;
        const path = furnaceRoute(stones, round.target, limit);
        assert.ok(path && path.length);
        assert.deepEqual(stones, before);
        assert.equal(validFurnaceTurns(token, phase, path), true);
        assert.equal(furnaceRoute(stones, round.target, path.length - 1), null);
        const [tile] = path;
        stones[tile!] = rotateStone(stones[tile!]!);
        const rest = furnaceRoute(stones, round.target, limit - 1);
        assert.ok(rest);
        assert.equal(validFurnaceTurns(token, phase, [tile, ...rest]), true);
    }
});

test('undo after a full rotation keeps the practice board and the submitted moves in sync', () => {
    const history = Array.from({ length: 80 }, (_, i) => i % 12);
    for (let undo = 0; undo < 5; undo++) {
        const turns = practiceTurns(history);
        assert.ok(turns.length <= 36);
        const replay = (moves: number[]) => {
            const stones = furnaceBoard('kiln', 0);
            for (const i of moves) stones[i] = rotateStone(stones[i]!);
            return stones;
        };
        assert.deepEqual(replay(turns), replay(history));
        const route = furnaceRoute(replay(turns), 3, 36)!;
        assert.equal(furnaceHeat(replay([...turns, ...route])).lit, 3);
        assert.equal(validFurnaceTurns('kiln', 0, practiceTurns([...history, ...route])), true);
        history.pop();
    }
});
