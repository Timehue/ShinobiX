import type { Screen } from "../types/core";

// Same-page shortcuts are scoped to a single arrival. A blocked transition
// must not preselect an opponent on the next visit or on a different account.
type Destination = "shinobiCouncil" | "petArena";
type Navigate = (screen: Screen) => void;
let arrival: { account: string; screen: Destination; target: string; expires: number } | undefined;

function open(account: string, screen: Destination, target: string, navigate: Navigate): void {
    arrival = { account: account.trim().toLowerCase(), screen, target, expires: Date.now() + 60_000 };
    navigate(screen);
}

export function openClanBattles(account: string, navigate: Navigate): void {
    open(account, "shinobiCouncil", "", navigate);
}

export function openPetSpar(account: string, target: string, navigate: Navigate): void {
    const opponent = target.trim();
    if (opponent && opponent.toLowerCase() !== account.trim().toLowerCase()) open(account, "petArena", opponent, navigate);
}

// Read twice under Strict Mode, clear only after the destination has mounted.
export function arenaArrival(account: string, screen: Destination): string | undefined {
    if (arrival?.screen === screen && arrival.account === account.trim().toLowerCase() && Date.now() < arrival.expires) {
        return arrival.target;
    }
}

export function clearArenaArrival(screen: Destination): void {
    if (arrival?.screen === screen) arrival = undefined;
}
