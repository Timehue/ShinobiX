/**
 * What a Catacombs fight owes once it is over, apart from the run's own count.
 *
 * A boss fight or a combat mob fight is a Tower-engine session. The run reads
 * its result, but three things belong to the session itself:
 *
 *   the items its fighters spent come off their saves, exactly once;
 *   the session is marked closed, so a late poll of the Tower's own endpoints
 *   frees the fighters' battle leases rather than claiming them again;
 *   the leases are freed.
 *
 * A fight the run closes while it is still being played (the run's time ran
 * out, or its last fighter left the run) is ended as a loss first.
 */
import { releaseTowerBattleLeases } from '../towers/_battle-lease.js';
import { endCatacombsFight } from '../towers/_lapse.js';
import { projectTowerSettlementState } from '../towers/_settlement-projection.js';
import { readSession, settleConsumedItemsForMember } from '../towers/_tower-store.js';
import type { TowerSession } from '../towers/_tower-session.js';

/**
 * Close a finished fight's session. False means a fighter's save was busy and
 * nothing was freed: the caller reports the fight as still pending and the next
 * poll tries again. Safe to repeat.
 */
export async function closeCatacombsFightSession(session: TowerSession | null, fightId: string, fighters: readonly string[]): Promise<boolean> {
    if (session?.status === 'done') {
        for (const name of fighters) {
            const spent = await settleConsumedItemsForMember({ session, slug: name });
            if (spent.reason === 'contended') return false;
        }
        if (session.rewardSettlementState !== 'settled') await projectTowerSettlementState(fightId, true);
    }
    await releaseTowerBattleLeases(fightId, fighters).catch(() => undefined);
    return true;
}

/** End a fight that is still being played, as a loss, and close its session. Safe to repeat. */
export async function abandonCatacombsFight(fightId: string, fighters: readonly string[]): Promise<void> {
    const ended = await endCatacombsFight(fightId).catch(() => null);
    const session = ended?.ok ? ended.session : await readSession(fightId).catch(() => null);
    await closeCatacombsFightSession(session, fightId, fighters).catch(() => false);
}
