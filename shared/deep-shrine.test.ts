import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deepFoe, deepDuelArt, deepSignatures, placeDeepSites, advanceDevice, type DeepRegion, type DeepDevice } from './deep-shrine.js';
import { generateSeededHollowGateBoard } from './hollow-gate-seeded-floor.js';
import { createHollowGateWanderers, advanceHollowGateWanderers, type HollowGateWanderer } from './hollow-gate-wanderers.js';
import { hollowHoundEncounterId } from './hollow-gate-contract.js';
import { hollowGateCombatDirective, hollowGateHazardDamage } from './hollow-gate-combat-director.js';
import { hollowGateSessionDirective, sealHollowGateTelegraph } from './hollow-gate-telegraph.js';
import { planUndergroundFloorFeatures } from './underground-floor-features.js';
import { undergroundFeatureWalkable } from './underground-floor-collision.js';

const regions = ['vault', 'sound', 'abyss'] as const;
const device = (region: DeepRegion): DeepDevice => ({ region, sites: [18, 25], used: [], remaining: 0 });
const board = { width: 15, height: 3, walkable: '0'.repeat(15) + '1'.repeat(15) + '0'.repeat(15), nodes: {}, floor: 6, spawn: { x: 0, y: 1 } };
function patrol(region: DeepRegion): HollowGateWanderer[] {
    return [
        { role: 'medic', tile: 29, origin: 29, nodeId: 'traveler', spent: true, pursuit: region, device: device(region) },
        { role: 'bandit', tile: 22, origin: 22, nodeId: 'hunter', pursuit: region },
    ];
}
const step = (npcs: HollowGateWanderer[], to: number, from: number, turn: number, held?: Set<string>) =>
    advanceHollowGateWanderers(board, npcs, { x: to, y: 1 }, turn, [], { x: from, y: 1 }, held);

test('the lure draws real patrols to the scales for five steps, leaving the tile clear', () => {
    const initial = patrol('vault');
    let roster = step(initial, 3, 4, 1);
    assert.deepEqual(initial[0]!.device!.used, []);
    assert.deepEqual(roster[0]!.device!.used, [18]);
    for (let tick = 1; tick <= 5; tick++) {
        roster = step(roster, tick % 2 ? 2 : 1, tick % 2 ? 1 : 2, tick + 1);
        assert.equal(roster[1]!.tile, Math.max(19, 22 - tick));
        assert.equal(roster[1]!.lured, true);
        assert.equal(roster[1]!.hunting, false);
        assert.equal(roster[0]!.device!.remaining, 5 - tick);
    }
    roster = step(roster, 3, 2, 7);
    assert.equal(roster[1]!.lured, false);
    assert.equal(roster[0]!.device!.remaining, 0);
    assert.equal(step(roster, 10, 9, 8)[0]!.device!.remaining, 5);
    const wall = { ...board, walkable: board.walkable.slice(0, 20) + '0' + board.walkable.slice(21) };
    const blocked = advanceHollowGateWanderers(wall, step(initial, 3, 4, 1), { x: 4, y: 1 }, 2);
    assert.equal(blocked[1]!.lured, false);
    assert.equal(blocked[1]!.tile, 22);
});

test('a chime banks three turns, keeps straight steps free and leaves the next device intact', () => {
    let roster = step(patrol('sound'), 3, 2, 1);
    roster = step(roster, 4, 3, 2);
    assert.equal(roster[0]!.device!.remaining, 3);
    const other = advanceDevice(roster[0]!.device!, 25, 1, 3);
    assert.deepEqual(other.device.used, [18]);
    for (let tick = 3; tick <= 5; tick++) {
        const before = roster[1]!.tile;
        roster = step(roster, tick % 2 ? 3 : 4, tick % 2 ? 4 : 3, tick);
        assert.equal(roster[1]!.hunting, false);
        assert.equal(roster[1]!.tile, before);
        assert.equal(roster[0]!.device!.remaining, 5 - tick);
    }
    assert.equal(step(roster, 4, 3, 6)[1]!.hunting, true);
});

test('an ebb arrival arms the stone, three surges stop, a held hunter and spent first record stay in sync', () => {
    let roster = step(patrol('abyss'), 3, 2, 1);
    assert.deepEqual(roster[0]!.device!.used, []);
    roster = step(roster, 3, 2, 4);
    assert.equal(roster[0]!.device!.remaining, 3);
    for (let tick = 5; tick <= 9; tick++) {
        const before = roster[1]!.tile;
        roster = step(roster, tick % 2 ? 2 : 3, tick % 2 ? 3 : 2, tick, tick === 7 ? new Set(['hunter']) : undefined);
        assert.equal(roster[0]!.device!.remaining, Math.min(3, 9 - tick));
        assert.equal(roster[0]!.device!.turn, tick);
        if (tick > 6) assert.equal(roster[1]!.tile, before);
    }
    assert.equal(roster[0]!.beat, 'Ebb');
    assert.equal(step(roster, 3, 2, 10)[0]!.device!.remaining, 0);
    assert.equal(step(roster, 3, 2, 13)[1]!.hunting, true);
});

test('regional court cues cover the whole grid, share pulse costs and lock the announced tiles for a round', () => {
    const patterns = new Set<string>();
    for (const [index, region] of regions.entries()) {
        const floor = 10 + index * 5;
        const sequence: string[] = [];
        const actor = deepFoe(region, 'boss');
        for (const [gridWidth, gridHeight] of [[3, 3], [12, 10], [13, 9]] as const) {
            for (const enemyHp of [100, 70, 35]) for (let turn = 1; turn <= 12; turn++) {
                const input = { floor, kind: 'boss' as const, turn, enemyHp, enemyMaxHp: 100, playerPos: 0, enemyPos: 6, gridWidth, gridHeight };
                const cue = hollowGateCombatDirective({ ...input, enemyVisual: actor.visual });
                const original = hollowGateCombatDirective(input);
                assert.equal(cue.phaseName, deepSignatures[region][cue.phase - 1]);
                assert.doesNotMatch([cue.title, cue.instruction, cue.phaseName].join(' '), /hound|alpha|paws/i);
                for (const key of ['phase', 'hazardDamagePct', 'incomingDamageMultiplier', 'outgoingDamageMultiplier'] as const)
                    assert.equal(cue[key], original[key]);
                if (!cue.hazardDamagePct) {
                    assert.equal(cue.hazardTiles.length + cue.safeTiles.length, 0);
                    continue;
                }
                assert.ok(cue.safeTiles.length >= 2 && cue.hazardTiles.length > 0);
                assert.equal(cue.safeTiles.length + cue.hazardTiles.length, gridWidth * gridHeight);
                for (let i = 0; i < gridWidth * gridHeight; i++) {
                    assert.notEqual(cue.safeTiles.includes(i), cue.hazardTiles.includes(i));
                    assert.equal(hollowGateHazardDamage(cue, i, 1000) > 0, cue.hazardTiles.includes(i));
                }
                sequence.push(cue.hazardTiles.join());
            }
        }
        patterns.add(sequence.join('|'));
        const state = { round: 3, encounter: { kind: 'hollow-gate', metadata: { combatKind: 'boss', floor } },
            player: { pos: 0 }, enemy: { hp: 90, maxHp: 100, pos: 6, character: actor } };
        sealHollowGateTelegraph(state);
        const seen = hollowGateSessionDirective(state);
        state.enemy.hp = 20;
        state.enemy.pos = 5;
        assert.deepEqual(hollowGateSessionDirective(state), seen);
        state.round++;
        assert.equal(hollowGateSessionDirective(state)?.phase, 3);
    }
    assert.equal(patterns.size, 3);
});

test('duel art requires a sealed pet id and an exact regional name even for ambushes and teams', () => {
    for (const region of regions) for (const kind of ['boss', 'battle', 'elite', 'ambush', 'beast'] as const) {
        const actor = deepFoe(region, kind);
        const id = hollowHoundEncounterId(127);
        assert.equal(deepDuelArt(id, actor.name), actor.avatarImage);
        assert.equal(deepDuelArt(id, actor.name + ' B'), actor.avatarImage);
        assert.equal(deepDuelArt(id, actor.name + ' Rest'), undefined);
        assert.equal(deepDuelArt('owned', actor.name), undefined);
    }
});

test('deep floors have two reachable devices off the boss arena, furniture, secrets, encounters and doors', () => {
    const trials = process.env.DEEP_STRESS === '1' ? 15000 : 150;
    for (let n = 0; n < trials; n++) {
        const floor = 6 + n % 15, seed = 'deep-' + n;
        const { width, height, tiles, playerX, playerY } = generateSeededHollowGateBoard(floor, floor % 5 === 0, { width: 31, height: 21 }, seed, false, true, 'auto');
        const nodes: Record<string, string> = {};
        const start = playerY * width + playerX;
        const features = planUndergroundFloorFeatures(tiles, width, true, false, start);
        const walkable = undergroundFeatureWalkable(tiles.map((t, i) => {
            if (t.kind !== 'wall' && t.kind !== 'empty') nodes[i] = t.kind;
            return t.kind === 'wall' || t.terrain === 'wall' ? '0' : '1';
        }).join(''), features);
        const level = { floor, width, height, walkable, spawn: { x: playerX, y: playerY }, nodes };
        const reserved = new Set(createHollowGateWanderers(level, seed).map(npc => npc.tile));
        const sites = placeDeepSites(level, reserved, tiles);
        assert.equal(new Set(sites).size, 2, seed);
        assert.deepEqual(sites, placeDeepSites(level, reserved, tiles));
        const reachable = new Set([start]);
        for (const t of reachable) for (const i of [t + 1, t - 1, t + width, t - width])
            if (walkable[i] === '1' && Math.abs(i % width - t % width) <= 1) reachable.add(i);
        const arena = tiles.find(t => t.kind === 'boss')?.roomId;
        for (const t of sites) {
            assert.ok(reachable.has(t) && !nodes[t] && !reserved.has(t) && t !== start, seed);
            assert.ok(!tiles[t]!.secret && tiles[t]!.terrain !== 'door' && (arena == null || tiles[t]!.roomId !== arena), seed);
        }
    }
});
