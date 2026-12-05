/*
 * The balance gate for the Elemental Relic Dungeon bosses, one tier at a time.
 *
 * The reference builds lose to the plain Warden at every tier, as they did
 * before the dungeon changed, so win counts cannot compare the two. What is
 * compared is how much of the boss is left standing when the fight ends.
 *
 * Measured 2026-12-03 (Warden 41.9 / 58.9 / 58.0 at tiers 50 / 75 / 100), the
 * five bosses' means moved -6.7 / +5.5 / -3.8 points, about -1.7 across all
 * fifteen. Single bosses spread up to about 14 points from the Warden (Water
 * -14.4 at 50, Earth +12.3 at 75): each boss's nature meets the reference
 * builds' natures differently, which is the point of an elemental dungeon,
 * and the simulator is chaotic (one utility swap moved one boss 17 points at
 * one tier). So the bands are:
 *
 *   - each boss within 18 points of the Warden at its tier;
 *   - the five bosses' mean within 12 points at each tier;
 *   - no boss winnable by more reference builds than the Warden plus two;
 *   - no fight longer than 30 rounds;
 *   - every build sees the boss change at least once.
 *
 * Split by tier into three files so no one test shard carries all of it.
 * The table: node --import tsx scripts/dungeon-boss-balance-audit.ts [--tier=75]
 */
import assert from 'node:assert/strict';
import { dungeonTierComparison, type DungeonTier } from './dungeon-boss-balance-audit.js';

export const DUNGEON_BOSS_BANDS = { perBoss: 18, tierMean: 12, extraWins: 2, maxRounds: 30 } as const;

export function assertDungeonTierBalanced(tier: DungeonTier): void {
    const { warden, bosses, meanChange } = dungeonTierComparison(tier);
    const table = bosses.map(row => `${row.element} ${row.bossLeftPct}% (${row.change >= 0 ? '+' : ''}${row.change})`).join(', ');
    const where = `tier ${tier}: Warden ${warden.bossLeftPct}%; ${table}`;
    for (const row of bosses) {
        assert.equal(row.sawForm, 8, `${where}: only ${row.sawForm} of 8 builds saw the ${row.element} boss change`);
        assert.ok(Math.abs(row.change) <= DUNGEON_BOSS_BANDS.perBoss, `${where}: ${row.element} is ${row.change} points from the Warden`);
        assert.ok(row.wins <= warden.wins + DUNGEON_BOSS_BANDS.extraWins, `${where}: ${row.element} won by ${row.wins}, the Warden by ${warden.wins}`);
        assert.ok(row.maxRounds <= DUNGEON_BOSS_BANDS.maxRounds, `${where}: a ${row.element} fight ran ${row.maxRounds} rounds`);
    }
    assert.ok(Math.abs(meanChange) <= DUNGEON_BOSS_BANDS.tierMean, `${where}: the bosses move the result ${meanChange} points on average`);
}
