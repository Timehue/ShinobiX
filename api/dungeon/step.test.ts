import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    elementalDungeonFloor,
    elementalFloorRoomAt,
    elementalFloorTiles,
    elementalFloorWalkable,
    type ElementalDungeonFloor,
} from '../../shared/elemental-dungeon-floor.js';
import { applyDungeonStep, freshDungeonMapRow } from './step.js';
import { applyDungeonWard, DUNGEON_WARD_DAMAGE_TAKEN_PCT } from './_ward.js';

const TOKENS = Array.from({ length: 40 }, (_, i) => `elementrun${String(i).padStart(3, '0')}`);

/** Tiles reachable from the spawn. */
function reachable(floor: ElementalDungeonFloor, sanctumOpen: boolean): Set<number> {
    const seen = new Set([floor.spawn]), queue = [floor.spawn];
    while (queue.length) {
        const at = queue.shift()!, x = at % floor.width;
        for (const next of [at - floor.width, at + floor.width, x > 0 ? at - 1 : -1, x < floor.width - 1 ? at + 1 : -1]) {
            if (!seen.has(next) && elementalFloorWalkable(floor, next, sanctumOpen)) { seen.add(next); queue.push(next); }
        }
    }
    return seen;
}

test('every floor has five painted prefab rooms that line up with the crypt art', () => {
    const shapes = new Set<string>();
    for (const token of TOKENS) {
        const floor = elementalDungeonFloor(token);
        assert.equal(floor.tiles.length, floor.width * floor.height);
        const rooms = Object.values(floor.rooms);
        assert.equal(rooms.length, 5);
        assert.deepEqual(rooms.map(r => `${r.prefab}:${r.w}x${r.h}`).sort(), ['hall:15x5', 'hall:15x5', 'room:7x5', 'room:7x5', 'small:5x5']);
        for (const room of rooms) {
            for (let y = room.y; y < room.y + room.h; y += 1) for (let x = room.x; x < room.x + room.w; x += 1) {
                const tile = floor.tiles[y * floor.width + x]!;
                // Inside a painting, the only walls are walled-up doorways on its rim.
                if (tile.kind === 'wall') assert.ok(x === room.x || y === room.y || x === room.x + room.w - 1 || y === room.y + room.h - 1, `${token}: wall inside room at ${x},${y}`);
                else assert.equal(tile.roomId, room.id);
            }
        }
        assert.equal(elementalFloorRoomAt(floor, floor.spawn), 'gate');
        assert.equal(elementalFloorRoomAt(floor, floor.rooms.card.anchor), 'card');
        assert.equal(elementalFloorRoomAt(floor, floor.rooms.sanctum.anchor), 'sanctum');
        shapes.add(`${floor.rooms.card.x}:${floor.rooms.side.x}`);
    }
    assert.equal(shapes.size, 4, 'the token picks the card side and the side chamber');
});

test('the Sanctum is sealed until both guardians fall, and everything else is reachable', () => {
    for (const token of TOKENS) {
        const floor = elementalDungeonFloor(token);
        const shut = reachable(floor, false), open = reachable(floor, true);
        for (const name of ['gate', 'card', 'beast', 'side'] as const) assert.ok(shut.has(floor.rooms[name].anchor), `${token}: ${name}`);
        assert.ok(!shut.has(floor.rooms.sanctum.anchor), `${token}: the Sanctum is shut`);
        assert.ok(open.has(floor.rooms.sanctum.anchor), `${token}: and opens`);
        // The drawn tiles agree: a sealed door is a wall that keeps the Sanctum's room.
        for (const door of floor.sanctumDoors) {
            assert.equal(floor.tiles[door]!.kind, 'wall');
            assert.equal(floor.tiles[door]!.roomId, floor.rooms.sanctum.id);
            assert.equal(elementalFloorTiles(floor, true)[door]!.terrain, 'door');
        }
    }
});

test('a step moves one walkable tile from the stored position, and replays are harmless', () => {
    const floor = elementalDungeonFloor('elementrun000');
    const row = freshDungeonMapRow('elementrun000', floor);
    assert.equal(row.position, floor.spawn);
    assert.equal(row.visited[floor.spawn], '1');
    const north = floor.spawn - floor.width;
    const moved = applyDungeonStep(row, floor, { requestId: 'step-00000001', from: floor.spawn, to: north }, false);
    assert.ok(moved.ok);
    assert.equal(moved.row.position, north);
    assert.equal(moved.row.visited[north], '1');
    // The same request again changes nothing.
    const replay = applyDungeonStep(moved.row, floor, { requestId: 'step-00000001', from: floor.spawn, to: north }, false);
    assert.ok(replay.ok && replay.row === moved.row);
    // A stale origin, a jump and a wall are refused.
    assert.deepEqual(applyDungeonStep(moved.row, floor, { requestId: 'step-00000002', from: floor.spawn, to: north }, false), { ok: false, error: 'The step origin is stale.' });
    assert.deepEqual(applyDungeonStep(row, floor, { requestId: 'step-00000003', from: floor.spawn, to: floor.spawn - 2 * floor.width }, false), { ok: false, error: 'Move one tile at a time.' });
    assert.equal(applyDungeonStep({ ...row, position: 0 }, floor, { requestId: 'step-00000004', from: 0, to: 1 }, false).ok, false);
});

test('a step onto a sealed Sanctum door is refused until the guardians fall', () => {
    const floor = elementalDungeonFloor('elementrun001');
    const door = floor.sanctumDoors[0]!;
    const below = door + floor.width;
    const row = { ...freshDungeonMapRow('elementrun001', floor), position: below };
    assert.deepEqual(applyDungeonStep(row, floor, { requestId: 'step-00000005', from: below, to: door }, false),
        { ok: false, error: 'The Sanctum is sealed until both guardians fall.' });
    assert.ok(applyDungeonStep(row, floor, { requestId: 'step-00000005', from: below, to: door }, true).ok);
});

test('the ward is taken only in the side chamber, and taking it twice changes nothing', () => {
    const floor = elementalDungeonFloor('elementrun002');
    const row = freshDungeonMapRow('elementrun002', floor);
    assert.deepEqual(applyDungeonWard(row, floor), { ok: false, error: 'The ward stone is in the side chamber.' });
    assert.equal(applyDungeonWard({ ...row, position: floor.rooms.card.anchor }, floor).ok, false);
    const inSide = { ...row, position: floor.rooms.side.anchor };
    const taken = applyDungeonWard(inSide, floor);
    assert.ok(taken.ok && taken.row.ward === true);
    const again = applyDungeonWard(taken.row, floor);
    assert.ok(again.ok && again.row === taken.row);
    // A step keeps the ward on the row.
    const next = floor.rooms.side.anchor + 1;
    const stepped = applyDungeonStep(taken.row, floor, { requestId: 'step-00000006', from: taken.row.position, to: next }, false);
    assert.ok(stepped.ok && stepped.row.ward === true);
    assert.equal(DUNGEON_WARD_DAMAGE_TAKEN_PCT, 10, 'owner ruling 2026-12-04');
});
