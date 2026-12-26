import type { MerchantRunView } from '../../../shared/merchant-run';
import { createModeStore, shaped } from './world-mode-store';

export { paidText as merchantPaidText } from './world-mode-store';

/*
 * The merchant run as this player sees it (api/world/merchant-run.ts). It is
 * read faster while he is on the road.
 */

/** The next calendar run: how long until he sets out, and which village guards and which raids. */
export type MerchantNext = { inMs: number; guardVillage: string; raidVillage: string };
/** Who the server picked to answer an attack on the cart. */
export type MerchantMatch = { kind: 'rider'; slug: string; name: string; village: string } | { kind: 'guard'; sourceId: string; name: string };

const ROAD_MS = 10_000;

/** Read again just after the cart is due to leave: a rider rides on with it at once, nobody watches it stand at the edge, and it is seen rolling into the next sector. */
function roadWait(run: MerchantRunView, readAt: number): number {
    const leavesIn = run.hopInMs - (Date.now() - readAt);
    return leavesIn > 0 && leavesIn < ROAD_MS ? leavesIn + 750 : ROAD_MS;
}

/**
 * Where the cart carries this player: the sector it has just moved to, when
 * they are aboard and still standing in the sector it left. Null otherwise, so
 * a rider who walked off somewhere else is not dragged back. The last step, in
 * at the gate, is offered for a minute: later, a rider passing that sector again
 * is left alone.
 */
export function merchantCartRide(run: MerchantRunView | null, sector: number | null): number | null {
    if (!run || !run.me.aboard || run.me.out || sector === null) return null;
    if (run.status !== 'travelling' && !run.me.landing) return null;
    return run.previous === sector && run.sector !== sector ? run.sector : null;
}

const { useMode, act } = createModeStore({
    path: 'merchant-run',
    empty: { run: null as MerchantRunView | null, next: null as MerchantNext | null },
    read: (data) => {
        const next = shaped<MerchantNext>(data.next, (n) => typeof n.inMs === 'number');
        return {
            run: shaped<MerchantRunView>(data.run, (r) => typeof r.sector === 'number' && typeof r.status === 'string' && !!r.stop && !!r.me && Array.isArray(r.roads)),
            ...(next ? { next } : {}),
        };
    },
    extra: (data) => ({ match: data.match as MerchantMatch | undefined }),
    silent: 'The merchant did not answer. Try again.',
    wait: ({ run, at }) => run?.status === 'travelling' ? roadWait(run, at) : 30_000,
});
const move = (action: string, sector?: number) => act(action, { sector });
export const useMerchantRun = (playerName: string) => ({ ...useMode(playerName), act: move });

/** "1 day 3 hours", "3 hours 20 minutes" or "12 minutes" for a long wait. */
export function merchantWait(ms: number): string {
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
    const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60;
    if (days) return hours ? `${unit(days, 'day')} ${unit(hours, 'hour')}` : unit(days, 'day');
    if (hours) return rest ? `${unit(hours, 'hour')} ${unit(rest, 'minute')}` : unit(hours, 'hour');
    return unit(rest, 'minute');
}

/** "3:05" for a countdown, never below zero. */
export function merchantClock(ms: number): string {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
