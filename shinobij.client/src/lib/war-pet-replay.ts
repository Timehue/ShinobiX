import { playerSlug } from "./utils";
import type { ShowdownReplayScript } from "../../../shared/pet-showdown-contract";

/** A sector table can open again between reading the result and asking for
 * the replay. Play only the sealed match and the outcome shown to this seat. */
export function checkedWarPetReplay(
    script: ShowdownReplayScript | null, sessionId: string, expected?: "win" | "loss",
): ShowdownReplayScript | null {
    if (script === null) return null; // historical duel without a replay
    const outcome = script?.finalState?.outcome;
    // Full replays close the round after the verdict. A short replay ends
    // on the verdict itself. The same rule applies to both viewing seats.
    const events = Array.isArray(script?.events) ? script.events : [];
    const verdict = events.length - (events.at(-1)?.t === "roundEnd" ? 2 : 1);
    const end = events[verdict];
    if (end?.t !== "end" || end.outcome !== outcome || (outcome !== "win" && outcome !== "loss") || (expected && outcome !== expected)
        || events.some((event, i) => !event?.t || (event.t === "end") !== (i === verdict))
        || script.initialState?.finished !== false || script.finalState?.finished !== true
        || !["1v1", "2v2", "3v3"].includes(script.initialState.format) || script.initialState.format !== script.finalState.format
        || ![script.initialState, script.finalState].every(state => state.sessionId === sessionId
            && [state.player, state.enemy].every(team => Array.isArray(team) && team.length > 0
                && team.every(pet => typeof pet?.id === "string" && pet.id && Number.isFinite(pet.hp)
                    && Number.isFinite(pet.maxHp) && pet.maxHp > 0 && Array.isArray(pet.moves))))) {
        throw new Error("This replay does not match the recorded duel. Reopen the battle to check the latest result.");
    }
    return script;
}

/** Recorded Colosseum matches are always presented from the current seat.
 * The ranked pair id is distinct from the token used to look it up. */
export function readPlayerPetReplay(
    raw: unknown, opponent: string, outcome: "win" | "loss",
    challenge?: { id: string; mode: "1v1" | "2v2" },
): ShowdownReplayScript | null {
    const script = raw as ShowdownReplayScript | null;
    const id = script?.initialState?.sessionId;
    const foe = playerSlug(opponent);
    if (!script || !foe || typeof id !== "string" || (challenge
        ? !challenge.id || id !== `pet-pvp:${challenge.id}`
        : !/^pet-ranked:.+/.test(id))) return null;
    try {
        checkedWarPetReplay(script, id, outcome);
    } catch {
        return null;
    }
    for (const view of [script.initialState, script.finalState]) {
        if (typeof view.enemyTeamName !== "string" || playerSlug(view.enemyTeamName) !== foe
            || (challenge && view.format !== challenge.mode)) return null;
    }
    return script;
}
