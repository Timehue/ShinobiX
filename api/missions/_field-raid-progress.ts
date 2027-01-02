import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { fieldMissionById, HUNT_MISSION_IDS, type FieldMissionDef } from './_mission-catalog.js';
import { canPlayerReceiveMission } from './_eligibility.js';
import {
    applyMissionProgressEvent,
    fieldProgressForRun,
    missionProgressReceiptKey,
    savedAcceptedMissionIds,
} from './_mission-progress-receipt.js';
import { isCurrentFieldMissionRun, serverFieldMissionRun } from './_field-trail.js';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo.js';

const FIELD_RECEIPT_TTL_SECONDS = 14 * 24 * 60 * 60;

/*
 * field-raid producer — the raid half of the built-in FETCH mission receipt.
 *
 * Fetch contracts count victories from the existing village-outskirts raid
 * system. record-progress deliberately refuses combat kinds, so the credit has
 * to come from the authoritative raid reporter, which proves AI raids with a
 * consumed raid-start token and PvP raids with a validated PvpSession win.
 *
 * The credit runs from the authoritative AI or PvP settlement after it seals
 * the win. Its stable proof receipt makes retries idempotent, and no client
 * progress ping can manufacture a village raid.
 */

/**
 * Stable per-proof evidence id.
 *
 * A raidToken is hex but a PvP battleId is unconstrained, and the receipt only
 * accepts /^[A-Za-z0-9_-]{16,96}$/ — so hash the proof into the charset. Stable
 * means a replayed report re-derives the same id, and applyMissionProgressEvent
 * drops it as a duplicate instead of double-counting the raid.
 */
export function fieldRaidEvidenceId(proofId: string): string {
    return `fieldraid_${createHash('sha256').update(proofId).digest('hex').slice(0, 40)}`;
}

/**
 * The accepted built-in fetch missions a raid win should credit.
 *
 * Only the accepted fetch contracts that ask for raids receive credit, and a
 * proof must come from the outskirts sector of a village other than the
 * player's own. Hunt ids share FIELD_MISSIONS but claim on the 'hunt' path and
 * carry no raidCount, so they're excluded.
 * Eligibility is re-checked because claim-mission re-checks it too — crediting a
 * mission the player can no longer claim would just build a dead receipt.
 *
 * Takes the whole save RECORD: acceptedMissionIds is a top-level field, while
 * the eligibility gates (level, profession) read the nested character. Reading
 * accepted ids off the character alone found nothing, so no raid was ever
 * credited — see savedAcceptedMissionIds.
 */
export function acceptedRaidFetchMissions(
    save: Record<string, unknown> | null | undefined,
    proofAt = Number.POSITIVE_INFINITY,
    raidSector?: number,
): FieldMissionDef[] {
    const character = (save?.character ?? save) as Record<string, unknown> | null | undefined;
    const out: FieldMissionDef[] = [];
    const seen = new Set<string>();
    for (const id of savedAcceptedMissionIds(save)) {
        if (seen.has(id)) continue;
        seen.add(id);
        if (HUNT_MISSION_IDS.has(id)) continue;
        const mission = fieldMissionById(id);
        if (!mission || Math.floor(Number(mission.raidCount ?? 0)) <= 0) continue;
        if (Number.isSafeInteger(raidSector)) {
            const homeVillage = String(character?.village ?? '').trim();
            const isEnemyVillageOutskirts = Object.entries(VILLAGE_OUTSKIRTS).some(([village, outskirts]) =>
                // Retain settlement of raids sealed in the former territory sector.
                village !== homeVillage && (raidSector === outskirts || raidSector === outskirts + 4),
            );
            if (!homeVillage || !isEnemyVillageOutskirts) continue;
        }
        if (!canPlayerReceiveMission(character, mission).ok) continue;
        const run = serverFieldMissionRun(character, mission.id);
        if (!run || run.acceptedAt > proofAt) continue;
        out.push(mission);
    }
    return out;
}

/**
 * Stamp one proven raid onto every accepted fetch mission's progress receipt.
 *
 * Durable and idempotent: each mission's receipt is its own key under its own
 * fail-closed lock. Any failure rejects the producer so report-ai-fight keeps
 * its retained token/active pointer and returns retryable 503. A retry safely
 * replays already-written evidence and finishes the remaining receipts before
 * the raid token is retired.
 *
 * Returns the mission ids that were credited.
 */
export async function creditFieldRaidProgress(opts: {
    playerName: string;
    /** The whole save record — acceptedMissionIds lives at its top level. */
    save: Record<string, unknown> | null | undefined;
    proofId: string;
    /** Server creation time of the battle proof; blocks post-start acceptance. */
    proofAt?: number;
    /** Sector sealed into the raid token/PvP session. */
    raidSector: number;
    /** When present, only this accepted mission receives the sealed proof. */
    missionId?: string;
    /** Mission raids may only credit the run sealed at launch. */
    missionRunId?: string;
    now?: number;
}): Promise<string[]> {
    const proofId = typeof opts.proofId === 'string' ? opts.proofId.trim() : '';
    const raidSector = Math.floor(Number(opts.raidSector));
    if (!opts.playerName || !proofId || !Number.isSafeInteger(raidSector)) return [];

    const evidenceId = fieldRaidEvidenceId(proofId);
    const credited: string[] = [];
    const character = (opts.save?.character ?? opts.save) as Record<string, unknown> | null | undefined;
    const proofAt = Number.isFinite(Number(opts.proofAt)) ? Number(opts.proofAt) : Number.POSITIVE_INFINITY;
    for (const mission of acceptedRaidFetchMissions(opts.save, proofAt, raidSector)
        .filter((entry) => !opts.missionId || entry.id === opts.missionId)) {
        const run = serverFieldMissionRun(character, mission.id);
        if (!run || (opts.missionRunId && run.runId !== opts.missionRunId)) continue;
        const receiptKey = missionProgressReceiptKey(opts.playerName, mission.id);
        const applied = await withKvLock(receiptKey, async () => {
            const live = await kv.get<Record<string, unknown>>(`save:${opts.playerName}`);
            if (!isCurrentFieldMissionRun(live, run)) return false;
            const existing = fieldProgressForRun(await kv.get(receiptKey), opts.playerName, mission.id, run.runId);
            const next = applyMissionProgressEvent(existing, {
                playerName: opts.playerName,
                missionId: mission.id,
                missionType: 'field',
                kind: 'field-raid',
                exploreTarget: Math.floor(Number(mission.exploreCount ?? 0)),
                raidTarget: Math.floor(Number(mission.raidCount ?? 0)),
                evidenceId,
                runId: run.runId,
                now: opts.now,
            });
            await kv.set(receiptKey, next, { ex: FIELD_RECEIPT_TTL_SECONDS });
            return true;
        }, { failClosed: true });
        if (applied) credited.push(mission.id);
    }
    return credited;
}
