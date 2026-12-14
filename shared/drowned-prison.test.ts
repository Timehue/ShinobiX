import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeSluices, prisonArt, prisonDuelArt, prisonName } from './drowned-prison.js';
import { generateSeededHollowGateBoard } from './hollow-gate-seeded-floor.js';
import { advanceHollowGateWanderers, createHollowGateWanderers, type HollowGateWanderer } from './hollow-gate-wanderers.js';
import { hollowGateCombatDirective } from './hollow-gate-combat-director.js';
import { hollowHoundEncounterId } from './hollow-gate-contract.js';

test('brass wheels sweep on contact and three more moves, then the tide resumes', () => {
    const board = { width: 15, height: 3, walkable: '0'.repeat(15) + '1'.repeat(15) + '0'.repeat(15), nodes: {}, floor: 1, spawn: { x: 0, y: 1 } };
    const patrol: HollowGateWanderer[] = [
        { nodeId: 'medic', tile: 29, origin: 29, role: 'medic', spent: true, pursuit: 'tide', sluices: { wheels: [21, 26], opened: [], current: 0 } },
        { nodeId: 'hunter', tile: 20, origin: 20, role: 'bandit', pursuit: 'tide' },
    ];
    const step = (npcs: HollowGateWanderer[], x: number, turn: number, held?: Set<string>) =>
        advanceHollowGateWanderers(board, npcs, { x, y: 1 }, turn, [], undefined, held);
    assert.equal(step(patrol, 6, 1, new Set(['hunter']))[1]!.tile, 20);
    assert.equal(step(patrol, 5, 1)[1]!.tile, 20);
    let moved = patrol;
    for (let i = 1; i <= 4; i++) {
        moved = step(moved, i % 2 ? 6 : 7, i);
        assert.equal(moved[1]!.tile, 20 - i);
        assert.equal(moved[1]!.hunting, false);
        assert.equal(moved[0]!.sluices!.current, 4 - i);
        assert.deepEqual(moved[0]!.sluices!.opened, [21]);
    }
    assert.equal(moved[0]!.beat, 'High water');
    assert.equal(step(moved, 6, 5)[1]!.tile, 17);
    assert.deepEqual(patrol[0]!.sluices?.opened, []);
});

test('the prison keeps the exact arena pattern and pet identities through each phase', () => {
    for (let floor = 1; floor <= 5; floor++) for (const enemyHp of [90, 50, 10]) for (let turn = 1; turn <= 6; turn++) {
        const kind = floor === 5 ? 'boss' as const : 'battle' as const;
        const input = { floor, kind, enemyHp, enemyMaxHp: 100, turn, playerPos: 15, enemyPos: 30 };
        const base = hollowGateCombatDirective(input);
        const tide = hollowGateCombatDirective({ ...input, enemyVisual: floor === 5 ? 'ferryman' : 'escaped-spirit' });
        assert.doesNotMatch([tide.phaseName, tide.title, tide.signature, tide.instruction].join(' '), /hound|alpha|paws|pack/i);
        for (const key of ['phase', 'safeTiles', 'hazardTiles', 'hazardDamagePct', 'incomingDamageMultiplier', 'outgoingDamageMultiplier'] as const)
            assert.deepEqual(tide[key], base[key]);
        assert.equal(prisonDuelArt(hollowHoundEncounterId(1234), prisonName(floor, kind)), prisonArt(floor === 5));
        assert.equal(prisonDuelArt('owned', prisonName(floor, kind)), undefined);
    }
});

test('two distinct floodgates clear spawn, secrets, event tiles and travelers on generated prison floors', () => {
    const trials = process.env.PRISON_STRESS === '1' ? 10000 : 100;
    for (let i = 0; i < trials; i++) {
        const floor = i % 5 + 1, seed = 'prison-' + i;
        const { width, height, tiles, playerX, playerY } = generateSeededHollowGateBoard(floor, floor === 5, { width: 31, height: 21 }, seed, false, true, 'auto');
        const walkable = tiles.map(t => t.kind === 'wall' || t.terrain === 'wall' ? '0' : '1').join('');
        const nodes: Record<string, string> = {};
        tiles.forEach((t, j) => { if (t.kind !== 'wall' && t.kind !== 'empty') nodes[j] = t.kind; });
        const board = { width, height, floor, walkable, spawn: { x: playerX, y: playerY }, nodes };
        const reserved = new Set(createHollowGateWanderers(board, seed).map(n => n.tile));
        tiles.forEach((t, j) => { if (t.secret) reserved.add(j); });
        const gates = placeSluices(board, reserved);
        assert.equal(new Set(gates.wheels).size, 2, seed);
        assert.deepEqual(gates, placeSluices(board, reserved));
        for (const t of gates.wheels) {
            assert.equal(walkable[t], '1');
            assert.ok(!nodes[t] && !reserved.has(t) && t !== playerY * width + playerX);
        }
    }
});
