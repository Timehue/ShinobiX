import type { Mode } from "./pet-ladder-client";

const key = "petLadder.mode";
let fallback: Mode | undefined;

/** A browser can block access to session storage or allow reads but reject
 * writes. Still open the destination the player selected in this tab. */
export function readPetLadderMode(): Mode {
    if (fallback) return fallback;
    try { return sessionStorage.getItem(key) === "tactical" ? "tactical" : "coliseum"; }
    catch { return "coliseum"; }
}

export function rememberPetLadderMode(mode: Mode) {
    try {
        sessionStorage.setItem(key, mode);
        fallback = undefined;
    } catch {
        fallback = mode;
    }
}
