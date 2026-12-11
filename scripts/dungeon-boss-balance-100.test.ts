import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DUNGEON_BOSS_BANDS } from './dungeon-boss-balance-gate.js';
import { dungeonTierComparison } from './dungeon-boss-balance-audit.js';

// One tier of the Relic Dungeon boss gate; the bands and why are in dungeon-boss-balance-gate.ts.
// Retired 2026-12-10: owner ruled winning is not a gate (NPCs are real players of their level); see scripts/npc-player-body-balance.test.ts.
// (The "every build sees the boss change" band measured how far the reference builds get, not the bosses.)
test('the tier 100 elemental bosses stay near the Warden they replace', () => {
    const { warden, bosses, meanChange } = dungeonTierComparison(100);
    const where = `tier 100: Warden ${warden.bossLeftPct}%; ${bosses.map(row => `${row.element} ${row.bossLeftPct}% (${row.change})`).join(', ')}`;
    for (const row of bosses) {
        assert.ok(Math.abs(row.change) <= DUNGEON_BOSS_BANDS.perBoss, `${where}: ${row.element} is ${row.change} points from the Warden`);
        assert.ok(row.wins <= warden.wins + DUNGEON_BOSS_BANDS.extraWins, `${where}: ${row.element} won by ${row.wins}, the Warden by ${warden.wins}`);
        assert.ok(row.maxRounds <= DUNGEON_BOSS_BANDS.maxRounds, `${where}: a ${row.element} fight ran ${row.maxRounds} rounds`);
    }
    assert.ok(Math.abs(meanChange) <= DUNGEON_BOSS_BANDS.tierMean, `${where}: the bosses move the result ${meanChange} points on average`);
});
