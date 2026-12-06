/*
 * "Your Catacombs run is still open": the way back for a member who closed the
 * game, or lost the tab, in the middle of a run.
 *
 * The Catacombs screen leaves a note in this browser while its run is live
 * (when the run ends by the clock). Once after the game loads, a note that has
 * not run out is checked against the server, and only a run the server still
 * calls open is offered. A player with no note costs no request.
 */

const noteKey = (playerName: string) => `shinobix:catacombsRun:${playerName.toLowerCase()}`;

/** The Catacombs screen is showing a run in this tab, so there is nothing to offer. */
let inRunHere = false;
let offered = false;

/** Called by the Catacombs screen: `endsAt` while a run is live, `null` once it is over or left. */
export function noteCatacombsRun(playerName: string, endsAt: number | null): void {
    inRunHere = endsAt !== null;
    try {
        if (endsAt === null) localStorage.removeItem(noteKey(playerName));
        else localStorage.setItem(noteKey(playerName), String(endsAt));
    } catch { /* private mode: the member finds the run from the Hollow Gate instead */ }
}

/** When the noted run ends, or 0 when there is no note or it has run out. */
export function notedCatacombsRunEnd(playerName: string, now: number, read: (key: string) => string | null = (key) => localStorage.getItem(key)): number {
    try {
        const endsAt = Number(read(noteKey(playerName)));
        return Number.isFinite(endsAt) && endsAt > now ? endsAt : 0;
    } catch { return 0; }
}

/** What the offer says: whole minutes left, never "0 minutes". */
export function catacombsReturnMessage(endsAt: number, now: number): string {
    const minutes = Math.max(1, Math.round((endsAt - now) / 60_000));
    return `Your Catacombs run is still open, with about ${minutes} minute${minutes === 1 ? "" : "s"} left. Your party is inside.`;
}

/**
 * Once per page load: offer the way back into a run the server still calls open.
 * `open` shows the Catacombs screen, which loads the run by itself.
 */
export async function offerCatacombsReturn(playerName: string, open: () => void, deps: {
    now?: () => number;
    activeRun?: (playerName: string) => Promise<boolean>;
    confirm?: (message: string) => Promise<boolean>;
} = {}): Promise<void> {
    if (offered || !playerName) return;
    offered = true;
    const now = deps.now ?? Date.now;
    const endsAt = notedCatacombsRunEnd(playerName, now());
    if (!endsAt || inRunHere) return;
    try {
        const activeRun = deps.activeRun ?? (async (name: string) => !!(await (await import("./catacombs-api")).fetchCatacombsParty(name)).entry.activeRunId);
        if (!await activeRun(playerName)) return noteCatacombsRun(playerName, null);
        if (inRunHere) return;
        const confirm = deps.confirm ?? (async (message: string) => (await import("../components/GameAlert")).gameConfirm(message, { title: "Return to the Catacombs?", confirmLabel: "Return to the run" }));
        if (await confirm(catacombsReturnMessage(endsAt, now())) && !inRunHere) open();
    } catch { /* offline: the Hollow Gate still leads back in */ }
}

/** Test seam: the once-per-load guards are module state. */
export function resetCatacombsReturnState(): void { inRunHere = false; offered = false; }
