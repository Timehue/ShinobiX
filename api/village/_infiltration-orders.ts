import { randomUUID } from 'node:crypto';
import { creditOrder, infiltrationAt, orderObjective, orderOffers, type SiegeView } from '../../shared/stronghold-siege.js';
import { silentEntryWindow, STRONGHOLD_DIMS, STRONGHOLD_ROOMS, type StrongholdVisit } from '../../shared/sector-stronghold.js';
import { isSectorWarActive, sectorWarInstanceTag, sectorWarKey, type SectorWarSession } from '../_sector-war.js';
import { loadSectorWar, saveSectorWar } from '../_sector-war-store.js';
import { withKvLock } from '../_lock.js';

export function siegeView(war: SectorWarSession | null, now: number): SiegeView | undefined {
    if (!war?.infiltration || !isSectorWarActive(war, now)) return undefined;
    const { target, cycle, until, completed } = infiltrationAt(war.infiltration, now);
    return { instance: war.id + '/' + sectorWarInstanceTag(war), attacker: war.attackerVillage,
        target, cycle, count: completed.length, until, endsAt: war.endsAt };
}

export function advanceOrder(visit: StrongholdVisit, input: Record<string, unknown>): StrongholdVisit | string {
    const { siege, order, orderSerial = 0 } = visit;
    if (!siege || siege.until || visit.version !== input.version || visit.threat >= 100 || visit.patrolId) return 'Refresh your orders or finish the patrol first.';
    const next = { ...visit, version: visit.version + 1 };
    if (!order) {
        const { kind, route } = input;
        if (typeof kind !== 'number' || !orderOffers(siege.instance, siege.cycle, orderSerial).includes(kind)
            || (route !== 0 && route !== 1)) return 'Select an available assignment and approach.';
        return { ...next, order: { id: randomUUID(), kind, cycle: siege.cycle, stage: 0, route, steps: visit.steps } };
    }
    if (order.id !== input.id || order.cycle !== siege.cycle) return 'This assignment has expired.';
    if (input.abandon === true) return { ...next, order: undefined, orderSerial: orderSerial + 1 };
    const { room, original } = orderObjective(order, siege.instance);
    const target = STRONGHOLD_ROOMS[room]!;
    const x = visit.tile % STRONGHOLD_DIMS.width, y = Math.floor(visit.tile / STRONGHOLD_DIMS.width);
    if (x < target.x || x >= target.x + target.width || y < target.y || y >= target.y + target.height)
        return 'Reach the marked chamber first.';
    if (order.stage === 1 && order.kind === 5 && !silentEntryWindow(visit).safe)
        return 'The patrol will reach you first. Defeat it before silencing the bell.';
    if (order.stage === 1 && input.mark !== original) {
        return { ...next, order: { ...order, stage: 0, alarm: true } };
    }
    if (order.stage < 2) return { ...next, order: { ...order, stage: order.stage + 1, alarm: false, steps: visit.steps } };
    if (order.alarm) return 'The watch was alerted. Abandon the order to regroup.';
    if (order.kind === 3 && !order.patrolWon) return 'Defeat a patrol after identifying the captain’s watch.';
    return { ...next, order: undefined, orderSerial: orderSerial + 1 };
}

// Called under the player's visit lock. The war ledger itself deduplicates
// a retry if a process stopped between writing the war and writing the visit.
export async function finishOrder(war: SectorWarSession, visit: StrongholdVisit) {
    return withKvLock(sectorWarKey(war.id), async () => {
        const fresh = await loadSectorWar(war.id);
        const now = Date.now();
        const view = siegeView(fresh, now);
        if (!fresh?.infiltration || !view || view.instance !== visit.siege?.instance || !visit.order
            || view.cycle !== visit.order.cycle || fresh.sector !== visit.sector) return;
        const updated = creditOrder(fresh.infiltration, visit.order, now, fresh.endsAt);
        if (updated !== fresh.infiltration) await saveSectorWar({ ...fresh, infiltration: updated });
        return siegeView({ ...fresh, infiltration: updated }, now);
    }, { failClosed: true });
}
