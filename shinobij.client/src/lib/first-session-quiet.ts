import type { FirstContract } from '../../../shared/first-contract';
import type { Character } from '../types/character';

/** How long a fresh Academy graduate is spared the notice boards. */
export const FIRST_SESSION_QUIET_MS = 30 * 60_000;

/**
 * True while optional full-screen notices (Daily Briefing, Patch Notes) should
 * wait: during the Academy itself, and for a fresh graduate until they finish
 * the first step of their field journal. Finishing the Academy used to bury
 * that first assignment under the Briefing and Patch Notes.
 *
 * Capped at FIRST_SESSION_QUIET_MS after the handoff: the Briefing carries the
 * daily login claim, so an open-ended hold could cost a player that day's
 * reward. Holding only delays the presentation; nothing is claimed or skipped.
 */
export function firstSessionQuiet(
    character: Pick<Character, 'onboardingStep' | 'firstContract'>,
    now: number,
): boolean {
    // Any truthy step but "done" is still the Academy (normalizeOnboardingStep).
    if (character.onboardingStep && character.onboardingStep !== 'done') return true;
    const contract = academyContract(character);
    // Finished the first journal step (current records list completedRoutes;
    // older ones stamped one route as the whole assignment).
    if (!contract || contract.completedRoutes?.length || (contract.completedAt && contract.route)) return false;
    return now - contract.offeredAt < FIRST_SESSION_QUIET_MS;
}

/** When a graduate's quiet window lapses on its own, or null if no clock applies (still in the Academy). */
export function firstSessionQuietEndsAt(character: Pick<Character, 'firstContract'>): number | null {
    const contract = academyContract(character);
    return contract ? contract.offeredAt + FIRST_SESSION_QUIET_MS : null;
}

// A minimal read of the first-contract record. This module loads at startup
// (App's story pacing), and importing shared/first-contract or
// lib/onboarding-step here split each into its own startup chunk, because
// lazy screens import them too. Only an Academy graduate's record holds.
function academyContract(character: Pick<Character, 'firstContract'>): FirstContract | null {
    const contract = character.firstContract as FirstContract | undefined;
    return contract && contract.version === 1 && contract.source === 'academy' && contract.offeredAt > 0 ? contract : null;
}
