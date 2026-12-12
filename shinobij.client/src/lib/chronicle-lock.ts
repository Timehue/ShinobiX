/*
 * chronicle-lock — DATA-FREE lock state for the Shinobi Chronicle card game.
 *
 * The card game stays sealed until the Chronicle Scribe event hands the player
 * their traveler's codex (lib/chronicle-scribe.ts sets `starterCardsClaimed`
 * via the server claim). Split from the scribe module rift-run-style so the
 * Card Hall can gate its pack section without pulling the scribe's VN content
 * into every player's initial download.
 *
 * The server enforces the same lock on the player-initiated card surfaces
 * (api/card-clash/_starter-cards.ts `chronicleUnlocked`): AI duels, the PvP
 * queue, and both pack-purchase paths. War-embedded card systems stay open.
 */
import type { Character } from "../types/character";

/** Mirrors STARTER_CARDS_MIN_LEVEL in api/card-clash/_starter-cards.ts. */
export const SCRIBE_MIN_LEVEL = 17;
export const SCRIBE_SECTOR = 50;

export type CardGameLockStatus = { locked: boolean; title: string; body: string };

/** Whether the Chronicle mode is sealed for this character, with the message
 *  the Card Hall shows. Unlocks the moment Ihara hands over the codex. */
export function cardGameLockStatus(character: Pick<Character, "level" | "starterCardsClaimed">): CardGameLockStatus {
    if (character.starterCardsClaimed === true) return { locked: false, title: "", body: "" };
    if ((character.level ?? 0) < SCRIBE_MIN_LEVEL) {
        return {
            locked: true,
            title: "The Chronicle is sealed for now",
            body: `At level ${SCRIBE_MIN_LEVEL}, pick up your first deck from Scribe Ihara at the Esplanade Record House in sector ${SCRIBE_SECTOR}.`,
        };
    }
    return {
        locked: true,
        title: "Your deck is ready",
        body: `On the world map, select Find people and visit Scribe Ihara at the Esplanade Record House (sector ${SCRIBE_SECTOR}). She has your first deck.`,
    };
}
