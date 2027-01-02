import { gainXp } from '../_xp-engine.js';
import { recordFirstContractActivity } from '../../shared/first-contract.js';
import { isPlayableWildSector, sectorBiomeOf } from '../../shared/sector-geo.js';
import { isExplorableSector, worldRewardTier } from '../../shared/world-maps.js';
import { WILD_HIT_CEILING } from '../pet/_encounter.js';

import { DAILY_SECTOR_EXPLORE_LIMIT } from '../../shared/resource-gathering.js';
export { DAILY_SECTOR_EXPLORE_LIMIT };

/**
 * Authored chance an admitted tile turns up an Ancient Chest (of tiles that
 * survive the pet probe). Owner rebalance 2026-11: 0.15 -> 1/6 so the 1.9
 * points the wild-pet probe gave up (5.9% -> 4%) land on chests: overall
 * chest share at level < 50 goes 0.941 × 0.15 = 14.1% -> 0.96 × 1/6 = 16.0%,
 * and the battle/quiet/gather tail is unchanged (d stays 0.80). Exported because
 * the shared sector pool is sized against it: SECTOR_CHEST_POOL_PER_DAY must be
 * SECTOR_EXPLORE_POOL_PER_DAY × this, or the chest pool becomes the binding
 * constraint and fully-farmed sectors strand chests (api/world/_sector-pool.ts).
 */
export const SECTOR_EXPLORE_CHEST_CHANCE = 1 / 6;

import type { PendingGatherFind } from '../../shared/gathering.js';
import type { OrdinaryPveEncounter } from '../../shared/ordinary-pve-encounter.js';

export type SectorExploreOutcome =
    | { kind: 'gather'; find?: PendingGatherFind }
    // `poolReserved` marks a chest that already took its slot from the SHARED
    // sector chest pool at discovery time, so /world/open-chest never has to
    // reserve (and therefore can never refuse) a chest the player already holds.
    | { kind: 'chest'; reservationDate?: string; reservationOrdinal?: number; poolReserved?: boolean }
    | { kind: 'battle'; encounter?: OrdinaryPveEncounter }
    | { kind: 'external'; source: 'dungeon' | 'pet' }
    | { kind: 'none' };

/**
 * The exploration result is authority, not presentation.  Keep the authored
 * World Map odds here so a caller cannot turn every paid tile into its most
 * profitable branch.  Pet and dungeon discovery are resolved before this
 * endpoint; this is the final chest -> battle -> quiet-tile sequence.
 */
export function rollSectorExploreOutcome(
    random: () => number,
    chestAvailable = true,
    level = 1,
): SectorExploreOutcome {
    const unit = () => Math.max(0, Math.min(0.999999999, Number(random()) || 0));
    const chestRoll = unit();
    if (chestAvailable && chestRoll < SECTOR_EXPLORE_CHEST_CHANCE) return { kind: 'chest' };
    const rates = sectorExplorePostChestRates(level, chestAvailable);
    const roll = unit();
    if (roll < rates.battle) return { kind: 'battle' };
    if (roll < rates.battle + rates.quiet) return { kind: 'none' };
    return { kind: 'gather' };
}

/** Move exactly 15 and 5 overall percentage points after earlier probes: the
 *  level-50 dungeon probe (2%), then the wild-pet probe (WILD_HIT_CEILING, 4%
 *  since the 2026-11 rebalance). */
export function sectorExplorePostChestRates(level: number, chestAvailable: boolean) {
    const petSurvival = 1 - WILD_HIT_CEILING;
    const survival = level >= 50 ? 0.98 * petSurvival : petSurvival;
    const d = survival * (chestAvailable ? 1 - SECTOR_EXPLORE_CHEST_CHANCE : 1);
    return { battle: (0.8 * d - 0.15) / d, quiet: (0.2 * d - 0.05) / d, gather: 0.20 / d, survival, d };
}

/**
 * A tile explored on the Unmapped Coast. The coast has no wild companions, no
 * dungeon mouths and no gather finds, and its fights and chests are the same
 * as at home. So the chest and ambush shares are exactly the home map's, and
 * the share the home map gives to pets, dungeons and gathering is quiet ground
 * here: nothing on the coast is found more often than at home.
 */
export function rollCoastExploreOutcome(
    random: () => number,
    chestAvailable = true,
    level = 50,
): SectorExploreOutcome {
    const roll = Math.max(0, Math.min(0.999999999, Number(random()) || 0));
    if (roll >= sectorExplorePostChestRates(level, chestAvailable).survival) return { kind: 'none' };
    const outcome = rollSectorExploreOutcome(random, chestAvailable, level);
    return outcome.kind === 'gather' ? { kind: 'none' } : outcome;
}

export function sectorExploreReward(sectorRaw: unknown): { sector: number; xp: number; ryo: number } | null {
    const sector = Math.floor(Number(sectorRaw));
    // Bounds come from the shared world registry, not a literal: the 2026-07
    // renumbering widened the world past 60, and a stale ceiling here would
    // refuse to settle the outermost sectors — which now fails the explore
    // outright rather than silently paying nothing.
    if (!isExplorableSector(sector)) return null;
    // Character XP is retired (leveling-without-xp map): explore is an
    // unlimited-ish repeat channel, so the old xp line (20 + sector/5) folds
    // into ryo instead — the discovery/loot layer stays the draw. `xp` stays in
    // the shape as 0 for old clients.
    // worldRewardTier: Cinderhold (67-74) pays as sector 66, never more, and the
    // coast pays as home sectors 32 to 66.
    const tier = worldRewardTier(sector);
    return { sector, xp: 0, ryo: 10 + Math.floor(tier / 4) + 10 + Math.floor(tier / 10) };
}

/**
 * Relic-survey progress (the `wq-relic-survey` wanderer quest).
 *
 * The sage's errand is to walk one tile in EACH of the five countries, which a
 * flat tile counter cannot express — so we keep the distinct set of biomes
 * walked since the quest was accepted, plus a length mirror the counter-based
 * quest machinery can read unchanged.
 *
 * Maintained on every explore, quest or no quest: keeping it unconditional means
 * this module never has to know whether a quest is active, and accepting the
 * quest simply resets the set (api/sector/wanderer-quest.ts). Both fields are
 * server-mirrored, so a client cannot write its own progress.
 */
export function withRelicSurveyProgress(
    character: Record<string, unknown>,
    sectorRaw: unknown,
): Record<string, unknown> {
    // sectorBiomeOf falls back to 'central' for ANY unrecognised id (0, NaN, an
    // out-of-range sector), so gate on the world registry first — otherwise a bad
    // sector would silently credit a country the player never walked.
    const sector = Math.floor(Number(sectorRaw));
    if (!isPlayableWildSector(sector)) return character;
    const biome = sectorBiomeOf(sector);
    if (!biome) return character;
    const seen = Array.isArray(character.relicSurvey)
        ? (character.relicSurvey as unknown[]).filter((b): b is string => typeof b === 'string')
        : [];
    if (seen.includes(biome)) return character;
    const next = [...seen, biome];
    return { ...character, relicSurvey: next, relicSurveyCount: next.length };
}

/**
 * Settle one explored tile.
 *
 * `credit` mirrors what the world map actually pays out. Only a tile that
 * produced NO other outcome pays the explore ryo — a tile that opened a chest,
 * turned up a wild pet, revealed the dungeon, or dropped the player into an
 * ambush has always counted toward the explore total without paying the ryo
 * line on top. 'tile' is that case: same daily accounting, no ryo.
 */
export function applySectorExploreReward(
    character: Record<string, unknown>,
    sectorRaw: unknown,
    today: string,
    credit: 'full' | 'tile' = 'full',
) {
    const reward = sectorExploreReward(sectorRaw);
    if (!reward) return { ok: false as const, reason: 'invalid-sector' as const };
    const storedDate = typeof character.serverExploreDate === 'string' ? character.serverExploreDate : '';
    const count = storedDate === today ? Math.max(0, Math.floor(Number(character.serverExploresToday) || 0)) : 0;
    if (count >= DAILY_SECTOR_EXPLORE_LIMIT) return { ok: false as const, reason: 'daily-limit' as const };
    const paid = credit === 'tile' ? { ...reward, ryo: 0 } : reward;
    const leveled = withRelicSurveyProgress(gainXp(character, paid.xp) as Record<string, unknown>, sectorRaw);
    return {
        ok: true as const,
        reward: paid,
        character: recordFirstContractActivity({
            ...leveled,
            ryo: Math.max(0, Number(leveled.ryo) || 0) + paid.ryo,
            totalTilesExplored: Math.max(0, Math.floor(Number(leveled.totalTilesExplored) || 0)) + 1,
            dailyTilesExplored: count + 1,
            serverExploreDate: today,
            serverExploresToday: count + 1,
        }, 'discovery', { kind: 'field-explore', sector: reward.sector }),
    };
}
