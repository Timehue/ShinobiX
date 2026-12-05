import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    HOLLOW_GATE_DEPTH_MILESTONES, HOLLOW_GATE_WEEKLY_AFFIXES, hollowGateAffixFloorExtras, hollowGateContentFloor,
    hollowGateDeepBossBonus, hollowGateIsBossFloor, hollowGateNextDepthCap, hollowGateWeeklyAffix,
} from './hollow-gate-depth.js';

// Owner rulings 2026-12-04: optional depth below the floor-5 Alpha, a boss
// every fifth floor down to 20, one-time milestones at 10/15/20, and five
// harder-only weekly affixes on every Hollow Gate run.

test('the deep stair opens one block at a time and stops at floor 20', () => {
    assert.equal(hollowGateNextDepthCap({ floorDepth: 5 }), 10);
    assert.equal(hollowGateNextDepthCap({ floorDepth: 10 }), 15);
    assert.equal(hollowGateNextDepthCap({ floorDepth: 15 }), 20);
    assert.equal(hollowGateNextDepthCap({ floorDepth: 20 }), null, 'floor 20 is the bottom');
    assert.equal(hollowGateNextDepthCap({ floorDepth: 3 }), null, 'a short gate ends at its own boss');
    assert.equal(hollowGateNextDepthCap({ floorDepth: 7 }), null, 'only a block floor has a stair below its boss');
    assert.equal(hollowGateNextDepthCap({ floorDepth: 5, variantId: 'rift-ember' }), null, 'event gates and Rifts never go deeper');
});

test('a boss guards every fifth floor', () => {
    assert.deepEqual([1, 4, 5, 6, 10, 15, 19, 20].filter(hollowGateIsBossFloor), [5, 10, 15, 20]);
});

test('deep bosses climb from the floor-5 Alpha, which stays exactly as it was', () => {
    assert.deepEqual(hollowGateDeepBossBonus(5), { hpMult: 1, statMult: 1 });
    assert.deepEqual(hollowGateDeepBossBonus(10), { hpMult: 1.3, statMult: 1.05 });
    const bottom = hollowGateDeepBossBonus(20);
    assert.ok(Math.abs(bottom.hpMult - 1.9) < 1e-9 && Math.abs(bottom.statMult - 1.15) < 1e-9);
});

test('content counts hold at floor 9, leaving floors 1-9 unchanged', () => {
    for (let floor = 1; floor <= 9; floor += 1) assert.equal(hollowGateContentFloor(floor), floor);
    for (const floor of [10, 14, 20]) assert.equal(hollowGateContentFloor(floor), 9);
});

test('milestones match the owner table', () => {
    assert.deepEqual(HOLLOW_GATE_DEPTH_MILESTONES, {
        10: { fateShards: 10, hollowShards: 150 },
        15: { fateShards: 15, hollowShards: 250 },
        20: { fateShards: 25, hollowShards: 400 },
    });
});

test('the five affixes rotate weekly and each only makes the dive harder', () => {
    assert.deepEqual(HOLLOW_GATE_WEEKLY_AFFIXES.map((a) => a.id), ['thorned-halls', 'restless-dead', 'iron-hide', 'guttering-torch', 'hungry-dark']);
    assert.deepEqual([0, 1, 2, 3, 4, 5, -1].map((week) => hollowGateWeeklyAffix(week).id),
        ['thorned-halls', 'restless-dead', 'iron-hide', 'guttering-torch', 'hungry-dark', 'thorned-halls', 'hungry-dark']);
    for (const affix of HOLLOW_GATE_WEEKLY_AFFIXES) {
        assert.ok((affix.extraTraps ?? 0) >= 0 && (affix.extraElites ?? 0) >= 0 && (affix.enemyHpPct ?? 0) >= 0);
        assert.ok((affix.stairTorch ?? 4) <= 4 && (affix.threatPerStep ?? 4) >= 4);
    }
    assert.deepEqual(hollowGateAffixFloorExtras('thorned-halls'), { traps: 2, elites: 0 });
    assert.deepEqual(hollowGateAffixFloorExtras('restless-dead'), { traps: 0, elites: 1 });
    assert.deepEqual(hollowGateAffixFloorExtras(undefined), { traps: 0, elites: 0 });
    assert.deepEqual(hollowGateAffixFloorExtras('forged-generous-affix'), { traps: 0, elites: 0 });
});
