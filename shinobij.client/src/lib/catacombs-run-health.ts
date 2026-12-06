/**
 * The health a member carries through a Catacombs run, for the player card.
 *
 * A run keeps its own health: what a fight leaves is what the next fight starts
 * with, and the save's HP is not touched. While the run screen is open the
 * player card shows this number, so it agrees with the run's own readout.
 *
 * Keep this file free of project imports: the player card is in the startup
 * graph, and anything imported here would be pulled into it.
 */
import { useSyncExternalStore } from "react";

let health: number | null = null;
const listeners = new Set<() => void>();

/** The run screen reports the member's run health, and null when it closes. */
export function setCatacombsRunHealth(next: number | null): void {
    if (next === health) return;
    health = next;
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

/** The run health to show, or null when no run is open. */
export const useCatacombsRunHealth = (): number | null => useSyncExternalStore(subscribe, () => health, () => null);
