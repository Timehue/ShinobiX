import type { HollowGateCombatRef, HollowGateCombatSettleResult } from './hollow-gate-combat-api';
import type { HollowGateShrineRun } from '../types/character';

/** Delayed work may only affect the run and floor that requested it. */
export const hollowGateRunScopeMatches = (live: HollowGateShrineRun | null, expected: HollowGateShrineRun | null) =>
    !!live && !!expected && live.runToken === expected.runToken && live.floor === expected.floor;

/** A resumed encounter can replace a pet duel on the same tile. Only the
 * server's current fight may own the controls or resolve its tile. */
export function matchesHollowGateFight(
    run: HollowGateShrineRun | null, fight: (HollowGateCombatRef & { token?: string }) | null, mode: "pet" | "pve",
): boolean {
    const active = run?.activeCombat;
    return !!run?.runToken && !!active && !!fight && active.runId === fight.runId
        && active.nodeId === fight.nodeId && active.kind === fight.kind
        && active.floor === run.floor && fight.floor === run.floor && (active.mode ?? "pve") === mode
        && (mode !== "pet" || fight.token === run.runToken);
}

/** Older saves may retain only the start marker for a living dive. */
export function hollowGateDiveEnded(result: HollowGateCombatSettleResult): boolean {
    const player = result.character;
    return result.ended === true || !!player && (player.hp <= 0
        || (player.hollowGateRun === null && !player.lastHollowGateStart?.token));
}
