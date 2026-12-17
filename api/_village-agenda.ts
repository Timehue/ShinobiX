/*
 * Server-side mirror of the daily village-agenda task seeding and completion
 * gate used by api/village/claim-daily-agenda.ts.
 *
 * The rewardable agenda pool is intentionally limited to server-verifiable work:
 * control (hold controlled sectors). Sector ownership lives in canonical
 * world:territory:* records written by server endpoints, so the count cannot be
 * faked by a crafted save. Keep this pool in sync with
 * shinobij.client/src/lib/village-state.ts.
 */

// VERBATIM mirror of villageAgendaTaskPool — same ORDER (the splice seeding
// depends on it). KEEP IN SYNC with shinobij.client/src/lib/village-state.ts.
export const VILLAGE_AGENDA_POOL: ReadonlyArray<{ kind: string; target: number }> = [
    { kind: 'control', target: 1 },
];

// Target sectors for the "control" task. Mirrors the pool entry above.
export const AGENDA_CONTROL_TARGET = 1;

// VERBATIM port of seededAgendaIndex (village-state.ts).
function seededAgendaIndex(seed: string, index: number, size: number): number {
    let hash = 0;
    for (const ch of `${seed}:${index}`) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return hash % size;
}

/**
 * Re-derive the seeded agenda tasks for `village` on `date` (UTC YYYY-MM-DD).
 * Mirrors makeVillageDailyAgenda: same seed (`${village}:${date}`) and same
 * splice-without-replacement selection.
 */
export function seededVillageAgenda(village: string, date: string): Array<{ kind: string; target: number }> {
    const pool = [...VILLAGE_AGENDA_POOL];
    const tasks: Array<{ kind: string; target: number }> = [];
    for (let i = 0; i < 3 && pool.length; i += 1) {
        const choice = pool.splice(seededAgendaIndex(`${village}:${date}`, i, pool.length), 1)[0]!;
        tasks.push({ kind: choice.kind, target: choice.target });
    }
    return tasks;
}

export type AgendaCompletionResult = { ok: true } | { ok: false; error: string };

/**
 * Verify today's server-authoritative agenda. Currently that's only "control":
 * if it is in today's set, the village must hold at least
 * AGENDA_CONTROL_TARGET sectors (authoritative count from world:territory:*).
 * Unknown legacy kinds do not count as proof and do not block here.
 *
 * A village holding no war sector rallies instead (agendaRallies): the
 * claimer must have helped the village today (rallyDoneToday), or the claim is
 * refused. A refusal returns ok:false BEFORE any once-per-day marker is placed,
 * so the player can re-claim once they meet it.
 */
export function verifyAgendaCompletion(
    seededKinds: string[],
    heldSectors: number,
    rallyDone = false,
): AgendaCompletionResult {
    // A village holding no war sector at all rallies instead (see
    // agendaRallies): its members can still earn the daily reward and the
    // treasury its seals, the income it needs to take ground back, but only by
    // doing something for the village that day. Holding ground still pays on
    // its own through per-sector income.
    // The rally replaces the control task only, exactly as the claim handler
    // decides it (needsRally); a day without a control task asks for nothing.
    if (seededKinds.includes('control') && agendaRallies(heldSectors)) {
        return rallyDone ? { ok: true } : { ok: false, error: AGENDA_RALLY_UNMET };
    }
    if (seededKinds.includes('control') && heldSectors < AGENDA_CONTROL_TARGET) {
        return {
            ok: false,
            error: "Today's agenda requires your village to hold a controlled sector, and it doesn't yet.",
        };
    }
    return { ok: true };
}

/**
 * True when the village holds no war sector, so today's "control" task is
 * replaced by a rally the claimer completes by helping the village
 * (rallyDoneToday). Without it, a village that lost
 * every sector (or had them all suspended) also lost its daily agenda income
 * exactly when it needed it to recover. Mirrored by the client's Town Hall.
 */
export function agendaRallies(heldSectors: number): boolean {
    return !(heldSectors > 0);
}

export const AGENDA_RALLY_UNMET = "Your village holds no sector, so today's agenda is a rally: donate rations or materials to the Village Stores, or finish a war-ground mission, then claim.";

/**
 * The claimer helped the village today (UTC `today`): donated rations or
 * materials to the Village Stores, or claimed a war-ground mission. Both stamps
 * are server-owned (api/save/_state-ownership.ts), so a crafted save cannot
 * forge them. Mirrored by the client's Town Hall (villageRallyDoneToday).
 */
export function rallyDoneToday(character: Record<string, unknown> | null | undefined, today: string): boolean {
    if (!character) return false;
    const n = (value: unknown) => { const v = Number(value); return Number.isFinite(v) ? v : 0; };
    const donated = character.storesDonatedDate === today
        && (n(character.rationsDonatedToday) > 0 || n(character.craftPointsDonatedToday) > 0);
    const warMission = character.villageWarMissionDate === today && n(character.villageWarMissionsCompleted) > 0;
    return donated || warMission;
}
