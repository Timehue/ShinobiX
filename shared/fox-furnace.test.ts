import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elementalDungeonFloor, elementalFloorWalkable } from './elemental-dungeon-floor.js';
import { forgePhases, validFurnaceTurns } from './fox-furnace.js';
import { routeFurnace } from './fox-furnace.test-helper.js';

test('10,000 furnaces start cold and have a legal solution for every attack', () => {
    for (let i = 0; i < 10000; i++) {
        const token = i.toString(16).padStart(32, '0');
        for (const [phase, round] of forgePhases.entries()) {
            const turns = routeFurnace(token, phase);
            assert.equal(validFurnaceTurns(token, phase, []), false);
            assert.equal(validFurnaceTurns(token, phase, turns), true);
            if (round.limit) assert.equal(validFurnaceTurns(token, phase, [...turns, 0, 0, 0, 0]), false);
        }
    }
    for (const bad of [null, {}, [1.5], [12], [-1], ['1'], new Array(37).fill(2)]) {
        assert.equal(validFurnaceTurns('ember', 0, bad), false);
    }
});

test('every forge opens off the gate opposite the ward and respects both guardian locks', () => {
    for (let pattern = 0; pattern < 24; pattern++) {
        const closed = elementalDungeonFloor('seed', 2, true, pattern);
        const floor = elementalDungeonFloor('seed', 2, true, pattern, true);
        const anchor = floor.forge!.anchor;
        assert.equal(elementalFloorWalkable(closed, anchor, true), false);
        assert.equal(elementalDungeonFloor('seed', 1, true, pattern, true).forge, undefined);
        for (const open of [true, false]) {
            const visited = new Set([anchor]);
            for (const tile of visited) for (const n of [tile + 1, tile - 1, tile + floor.width, tile - floor.width]) {
                if (elementalFloorWalkable(floor, n, open)) visited.add(n);
            }
            for (const [room, { anchor: destination }] of Object.entries(floor.rooms)) {
                assert.equal(visited.has(destination), room !== 'sanctum' || open);
            }
        }
    }
});
