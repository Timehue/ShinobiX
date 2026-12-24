import { takeUnseenNotices, withholdNoticeAck } from './notice-ack';
import { parseOfflineNotices } from './offline-notices';
import { serverNow } from './server-clock';
import { currentVillageCampaign, type CampaignBattle } from './village-war-campaign';

export type StrongholdDefense = { owner: string; warId: string; run: CampaignBattle };
export type StrongholdDispatch = {
    name: string;
    village: string;
    canOpen: () => boolean;
    open: (defense: StrongholdDefense) => void;
    read?: typeof currentVillageCampaign;
};

// A pet fight is settled on admission. On a later login leave the result in the
// digest so an old replay doesn't interrupt the player. Active cards need a turn.
const FRESH_REPLAY_MS = 120_000;

/** A notice is only a wakeup. The player's own campaign view decides the seat,
 * battle type and run. Unrelated reports still go to the regular inbox. */
export async function dispatchStrongholdDefense(list: unknown[], target: StrongholdDispatch, isCurrent: () => boolean, visible: () => boolean) {
    const untouched = { remaining: list, opened: 0 };
    const candidates = parseOfflineNotices(list).filter(n => n.campaignRunId && (n.kind === 'village-war-card-defense'
        || (n.kind === 'village-war-pet-defense' && Math.abs(serverNow() - n.at) <= FRESH_REPLAY_MS)));
    if (!candidates.length) return untouched;
    const retry = () => {
        withholdNoticeAck(candidates);
        const held = new Set<unknown>(candidates);
        return { remaining: list.filter(n => !held.has(n)), opened: 0 };
    };
    const available = () => isCurrent() && visible() && target.canOpen();
    if (!available()) return retry();
    let current;
    try { current = await (target.read ?? currentVillageCampaign)(target.name, target.village); }
    catch { return retry(); }
    if (!available()) return retry();
    const run = current?.response.run;
    if (!current || !run?.defending || run.npc) return untouched;
    const match = candidates.find(n => n.campaignRunId === run.runId && (
        (n.kind === 'village-war-card-defense' && run.mode === 'card' && run.status === 'active')
        || (n.kind === 'village-war-pet-defense' && run.mode === 'pet' && run.status === 'done')
    ));
    if (!match) return untouched;
    const opened = takeUnseenNotices([match]).length;
    if (opened) target.open({ owner: target.name, warId: current.warId, run });
    return { remaining: list.filter(n => n !== match), opened };
}
