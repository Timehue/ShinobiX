import type { InfilRating, InfiltrationView } from '../../../shared/infiltration';
import { createModeStore, paidText, shaped } from './world-mode-store';

/*
 * This player's infiltration (api/world/infiltration.ts). Nothing moves in the
 * cellars but on the player's own step, so it is never read on a timer.
 */

export type InfilOffer = { jobsLeft: number; pay: Record<InfilRating, number>; box: number };

export const { useMode: useInfiltration } = createModeStore({
    path: 'infiltration',
    empty: { run: null as InfiltrationView | null, offer: null as InfilOffer | null },
    read: (data) => ({ run: shaped<InfiltrationView>(data.run, (r) => typeof r.status === 'string'), offer: shaped<InfilOffer>(data.offer, (o) => typeof o.jobsLeft === 'number') }),
});

/** Where the job stands, in one sentence. */
export function infilNextStep(run: InfiltrationView): string {
    if (run.status === 'done') return run.paid ? `You got out with the ledger. You were paid ${paidText(run.paid)}.` : 'You got out with the ledger.';
    if (run.status === 'failed') return 'The job failed. Nothing was paid.';
    if (run.status === 'abandoned') return 'You walked away from the job. Nothing was paid.';
    if (run.status === 'briefed') return `Go to the storehouse in sector ${run.sector} and slip inside.`;
    if (run.status === 'fight') return `A sentry has you in the cellars under sector ${run.sector}. Fight your way clear.`;
    if (run.hasLedger) return 'You have the ledger. Get back to the way out.';
    return run.hasKey ? 'You have the key. The ledger is in the strongroom.' : 'Find the key. The strongroom is locked without it.';
}
