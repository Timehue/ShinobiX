import type { ManhuntOpening, ManhuntView } from '../../../shared/manhunt';
import { createModeStore, paidText, shaped } from './world-mode-store';

/*
 * This player's manhunt (api/world/manhunt.ts). A read is also the hunter's
 * look around the sector they stand in, so the board reads again each time
 * they walk into one.
 */

export type ManhuntOffer = { huntsLeft: number; pay: Record<ManhuntOpening, number> };

export const { useMode: useManhunt } = createModeStore({
    path: 'manhunt',
    empty: { hunt: null as ManhuntView | null, offer: null as ManhuntOffer | null },
    read: (data) => ({ hunt: shaped<ManhuntView>(data.hunt, (h) => typeof h.status === 'string'), offer: shaped<ManhuntOffer>(data.offer, (o) => typeof o.huntsLeft === 'number') }),
    silent: 'The notice board did not answer. Try again.',
});

/** Where the hunt stands, in one sentence. */
export function manhuntNextStep(hunt: ManhuntView): string {
    if (hunt.status === 'caught') return hunt.paid ? `You caught ${hunt.name}. You were paid ${paidText(hunt.paid)}.` : `You caught ${hunt.name}.`;
    if (hunt.status === 'escaped') return `${hunt.name} crossed the border. Nothing was paid.`;
    if (hunt.status === 'abandoned') return 'You gave up the hunt. Nothing was paid.';
    if (hunt.shadow) return `He is setting out for sector ${hunt.shadow.sector}. Be waiting there when he walks in.`;
    if (hunt.here?.kind === 'target') return `${hunt.name} is in sector ${hunt.here.sector} with you.`;
    return `He was last seen in sector ${hunt.lastSeen}. Read the waymarker in each sector to follow his trail.`;
}
