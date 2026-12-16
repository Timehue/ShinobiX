import type { CompactRun } from './compact-case.js';
import { compactHideoutFloor } from './compact-hideouts.js';

/** This changes behavior, not geometry. An in-flight run with no revision
 * keeps its original gate, patrol and alarm rules. */
export const COMPACT_SITE_RULES = 2;
export type CompactFreight = { departure?: number; crossed?: true };

export function compactUsesSiteRules(run: CompactRun) {
    return run.siteRules === COMPACT_SITE_RULES && !!run.guarded;
}

export function compactUsesFreight(run: CompactRun) {
    return compactUsesSiteRules(run) && run.clan === 'iron' && run.route === 'front';
}

// The existing west inspection lane is straight from the card room to
// the west sanctum door. The cart waits in the bay one tile off that lane.
const iron = compactHideoutFloor('iron');
const join = iron.rooms.card.anchor - iron.width;
const door = join - 4 * iron.width;
const cartBay = join + 1;
const beam = door + iron.width;
const escortMoves = (join - door) / iron.width;

export function compactFreightBeamOpen(run: CompactRun) {
    const departure = run.freight?.departure;
    return compactUsesFreight(run) && !run.signalled && departure !== undefined
        && run.pos === beam && run.patrolStep - departure === escortMoves - 1;
}

export function compactFreightDoor(cell: number) {
    return cell === door;
}

export function compactFreightCart(run: CompactRun): { cell: number; ready: boolean; moving: boolean } | undefined {
    if (!compactUsesFreight(run) || run.defeated || run.chainPulledAt !== undefined ||
        run.signalled && !run.freight?.crossed) return undefined;
    const departure = run.freight?.departure;
    if (departure === undefined) return { cell: cartBay, ready: !!run.freight, moving: false };
    const steps = run.patrolStep - departure;
    if (steps > escortMoves) return run.freight?.crossed
        ? { cell: door - iron.width - 1, ready: true, moving: false } : undefined;
    return { cell: join - (steps + 1) * iron.width, ready: true, moving: true };
}

export function compactFreightBayOccupied(run: CompactRun, cell: number) {
    const cart = compactFreightCart(run);
    return cart?.cell === cell && !cart.moving;
}

export function compactReadFreight(run: CompactRun): CompactFreight {
    // The manifest can be read from the lane. There is no requirement to
    // backtrack if the player already chose the right place to stand.
    return run.pos === join ? { departure: run.patrolStep } : {};
}

export function compactAdvanceFreight(run: CompactRun, next: CompactRun): { operation: CompactRun; message?: string } {
    if (!compactUsesFreight(run) || run.signalled || !run.freight || run.defeated) return { operation: next };
    const departure = run.freight.departure;
    if (departure !== undefined) {
        const steps = next.patrolStep - departure;
        if (steps > 0 && steps <= escortMoves && next.pos === join - steps * iron.width) {
            if (steps === escortMoves) return {
                operation: { ...next, signalled: true, freight: { departure, crossed: true } },
                message: 'The inspector stamps the cart without looking up. You’re through.',
            };
            return { operation: next };
        }
    }
    // Do not burn a favor or wait for a timer. If the player leaves the
    // cart's wake, the next load is ready at the ordinary approach.
    return { operation: { ...next, freight: next.pos === join ? { departure: next.patrolStep } : {} },
        ...(departure !== undefined && next.pos !== join ? { message: 'The cart goes on without you.' } : {}) };
}

export function compactChainPatrolCell(run: CompactRun): number | undefined {
    if (!compactUsesFreight(run) || run.chainPulledAt === undefined) return undefined;
    const lane = [2, 1, 0, -1, -2, -1];
    return iron.rooms.beast.anchor + lane[(run.patrolStep - run.chainPulledAt) % lane.length]!;
}
