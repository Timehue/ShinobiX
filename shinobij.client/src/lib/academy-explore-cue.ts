// The Academy's first sector visit teaches Explore. Arriving in the sector no
// longer opens the Hollow Gate trace by itself: the coach lights the sector
// HUD's Explore button instead, and pressing it is what uncovers the trace.
//
// The coach portals out of App while the Explore button lives deep in the
// World Map's sector HUD, so the two talk through this tiny store and a window
// event rather than props threaded through App.tsx (whose size ratchet has no
// room for them). Dependency-free apart from React, like academy-trail-focus.

import { useSyncExternalStore } from "react";

export const ACADEMY_EXPLORE_EVENT = "academy:explore-trace";

let cueActive = false;
const listeners = new Set<() => void>();

/** The coach turns the cue on while the player stands in their first sector and has not searched it yet. */
export function setAcademyExploreCue(active: boolean): void {
    if (cueActive === active) return;
    cueActive = active;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** True while the sector HUD's Explore button should carry the Academy highlight. */
export function useAcademyExploreCue(): boolean {
    return useSyncExternalStore(subscribe, () => cueActive, () => false);
}

let ambushActive = false;

/** The coach turns this on while the Crystal Bear ambush is on screen, so the
 *  World Map holds its road-encounter popups instead of opening one over the fight. */
export function setAcademyAmbushActive(active: boolean): void {
    if (ambushActive === active) return;
    ambushActive = active;
    if (!active) bearArrived = false;
    for (const listener of listeners) listener();
}

let firstTripQuiet = false;

/** On for the whole first trip out (the bear, then Explore and the trace):
 *  road bandits and other hostiles do not confront a player mid-lesson. */
export function setAcademyFirstTripQuiet(active: boolean): void {
    if (firstTripQuiet === active) return;
    firstTripQuiet = active;
    for (const listener of listeners) listener();
}

export function useAcademyFirstTripQuiet(): boolean {
    return useSyncExternalStore(subscribe, () => firstTripQuiet, () => false);
}

let bearArrived = false;

/** The bear the World Map runs at the player has reached them: open the fight. */
export function reportAcademyBearArrived(): void {
    if (!ambushActive || bearArrived) return;
    bearArrived = true;
    for (const listener of listeners) listener();
}

export function useAcademyBearArrived(): boolean {
    return useSyncExternalStore(subscribe, () => bearArrived, () => false);
}

export function useAcademyAmbushActive(): boolean {
    return useSyncExternalStore(subscribe, () => ambushActive, () => false);
}

/** The highlighted Explore button was pressed: tell the coach to reveal the field trace. */
export function reportAcademyExplore(): void {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
    window.dispatchEvent(new CustomEvent(ACADEMY_EXPLORE_EVENT));
}
