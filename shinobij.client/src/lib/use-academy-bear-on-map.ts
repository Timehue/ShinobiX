// The World Map's side of the Academy ambush, kept out of WorldMap.tsx (which
// has a line-budget ratchet): the Crystal Bear as a ground actor, the road
// popup that must wait behind the fight, and the hostiles that stand down for
// a new player's first trip.

import { useState } from "react";
import type { Wanderer } from "../../../shared/wanderer-roster";
import { ACADEMY_BEAR_WANDERER_ID, academyBearWanderer } from "./academy-ambush";
import { reportAcademyBearArrived, useAcademyAmbushActive, useAcademyFirstTripQuiet } from "./academy-explore-cue";
import { wandererForcesChoice } from "./road-cast";

export interface AcademyBearOnMap {
    /** The ambush owns the screen: road encounter popups wait behind it. */
    active: boolean;
    /** The bear to draw with the sector's other ground actors (none, or one). */
    wanderers: Wanderer[];
    /** Route a ground actor reaching the player: the bear opens its fight, a
     *  hostile stands down during the first trip (false = try again later),
     *  and everyone else goes to the World Map's own handler. */
    engage: (w: Wanderer, otherwise: (w: Wanderer) => boolean | void) => boolean | void;
}

export function useAcademyBearOnMap(playerTile: number): AcademyBearOnMap {
    const active = useAcademyAmbushActive();
    const firstTripQuiet = useAcademyFirstTripQuiet();
    // Where the player stood when the ambush began, so the bear keeps one spawn
    // tile while they move (state adjusted during render, not in an effect).
    const [from, setFrom] = useState<number | null>(null);
    if (active ? from === null : from !== null) setFrom(active ? playerTile : null);
    return {
        active,
        wanderers: from !== null ? [academyBearWanderer(from)] : [],
        engage: (w, otherwise) => w.id === ACADEMY_BEAR_WANDERER_ID ? reportAcademyBearArrived()
            : firstTripQuiet && wandererForcesChoice(w) ? false : otherwise(w),
    };
}
