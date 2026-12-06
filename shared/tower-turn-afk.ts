/*
 * How long a live player has before their tower turn auto-passes, read by the
 * server's AFK pass (api/towers/_tower-mp.ts) and the fight screen's countdown.
 *
 * Owner ruling D6 (docs/clan-objectives-plan.md): the shared turn timer is
 * dropped, and party finales get a shorter AFK pass instead, 60 s
 * (2026-12-04). The Catacombs fights are in PARTY_FINALE_TOWER_IDS too: its
 * bosses and its mobs share one tower id (CATACOMBS_TOWER_ID in
 * api/catacombs/_bosses.ts), so a solo mob fight gets the same 60 s.
 */

export const TOWER_TURN_AFK_MS = 75_000;
export const PARTY_FINALE_TURN_AFK_MS = 60_000;

/** Tower ids whose fights are party finales. */
export const PARTY_FINALE_TOWER_IDS: ReadonlySet<string> = new Set(['clan-objective', 'catacombs']);

export function towerTurnAfkMs(towerId: string | null | undefined): number {
    return towerId && PARTY_FINALE_TOWER_IDS.has(towerId) ? PARTY_FINALE_TURN_AFK_MS : TOWER_TURN_AFK_MS;
}
