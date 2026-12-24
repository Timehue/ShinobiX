import type { Character } from "../types/character";
import type { Screen } from "../types/core";

// A completed hatch can outlive its breeding session. Keep the incubator
// mounted until the server confirms the presentation was acknowledged.
export function needsPetIncubator(character: Pick<Character, "petBreeding" | "petBreedingHatchReceipts">): boolean {
    const receipts = character.petBreedingHatchReceipts;
    return Boolean(character.petBreeding?.sessionId) ||
        (Array.isArray(receipts) && receipts.some(receipt => receipt?.revealPending === true));
}

// The trial is read again on entry. Other screens need no circuit listener.
export function showsCircuitReturn(screen: Screen): boolean {
    return screen === "shinobiTiles" || screen === "cardClashFreePlay" || screen === "petColiseum"
        || screen === "petArena" || screen === "battleArena";
}
