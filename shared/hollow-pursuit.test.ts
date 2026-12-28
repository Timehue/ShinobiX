import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceHollowGateWanderers, type HollowGateWanderer } from './hollow-gate-wanderers.js';
import { nextPursuitBeat, pursuitForFloor, pursuitGuides, type Pursuit } from './hollow-pursuit.js';

const board = { width: 11, height: 9, floor: 1, nodes: {}, walkable: '1'.repeat(99), spawn: { x: 1, y: 1 } };
function step(pursuit: Pursuit | undefined, beat: number, npc: Partial<HollowGateWanderer> = {}, walkable = board.walkable) {
    return advanceHollowGateWanderers({ ...board, walkable }, [{ role: 'bandit', nodeId: 'shadow', origin: 46, tile: 46, pursuit, ...npc }],
        { x: 7, y: 4 }, beat, [], { x: 6, y: 4 })[0]!;
}
test('the four depth bands, quest rifts and Heir sequence are explicit, events stay unchanged', () => {
    assert.deepEqual([1, 5, 6, 11, 16, 20].map(f => pursuitForFloor(f)), ['tide','tide','vault','sound','abyss','abyss']);
    assert.deepEqual([1, 2, 3].map(f => pursuitForFloor(f, 'rift-gate-heir')), ['stalker','mirror','abyss']);
    assert.equal(pursuitForFloor(1, 'event'), undefined);
});
test('each next-step cue describes the actual subsequent beat', () => {
    for (const rule of Object.keys(pursuitGuides) as Pursuit[]) for (let i = 1; i <= 12; i++) {
        const after = step(rule, i);
        assert.equal(after.beat, nextPursuitBeat(rule, i));
        assert.equal(after.beatStep, after.beat ? i : undefined);
        assert.ok([0, 1, 11].includes(Math.abs(after.tile - 46)));
        assert.equal(step(rule, i, { spent: true }).tile, 46);
    }
    assert.equal(step('mirror', 2).tile, 45);
    assert.equal(step('engine', 1).tile, 47);
    assert.equal(step('engine', 3).tile, 46);
    assert.equal(step('stalker', 1).tile, 47);
    assert.equal(step('stalker', 1, {}, '1'.repeat(48) + '0' + '1'.repeat(50)).hunting, false);
    assert.equal(step('sound', 1, { stride: 11 }).tile, 47);
    assert.equal(step('sound', 1, { stride: 1 }).hunting, false);
    assert.equal(step('nest', 3).tile, 46);
    assert.equal(step(undefined, 3).tile, 47);
});
