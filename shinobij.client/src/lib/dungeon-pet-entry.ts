import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import { colosseumBlocker } from "./pet";
import type { ShowdownEncounterRef } from "./pet-showdown-api";
import { serverNow } from "./server-clock";

/** Recover the team already on the field. Only a lost or drawn Hold allows a fresh attempt. */
export function dungeonPetResumeId(run: Character["activeDungeonRun"], encounter: ShowdownEncounterRef) {
    if (!run || encounter.kind !== "dungeon-seal" || run.token !== encounter.runToken) return;
    const hold = encounter.slot === "hold";
    const id = hold ? run.petHoldArenaSessionId : run.petArenaSessionId;
    if (typeof id !== "string" || !id) return;
    if (hold && run.petHoldLastProofId === id && run.petHoldLastOutcome !== "win") return;
    return id;
}

/** Keep unavailable pets visible so their owners know what to collect. */
export function petChallengeChoices(eligiblePets: readonly Pet[], breedingParents: ReadonlySet<string>, now = serverNow()) {
    return eligiblePets.map(pet => ({ pet, reason: colosseumBlocker(pet, breedingParents, now) }));
}
