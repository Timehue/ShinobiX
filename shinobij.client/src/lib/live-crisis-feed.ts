// One shared poll of the two public world-crisis projections for the global
// herald (components/LiveServiceNotice.tsx).
//
// The herald renders inside App's screen-keyed error boundary, so every screen
// change unmounts and remounts it. When it owned its own poll, each navigation
// fired both crisis requests again on top of the 15s cadence. The poll now lives
// here and survives that brief unmount/mount: a remounted herald receives the
// latest frame at once and the rhythm is unchanged. Reads happen every 15s while
// a crisis is active or not yet known, and about once a minute otherwise. When no herald has been
// mounted for STOP_GRACE_MS (e.g. a story event is open), the poll stops and
// forgets its frame, and the next subscriber starts it with an immediate fetch —
// exactly as before. The fetchers time out (lib/world-crisis.ts), so one hung
// request cannot stall the poll.
import type { WorldCrisisProjection } from "../../../shared/world-crisis";
import type { WorldCrisis80Projection } from "../../../shared/world-crisis-80";
import { visiblePoll } from "./poll";
import { fetchWorldCrisis } from "./world-crisis";
import { fetchWorldCrisis80 } from "./world-crisis-80";

export const LIVE_CRISIS_POLL_MS = 15_000;
export const LIVE_CRISIS_STOP_GRACE_MS = 2_000;
// With neither crisis active the herald announces nothing urgent, so read about
// once a minute: three 15s ticks (at most 49.5s with jitter) skip, the 4th reads.
export const LIVE_CRISIS_IDLE_MS = 50_000;

export type LiveCrisisFrame = {
    crisis: WorldCrisisProjection | null;
    reckoning: WorldCrisis80Projection | null;
};
type Listener = (frame: LiveCrisisFrame) => void;

export type LiveCrisisFeedDeps = {
    fetchCrisis: () => Promise<WorldCrisisProjection | null>;
    fetchReckoning: () => Promise<WorldCrisis80Projection | null>;
    /** Start the repeating poll (its first run is immediate); returns a stop function. */
    startPoll: (refresh: () => Promise<void>) => () => void;
    setTimer: (fn: () => void, ms: number) => unknown;
    clearTimer: (handle: unknown) => void;
};

export function createLiveCrisisFeed(deps: LiveCrisisFeedDeps) {
    const listeners = new Set<Listener>();
    let latest: LiveCrisisFrame = { crisis: null, reckoning: null };
    let stopPoll: (() => void) | null = null;
    let stopTimer: unknown = null;
    let lastReadAt = 0;

    const refresh = async () => {
        const { crisis: a, reckoning: b } = latest;
        // An unread side (null) is not known to be idle, so it keeps the 15s rhythm.
        if (a && b && a.status !== "active" && b.status !== "active" && Date.now() - lastReadAt < LIVE_CRISIS_IDLE_MS) return;
        lastReadAt = Date.now();
        const [crisis, reckoning] = await Promise.all([deps.fetchCrisis(), deps.fetchReckoning()]);
        // A failed read keeps the last good frame, as the herald always did.
        latest = { crisis: crisis ?? latest.crisis, reckoning: reckoning ?? latest.reckoning };
        if (!crisis || !reckoning) lastReadAt = 0;
        for (const listener of listeners) listener(latest);
    };

    return function subscribe(listener: Listener): () => void {
        listeners.add(listener);
        if (stopTimer !== null) {
            deps.clearTimer(stopTimer);
            stopTimer = null;
        }
        if (stopPoll) listener(latest);
        else stopPoll = deps.startPoll(refresh);
        return () => {
            listeners.delete(listener);
            if (listeners.size || stopTimer !== null) return;
            stopTimer = deps.setTimer(() => {
                stopTimer = null;
                if (listeners.size || !stopPoll) return;
                stopPoll();
                stopPoll = null;
                // A restart must not replay a frame that may be long over (an
                // ended crisis) if its first read fails.
                latest = { crisis: null, reckoning: null };
                lastReadAt = 0;
            }, LIVE_CRISIS_STOP_GRACE_MS);
        };
    };
}

export const subscribeLiveCrisisFeed = createLiveCrisisFeed({
    fetchCrisis: fetchWorldCrisis,
    fetchReckoning: fetchWorldCrisis80,
    startPoll: (refresh) => visiblePoll(refresh, LIVE_CRISIS_POLL_MS, 0.1, { immediate: true }),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
});
