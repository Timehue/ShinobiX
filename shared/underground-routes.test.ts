import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elementalDungeonFloor, elementalFloorTiles } from './elemental-dungeon-floor.js';
import { DUNGEON_ELEMENTS } from './elemental-dungeons.js';
import { trialLights } from './elemental-trial.js';
import { buildStrongholdTiles, STRONGHOLD_ROOMS, STRONGHOLD_SPAWN, STRONGHOLD_VAULT } from './sector-stronghold.js';

function distances(tiles: { kind: string; solid?: boolean }[], w: number, start: number) {
    const distance = new Int32Array(tiles.length).fill(-1);
    const queue = [start];
    distance[start] = 0;
    for (let i = 0; i < queue.length; i++) {
        const n = queue[i]!;
        for (const j of [n - 1, n + 1, n - w, n + w]) {
            if (distance[j] !== -1 || Math.abs(n % w - j % w) > 1 || tiles[j]!.kind === 'wall' || tiles[j]!.solid) continue;
            distance[j] = distance[n]! + 1;
            queue.push(j);
        }
    }
    return distance;
}

test('six approach and ward layouts, both orientations, sealed and opened routes', () => {
    const families = new Map<string, number>();
    const samples = Number(process.env.UNDERGROUND_SAMPLES || 128);
    for (let i = 0; i < samples; i++) {
        const seed = 'relic-' + i;
        const b = elementalDungeonFloor(seed, 2);
        const { gate, side, card, beast, sanctum } = b.rooms;
        const family = [gate.y, side.y].join('/');
        families.set(family, (families.get(family) ?? 0) + 1);
        const closed = distances(b.tiles, b.width, card.anchor);
        assert.ok(closed[gate.anchor]! > 0 && closed[side.anchor]! > 0);
        assert.equal(closed[beast.anchor], 18);
        assert.equal(closed[sanctum.anchor], -1);
        const open = elementalDungeonFloor(seed, 2, true);
        const solved = distances(open.tiles, open.width, card.anchor);
        assert.equal(solved[beast.anchor], 8);
        assert.equal(solved[sanctum.anchor], -1);
        assert.ok(distances(elementalFloorTiles(open, true), open.width, beast.anchor)[sanctum.anchor]! > 0);
    }
    assert.equal(families.size, 6);
    if (samples >= 75000) {
        for (const [family, count] of families) assert.ok(count >= 10000, family + ' only received ' + count + ' samples');
    }
});

test('every elemental trial needs at least two levers and has a solution', () => {
    for (const element of DUNGEON_ELEMENTS) for (let i = 0; i < 100; i++) {
        const possible = Array.from({ length: 32 }, (_, mask) => mask).filter(mask => trialLights(String(i), element, mask) === 31);
        assert.ok(possible.length && possible.every(mask => !!(mask & (mask - 1))));
    }
});

test('siege lane combinations retain all objectives and never change the ordinary map', () => {
    const original = buildStrongholdTiles(12);
    for (let i = 0; i < 200; i++) {
        const tiles = buildStrongholdTiles(12, 'war-' + i);
        const d = distances(tiles, 37, STRONGHOLD_SPAWN);
        for (const r of STRONGHOLD_ROOMS) assert.ok(d[(r.y + 2) * 37 + r.x + 3]! >= 0);
        assert.ok(d[STRONGHOLD_VAULT - 1]! > 0);
        assert.notDeepEqual(tiles, original);
    }
    assert.deepEqual(buildStrongholdTiles(12), original);
});
