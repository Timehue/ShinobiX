/**
 * Turns `roster:rev` socket hints into one early `?since=` roster poll.
 *
 * Every connected client gets the same hint at the same instant, so the poll
 * waits a short random delay to spread them out. Hints that arrive while one is
 * pending fold into it, a hint for the revision already held does nothing, and
 * polls stay at least `minGapMs` apart. The regular 60 s poll is untouched.
 */
export type RosterHintScheduler = { hint(rev: string): void; dispose(): void };

// The shell can subscribe before the signed-in connection loads. The same
// listeners stay registered when the connection drops and reconnects.
const rosterRevHandlers = new Set<(rev: string) => void>();

export function onRosterRev(fn: (rev: string) => void): () => void {
    rosterRevHandlers.add(fn);
    return () => { rosterRevHandlers.delete(fn); };
}

export function publishRosterRev(rev: string): void {
    rosterRevHandlers.forEach(handler => handler(rev));
}

export type RosterHintDeps = {
    /** The revision the client holds now (null before the first load). */
    heldRev: () => string | null;
    /** Runs with the hinted revision (lib/roster-delta.ts `url(to)`). */
    poll: (rev: string) => void;
    /** Delay before the poll is `baseMs + random() * jitterMs`. */
    baseMs?: number;
    jitterMs?: number;
    minGapMs?: number;
    random?: () => number;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (t: unknown) => void;
};

export function createRosterHintScheduler(d: RosterHintDeps): RosterHintScheduler {
    const { baseMs = 250, jitterMs = 2500, minGapMs = 5000 } = d;
    const random = d.random ?? Math.random, now = d.now ?? Date.now;
    const setTimer = d.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = d.clearTimer ?? (t => clearTimeout(t as ReturnType<typeof setTimeout>));
    let timer: unknown = null, lastPoll = -Infinity;
    return {
        hint(rev) {
            if (timer !== null || rev === d.heldRev()) return;
            const wait = Math.max(baseMs + random() * jitterMs, lastPoll + minGapMs - now());
            timer = setTimer(() => {
                timer = null;
                if (rev === d.heldRev()) return;
                lastPoll = now();
                d.poll(rev);
            }, wait);
        },
        dispose() { if (timer !== null) clearTimer(timer); timer = null; },
    };
}
