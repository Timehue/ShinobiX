import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHollowGateProfile } from './_encounter.js';
import { deriveHollowGateStepState } from './step.js';
import type { HollowGateRunToken } from './_run-token.js';

// Depth tiers and the weekly affix only ever make the dive harder: deep bosses
// grow past the floor-5 Alpha, Iron Hide adds foe HP, Hungry Dark adds threat.

const run = (overrides: Partial<HollowGateRunToken> = {}) => ({
    playerName: 'deep', mintedAt: 1, floorDepth: 5, currentFloor: 1, seed: 's', entryCurrencies: {},
    offeredAugmentIds: [], dailyRunOrdinal: 1, ...overrides,
}) as HollowGateRunToken;
type Profile = { level: number; hp: number; stats: Record<string, number> };
const profile = (kind: string, floor: number, r: HollowGateRunToken): Profile => buildHollowGateProfile({
    binding: { kind, floor, nodeId: `floor:${floor}:tile:1`, enemyProfileId: `hg-${kind}` } as never, run: r, playerLevel: 40,
}) as unknown as Profile;

test('the floor-5 Alpha is unchanged, and each deeper boss is stronger than the last', () => {
    const alpha = profile('boss', 5, run());
    const f10 = profile('boss', 10, run({ floorDepth: 10 }));
    const f20 = profile('boss', 20, run({ floorDepth: 20 }));
    assert.equal(f10.level, alpha.level, 'deep bosses start at the Alpha\'s level offset');
    const seen = JSON.stringify({ alpha: [alpha.level, alpha.hp, alpha.stats], f10: [f10.level, f10.hp, f10.stats], f20: [f20.level, f20.hp, f20.stats] });
    assert.ok(f10.hp > alpha.hp && f20.hp > f10.hp, seen);
    for (const [key, value] of Object.entries(alpha.stats)) assert.ok(f20.stats[key]! >= value, `${key}: ${seen}`);
    assert.equal(Math.round(f10.hp / alpha.hp * 10) / 10, 1.3);
});

test('a floor-5 Alpha on a deep run is the same Alpha', () => {
    assert.deepEqual(profile('boss', 5, run({ floorDepth: 10 })).hp, profile('boss', 5, run()).hp);
});

test('Iron Hide gives every foe 10% more HP and changes nothing else', () => {
    for (const kind of ['battle', 'elite', 'boss']) {
        const plain = profile(kind, 3, run());
        const hide = profile(kind, 3, run({ weeklyAffixId: 'iron-hide' }));
        assert.ok(Math.abs(hide.hp / plain.hp - 1.1) < 0.01, `${kind}: ${hide.hp} vs ${plain.hp}`);
        assert.deepEqual(hide.stats, plain.stats);
    }
    const other = profile('battle', 3, run({ weeklyAffixId: 'thorned-halls' }));
    assert.equal(other.hp, profile('battle', 3, run()).hp);
});

test('Hungry Dark raises threat 5 per step instead of 4 (doubled with no torch)', () => {
    const base = { torch: 5, threat: 10, wardSteps: 0, stepVersion: 1, currentFloor: 2, floorDepth: 5 };
    assert.equal(deriveHollowGateStepState(base, false).threat, 14);
    assert.equal(deriveHollowGateStepState({ ...base, weeklyAffixId: 'hungry-dark' }, false).threat, 15);
    assert.equal(deriveHollowGateStepState({ ...base, torch: 0, weeklyAffixId: 'hungry-dark' }, false).threat, 20);
    assert.equal(deriveHollowGateStepState({ ...base, weeklyAffixId: 'iron-hide' }, false).threat, 14);
});

test('a threat ambush on a deep block floor summons that block\'s boss', () => {
    const state = deriveHollowGateStepState({ torch: 5, threat: 99, wardSteps: 0, stepVersion: 1, currentFloor: 10, floorDepth: 10 }, false);
    assert.equal(state.pendingAmbush?.kind, 'boss');
    const mid = deriveHollowGateStepState({ torch: 5, threat: 99, wardSteps: 0, stepVersion: 1, currentFloor: 7, floorDepth: 10 }, false);
    assert.equal(mid.pendingAmbush?.kind, 'ambush');
});
