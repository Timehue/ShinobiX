/**
 * What a Dungeon run has proved, read from the run alone. A leaf module: the
 * Warden authority (`_ai-fight.ts`), the duel proofs (`_encounter-proof.ts`)
 * and the boss-fight holds (`api/solo-pve/_boss-hold-proof.ts`) all read it,
 * and it imports none of them.
 *
 * Each Elemental Relic Dungeon run holds two proofs of each kind
 * (docs/elemental-relic-dungeons-plan.md): the **guardian** duel in its own
 * room, and the **hold** duel the boss fight pauses into. The guardian slot
 * keeps the match id and the `card*` / `pet*` run fields every run has always
 * used. The hold slot has its own match id and `cardHold*` / `petHold*` fields.
 *
 * **Run order.** An elemental run is fought card guardian, beast guardian,
 * then the boss, whose fight pauses into the card hold at 66% and the beast
 * hold at 33%. A run with no element (none is started any more) keeps the old
 * order: Warden, then card, then beast.
 */
import { isDungeonElement } from '../../shared/elemental-dungeons.js';

import { dungeonCardWasWon, dungeonPetWasWon } from '../../shared/dungeon-duel-proof.js';
export * from '../../shared/dungeon-duel-proof.js';

/**
 * The Card hold's attempt number. A lost hold duel may be fought again while
 * the boss fight waits (the plan's default ruling), and each attempt is its
 * own Chronicle match, so the number is part of the hold's match id. Attempt 0
 * is the id the hold has always had. Guardian duels have no attempts.
 */
export function dungeonCardHoldAttempt(activeRun: Record<string, unknown> | null): number {
    const raw = Number(activeRun?.cardHoldAttempt);
    return Number.isSafeInteger(raw) && raw > 0 && raw < 10_000 ? raw : 0;
}

/** Each lost hold duel costs the paused boss fight this share of the
 * player's max HP (owner ruling 2026-12-04). */
export const DUNGEON_HOLD_LOSS_HP_PCT = 20;

/** Lost (or drawn) beast hold duels on this run. */
export function dungeonPetHoldLosses(activeRun: Record<string, unknown> | null): number {
    const raw = Number(activeRun?.petHoldLosses);
    return Number.isSafeInteger(raw) && raw > 0 && raw < 10_000 ? raw : 0;
}

/** Lost (or drawn) hold duels on this run, by duel. A Card hold attempt
 * number counts exactly the Card hold duels that were not won. */
export function dungeonHoldLosses(activeRun: Record<string, unknown> | null): { card: number; pet: number } {
    return { card: dungeonCardHoldAttempt(activeRun), pet: dungeonPetHoldLosses(activeRun) };
}

/** True when the run is fought guardians first (every run with an element). */
export function dungeonRunFightsGuardiansFirst(activeRun: Record<string, unknown> | null): boolean {
    return !!activeRun && isDungeonElement(activeRun.element);
}

/** Both guardians are beaten: the boss (and its holds) may be fought. */
export function dungeonGuardiansBeaten(activeRun: Record<string, unknown> | null): boolean {
    return dungeonCardWasWon(activeRun) && dungeonPetWasWon(activeRun);
}

/** Both holds of the boss fight are broken. */
export function dungeonHoldsBroken(activeRun: Record<string, unknown> | null): boolean {
    return dungeonCardWasWon(activeRun, 'hold') && dungeonPetWasWon(activeRun, 'hold');
}
