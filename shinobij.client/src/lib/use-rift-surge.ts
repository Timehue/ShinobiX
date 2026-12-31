import type { RiftSurgeView } from '../../../shared/rift-surge';
import { createModeStore, paidText, shaped } from './world-mode-store';

/*
 * The rift surge as this player sees it (api/world/rift-surge.ts). Other
 * players close it too, so it is read again every half minute.
 */

export type SurgeRiftOffer = { id: string; levelReq: number; floors: number; bossName: string; points: number; conditionPoints: number; condition: { name: string; rule: string } };
export type SurgeSeen = RiftSurgeView & { rifts: SurgeRiftOffer[]; carrying: string | null };

export const { useMode: useRiftSurge } = createModeStore({
    path: 'rift-surge',
    empty: { surge: null as SurgeSeen | null },
    read: (data) => ({ surge: shaped<SurgeSeen>(data.surge, (s) => typeof s.status === 'string' && typeof s.sector === 'number' && Array.isArray(s.rifts) && !!s.me) }),
    wait: () => 30_000,
});

/** This player's part in one sentence, with what it pays. */
export function surgeMyPart(surge: SurgeSeen): string {
    const { me } = surge;
    if (!me.rifts) return 'You have closed no rift here yet.';
    const part = `You have closed ${me.rifts} ${me.rifts === 1 ? 'rift' : 'rifts'} here, worth ${me.points}.`;
    return surge.status === 'open' ? `${part} That pays ${me.ryoIfShut.toLocaleString()} Ryō, resources and a chance of a weapon medallion if the mouth is shut in time, or ${me.ryoIfExpired.toLocaleString()} Ryō if it is not.` : part;
}

/** How the surge ended and what it paid this player. Empty while it is open. */
export function surgeEndText(surge: SurgeSeen): string {
    if (surge.status === 'open') return '';
    const paid = surge.paid ? paidText(surge.paid) : '';
    const pay = paid ? ` You were paid ${paid}.` : '';
    if (surge.status === 'shut') return `The rift surge in sector ${surge.sector} has been shut.${pay}`;
    if (surge.status === 'expired') return `The rift surge in sector ${surge.sector} spent itself before the mouth was shut.${pay}`;
    return `The rift surge in sector ${surge.sector} was called off.`;
}
