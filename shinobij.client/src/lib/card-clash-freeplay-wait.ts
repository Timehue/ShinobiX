/*
 * The waiting screen of a free-play Chronicle showdown. The server gives the
 * table 90 seconds for both duelists to arrive (api/card-clash/_freeplay-join-window.ts):
 * a duelist who never does loses, unpaid, or the table is void. The screen
 * polls every two seconds, so the countdown below ticks with it.
 */

export interface FreePlayWaiting {
    status?: string;
    viewerSide?: string | null;
    joinBy?: number;
    terminalReason?: string;
    winner?: string;
    viewerWon?: boolean;
}

/** A table that ended before the match began: nothing more to wait for. */
export function freePlayWaitEnded(waiting: FreePlayWaiting): boolean {
    return waiting.status === "done";
}

/** The heading over an ended wait: it must agree with freePlayWaitingNote. */
export function freePlayWaitEndedTitle(waiting: FreePlayWaiting): string {
    if (waiting.terminalReason === "no-show" && waiting.winner) {
        return waiting.viewerWon ? "Your opponent forfeits" : "Showdown forfeited";
    }
    return "Duel called off";
}

export function freePlayWaitingNote(waiting: FreePlayWaiting, now = Date.now()): string {
    if (freePlayWaitEnded(waiting)) {
        if (waiting.terminalReason === "no-show" && waiting.winner) {
            return waiting.viewerWon
                ? "Your opponent did not arrive in time and forfeits. A no-show win pays nothing."
                : "You did not arrive in time, so the showdown went to your opponent.";
        }
        return "The showdown was called off before it began. Nothing was won or lost.";
    }
    if (typeof waiting.joinBy === "number" && Number.isFinite(waiting.joinBy)) {
        const seconds = Math.max(0, Math.ceil((waiting.joinBy - now) / 1000));
        return `Waiting for your opponent to join the showdown. If they have not arrived in ${seconds}s, they forfeit.`;
    }
    return "Waiting for your opponent to join the showdown.";
}
