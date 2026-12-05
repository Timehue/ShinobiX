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

/** The highlighted Explore button was pressed: tell the coach to reveal the field trace. */
export function reportAcademyExplore(): void {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
    window.dispatchEvent(new CustomEvent(ACADEMY_EXPLORE_EVENT));
}
