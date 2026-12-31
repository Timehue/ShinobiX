import type { GameArtIconKind } from '../components/GameArtIcon';
import { useBanditHoldout } from './use-bandit-holdout';
import { useBeastMigration } from './use-beast-migration';
import { useInfiltration } from './use-infiltration';
import { useManhunt } from './use-manhunt';
import { useMerchantRun } from './use-merchant-run';
import { useRiftSurge } from './use-rift-surge';
import { useSealedMessenger } from './use-sealed-messenger';
import { useSmugglerRun } from './use-smuggler-run';
import { useWanderingMaster } from './use-wandering-master';
import { useWeeklyOperation } from './use-weekly-operation';

export type WorldEventMark = { icon: GameArtIconKind; text: string };

/**
 * What the atlas pins on a sector: the world events that are on, and where the
 * player's own assignments send them. Only what the server has already told
 * this player is used, so a hunted man shows where he was last seen and no more.
 */
export function useWorldEventMarks(playerName: string) {
    const merchantRun = useMerchantRun(playerName).run;
    const { run: message } = useSealedMessenger(playerName);
    const { holdout } = useBanditHoldout(playerName);
    const { surge } = useRiftSurge(playerName);
    const { migration } = useBeastMigration(playerName);
    const { master } = useWanderingMaster(playerName);
    const { run: smuggler } = useSmugglerRun(playerName);
    const { hunt } = useManhunt(playerName);
    const { run: job } = useInfiltration(playerName);
    const { op } = useWeeklyOperation(playerName);

    const eventMarks = new Map<number, WorldEventMark>();
    const pin = (sector: number | null | undefined, icon: GameArtIconKind, text: string) => {
        if (!sector) return;
        const other = eventMarks.get(sector);
        eventMarks.set(sector, other ? { icon: other.icon, text: `${other.text} ${text}` } : { icon, text });
    };
    // The player's own work first: where two things share a sector, its icon is the one drawn.
    if (smuggler?.status === 'moving') pin(smuggler.next, 'supply', 'Carry your load here.');
    if (smuggler?.status === 'choosing' || smuggler?.status === 'crossing') pin(smuggler.sector, 'supply', 'Your load is waiting here.');
    if (hunt?.status === 'hunting') pin(hunt.lastSeen, 'attack', `${hunt.name} was last seen here.`);
    if (job && (job.status === 'briefed' || job.status === 'inside' || job.status === 'fight')) pin(job.sector, 'key', "The crew's storehouse is here.");
    if (op?.camp) pin(op.camp.sector, 'event', `${op.captain}'s camp is here.`);
    if (merchantRun?.status === 'travelling') pin(merchantRun.sector, 'ryo', `A merchant is here. He leaves for sector ${merchantRun.next} next.`);
    if (message?.status === 'muster') pin(message.gate, 'scroll', 'Three couriers are mustering here.');
    if (message?.status === 'running') for (const courier of message.couriers) if (courier.status === 'walking') pin(courier.sector, 'scroll', `The ${courier.name.toLowerCase()} is here.`);
    if (holdout?.status === 'standing') pin(holdout.sector, 'warning', 'A bandit stockade stands here.');
    if (surge?.status === 'open') pin(surge.sector, 'gate', 'A rift mouth is open here.');
    if (migration?.status === 'walking') pin(migration.sector, 'map', 'A herd of wild beasts is here.');
    if (master?.status === 'walking') pin(master.sector, 'guard', `${master.name} is waiting here.`);
    return { merchantRun, eventMarks };
}
