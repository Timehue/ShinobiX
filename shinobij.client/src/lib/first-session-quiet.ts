import { completedFirstContractRoutes, readFirstContract } from '../../../shared/first-contract';
import { normalizeOnboardingStep } from './onboarding-step';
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
    if (normalizeOnboardingStep(character.onboardingStep) !== 'done') return true;
    const contract = readFirstContract(character.firstContract);
    if (!contract || contract.source !== 'academy') return false;
    if (completedFirstContractRoutes(contract).length > 0) return false;
    return now - contract.offeredAt < FIRST_SESSION_QUIET_MS;
}

/** When a graduate's quiet window lapses on its own, or null if no clock applies (still in the Academy). */
export function firstSessionQuietEndsAt(character: Pick<Character, 'firstContract'>): number | null {
    const contract = readFirstContract(character.firstContract);
    return contract ? contract.offeredAt + FIRST_SESSION_QUIET_MS : null;
}
