/*
 * Sector-war SETTLEMENT — the IO half of the 72-hour scored war.
 *
 * The pure verdict lives in api/_sector-war.ts settleSectorWar: when the window
 * closes, attacker strictly ahead → the sector flips; defender ahead or tied →
 * the defence held. This module applies that verdict durably:
 *
 *   · flip  → captureSectorForVillage (the world:territory owner change the WR
 *             faucet and tax tier key off) + sector.capture telemetry. The
 *             settled record is an inert audit row that ages out with its
 *             own battle receipts (SECTOR_CAPTURED_RECORD_TTL_SEC); it used
 *             to be written with no ttl at all and never left the keyspace.
 *   · hold  → the record is stamped 'defended' and saved WITH the re-siege
 *             cooldown TTL, so the lingering record IS the attacker's cooldown.
 *
 * Called by the scheduler's 5-minute sector-war tick, lazily by the sector-war
 * endpoint (declare, status), and by the 03:00 UTC daily pass as the backstop.
 * (The war map's own GET does not settle.) A war is settled once its whistle is
 * SECTOR_WAR_SETTLEMENT_GRACE_MS behind us, so a battle that ended in time but
 * reports late still counts. Every path converges on the same per-war lock, so
 * double-settlement is impossible.
 *
 * Lives in its own module because of an import cycle: world-state.ts imports the
 * sector-war STORE (activeSectorWarsForVillage, for the village-war mutual
 * exclusion), so the store cannot import captureSectorForVillage back. This file
 * sits above both. Underscore-prefixed → a helper, not a route.
 */

import { withKvLock, LockContendedError } from './_lock.js';
import { kv } from './_storage.js';
import { logWarEvent, warEventError } from './_war-event-log.js';
import {
    settleSectorWar,
    sectorWarKey,
    sectorWarLedgerOf,
    sectorWarInstanceTag,
    SECTOR_CAPTURED_RECORD_TTL_SEC,
    SECTOR_RESIEGE_COOLDOWN_SEC,
    SECTOR_WAR_SETTLEMENT_GRACE_MS,
    type SectorWarSession,
} from './_sector-war.js';
import {
    loadSectorWar,
    saveSectorWar,
    listUnsettledDueSectorWars,
    drainSectorWarLedger,
    externalizeSectorWarLedger,
} from './_sector-war-store.js';
import { captureSectorForVillage } from './world-state.js';
import { recordWarEcoEvent } from './_war-telemetry.js';
import { legacyEnabled, bumpLegacyStats } from './_legacy-track.js';
import { announce } from './_announce.js';
import { zeroSectorIntel } from './_village-intel.js';
import { recordSectorWarPurseLedger, sweepSectorWarPurseLedgers } from './war/_sector-purse.js';
import { isNpcAccount } from '../shared/npc-village-roster.js';
import { npcVillageWarFrozen } from './_npc-war-roster.js';

/** The purse-ledger sweep runs at most this often per process (the 5-minute
 *  settlement tick drives it; lazy endpoint calls in between skip it). */
const PURSE_SWEEP_INTERVAL_MS = 4 * 60 * 1000;
let lastPurseSweepAt = Number.NEGATIVE_INFINITY;

/** World Herald copy for a settled war. Exported for the test. */
export function sectorWarResolutionAnnouncement(
    war: Pick<SectorWarSession, 'id' | 'sector' | 'attackerVillage' | 'defenderVillage'> & Partial<Pick<SectorWarSession, 'declarationGeneration' | 'startedAt'>>,
    outcome: { attackerWon: boolean; attackerPoints: number; defenderPoints: number },
): { type: string; title: string; message: string; village: string; receiptId: string } {
    const score = `${outcome.attackerPoints}–${outcome.defenderPoints}`;
    // The contest id is the same for every war between two villages over one
    // sector, so the receipt names this instance too: a rematch is its own war
    // and gets its own herald post.
    const receiptId = `sector-war-resolved:${war.id}:${sectorWarInstanceTag({ declarationGeneration: war.declarationGeneration, startedAt: war.startedAt ?? 0 })}`;
    return outcome.attackerWon
        ? {
            type: 'sector_war_resolved',
            title: `Sector ${war.sector} Falls`,
            message: `${war.attackerVillage} has taken Sector ${war.sector} from ${war.defenderVillage} after a 72-hour war (${score}).`,
            village: war.attackerVillage,
            receiptId,
        }
        : {
            type: 'sector_war_resolved',
            title: `Sector ${war.sector} Holds`,
            message: `${war.defenderVillage} held Sector ${war.sector} against ${war.attackerVillage}'s 72-hour siege (${score}).`,
            village: war.defenderVillage,
            receiptId,
        };
}

/** Every distinct player who won an attacker-side battle in this war, from the
 *  durable receipts. Under the count-down model `sectorCaptures` credited only
 *  whoever landed the final blow; the 72h scored war has no final blow, so a
 *  capture now credits EVERYONE who put points on the board for it — which is
 *  what the mythic Founder's Shadow legacy (25 captures) actually honors.
 *  Receipts store display-cased names; dedupe case-insensitively. Covers every
 *  receipt of the war, including those past the in-row mirror (the ledger
 *  keeps the distinct names as each battle lands). Exported for the test. */
export function captureContributors(session: Pick<SectorWarSession, 'appliedBattles' | 'battleLedger'>): string[] {
    return [...sectorWarLedgerOf(session).contributors];
}

/**
 * The contest lease one settlement pass holds. Capture credit is one Legacy
 * write per contributor, each a fenced transaction while the lease is held, and
 * a big war's pass overran the default 5 seconds: LockOwnershipLostError after
 * the flip, before the verdict was stamped. The lease only bounds how long a
 * crashed pass keeps the war locked, so a minute costs nothing.
 */
const SETTLEMENT_LEASE_SEC = 60;

export interface SectorWarSettlement {
    id: string;
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    attackerWon: boolean;
    attackerPoints: number;
    defenderPoints: number;
}

/** Settle every war whose 72 hours are up. Returns what was settled. Never
 *  throws — a settlement hiccup must not break the caller's own path; an
 *  unsettled war is simply retried by the next caller: the scheduler's 5-minute
 *  sector-war tick, any sector-war declaration, a `status` call, or the 03:00
 *  UTC daily pass (which settles before paying income). (The war map's
 *  own poll, GET /api/village/war-map, does not settle.) Every
 *  settlement and every deferral is logged as a `[war-event]` line, so a war
 *  that keeps failing to settle is visible rather than silent. */
export async function settleDueSectorWars(now: number = Date.now()): Promise<SectorWarSettlement[]> {
    let due;
    try {
        // Due as of the grace before now: a war is settled only once its
        // whistle is SECTOR_WAR_SETTLEMENT_GRACE_MS behind us, so a battle that
        // ended in time but reports late still counts (see the constant).
        due = await listUnsettledDueSectorWars(now - SECTOR_WAR_SETTLEMENT_GRACE_MS);
    } catch (error) {
        logWarEvent('settlement-deferred', { reason: 'scan-failed', error: warEventError(error) }, 'error');
        return [];
    }
    const settled: SectorWarSettlement[] = [];
    for (const war of due) {
        // Cinderhold switched off mid-war: hold the verdict until it is back
        // (api/_npc-war-roster.ts npcVillageWarFrozen).
        if (npcVillageWarFrozen(war)) {
            logWarEvent('settlement-deferred', { contestId: war.id, sector: war.sector, reason: 'npc-village-closed' }, 'warn');
            continue;
        }
        let verdictDurable = false;
        try {
            // Every battle receipt must outlive this row: a defended war's
            // record expires a day after settlement, but PvP replays can still
            // ask to prove an applied battle for longer than that. Copying the
            // receipts out is idempotent, so the bulk of it runs before the
            // lock (a war written before the overflow ledger can hold up to 200
            // in-row receipts) and the locked drain only finishes what changed.
            const confirmed = await externalizeSectorWarLedger(war, now).catch(() => new Set<string>());
            const outcome = await withKvLock(sectorWarKey(war.id), async () => {
                // Re-load inside the lock: another caller may have settled it already.
                const fresh = await loadSectorWar(war.id);
                if (!fresh) return null;
                const stamped = settleSectorWar(fresh, now);
                if (!stamped.changed) return null;
                const verdict = { ...stamped, session: await drainSectorWarLedger(stamped.session, now, kv, confirmed) };
                if (verdict.attackerWon) {
                    // Flip BEFORE persisting the verdict, inside the war lock (the
                    // territory write takes its own nested lock; order war → territory,
                    // same as every other capture path).
                    // A clan holding the sector loses it with the capture: the
                    // attackers' clan becomes its Avenge rival. Read before the
                    // flip clears the owner; a retried pass finds none and skips.
                    const heldBy = String((await kv.get<{ ownerClan?: unknown }>(`world:territory:${fresh.sector}`))?.ownerClan ?? '').trim();
                    await captureSectorForVillage(fresh.sector, fresh.attackerVillage, now);
                    if (heldBy) {
                        const { recordSectorCaptureLoss } = await import('./clan/_clan-rival.js');
                        await recordSectorCaptureLoss(heldBy, captureContributors(verdict.session).filter((n) => !isNpcAccount(n)), now, now);
                    }
                    // Capture credit is part of the settlement barrier, not a
                    // best-effort tail. Stable per-(war, contributor) receipts
                    // make retry safe if a later contributor or the final war
                    // write fails; the war remains due until every winner's
                    // Legacy counter is confirmed.
                    if (legacyEnabled()) {
                        // Scoped to the contest INSTANCE, not just the pairing: a
                        // contest id repeats on every re-siege of the same sector
                        // by the same attacker, so a bare `<id>:<name>` receipt
                        // made a player's SECOND capture of that sector look
                        // already-delivered and silently dropped the credit.
                        const instance = sectorWarInstanceTag(verdict.session);
                        // A Cinderhold shinobi who won fights for the capture
                        // is never credited: NPCs earn nothing (Push 4).
                        for (const name of captureContributors(verdict.session).filter((n) => !isNpcAccount(n))) {
                            const delivered = await bumpLegacyStats(name, { sectorCaptures: 1 }, {
                                receiptId: `sector-capture:${war.id}:${instance}:${name.toLowerCase()}`,
                            });
                            if (!delivered) throw new Error('sector-capture-legacy-delivery-pending');
                        }
                    }
                    // A captured record is evidence, not a cooldown, and used to
                    // be written with no expiry at all.
                    await saveSectorWar(verdict.session, SECTOR_CAPTURED_RECORD_TTL_SEC);
                } else {
                    // A defended hold carries the attacker's re-siege cooldown as its TTL.
                    await saveSectorWar(verdict.session, SECTOR_RESIEGE_COOLDOWN_SEC);
                }
                return verdict;
            }, { failClosed: true, ttlSec: SETTLEMENT_LEASE_SEC });
            if (!outcome) continue;
            verdictDurable = true;
            // Logged as soon as the verdict is durable, before the best-effort
            // tail below, so a failed tail never reads as an unsettled war.
            logWarEvent('settled', {
                contestId: war.id,
                instance: sectorWarInstanceTag(outcome.session),
                sector: war.sector,
                attackerVillage: war.attackerVillage,
                defenderVillage: war.defenderVillage,
                outcome: outcome.attackerWon ? 'captured' : 'defended',
                attackerWon: outcome.attackerWon,
                attackerPoints: outcome.session.attackerPoints,
                defenderPoints: outcome.session.defenderPoints,
            });
            // The sector-war purse ledger (2026-10 rebalance), AFTER the verdict
            // is durable: reward bookkeeping never holds a verdict back. Never
            // throws; a failed write is retried by the sweep below.
            await recordSectorWarPurseLedger(outcome.session);
            // Village Stores — Intel: a resolved war (either outcome) burns BOTH
            // sides' intel on the sector. Idempotent delete, best-effort, after the
            // war lock (api/_village-intel.ts).
            await zeroSectorIntel(war.sector, [war.attackerVillage, war.defenderVillage], now);
            // World Herald, AFTER the verdict is durable and outside the war lock.
            // The receipt is the war instance, so a cron re-run or a second
            // caller that loses the settle race can never post it twice.
            try {
                const copy = sectorWarResolutionAnnouncement(war, {
                    attackerWon: outcome.attackerWon,
                    attackerPoints: outcome.session.attackerPoints,
                    defenderPoints: outcome.session.defenderPoints,
                });
                await announce({
                    type: copy.type,
                    importance: 'high',
                    title: copy.title,
                    message: copy.message,
                    village: copy.village,
                    meta: { sector: war.sector, contestId: war.id, attackerVillage: war.attackerVillage, defenderVillage: war.defenderVillage, attackerWon: outcome.attackerWon },
                }, { receiptId: copy.receiptId });
            } catch { /* best-effort */ }
            if (outcome.attackerWon) {
                void recordWarEcoEvent({
                    // The instance, not the bare id: the id repeats on every
                    // re-siege, so a second capture was dropped as a duplicate.
                    eventId: `capture:${war.id}:${sectorWarInstanceTag(outcome.session)}`,
                    village: war.attackerVillage,
                    kind: 'sector.capture',
                    amount: 1,
                    meta: `sector:${war.sector}`,
                });
            }
            settled.push({
                id: war.id,
                sector: war.sector,
                attackerVillage: war.attackerVillage,
                defenderVillage: war.defenderVillage,
                attackerWon: outcome.attackerWon,
                attackerPoints: outcome.session.attackerPoints,
                defenderPoints: outcome.session.defenderPoints,
            });
        } catch (error) {
            // Contended or storage blip — the war stays due and settles on a
            // later pass. Contention is ordinary (another poller holds the
            // lock); anything else is worth an operator's attention. A failure
            // after the verdict landed only lost the intel/herald tail.
            const contended = error instanceof LockContendedError;
            logWarEvent('settlement-deferred', {
                contestId: war.id,
                sector: war.sector,
                reason: verdictDurable ? 'after-verdict' : contended ? 'contended' : 'error',
                error: warEventError(error),
            }, contended ? 'warn' : 'error');
        }
    }
    // Ledgers this pass could not write, and abandoned wars (which settle on the
    // Kage's order, outside this pass). Throttled; never throws.
    if (now - lastPurseSweepAt >= PURSE_SWEEP_INTERVAL_MS) {
        lastPurseSweepAt = now;
        await sweepSectorWarPurseLedgers();
    }
    return settled;
}
