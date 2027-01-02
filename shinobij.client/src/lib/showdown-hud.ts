import { SHOWDOWN_ELEMENT_BEATS } from "../../../shared/pet-showdown-contract";
import type { ShowdownPetView } from "./pet-showdown-api";

type ShowdownMoveView = ShowdownPetView["moves"][number];

// Moves that never point at an enemy (mirror of the server's routing).
export const SELF_MOVE_KINDS = new Set(["buff", "haste", "move", "shield", "barrier", "absorb", "taunt", "protect", "weather"]);
export const ALLY_MOVE_KINDS = new Set(["heal", "cleanse"]);

/** The critical chance to show beside a move, or 0 when the move cannot land one. Most utility arts
 * carry a power figure too, so the kind decides. A debuff, a stun or a mark still strikes. */
export function showdownCritChance(move: Pick<ShowdownMoveView, "kind" | "power" | "signature">, chance = 0): number {
    return move.signature || move.power <= 0 || SELF_MOVE_KINDS.has(move.kind) || ALLY_MOVE_KINDS.has(move.kind) ? 0 : chance;
}

/** Matchup badges describe the inspected attack, never the creature's skin or
 * native element. Utility actions and neutral attacks have no wheel hint. */
export function showdownMatchupElement(
    move: Pick<ShowdownMoveView, "element" | "kind" | "power"> | null | undefined,
    fallbackElement: string,
): string | undefined {
    if (!move || move.power <= 0 || SELF_MOVE_KINDS.has(move.kind) || ALLY_MOVE_KINDS.has(move.kind)) return undefined;
    const element = move.element ?? fallbackElement;
    return element === "None" ? undefined : element;
}

/** Both ways of selecting an opponent use the inspected move's damage type. */
export function showdownMatchup(attack: string | undefined, defense: string) {
    if (!attack) return null;
    if (SHOWDOWN_ELEMENT_BEATS[attack] === defense) {
        return { label: "STRONG", tone: "up", crest: attack, title: `${attack} beats ${defense}` };
    }
    if (SHOWDOWN_ELEMENT_BEATS[defense] === attack) {
        return { label: "RESISTED", tone: "down", crest: defense, title: `${defense} resists ${attack}` };
    }
    return null;
}
