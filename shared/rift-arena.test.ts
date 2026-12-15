import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hollowGateCombatDirective, hollowGateHazardDamage } from './hollow-gate-combat-director.js';
import { hollowGateSessionDirective, sealHollowGateTelegraph } from './hollow-gate-telegraph.js';
import { hollowHoundEncounterId } from './hollow-gate-contract.js';
import { deepFoe } from './deep-shrine.js';
import { riftTechniques } from './rift-arena.js';
import { questRift, riftCast, riftDuelArt, riftFoe, type RiftId } from './rift-guardians.js';

const ids = Object.keys(riftCast) as RiftId[];

test('only a known quest and an encounter id can resolve a Rift cast', () => {
    assert.equal(ids.length, 7);
    for (const fake of [undefined, '', 'rift-echo', 'toString', '__proto__', 'rift-test']) assert.equal(questRift(fake), undefined);
    const id = hollowHoundEncounterId(1700000000000);
    for (const rift of ids) {
        for (const kind of ['battle', 'beast', 'ambush', 'elite', 'boss'] as const) {
            const foe = riftFoe(rift, kind);
            assert.equal(riftDuelArt(id, foe.name), foe.avatarImage);
            assert.equal(riftDuelArt('owned-1700000000000', foe.name), undefined);
            assert.equal(riftDuelArt(id, foe.name + ' Echo'), undefined);
            if (kind !== 'boss') assert.equal(riftDuelArt(id, foe.name + ' B'), foe.avatarImage);
        }
    }
});

function withinTwo(tile: number, width: number, height: number, occupied: number) {
    const reached = new Set([tile]);
    for (let step = 0; step < 2; step++) {
        for (const i of [...reached]) {
            const x = i % width, y = Math.floor(i / width);
            const dy = x % 2 ? 1 : -1;
            for (const [a,b] of [[1,0],[-1,0],[1,dy],[-1,dy],[0,1],[0,-1]] as const) {
                const pos = (y + b) * width + x + a;
                if (x + a >= 0 && x + a < width && y + b >= 0 && y + b < height && pos !== occupied) reached.add(pos);
            }
        }
    }
    return reached;
}

test('seven courts, three phases and a reachable way out with the boss blocking a hex', () => {
    const patterns = new Set<string>();
    for (const riftCourt of ids) {
        const enemyVisual = riftCast[riftCourt][2];
        const phases = new Set<string>();
        const sequence: string[] = [];
        for (const [gridWidth, gridHeight] of [[3,3], [12,10], [13,9]] as const) {
            const count = gridWidth * gridHeight;
            const guards = gridWidth === 3 ? [...Array(count).keys()] : [0, count - 1, Math.floor(count / 2) + Math.floor(gridWidth / 2)];
            for (const enemyPos of guards) {
                for (let playerPos = 0; playerPos < count; ++playerPos) {
                    if (playerPos === enemyPos) continue;
                    const reachable = withinTwo(playerPos, gridWidth, gridHeight, enemyPos);
                    for (const enemyHp of [100, 70, 35]) for (let turn = 1; turn <= 6; ++turn) {
                        const input = { kind: 'boss' as const, turn, floor: 2, enemyHp, enemyMaxHp: 100, gridWidth, gridHeight, playerPos, enemyPos, enemyVisual };
                        const original = hollowGateCombatDirective(input);
                        const cue = hollowGateCombatDirective({ ...input, riftCourt });
                        phases.add(cue.phaseName);
                        assert.equal(cue.floor, 2);
                        assert.equal(cue.phaseName, riftTechniques[riftCourt][cue.phase - 1]);
                        assert.equal(cue.hazardDamagePct, original.hazardDamagePct);
                        assert.equal(cue.incomingDamageMultiplier, original.incomingDamageMultiplier);
                        assert.equal(cue.outgoingDamageMultiplier, original.outgoingDamageMultiplier);
                        if (!cue.hazardDamagePct) {
                            assert.equal(cue.hazardTiles.length + cue.safeTiles.length, 0);
                            continue;
                        }
                        const key = [riftCourt, gridWidth, enemyPos, playerPos, enemyHp, turn].join('/');
                        assert.ok(cue.hazardTiles.length && cue.safeTiles.some(i => reachable.has(i)), key);
                        assert.equal(cue.hazardTiles.length + cue.safeTiles.length, count);
                        assert.equal(hollowGateHazardDamage(cue, playerPos, 1000) > 0, cue.hazardTiles.includes(playerPos));
                        if (playerPos === 1 && enemyPos === 0) sequence.push(cue.hazardTiles.join());
                    }
                }
            }
        }
        assert.deepEqual([...phases], [...riftTechniques[riftCourt]]);
        patterns.add(sequence.join('|'));
    }
    assert.equal(patterns.size, ids.length);
});

test('a blocked edge leaves an escape in each deep court without moving its cue', () => {
    for (const [index, region] of (['vault', 'sound', 'abyss'] as const).entries()) {
        const floor = (index + 2) * 5;
        const enemyVisual = deepFoe(region, 'boss').visual;
        for (const [gridWidth, gridHeight] of [[3,3], [3,4], [12,10], [13,9]] as const) {
            const size = gridWidth * gridHeight;
            for (const enemyPos of new Set([1, gridWidth + 1, size - 2, size - gridWidth - 2])) {
                for (let playerPos = 0; playerPos < size; ++playerPos) {
                    if (playerPos === enemyPos) continue;
                    const reachable = withinTwo(playerPos, gridWidth, gridHeight, enemyPos);
                    for (const enemyHp of [100, 70, 35]) for (let turn = 1; turn <= 6; ++turn) {
                        const input = { kind: 'boss' as const, turn, enemyHp, enemyMaxHp: 100, gridWidth, gridHeight, floor, playerPos, enemyPos, enemyVisual };
                        const cue = hollowGateCombatDirective(input);
                        if (cue.hazardDamagePct) {
                            assert.ok(cue.safeTiles.some(i => reachable.has(i)), [region, gridWidth, playerPos, enemyPos, enemyHp, turn].join('/'));
                            assert.equal(new Set([...cue.safeTiles, ...cue.hazardTiles]).size, size);
                        }
                    }
                }
            }
        }
    }
    const state = { round: 4, encounter: { kind: 'hollow-gate', metadata: { combatKind: 'boss', floor: 10 } },
        player: { pos: 0 }, enemy: { hp: 50, maxHp: 100, pos: 1, character: deepFoe('vault', 'boss') } };
    sealHollowGateTelegraph(state);
    const cue = hollowGateSessionDirective(state)!;
    assert.ok(cue.hazardTiles.includes(0));
    assert.ok(cue.safeTiles.includes(12));
    state.player.pos = 12;
    assert.deepEqual(hollowGateSessionDirective(state), cue);
    assert.equal(hollowGateHazardDamage(cue, 12, 100), 0);
});

test('the opposite pane, sightlines and footfall stay fixed until the next decision', () => {
    for (const riftCourt of ids) {
        const actor = riftFoe(riftCourt, 'boss');
        const state = { round: 3, encounter: { kind: 'hollow-gate', metadata: { combatKind: 'boss', floor: 1, riftCourt } },
            player: { pos: 24 }, enemy: { hp: 95, maxHp: 100, pos: 38, character: actor } };
        sealHollowGateTelegraph(state);
        const cue = hollowGateSessionDirective(state)!;
        if (riftCourt === 'rift-legacy-echo') assert.deepEqual(cue.hazardTiles, [24]);
        if (riftCourt === 'rift-hollow-stalker') assert.ok(cue.hazardTiles.every(i => i % 12 === 2));
        if (riftCourt === 'rift-mirror-shard') assert.ok(cue.hazardTiles.every(i => i % 12 === 11));
        state.enemy.hp = 35;
        state.enemy.pos = 3;
        state.player.pos = 34;
        assert.deepEqual(hollowGateSessionDirective(state), cue);
        state.round++;
        assert.equal(hollowGateSessionDirective(state)?.phase, 3);
        state.encounter.metadata.riftCourt = ids.find(id => id !== riftCourt)!;
        assert.equal(hollowGateSessionDirective(state)?.phaseName, 'Seal Collapse');
    }
});
