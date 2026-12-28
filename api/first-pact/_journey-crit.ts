import type { ShowdownSession } from '../_pet-showdown/engine.js';
import { journeyCritFromGrowth } from '../../shared/pet-showdown-contract.js';
import { specializationGrowth } from '../pet/_growth.js';

/** A companion's critical chance for the Agility points spent on it in First Pact. */
export const journeyCritChance = (agilityPoints: unknown) => journeyCritFromGrowth(specializationGrowth(agilityPoints));

/** Give the player's companions critical hits for this fight. Opponents get none.
 * `seed` is the caller's own draw. Never derive it from the fight's seed: the
 * weekly one is the public week number. */
export function sealJourneyCrit(session: ShowdownSession,
    companions: readonly { id: string; growthAllocation?: { agility?: number } }[], seed: number, spareWild = false) {
    session.journeyCrit = {
        rng: seed | 0,
        chance: Object.fromEntries(companions.map(pet => [pet.id, journeyCritChance(pet.growthAllocation?.agility ?? 0)])),
        ...(spareWild && { spareWild: true as const }),
    };
}
