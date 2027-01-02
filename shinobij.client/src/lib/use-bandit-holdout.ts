import type { HoldoutDefenceId, HoldoutView } from '../../../shared/bandit-holdout';
import { createModeStore, paidText, sentenceList, shaped } from './world-mode-store';

/*
 * The Bandit Holdout as this player sees it (api/world/bandit-holdout.ts). It
 * changes when other players act, so it is read again every half minute.
 */

export type HoldoutActInput = { defence?: HoldoutDefenceId; dx?: number; dy?: number };

export const { useMode: useBanditHoldout } = createModeStore({
    path: 'bandit-holdout',
    empty: { holdout: null as HoldoutView | null },
    read: (data) => ({ holdout: shaped<HoldoutView>(data.holdout, (h) => typeof h.status === 'string' && typeof h.sector === 'number' && Array.isArray(h.defences) && !!h.me && !!h.plan) }),
    wait: () => 30_000,
});

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What this player has done against the holdout, in one sentence. */
export function holdoutMyPart(me: HoldoutView['me']): string {
    const points = me.sabotage.tower + me.sabotage.powder + me.sabotage.supply;
    if (!points && !me.stages) return 'You have done nothing against this holdout yet.';
    const parts = [
        ...(points ? [`${count(points, 'point', 'points')} of sabotage from ${count(me.jobs, 'job', 'jobs')}`] : []),
        ...(me.stages ? [`${count(me.stages, 'fight', 'fights')} won at the gate`] : []),
        ...(me.bossWins ? ['the chief beaten'] : []),
    ];
    return `Your part so far: ${sentenceList(parts)}.`;
}

/** How the holdout ended, and what it paid this player. Empty while it stands. */
export function holdoutEndText(holdout: HoldoutView): string {
    if (holdout.status === 'standing') return '';
    const paid = holdout.paid ? paidText(holdout.paid) : '';
    const pay = paid ? ` You were paid ${paid}.` : '';
    if (holdout.status === 'fallen') return `The bandit holdout in sector ${holdout.sector} has fallen.${pay}`;
    if (holdout.status === 'expired') return `The bandits in sector ${holdout.sector} held their stockade until its time ran out.${pay}`;
    return `The bandit holdout in sector ${holdout.sector} was called off.`;
}
