import { useSyncExternalStore } from "react";
import type { Character } from "../types/character";
import { subscribeSharedNow } from "./shared-now-store";
import { currentDateKey } from "./utils";

/** An open lobby can cross the UTC reset without loading a new save. Subscribe
 * to the day itself so the rest of the screen does not render every second. */
export function useDailyPetWins(character: Pick<Character, "lastDailyReset" | "dailyPetWins">): number {
    const today = useSyncExternalStore(subscribeSharedNow, currentDateKey, currentDateKey);
    const wins = character.dailyPetWins ?? 0;
    return character.lastDailyReset === today && Number.isSafeInteger(wins) && wins > 0 ? wins : 0;
}
