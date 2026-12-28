import type { ShowdownPetView } from "./pet-showdown-api";
type ShowdownMoveView = ShowdownPetView["moves"][number];

const NON_HOSTILE_KINDS = new Set([
    "heal", "buff", "haste", "move", "shield", "barrier", "absorb", "taunt", "protect", "weather",
]);

/** The critical chance to show beside a move, or 0 when the move cannot land one. Most utility arts
 * carry a power figure too, so the kind decides. A debuff, a stun or a mark still strikes. */
export function showdownCritChance(move: Pick<ShowdownMoveView, "kind" | "power" | "signature">, chance = 0): number {
    return move.signature || move.power <= 0 || NON_HOSTILE_KINDS.has(move.kind) || move.kind === "cleanse" ? 0 : chance;
}

/** Matchup badges describe the inspected attack, never the creature's skin or
 * native element. Utility actions and neutral attacks have no wheel hint. */
export function showdownMatchupElement(
    move: Pick<ShowdownMoveView, "element" | "kind" | "power"> | null | undefined,
    fallbackElement: string,
): string | undefined {
    if (!move || move.power <= 0 || NON_HOSTILE_KINDS.has(move.kind)) return undefined;
    const element = move.element ?? fallbackElement;
    return element === "None" ? undefined : element;
}
