import { useState } from "react";
import { readClanWarRoute } from "./clan-war-navigation";

/** Reset a retained battle host when navigation selects another challenge. */
export function useClanWarBattleKey(): string | null {
    const { warId, challengeId } = readClanWarRoute();
    const currentKey = warId && challengeId ? JSON.stringify([warId, challengeId]) : null;
    const [lastKey, setLastKey] = useState(currentKey);
    if (currentKey && currentKey !== lastKey) setLastKey(currentKey);
    // Card battles clear their stash on completion. Keep the finished table
    // mounted until another valid challenge replaces it or the player leaves.
    return currentKey ?? lastKey;
}
