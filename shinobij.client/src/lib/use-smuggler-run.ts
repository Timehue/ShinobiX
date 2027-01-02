import type { SmugglerOffer, SmugglerRunView } from '../../../shared/smuggler-run';
import { createModeStore, paidText, shaped } from './world-mode-store';

/*
 * This player's smuggler's run (api/world/smuggler-run.ts). Nothing moves the
 * run but the player's own steps, so it is never read on a timer.
 */

export const { useMode: useSmugglerRun } = createModeStore({
    path: 'smuggler-run',
    empty: { run: null as SmugglerRunView | null, offer: null as SmugglerOffer | null },
    read: (data) => ({ run: shaped<SmugglerRunView>(data.run, (r) => typeof r.status === 'string'), offer: shaped<SmugglerOffer>(data.offer, (o) => Array.isArray(o.loads)) }),
    silent: 'The buyer did not answer. Try again.',
});

/** What the run asks of the player next, in one sentence. */
export function smugglerNextStep(run: SmugglerRunView): string {
    if (run.status === 'moving') return run.next === run.origin ? `Go to your gate in sector ${run.next} to pick up the load.` : `Walk to sector ${run.next}.`;
    if (run.status === 'choosing') return `You are in sector ${run.sector}. Talk to the lookout there to choose your next road.`;
    if (run.status === 'crossing') return `${run.crossing?.name ?? 'Someone'} blocks the road in sector ${run.sector}. Deal with them there.`;
    if (run.status === 'delivered') return run.paid ? `Delivered ${run.cargo} cargo. You were paid ${paidText(run.paid)}.` : `Delivered ${run.cargo} cargo.`;
    if (run.status === 'lost') return 'The load was lost. Nothing was paid.';
    return 'You dropped the load. Nothing was paid.';
}
