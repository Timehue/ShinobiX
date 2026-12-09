/*
 * Rounds as regional keeper jobs (docs/coast-of-exiles-plan.md, section 6).
 *
 * On claiming a Rounds tier the player names which faction gets the credit:
 * standing plus Tide Coins, by the tier's weight (3, 5, 7, 10). The claim
 * carries a `faction` field the server checks; with none, the player's pledged
 * faction gets it, and with no pledge the claim pays as it always did.
 *
 * This is not a quest `choice` stage: Rounds are kind 'tale', and tales may only
 * stamp `tale-*` standings (_catalog.test.ts). The credit is applied to the same
 * character the claim commits, so it is part of that one save write; a claim
 * the engine refuses or has already paid never reaches here.
 *
 * Pure: no KV, auth or locks.
 */
import { cleanCoastPledge, cleanCoastStanding, isCoastFaction, type CoastFaction } from '../../shared/coast-factions.js';
import { COAST_ROUND_LINES } from './_coast-rounds.js';

/** Tide Coins and standing per point of a tier's weight. Owner-approved 2026-12-09. */
export const COAST_ROUNDS_TIDE_COINS_PER_WEIGHT = 10;
export const COAST_ROUNDS_STANDING_PER_WEIGHT = 5;

export type CoastRoundsCredit = { faction: CoastFaction; tideCoins: number; standing: number };

export function isCoastRoundsLine(questId: string): boolean {
    return Object.prototype.hasOwnProperty.call(COAST_ROUND_LINES, questId);
}

/** Add the Rounds credit to the character the claim is about to commit. */
export function applyCoastRoundsCredit(
    questId: string, character: Record<string, unknown>, chosen: unknown,
): { character: Record<string, unknown>; credit: CoastRoundsCredit | null } {
    const line = isCoastRoundsLine(questId) ? COAST_ROUND_LINES[questId] : null;
    const weight = Math.max(0, Math.floor(Number(line?.rewards?.weight) || 0));
    if (!line || weight <= 0) return { character, credit: null };
    const faction = isCoastFaction(chosen) ? chosen : cleanCoastPledge(character.coastPledge)?.faction ?? null;
    if (!faction) return { character, credit: null };
    const tideCoins = weight * COAST_ROUNDS_TIDE_COINS_PER_WEIGHT;
    const standing = weight * COAST_ROUNDS_STANDING_PER_WEIGHT;
    const earned = cleanCoastStanding(character.coastStanding);
    return {
        character: {
            ...character,
            tideCoins: Math.max(0, Math.floor(Number(character.tideCoins) || 0)) + tideCoins,
            coastStanding: { ...earned, [faction]: (earned[faction] ?? 0) + standing },
        },
        credit: { faction, tideCoins, standing },
    };
}
