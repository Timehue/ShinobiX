import { hasPlayerSave } from "./save-version";
export { hasPlayerSave } from "./save-version";
import type { ShowdownEvent, ShowdownPetView, ShowdownStateView, ShowdownTurnResponse } from "../../../shared/pet-showdown-contract";

const named = (name: unknown): name is string => typeof name === "string" && name.trim().length > 0;

// These fields are consumed immediately by the lineup, HUD and command deck.
// A resume can field a different roster or format than the current lobby.
export function playableTeam(team: ShowdownPetView[]): boolean {
    return Array.isArray(team) && team.length > 0 && team.every(pet =>
        named(pet?.id) && typeof pet.name === "string"
        && Number.isFinite(pet.hp) && Number.isFinite(pet.maxHp) && pet.maxHp > 0
        && Array.isArray(pet.moves) && pet.moves.length > 0
        && pet.moves.every(move => typeof move?.name === "string")
        && Array.isArray(pet.statuses) && pet.statuses.every(status => typeof status?.kind === "string"));
}

export function hasBattle<T extends { ok?: boolean; state?: ShowdownStateView }>(
    data: T | null | undefined, sessionId?: string,
): data is T & { state: ShowdownStateView } {
    const view = data?.state;
    return !!view && data?.ok !== false && named(view.sessionId) && (sessionId === undefined || view.sessionId === sessionId)
        && ["1v1", "2v2", "3v3"].includes(view.format)
        && Number.isSafeInteger(view.round) && view.round >= 0
        && typeof view.finished === "boolean"
        && (view.finished ? view.outcome === "win" || view.outcome === "loss" : view.outcome == null)
        && playableTeam(view.player) && playableTeam(view.enemy);
}

export function matchesRoster(ids: unknown, view: ShowdownStateView): ids is string[] {
    if (!Array.isArray(ids) || ids.length !== view.player.length) return false;
    const expected = new Set(view.player.map(pet => pet.id));
    return ids.every(id => expected.delete(id));
}

// A dropped reply can yield a later round with no events. A partial action
// cannot be played back, so keep the orders for the existing safe retry.
export function confirmedTurn(
    data: ShowdownTurnResponse | null, playerName: string, sessionId: string, expectedRound?: number,
): data is ShowdownTurnResponse {
    return !!data && data.ok === true && hasBattle(data, sessionId)
        && (expectedRound === undefined || data.state.round >= expectedRound)
        && (data.character == null || hasPlayerSave(data, playerName))
        && playableEvents(data.events);
}

export function playableEvents(events: ShowdownEvent[]): boolean {
    return Array.isArray(events) && events.every(event => named(event?.t)
            && (event.t !== "action" || (named(event.actorId) && typeof event.moveName === "string"
                && Array.isArray(event.targets)
                && event.targets.every(target => named(target?.id) && Number.isFinite(target.damage)))));
}
