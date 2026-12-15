import { canStepStronghold, orderTrail, silentEntryWindow, STRONGHOLD_DIMS, STRONGHOLD_ROOMS, strongholdIndex,
    type StrongholdVisit } from '../../../../shared/sector-stronghold';
import { orderObjective, type FieldOrder } from '../../../../shared/stronghold-siege';

const titles = {
    dispatch: 'Dispatch', binding: 'Binding', wagon: 'Shipment', helm: 'Captain’s helm',
    cell: 'Courier’s cell', bell: 'Alarm bell', masks: 'Watch masks', falcon: 'Messenger', sluice: 'Sluice',
};

export type OrderProp = keyof typeof titles;
export function orderProp(order: FieldOrder): OrderProp {
    if (!order.stage) return 'dispatch';
    if (order.stage === 1) return (['dispatch', 'binding', 'wagon', 'helm', 'cell', 'bell', 'masks'] as const)[order.kind]!;
    return (['falcon', 'binding', 'sluice', 'falcon', 'falcon', 'dispatch', 'binding'] as const)[order.kind]!;
}
export const propLabel = (prop: OrderProp) => titles[prop];

const width = STRONGHOLD_DIMS.width;
export function orderGuide(visit: StrongholdVisit) {
    const { order, siege, tile } = visit;
    if (!order || !siege || siege.until || order.cycle !== siege.cycle) return;
    if (order.stage === 2 && (order.alarm || (order.kind === 3 && !order.patrolWon))) return;
    const goal = orderObjective(order, siege.instance).room;
    const room = STRONGHOLD_ROOMS[goal]!;
    const path = orderTrail(visit, goal);
    // The compass gives only the next straight leg. Fog, the explored map
    // and the set of tiles available to tap-to-walk are unchanged.
    const delta = (path?.[0] ?? tile) - tile;
    let count = 0;
    while (path && path[count] === tile + delta * (count + 1)) count++;
    const direction = delta === -width ? '↗ up' : delta === width ? '↙ down' : delta === 1 ? '↘ right' : '↖ left';
    const prop = orderProp(order);
    const alarm = order.kind === 5 && order.stage === 2 ? silentEntryWindow(visit) : undefined;
    const hint = !path ? 'Check Orders' : count ? direction + ' × ' + count : 'Inspect ' + titles[prop];
    return {
        name: room.name, hint, prop, alarm,
        // An occupied square still has a walkable lane underneath it. Never
        // overlap the spawn, the ledger or a doorway.
        site: path?.length === 0 ? strongholdIndex(room.x + 5, room.y + 1) : undefined,
    };
}

/** Keep the last accepted footstep through presence polls. A refusal never
 * sends the courier into the predicted square. Rejoin on clear ground when
 * resuming after a patrol or returning to a visit on another device. */
export function courierPosition(visit: StrongholdVisit, prior?: StrongholdVisit, last?: number) {
    const { order, siege, tile, sector } = visit;
    if (!siege || siege.until || order?.kind !== 4 || order.stage !== 2 || order.alarm || order.cycle !== siege.cycle) return;
    if (prior?.order?.id === order.id && prior.id === visit.id && prior.siege?.instance === siege.instance) {
        if (prior.tile === tile && last != null) return last;
        if (canStepStronghold(tile, prior.tile, sector, siege.instance)) return prior.tile;
    }
    const armory = STRONGHOLD_ROOMS[2]!;
    return [tile - 1, tile - width, tile + 1, tile + width].find(candidate => {
        const x = candidate % width, y = Math.floor(candidate / width);
        return (x < armory.x || x >= armory.x + armory.width || y < armory.y || y >= armory.y + armory.height)
            && canStepStronghold(tile, candidate, sector, siege.instance);
    });
}
