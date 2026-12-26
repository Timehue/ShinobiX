import { useEffect, useRef } from 'react';
import { messengerEscortRide, type MessengerView } from '../../../shared/sealed-messenger';
import { createModeStore, shaped } from './world-mode-store';

/*
 * The sealed messenger as this player sees it (api/world/sealed-messenger.ts).
 * It is read faster while the event is on.
 */

/** Who the server picked to answer a waylay. */
export type MessengerMatch = { kind: 'escort'; slug: string; name: string; village: string } | { kind: 'guard'; sourceId: string; name: string };

const LIVE_MS = 10_000;

const live = (run: MessengerView | null) => run?.status === 'muster' || run?.status === 'running';

/** Read again just after the next courier is due to leave: its escort walks on with it at once, and it is seen leaving one sector and walking into the next. */
function liveWait(run: MessengerView, readAt: number): number {
    const passed = Date.now() - readAt, due = run.status === 'muster' ? [run.musterInMs] : run.couriers.filter((courier) => courier.status === 'walking').map((courier) => courier.hopInMs);
    const dueIn = Math.min(...due.map((ms) => ms - passed).filter((ms) => ms > 0), LIVE_MS);
    return dueIn < LIVE_MS ? dueIn + 750 : LIVE_MS;
}

const { useMode, act } = createModeStore({
    path: 'sealed-messenger',
    empty: { run: null as MessengerView | null },
    read: (data) => ({ run: shaped<MessengerView>(data.run, (r) => typeof r.status === 'string' && Array.isArray(r.couriers) && r.couriers.length === 3 && !!r.me) }),
    extra: (data) => ({ match: data.match as MessengerMatch | undefined }),
    silent: 'The event did not answer. Try again.',
    wait: ({ run, at }) => run && live(run) ? liveWait(run, at) : 30_000,
});
/** `courier` is the courier's number, 0 to 2, for vote, escort and waylay. */
const move = (action: string, courier?: number) => act(action, { courier });
export const useSealedMessenger = (playerName: string) => ({ ...useMode(playerName), act: move });

/** An escort walks on with their courier: when it moves, an escort still where it left goes with it. */
export function useMessengerEscortRide(playerName: string, sector: number, held: boolean, fighting: () => boolean, travel: (sector: number) => void) {
    const { run } = useSealedMessenger(playerName);
    const tried = useRef({ key: '', tries: 0 });
    const go = useRef({ fighting, travel });
    useEffect(() => { go.current = { fighting, travel }; });
    useEffect(() => {
        const ride = messengerEscortRide(run, sector);
        if (ride === null || held || go.current.fighting()) return;
        const key = `${run?.id}:${ride}`;
        if (tried.current.key !== key) tried.current = { key, tries: 0 };
        if (tried.current.tries >= 4) return;
        tried.current.tries += 1;
        go.current.travel(ride);
    }, [run, sector, held]);
}

/** How a finished event reads to this player. */
export function messengerEnding(run: MessengerView, paid: string): string {
    const pay = paid ? ` You were paid ${paid}.` : '';
    if (run.status === 'delivered') return `The real message of ${run.defendVillage} reached the relay post.${pay}`;
    if (run.status === 'intercepted') return `The real message of ${run.defendVillage} was caught on the road.${pay}`;
    if (run.status === 'expired') return `The relay post closed before the message of ${run.defendVillage} arrived.${pay}`;
    return 'The event was called off.';
}
