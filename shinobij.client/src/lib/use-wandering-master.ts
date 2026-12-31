import type { MasterView } from '../../../shared/wandering-master';
import { createModeStore, paidText, shaped } from './world-mode-store';

/*
 * The Wandering Master as this player sees him (api/world/wandering-master.ts).
 * He moves on by himself, so he is read again every half minute.
 */

export const { useMode: useWanderingMaster } = createModeStore({
    path: 'wandering-master',
    empty: {
        master: null as MasterView | null,
        /** Whether four companions are free to sit down with him. Only said while he sits. */
        petsReady: false,
    },
    read: (data) => ({
        master: shaped<MasterView>(data.master, (m) => typeof m.status === 'string' && typeof m.sector === 'number' && typeof m.name === 'string' && !!m.me && Array.isArray(m.me.log)),
        petsReady: data.petsReady === true,
    }),
    extra: (_data, view) => ({ master: view.master ?? null }),
    wait: () => 30_000,
});

/** Whether this player has begun a bout with him. */
export const masterBegun = (me: MasterView['me']): boolean => me.stage !== 'road' || me.healthPct < 100 || me.fightsLost > 0 || !!me.fight?.underWay;

/** Where this player's bout stands, in a sentence or two. */
export function masterBoutText(master: MasterView): string {
    const { me, short } = master;
    if (me.stage === 'beaten') {
        const paid = me.paid ? paidText(me.paid) : '';
        return `You have beaten ${short}.${paid ? ` He gave you ${paid}.` : ''}`;
    }
    if (me.stage === 'halt') return me.match ? `${short} is waiting for you to finish your match.` : `${short} has sat down and will not fight on until you beat him at cards or with companions. He has ${me.healthPct}% of his health.`;
    if (me.stage === 'last') return `${short} is on his feet again for the last fight, with ${me.healthPct}% of his health.`;
    return masterBegun(me) ? `You have ${short} down to ${me.healthPct}% of his health. He calls a halt at ${master.haltPct}%.` : `You have not fought ${short} yet.`;
}
