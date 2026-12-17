import { runKageChallengeClocks } from '../village/_kage-clock.js';
import { tickSpriteDispatch } from '../avatar-model/_dispatch.js';
import { tickModelCleanup } from '../avatar-model/_cleanup.js';
import { kv } from '../_storage.js';
import { backgroundWorkStopped, runBackgroundWork } from '../_background-work.js';
import { runElderElections } from '../village/_elder-council.js';
/**
 * In-process daily scheduler for the save-snapshot backup.
 *
 * The always-on Railway server runs the nightly backup itself — no external
 * scheduler, no extra container. The HTTP endpoint (`/api/cron/snapshot-saves`)
 * stays for manual admin triggers; this just calls the same
 * `runSnapshotSaves()` once a day at 03:00 UTC.
 *
 * Underscore-prefixed so it is NOT treated as a route — it's a server helper,
 * imported directly by server.ts.
 *
 * Every process creates these timers, but each invocation claims a distributed
 * KV lease. That keeps the jobs single-owner if Railway scales past one replica
 * or briefly overlaps old and new processes during a deployment.
 */
import {
    formatKeySample,
    isSnapshotMarkerFresh,
    readSnapshotSuccessMarker,
    runSnapshotSaves,
    type SnapshotRunResult,
} from './snapshot-saves.js';
import { runRankedSeasonRollover } from './_ranked-season.js';
import { runClanBossWeekly } from './_clan-boss-weekly.js';
import { ensureCurrentClanBossWeek, startClanBossInitialization, startNpcVillageInitialization } from '../_startup-initialization.js';
import { startupFailureKind } from '../_startup-recovery.js';
import { runVillageWarDailyCatchUp, runVillageWarDailyPass, type VillageWarDailyResult } from '../_war-daily.js';
import { runMercAutoDeploy } from '../_merc-auto.js';
import { runEraDailyPass } from '../_era.js';
import { scheduledJobsDisabled } from '../_launch-controls.js';
import { runSettlementReconciliation } from './_settlement-reconciliation.js';
import { recoverExpiredExchangeAuctions, recoverPendingExchangeListings } from '../festival/_exchange.js';
import { recoverPendingMentorSettlements } from '../clan/_mentor-settlement.js';
import { recoverPendingPlayerTrades } from '../player/_trade-settlement.js';
import { withScheduledJobLease } from './_job-lease.js';
import { runGuestSweep } from './_guest-sweep.js';
import { refreshNpcVillageScaling } from '../_npc-village-scaling.js';
import { decayNpcAggression } from '../_npc-village-aggression.js';
import { seedNpcVillage } from '../_npc-village-seed.js';
import { proposeNpcWar, seedNpcVillageTerritory } from '../_npc-village-war.js';
import { runNpcWarParty } from '../_npc-war-party.js';
import { isNpcPossessed } from '../_npc-possession.js';
import { runClanWarCampaignSweep } from '../clan/war/_campaign-sweep.js';
import { runKageInactivityPass } from '../village/_kage-inactivity.js';
import { sweepClanBossPartyRegistry } from '../clan-boss/_party.js';
import { clanBossWeekId } from '../clan-boss/_storage.js';
import { runTerritoryLifecycleSweep } from '../_territory-lifecycle-store.js';
import { runBattleLapseSweep } from './_battle-lapse-sweep.js';
import { runPlayerRankedSettlementSweep } from './_player-ranked-settlement-sweep.js';
import { settleDueSectorWars } from '../_sector-war-settle.js';
import { runCoastLandTick } from '../coast/_landing.js';
import { tickCoastHills } from '../coast/_hill.js';
import { villageWarMapEnabled } from '../_release-flags.js';
import { runCurrencyLedgerSweep } from './_currency-ledger-sweep.js';
import { sweepCatacombsRuns } from '../catacombs/_settle.js';
import { sweepUnsettledWorldBossMatches } from '../world-boss-event/_settle-match.js';

const KAGE_CLOCK_TICK_MS = 15_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MERC_TICK_MS = 10 * 60_000; // village-war mercenary auto-snipe cadence
const SETTLEMENT_RECONCILIATION_TICK_MS = 5 * 60_000;
const CLAN_BOSS_PARTY_SWEEP_TICK_MS = 5 * 60_000;
const TERRITORY_LIFECYCLE_TICK_MS = 5 * 60_000;
const CATACOMBS_SWEEP_TICK_MS = 60_000;
// World boss matches whose members left before settling (2-minute grace in
// _settle-match.ts). One queue row read a minute.
const WORLD_BOSS_SETTLE_SWEEP_TICK_MS = 60_000;
// 72h sector wars end at whatever hour they were declared. Settling only in the
// 03:00 daily pass left a finished war unflipped for up to a day.
const SECTOR_WAR_SETTLE_TICK_MS = 5 * 60_000;
const COAST_LAND_SETTLE_TICK_MS = 5 * 60_000;
// King of the Hill scores from live world presence, which lives in this process.
// The tick reads nothing when no match is open (api/coast/_hill.ts).
const COAST_HILL_TICK_MS = 2_000;
const BATTLE_LAPSE_TICK_MS = 10 * 60_000; // F08 backstop: fights nobody came back to
// Player-ranked sagas nobody came back to finish (restart mid-saga, lost gate admission).
const RANKED_SETTLEMENT_TICK_MS = 5 * 60_000;
const RANKED_SETTLEMENT_BOOT_DELAY_MS = 60_000;
// Currency-ledger backfill and orphan cleanup (api/cron/_currency-ledger-sweep.ts):
// a bounded batch per tick, so the whole population is reached within the hour.
const CURRENCY_LEDGER_SWEEP_TICK_MS = 10 * 60_000;
const CURRENCY_LEDGER_SWEEP_BOOT_DELAY_MS = 2 * 60_000;
// The village-war daily pass's catch-up/retry tick (api/_war-daily.ts
// runVillageWarDailyCatchUp). One marker read when the day is done; a re-run of
// the pass, which only finishes what is missing, when it is not.
const VILLAGE_WAR_CATCHUP_TICK_MS = 10 * 60_000;
const VILLAGE_WAR_CATCHUP_BOOT_DELAY_MS = 60_000;
// After the village-war and snapshot boot checks, so the pass does not race them.
const DAILY_PASS_CATCHUP_BOOT_DELAY_MS = 120_000;
const SNAPSHOT_RECOVERY_TICK_MS = 60 * 60_000;
const SNAPSHOT_RECOVERY_RETRY_MS = 5 * 60_000;
// The snapshot pass has a five-minute budget. Keep crash ownership only a little
// longer; an interrupted deploy must not suppress recovery for nearly an hour.
const SNAPSHOT_RECOVERY_LEASE_SEC = 7 * 60;
const TARGET_UTC_HOUR = 3; // 03:00 UTC daily.
// No serverless timeout here, so give the nightly pass a generous budget to
// snapshot every player in one run rather than leaning on next-day catch-up.
const NIGHTLY_BUDGET_MS = 5 * 60_000;
const LEASE_TTL = {
    // These also act as success dedupe windows. They are shorter than each
    // cadence so the next legitimate tick can acquire, but long enough to stop
    // a delayed replica from replaying the same invocation.
    snapshot: 20 * 60 * 60,
    rankedRollover: 20 * 60 * 60,
    clanBoss: 20 * 60 * 60,
    // NOT a day-long dedupe window. The village-war day is deduped by the
    // pass's own per-village stamps and its durable done-marker, so this lease
    // only bounds crash recovery: a pass that died mid-run is retried by the
    // catch-up tick within half an hour, not 20 hours later.
    villageWar: 30 * 60,
    era: 20 * 60 * 60,
    mercAuto: 9 * 60,
    settlementReconciliation: 4 * 60,
    clanBossPartySweep: 4 * 60,
    catacombsSweep: 50,
    worldBossSettleSweep: 50,
    territoryLifecycle: 4 * 60,
    sectorWarSettle: 4 * 60,
    coastLandSettle: 4 * 60,
    battleLapse: 9 * 60,
    rankedSettlement: 4 * 60,
    currencyLedgerSweep: 9 * 60,
    guestSweep: 20 * 60 * 60,
    clanWarCampaignSweep: 20 * 60 * 60,
    kageInactivity: 20 * 60 * 60,
    npcVillage: 20 * 60 * 60,
    // The boot seed's lease lives with it (api/_startup-initialization.ts).
    npcWarParty: 9 * 60,
} as const;

let _timeout: ReturnType<typeof setTimeout> | null = null;
let _kageClockInterval: ReturnType<typeof setInterval> | null = null;
let _kageClockRunning = false;
let _interval: ReturnType<typeof setInterval> | null = null;
let _mercInterval: ReturnType<typeof setInterval> | null = null;
let spriteDispatchInterval: ReturnType<typeof setInterval> | null = null;
let spriteCleanupInterval: ReturnType<typeof setInterval> | null = null;
let _settlementInterval: ReturnType<typeof setInterval> | null = null;
let _clanBossPartySweepInterval: ReturnType<typeof setInterval> | null = null;
let _territoryLifecycleInterval: ReturnType<typeof setInterval> | null = null;
let _sectorWarSettleInterval: ReturnType<typeof setInterval> | null = null;
let _coastLandSettleInterval: ReturnType<typeof setInterval> | null = null;
let _coastHillInterval: ReturnType<typeof setInterval> | null = null;
let _battleLapseInterval: ReturnType<typeof setInterval> | null = null;
let _battleLapseBootTimeout: ReturnType<typeof setTimeout> | null = null;
let _rankedSettlementInterval: ReturnType<typeof setInterval> | null = null;
let _rankedSettlementBootTimeout: ReturnType<typeof setTimeout> | null = null;
let _currencyLedgerSweepInterval: ReturnType<typeof setInterval> | null = null;
let _currencyLedgerSweepBootTimeout: ReturnType<typeof setTimeout> | null = null;
let _currencyLedgerSweepRunning = false;
let _snapshotRecoveryInterval: ReturnType<typeof setInterval> | null = null;
let _snapshotRecoveryRetryTimeout: ReturnType<typeof setTimeout> | null = null;
let _villageWarCatchUpInterval: ReturnType<typeof setInterval> | null = null;
let _villageWarCatchUpBootTimeout: ReturnType<typeof setTimeout> | null = null;
let _dailyPassCatchUpBootTimeout: ReturnType<typeof setTimeout> | null = null;
let _villageWarCatchUpRunning = false;
let _settlementScanRunning = false;
let _clanBossPartySweepRunning = false;
let _territoryLifecycleRunning = false;
let _catacombsSweepInterval: ReturnType<typeof setInterval> | null = null;
let _catacombsSweepRunning = false;
let _worldBossSettleSweepInterval: ReturnType<typeof setInterval> | null = null;
let _worldBossSettleSweepRunning = false;
let _sectorWarSettleRunning = false;
let _coastLandSettleRunning = false;
let _battleLapseRunning = false;
let _rankedSettlementRunning = false;
// Pre-pointer journals are discovered once per process until a pass completes.
let _rankedSettlementDiscoveryPending = true;
// The settlement legacy scan and mentor pointer discovery, likewise: they used
// to run on the boot pass only, so a boot pass refused by a deploy's full
// connection pool (or whose lease the draining old container held) skipped
// them for the life of the process.
let _settlementLegacyScanPending = true;

/**
 * For a recurring job whose next tick re-runs it. A deploy's container swap
 * can refuse boot-time connections (EMAXCONNSESSION: the draining container
 * still holds its pooler sessions); that only defers the job, so it is a
 * warning. Anything else keeps the "<job> threw:" error line.
 */
export function logTickFailure(job: string, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    if (startupFailureKind(err) === 'transient') console.warn(`[cron-scheduler] ${job} deferred to the next tick (storage busy):`, message);
    else console.error(`[cron-scheduler] ${job} threw:`, message);
}

async function runLeasedJob<T>(jobName: string, ttlSec: number, fn: () => Promise<T>, holdLeaseWhen?: (value: T) => boolean): Promise<T | null> {
    const leased = await withScheduledJobLease(jobName, fn, { ttlSec, holdUntilExpiryOnSuccess: true, holdUntilExpiryWhen: holdLeaseWhen });
    return leased.acquired ? leased.value : null;
}

/** One leased settlement-reconciliation tick (exported so restart tests drive the real entry point). */
export async function fireSettlementReconciliation(includeLegacyScan = false): Promise<void> {
    if (_settlementScanRunning) return;
    _settlementScanRunning = true;
    // Until one pass completes the legacy work, every tick includes it.
    const legacy = includeLegacyScan || _settlementLegacyScanPending;
    let mentorDiscovered = false;
    try {
        const leased = await withScheduledJobLease(
            'settlement-reconciliation',
            async () => {
                try {
                    const exchange = await recoverPendingExchangeListings();
                    if (exchange.failures.length) console.warn('[cron-scheduler] Sunscar trades awaiting recovery:', exchange.failures);
                    const auctions = await recoverExpiredExchangeAuctions();
                    if (auctions.closed) console.log(`[cron-scheduler] Sunscar auctions closed: ${auctions.closed}.`);
                } catch (error) { console.warn('[cron-scheduler] Sunscar recovery deferred:', (error as Error).message); }
                // Mentor milestone rewards admitted but not fully paid (the
                // browser that claimed them may be long gone). Bounded per run;
                // the boot pass also re-publishes any missing discovery pointer.
                try {
                    const mentor = await recoverPendingMentorSettlements({ discover: legacy });
                    mentorDiscovered = true;
                    if (mentor.completed.length || mentor.unfinished.length || mentor.exceptions.length || mentor.failures.length) {
                        console.log(`[cron-scheduler] mentor settlements: ${mentor.completed.length} completed, ${mentor.unfinished.length} retrying, ${mentor.exceptions.length} held for review, ${mentor.deferred} backing off${mentor.truncated ? ' (budget reached)' : ''}.`);
                    }
                    for (const held of mentor.exceptions.slice(0, 5)) console.warn(`[cron-scheduler] mentor settlement ${held.settlementId} (${held.sensei} → ${held.student}) needs review at ${held.step}: ${held.reason}`);
                    if (mentor.failures.length) console.warn('[cron-scheduler] mentor recovery failures:', mentor.failures.slice(0, 5));
                } catch (error) { console.warn('[cron-scheduler] mentor settlement recovery deferred:', (error as Error).message); }
                // Player trades that died between the sender's debit and the
                // recipient's credit, finished from their receipts exactly as
                // the sender's own retry would. Bounded per run.
                try {
                    const trades = await recoverPendingPlayerTrades();
                    if (trades.finished.length || trades.heldForReview.length || trades.failures.length) {
                        console.log(`[cron-scheduler] player trades: ${trades.finished.length} finished, ${trades.heldForReview.length} held for review, ${trades.failures.length} retrying, ${trades.waiting} still settling${trades.truncated ? ' (budget reached)' : ''}.`);
                    }
                    for (const held of trades.heldForReview.slice(0, 5)) console.warn(`[cron-scheduler] player trade ${held.txId} needs review: ${held.reason}`);
                    if (trades.failures.length) console.warn('[cron-scheduler] player trade recovery failures:', trades.failures.slice(0, 5));
                } catch (error) { console.warn('[cron-scheduler] player trade recovery deferred:', (error as Error).message); }
                return runSettlementReconciliation({ includeLegacyScan: legacy });
            },
            { ttlSec: LEASE_TTL.settlementReconciliation, holdUntilExpiryOnSuccess: true },
        );
        if (!leased.acquired) return;
        const result = leased.value;
        // Both halves ran to the end (per-item failures are reported, not thrown):
        // later ticks drop back to the cheap pass, as the ranked sweep does.
        if (legacy && mentorDiscovered) _settlementLegacyScanPending = false;
        if (result.markedRequired > 0 || result.alreadyRequired > 0 || result.failures.length > 0) {
            console.warn(`[cron-scheduler] durable settlements: ${result.markedRequired} newly stale, ${result.alreadyRequired} awaiting reconciliation, ${result.failures.length} scan failures.`);
        }
    } catch (err) {
        logTickFailure('durable-settlement reconciliation', err);
    } finally {
        _settlementScanRunning = false;
    }
}

export function clanBossLeaseName(now: number = Date.now()): string {
    return `clan-boss-weekly:${clanBossWeekId(now)}`;
}

async function fireClanBossPartySweep(): Promise<void> {
    if (_clanBossPartySweepRunning) return;
    _clanBossPartySweepRunning = true;
    try {
        // A week that began since the last tick opens here, not at 03:00.
        await ensureCurrentClanBossWeek().catch((err) => logTickFailure('clan-boss week open', err));
        const leased = await withScheduledJobLease(
            'clan-boss-party-sweep',
            () => sweepClanBossPartyRegistry(),
            { ttlSec: LEASE_TTL.clanBossPartySweep, holdUntilExpiryOnSuccess: true },
        );
        if (!leased.acquired) return;
        const result = leased.value;
        if (result.repaired > 0 || result.discovered > 0 || result.removed > 0 || result.terminalIndicesCleared > 0) {
            console.log(`[cron-scheduler] clan-boss party registry: scanned ${result.scanned}/${result.total}, repaired ${result.repaired}, discovered ${result.discovered}, removed ${result.removed}, released ${result.terminalIndicesCleared} terminal indices.`);
        }
    } catch (err) {
        logTickFailure('clan-boss party sweep', err);
    } finally {
        _clanBossPartySweepRunning = false;
    }
}

/** Bank and pay world boss matches that finished with nobody left to settle them. */
async function fireWorldBossSettleSweep(): Promise<void> {
    if (_worldBossSettleSweepRunning) return;
    _worldBossSettleSweepRunning = true;
    try {
        const leased = await withScheduledJobLease('world-boss-settle-sweep', () => sweepUnsettledWorldBossMatches(), { ttlSec: LEASE_TTL.worldBossSettleSweep, holdUntilExpiryOnSuccess: true });
        if (!leased.acquired) return;
        const result = leased.value;
        if (result.settled.length) console.log(`[cron-scheduler] world boss sweep: settled ${result.settled.length} match(es) nobody settled.`);
        if (result.failures.length) console.warn(`[cron-scheduler] world boss sweep failures: ${result.failures.slice(0, 5).join('; ')}`);
    } catch (err) {
        logTickFailure('world boss settle sweep', err);
    } finally {
        _worldBossSettleSweepRunning = false;
    }
}

/** Close Catacombs runs whose 30 minutes ran out with nobody there to close them. */
async function fireCatacombsSweep(): Promise<void> {
    if (_catacombsSweepRunning) return;
    _catacombsSweepRunning = true;
    try {
        const leased = await withScheduledJobLease('catacombs-sweep', () => sweepCatacombsRuns(), { ttlSec: LEASE_TTL.catacombsSweep, holdUntilExpiryOnSuccess: true });
        if (!leased.acquired) return;
        const result = leased.value;
        if (result.settled.length || result.failures.length) {
            console.log(`[cron-scheduler] catacombs sweep: ${result.settled.length} of ${result.open} open runs closed${result.failures.length ? `, ${result.failures.length} failures` : ''}.`);
            if (result.failures.length) console.warn(`[cron-scheduler] catacombs sweep failures: ${result.failures.slice(0, 5).join('; ')}`);
        }
    } catch (err) {
        logTickFailure('catacombs sweep', err);
    } finally {
        _catacombsSweepRunning = false;
    }
}

async function fireTerritoryLifecycleSweep(): Promise<void> {
    if (_territoryLifecycleRunning) return;
    _territoryLifecycleRunning = true;
    try {
        const leased = await withScheduledJobLease(
            'territory-lifecycle',
            () => runTerritoryLifecycleSweep(),
            { ttlSec: LEASE_TTL.territoryLifecycle, holdUntilExpiryOnSuccess: true },
        );
        if (!leased.acquired) return;
        const result = leased.value;
        if (result.breachesRecovered || result.breachesReleased || result.rewardsSuspended
            || result.rewardsResumed || result.inactiveReleased || result.missingClanReleased || result.errors.length) {
            console.log(`[cron-scheduler] territory lifecycle: ${result.scanned} scanned, ${result.breachesRecovered} recovered, ${result.breachesReleased} breached releases, ${result.rewardsSuspended} suspended, ${result.rewardsResumed} resumed, ${result.inactiveReleased} inactive releases, ${result.missingClanReleased} missing-clan releases, ${result.errors.length} errors.`);
        }
    } catch (err) {
        logTickFailure('territory lifecycle sweep', err);
    } finally {
        _territoryLifecycleRunning = false;
    }
}

async function fireSectorWarSettlement(): Promise<void> {
    if (_sectorWarSettleRunning || !villageWarMapEnabled()) return;
    _sectorWarSettleRunning = true;
    try {
        const leased = await withScheduledJobLease(
            'sector-war-settle',
            () => settleDueSectorWars(),
            { ttlSec: LEASE_TTL.sectorWarSettle, holdUntilExpiryOnSuccess: true },
        );
        if (leased.acquired && leased.value.length > 0) {
            console.log(`[cron-scheduler] sector wars: settled ${leased.value.length}.`);
        }
    } catch (err) {
        logTickFailure('sector-war settlement', err);
    } finally {
        _sectorWarSettleRunning = false;
    }
}

/**
 * Land on the Unmapped Coast (api/coast/_land.ts): close the contests whose time
 * is up, and hand back to the Unmoored any sector whose clan is gone. A contest
 * that reaches its target settles at once from the winning fight; this pass is
 * for the ones that run out the clock. It then settles each Clan Landing's
 * weekly upkeep (api/coast/_landing.ts).
 */
async function fireCoastLandSettlement(): Promise<void> {
    if (_coastLandSettleRunning) return;
    _coastLandSettleRunning = true;
    try {
        const leased = await withScheduledJobLease(
            'coast-land-settle',
            () => runCoastLandTick(),
            { ttlSec: LEASE_TTL.coastLandSettle, holdUntilExpiryOnSuccess: true },
        );
        if (leased.acquired && (leased.value.settled.length > 0 || leased.value.released.length > 0 || leased.value.fallen.length > 0)) {
            console.log(`[cron-scheduler] coast land: settled ${leased.value.settled.length}, released ${leased.value.released.length}, Landings fallen ${leased.value.fallen.length}.`);
        }
    } catch (err) {
        console.error('[cron-scheduler] coast land settlement threw:', (err as Error).message);
    } finally {
        _coastLandSettleRunning = false;
    }
}

/**
 * The leased village-war daily pass, shared by the 03:00 tick and the catch-up.
 * A run that left any village unfinished RELEASES the lease, so the catch-up
 * tick retries it; only a complete day holds the lease. It used to be held for
 * 20 hours after any run, which left a failed village unpaid for the day.
 */
function runLeasedVillageWarDailyPass(now?: number): Promise<VillageWarDailyResult | null> {
    return runLeasedJob(
        'village-war-daily',
        LEASE_TTL.villageWar,
        () => runVillageWarDailyPass(now === undefined ? {} : { now }),
        (result) => result.complete,
    );
}

function logVillageWarDailyResult(label: string, w: VillageWarDailyResult): void {
    if (!w.enabled) return;
    if (w.ran > 0) console.log(`[cron-scheduler] village-war daily ${label}: ${w.ran}/${w.processed} villages processed.`);
    if (!w.complete) {
        console.warn(`[cron-scheduler] village-war daily ${label} left the day unfinished${w.failed.length ? ` (${w.failed.join(', ')})` : ''}; the catch-up tick retries it.`);
    }
}

/**
 * One village-war catch-up tick (exported so tests drive the real entry point).
 * Past 03:00 UTC with today not yet recorded complete, it re-runs the leased
 * pass: a restart across 03:00 no longer skips the day, and a village that
 * failed is finished within minutes. See runVillageWarDailyCatchUp.
 */
export async function fireVillageWarDailyCatchUp(): Promise<void> {
    if (_villageWarCatchUpRunning || !villageWarMapEnabled()) return;
    _villageWarCatchUpRunning = true;
    try {
        const out = await runBackgroundWork(() => runVillageWarDailyCatchUp({ runPass: runLeasedVillageWarDailyPass }));
        if (out?.status === 'ran') logVillageWarDailyResult('catch-up', out.result);
    } catch (err) {
        console.error('[cron-scheduler] village-war daily catch-up threw:', (err as Error).message);
    } finally {
        _villageWarCatchUpRunning = false;
    }
}

async function fireBattleLapseSweep(): Promise<void> {
    if (_battleLapseRunning) return;
    _battleLapseRunning = true;
    try {
        const leased = await withScheduledJobLease(
            'battle-lapse-sweep',
            () => runBattleLapseSweep(),
            { ttlSec: LEASE_TTL.battleLapse, holdUntilExpiryOnSuccess: true },
        );
        if (!leased.acquired) return;
        const result = leased.value;
        if (result.lapsed > 0 || result.errors.length > 0) {
            console.log(`[cron-scheduler] battle lapse sweep: ${result.scanned} projections scanned, ${result.lapsed} lapsed, ${result.transitioned} terminalized, ${result.settled} settled${result.truncated ? ' (budget reached; continuing next tick)' : ''}${result.errors.length ? `, ${result.errors.length} errors` : ''}.`);
            if (result.errors.length) console.warn(`[cron-scheduler] battle lapse sweep errors: ${result.errors.slice(0, 5).join('; ')}`);
        }
    } catch (err) {
        console.error('[cron-scheduler] battle lapse sweep threw:', (err as Error).message);
    } finally {
        _battleLapseRunning = false;
    }
}

/**
 * One leased player-ranked settlement tick (exported so tests drive the real
 * entry point). The lease keeps the sweep single-owner across replicas and a
 * deploy overlap; the sweep itself is safe to race live sagas.
 */
export async function fireRankedSettlementSweep(): Promise<void> {
    if (_rankedSettlementRunning) return;
    _rankedSettlementRunning = true;
    try {
        const discover = _rankedSettlementDiscoveryPending;
        const leased = await withScheduledJobLease(
            'player-ranked-settlement',
            () => runPlayerRankedSettlementSweep({ discover }),
            { ttlSec: LEASE_TTL.rankedSettlement, holdUntilExpiryOnSuccess: true },
        );
        if (!leased.acquired) return;
        const result = leased.value;
        // Discovery that reached the end (even with a journal held for review)
        // is not repeated this process; a storage error above retries it.
        if (result.discovery) _rankedSettlementDiscoveryPending = false;
        const discovered = result.discovery?.published ?? 0;
        if (result.settled.length || result.voided.length || result.failures.length
            || result.gatePublished || discovered || result.discarded) {
            console.log(`[cron-scheduler] ranked settlement sweep: ${result.settled.length} settled, ${result.voided.length} void, ${result.failures.length} retrying, ${result.deferred} waiting of ${result.pointers} pending${result.gatePublished ? `, ${result.gatePublished} stranded admissions found` : ''}${discovered ? `, ${discovered} older journals found` : ''}${result.truncated ? ' (budget reached; continuing next tick)' : ''}.`);
        }
        for (const failure of result.failures.slice(0, 5)) {
            console.warn(`[cron-scheduler] ranked settlement ${failure.matchId} retrying (attempt ${failure.attempts}): ${failure.error}`);
        }
        if (result.discovery && !result.discovery.complete) {
            console.warn(`[cron-scheduler] ranked settlement discovery left ${result.discovery.failures} unreadable journal(s) for review.`);
        }
    } catch (err) {
        console.error('[cron-scheduler] ranked settlement sweep threw:', (err as Error).message);
    } finally {
        _rankedSettlementRunning = false;
    }
}

/**
 * One leased currency-ledger sweep tick (exported so tests drive the real entry
 * point). It only ever writes `ledger:` rows, each under its save's lock and
 * asserting that save, so racing live writers is safe; the lease keeps it
 * single-owner across a deploy overlap.
 */
export async function fireCurrencyLedgerSweep(): Promise<void> {
    if (_currencyLedgerSweepRunning) return;
    _currencyLedgerSweepRunning = true;
    try {
        const leased = await withScheduledJobLease(
            'currency-ledger-sweep',
            () => runCurrencyLedgerSweep(),
            { ttlSec: LEASE_TTL.currencyLedgerSweep, holdUntilExpiryOnSuccess: true },
        );
        if (!leased.acquired) return;
        const result = leased.value;
        if (result.written || result.removed || result.held.length || result.errors.length) {
            console.log(`[cron-scheduler] currency ledger sweep: ${result.scanned} scanned, ${result.written} written, ${result.removed} orphans removed, ${result.held.length} held for review, ${result.raced} raced${result.errors.length ? `, ${result.errors.length} errors` : ''}.`);
        }
        for (const name of result.held.slice(0, 5)) console.warn(`[cron-scheduler] currency ledger for ${name} disagrees with its save and is held for review.`);
        if (result.errors.length) console.warn(`[cron-scheduler] currency ledger sweep errors: ${result.errors.slice(0, 5).join('; ')}`);
    } catch (err) {
        console.error('[cron-scheduler] currency ledger sweep threw:', (err as Error).message);
    } finally {
        _currencyLedgerSweepRunning = false;
    }
}

/** ms from `now` until the next TARGET_UTC_HOUR:00:00 UTC. */
function msUntilNextTargetHour(now: number): number {
    const d = new Date(now);
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), TARGET_UTC_HOUR, 0, 0, 0));
    if (next.getTime() <= now) next.setUTCDate(next.getUTCDate() + 1);
    return next.getTime() - now;
}

function scheduleSnapshotRecoveryRetry(delayMs: number = SNAPSHOT_RECOVERY_RETRY_MS): void {
    if (backgroundWorkStopped()) return;
    if (_snapshotRecoveryRetryTimeout || process.env.DISABLE_SNAPSHOT_CRON === '1') return;
    // The hourly recovery tick already re-runs the catch-up; a retry that long
    // would only double it.
    if (delayMs >= SNAPSHOT_RECOVERY_TICK_MS && _snapshotRecoveryInterval) return;
    _snapshotRecoveryRetryTimeout = setTimeout(() => {
        _snapshotRecoveryRetryTimeout = null;
        void runBootSnapshotCatchUp();
    }, delayMs);
    _snapshotRecoveryRetryTimeout.unref?.();
}

/**
 * Retry delays for a snapshot run that keeps failing on the SAME player saves.
 * A save that fails every pass (a corrupt row) used to re-arm a full scan every
 * five minutes, up to ~288 a day. A new or changed failure set starts at 5 min
 * again; a transient problem (truncation, write outage, marker write) is not
 * a repeat and keeps the 5-minute retry.
 */
export const SNAPSHOT_RECOVERY_BACKOFF_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
let _snapshotFailureSignature: string | null = null;
let _snapshotFailureRepeats = 0;

/** Test-only. */
export function __resetSnapshotRecoveryBackoffForTest(): void {
    _snapshotFailureSignature = null;
    _snapshotFailureRepeats = 0;
}

/** The failing-key set of a run that failed ONLY on specific saves, else null. */
export function snapshotFailureSignature(result: SnapshotRunResult): string | null {
    if (result.ok || result.truncated || result.writeOutage || result.emptyKeyspace || result.healthMarkerFailed) return null;
    if (result.failed.length === 0) return null;
    return [...result.failed].sort().join('\n');
}

/** Record a run's outcome; returns the retry delay and how many identical runs preceded it. */
export function noteSnapshotRunForBackoff(result: SnapshotRunResult): { delayMs: number; repeats: number } {
    const signature = snapshotFailureSignature(result);
    _snapshotFailureRepeats = signature !== null && signature === _snapshotFailureSignature ? _snapshotFailureRepeats + 1 : 0;
    _snapshotFailureSignature = signature;
    const index = Math.min(_snapshotFailureRepeats, SNAPSHOT_RECOVERY_BACKOFF_MS.length - 1);
    return { delayMs: SNAPSHOT_RECOVERY_BACKOFF_MS[index], repeats: _snapshotFailureRepeats };
}

function runBootSnapshotCatchUp(): Promise<void> {
    return runBackgroundWork(runBootSnapshotCatchUpCore).then(() => undefined);
}

/** One boot/recovery catch-up pass (exported so tests drive the real entry point). */
export async function runBootSnapshotCatchUpCore(): Promise<void> {
    let staleMarkerExists = false;
    try {
        const marker = await readSnapshotSuccessMarker();
        if (isSnapshotMarkerFresh(marker)) {
            console.log(`[cron-scheduler] backup freshness ok; last complete run ${new Date(marker!.completedAt).toISOString()}.`);
            return;
        }
        staleMarkerExists = !!marker;
        console.warn('[cron-scheduler] no complete snapshot run in the last 26h; starting boot catch-up.');
    } catch (err) {
        // A deploy's container swap can refuse this one read (EMAXCONNSESSION:
        // the old container still holds its pooler sessions). Unknown is not
        // stale: on 2026-11-23 that refusal ran a full snapshot pass against the
        // full pool although the nightly had run 22 h earlier. Read again on the
        // recovery retry; the pass still runs then if the marker really is stale.
        if (startupFailureKind(err) === 'transient') {
            console.warn('[cron-scheduler] backup marker read deferred (storage busy); retrying in 5 min:', (err as Error).message);
            scheduleSnapshotRecoveryRetry();
            return;
        }
        console.error('[cron-scheduler] backup marker read failed; attempting boot catch-up:', (err as Error).message);
    }

    try {
        // This guard serializes recovery across replicas. Version the name to
        // leave behind the old 50m lease held by a stopped deployment.
        const recovery = await withScheduledJobLease(
            'snapshot-recovery-v2',
            async () => {
                const normal = await withScheduledJobLease(
                    'snapshot',
                    () => runSnapshotSaves(NIGHTLY_BUDGET_MS),
                    { ttlSec: LEASE_TTL.snapshot, holdUntilExpiryOnSuccess: true, holdUntilExpiryWhen: (result) => result.ok },
                );
                if (normal.acquired) return normal.value;
                // An older worker may have kept the 20h snapshot lease after
                // an incomplete run. An existing stale marker proves that no
                // complete backup was published, so recover under this guard
                // without deleting the older worker's lease.
                if (!staleMarkerExists) return null;
                return runSnapshotSaves(NIGHTLY_BUDGET_MS);
            },
            {
                ttlSec: SNAPSHOT_RECOVERY_LEASE_SEC,
                holdUntilExpiryOnSuccess: true,
                holdUntilExpiryWhen: (result) => result?.ok === true,
            },
        );
        if (!recovery.acquired || !recovery.value) {
            console.log('[cron-scheduler] snapshot recovery deferred; retrying in 5 min.');
            scheduleSnapshotRecoveryRetry();
            return;
        }
        const result = recovery.value;
        const backoff = noteSnapshotRunForBackoff(result);
        console.log(`[cron-scheduler] boot catch-up: ${result.snapshotted} saved, ${result.skipped} skipped (${result.unchanged} unchanged), ${result.failed.length} failed (${result.processed}/${result.total}, ${result.elapsedMs}ms${result.truncated ? ', TRUNCATED' : ''}${result.emptyKeyspace ? ', EMPTY KEYSPACE' : ''}${result.writeOutage ? ', WRITE OUTAGE' : ''}${result.healthMarkerFailed ? ', MARKER WRITE FAILED' : ''}); ${result.ok ? 'healthy' : 'UNHEALTHY'}.`);
        if (!result.ok) {
            if (result.failed.length > 0) {
                const same = backoff.repeats > 0 ? `the same ${result.failed.length} save(s) as the last ${backoff.repeats} run(s)` : `${result.failed.length} save(s)`;
                console.warn(`[cron-scheduler] snapshot recovery retry in ${Math.round(backoff.delayMs / 60_000)} min; failing on ${same}: ${formatKeySample(result.failed)}`);
            }
            scheduleSnapshotRecoveryRetry(backoff.delayMs);
        }
    } catch (err) {
        console.error('[cron-scheduler] boot catch-up threw:', (err as Error).message);
        scheduleSnapshotRecoveryRetry();
    }
}

function fire(): Promise<void> {
    return runBackgroundWork(fireCore).then(() => undefined);
}

/**
 * Durable completion marker, keyed by the UTC date the pass started.
 * Only the snapshot and the village-war day used to catch up after a
 * restart across 03:00; ranked rollover, Kage inactivity, elder elections,
 * clan-war campaign payouts, the guest sweep and the era pass waited a whole
 * day. Job leases still govern retry/deduplication. A skipped lease cannot
 * prove completion, and a start-only marker must never suppress catch-up.
 */
export const DAILY_PASS_MARKER_TTL_SEC = 3 * 24 * 60 * 60;
export function dailyPassMarkerKey(now: number): string {
    return `cron:daily-pass:${new Date(now).toISOString().slice(0, 10)}`;
}
/** True once today's 03:00 UTC has passed without a completed pass. */
export function dailyPassDue(now: number, marker: unknown): boolean {
    const d = new Date(now);
    const completedAt = (marker as { completedAt?: unknown } | null)?.completedAt;
    const completed = typeof completedAt === 'number' && Number.isFinite(completedAt) && completedAt > 0;
    return now >= Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), TARGET_UTC_HOUR) && !completed;
}

/** Boot check: run the daily pass now if this process came up after a missed 03:00. */
export async function fireDailyPassCatchUp(now: number = Date.now()): Promise<boolean> {
    if (scheduledJobsDisabled()) return false;
    let marker: unknown;
    try { marker = await kv.get(dailyPassMarkerKey(now)); } catch { return false; }
    if (!dailyPassDue(now, marker)) return false;
    console.warn('[cron-scheduler] the 03:00 UTC daily pass has not run today; catching up now.');
    await fire();
    return true;
}

async function fireCore(): Promise<void> {
    const startedAt = Date.now();
    let completed = true;
    // A held lease can mean another process is still running (or died).
    // Only a result from this pass proves that job completed successfully.
    const dailyJob = async <T>(name: string, ttl: number, run: () => Promise<T>, healthy?: (value: T) => boolean): Promise<T | null> => {
        try {
            const result = await runLeasedJob(name, ttl, run, healthy);
            if (result === null || (healthy && !healthy(result))) completed = false;
            return result;
        } catch (error) { completed = false; throw error; }
    };
    if (process.env.DISABLE_SNAPSHOT_CRON !== '1') {
        try {
            const r = await dailyJob('snapshot', LEASE_TTL.snapshot, () => runSnapshotSaves(NIGHTLY_BUDGET_MS), (result) => result.ok);
            if (!r) {
                // Another process owns this invocation.
            } else if (r.emptyKeyspace) {
                console.error('[cron-scheduler] snapshot run found ZERO saves — check DATABASE_URL / SUPABASE_POSTGRES_URL.');
            } else {
                noteSnapshotRunForBackoff(r);
                console.log(`[cron-scheduler] snapshot run: ${r.snapshotted} saved, ${r.skipped} skipped (${r.unchanged} unchanged), ${r.failed.length} failed (${r.processed}/${r.total}, ${r.elapsedMs}ms${r.truncated ? ', TRUNCATED' : ''})${r.failed.length ? `: ${formatKeySample(r.failed)}` : '.'}`);
            }
        } catch (err) {
            console.error('[cron-scheduler] snapshot run threw:', (err as Error).message);
        }
    }
    // Ranked-season rollover on the same daily tick. It self-checks the season
    // clock and no-ops (`pending`) until the ~30-day window expires, so running
    // it nightly just means the rollover fires within 24h of the month ending.
    try {
        // A failure is returned, not thrown, and it can leave the season gate
        // CLOSED (ranked refuses every match). Release the lease so a restart
        // or the admin force can resume it, and say so: it used to log nothing.
        const s = await dailyJob('ranked-rollover', LEASE_TTL.rankedRollover, () => runRankedSeasonRollover(), (result) => result.ok !== false);
        if (s && s.ok === false) {
            console.error(`[cron-scheduler] ranked-season rollover FAILED (ranked admission may stay closed until it resumes): ${s.error ?? 'unknown'}`);
        } else if (s?.action === 'rolled-over') {
            console.log(`[cron-scheduler] ranked season ${s.seasonId} → ${s.nextSeasonId}: champion=${s.playerChampion ?? '—'} pet=${s.petChampion ?? '—'}, ${s.resetCount} reset, ${s.rewardedCount} rewarded.`);
        } else if (s?.action === 'initialized') {
            console.log(`[cron-scheduler] ranked season ${s.seasonId} initialised.`);
        }
    } catch (err) {
        console.error('[cron-scheduler] ranked-season rollover threw:', (err as Error).message);
    }
    // Weekly Clan Boss Gauntlet: spawn the week's boss (once) + settle/reward any
    // ended week. Default on; the canonical core kill switch makes it a no-op.
    try {
        const cb = await dailyJob(clanBossLeaseName(), LEASE_TTL.clanBoss, () => runClanBossWeekly());
        if (cb && cb.enabled && (cb.spawned || cb.settled.length)) {
            console.log(`[cron-scheduler] clan boss: ${cb.spawned ? `spawned ${cb.spawned}` : 'no spawn'}${cb.settled.length ? `, settled ${cb.settled.join(', ')}` : ''}.`);
        }
    } catch (err) {
        console.error('[cron-scheduler] clan-boss weekly threw:', (err as Error).message);
    }
    // Village War Map daily pass (WR accrual + structure upkeep + merc-lease
    // expiry + seals + stores). Default on; the canonical Sector Map kill switch
    // makes it a no-op. An unfinished day is retried by the catch-up tick.
    try {
        const w = await runLeasedVillageWarDailyPass();
        if (villageWarMapEnabled() && (!w || !w.complete)) completed = false;
        if (w) logVillageWarDailyResult('pass', w);
    } catch (err) {
        completed = false;
        console.error('[cron-scheduler] village-war daily pass threw:', (err as Error).message);
    }
    // Council reads/actions also catch up immediately at the exact 30-day boundary.
    try { await dailyJob('elder-elections', LEASE_TTL.kageInactivity, () => runElderElections()); }
    catch (err) { console.error('[cron-scheduler] elder elections failed:', (err as Error).message); }
    // An ABSENT Kage loses the seat: close any reign whose Kage has not
    // autosaved in 10 days and leave the seat open (fail-safe on unreadable saves).
    try {
        const k = await dailyJob('kage-inactivity', LEASE_TTL.kageInactivity, () => runKageInactivityPass(), result => !result.results.some(village => village.outcome === 'skipped-unreadable'));
        if (k && k.dethroned.length > 0) {
            console.log(`[cron-scheduler] kage inactivity pass: seat declared open in ${k.dethroned.join(', ')}.`);
        }
    } catch (err) {
        console.error('[cron-scheduler] kage inactivity pass threw:', (err as Error).message);
    }
    // Close clan-war campaigns whose clock ran out and pay what they owe. Only a
    // participant's read used to do this, so a campaign nobody reopened never
    // paid, and stopped being payable 60 days after it ended.
    try {
        const cw = await dailyJob('clan-war-campaign-sweep', LEASE_TTL.clanWarCampaignSweep, () => runClanWarCampaignSweep(), result => result.failures.length === 0);
        if (cw && (cw.reconciled.length > 0 || cw.failures.length > 0)) {
            console.log(`[cron-scheduler] clan-war campaign sweep: reconciled ${cw.reconciled.length} of ${cw.scanned}${cw.failures.length ? `, ${cw.failures.length} failures` : ''}.`);
            if (cw.failures.length) console.warn(`[cron-scheduler] clan-war campaign sweep failures: ${cw.failures.slice(0, 5).join('; ')}`);
        }
    } catch (err) {
        console.error('[cron-scheduler] clan-war campaign sweep threw:', (err as Error).message);
    }
    // Reclaim abandoned guest accounts, as the privacy policy promises. Deletes by
    // default; GUEST_SWEEP_ENABLED=0 makes it report only. Only credential-less
    // guests (no password, no Google link) are ever in scope.
    try {
        const g = await dailyJob('guest-sweep', LEASE_TTL.guestSweep, () => runGuestSweep(), result => result.failures.length === 0);
        if (g && (g.expired.length > 0 || g.failures.length > 0)) {
            console.log(`[cron-scheduler] guest sweep${g.enabled ? '' : ' (DRY RUN — GUEST_SWEEP_ENABLED=0)'}: ${g.expired.length}/${g.guests} guests expired of ${g.scanned} accounts${g.failures.length ? `, ${g.failures.length} failures` : ''}.`);
            if (g.failures.length) console.warn(`[cron-scheduler] guest sweep failures: ${g.failures.slice(0, 5).join('; ')}`);
        }
    } catch (err) {
        console.error('[cron-scheduler] guest sweep threw:', (err as Error).message);
    }
    // Era milestone pass (Legacy system). No-op unless ENABLE_LEGACY=1. Covers
    // the case where the credited trigger fired BEFORE the server-wide
    // milestones finished — the recorded finisher keeps their credit.
    try {
        const e = await dailyJob('era-daily', LEASE_TTL.era, () => runEraDailyPass(), result => result.complete);
        if (e && !e.complete) console.warn('[cron-scheduler] era pass incomplete; unlock checks or effects need retry.');
        if (e && e.enabled && e.unlocked.length > 0) {
            console.log(`[cron-scheduler] era pass UNLOCKED: ${e.unlocked.join(', ')}`);
        }
    } catch (err) {
        console.error('[cron-scheduler] era pass threw:', (err as Error).message);
    }
    // Cinderhold (the NPC village): follow the top players' level and cool the
    // aggression meter. Pays nothing; DISABLE_NPC_VILLAGE=1 stops it.
    if (process.env.DISABLE_NPC_VILLAGE !== '1') {
        try {
            const n = await dailyJob('npc-village-daily', LEASE_TTL.npcVillage, async () => {
                const scaling = await refreshNpcVillageScaling();
                await decayNpcAggression();
                const seed = await seedNpcVillage(Date.now(), (slug) => isNpcPossessed(slug));
                // A War-Ready village gets a war PROPOSAL; nothing starts until
                // an admin approves it (api/_npc-village-war.ts).
                const war = await proposeNpcWar().catch((err) => ({ skipped: `error: ${(err as Error).message}` }));
                // Its clans never start a clan war (owner ruling 2026-11-10);
                // player clans declare on them through the normal declare.
                return { scaling, seed, war };
            }, (r) => r.seed.failures.length === 0);
            if (n) console.log(`[cron-scheduler] Cinderhold base level ${n.scaling.baseLevel} (target ${n.scaling.target}, ${n.scaling.sample} players sampled); ${n.seed.seeded.length} seeded, ${n.seed.rescaled.length} rescaled, ${n.seed.skipped.length} under admin control.`);
            if (n && 'proposal' in n.war) console.log(`[cron-scheduler] Cinderhold proposes a sector war on Sector ${n.war.proposal.sector} (${n.war.proposal.village}); awaiting admin approval.`);
            if (n?.seed.failures.length) console.warn(`[cron-scheduler] Cinderhold seed failures: ${n.seed.failures.slice(0, 5).join('; ')}`);
            if (n?.seed.warnings.length) console.warn(`[cron-scheduler] Cinderhold seed warnings: ${n.seed.warnings.slice(0, 5).join('; ')}`);
        } catch (err) {
            console.error('[cron-scheduler] Cinderhold daily pass threw:', (err as Error).message);
        }
    }
    if (completed) {
        await kv.set(dailyPassMarkerKey(startedAt), { startedAt, completedAt: Date.now() }, { ex: DAILY_PASS_MARKER_TTL_SEC })
            .catch((err) => console.error('[cron-scheduler] daily pass marker write failed:', (err as Error).message));
    }
}

/**
 * Start the in-process jobs. The settlement scanner is independent of the
 * snapshot-specific kill switch; DISABLE_SCHEDULED_JOBS remains the global
 * stop. Timers are unref'd so they never hold the process open on their own.
 */
// The five 5-minute sweeps used to make their first pass at listen time, while
// /health was already green and the post-deploy reconnect wave (save pulls,
// battle-lock checks) was landing on the same 15-connection pool. Their first
// pass now follows boot by 20-60 s, one at a time. That is well under one tick,
// so the worst-case delay of a settlement barely moves.
const BOOT_SWEEP_STAGGER_MS = { settlement: 20_000, clanBossParty: 30_000, territoryLifecycle: 40_000, sectorWar: 50_000, coastLand: 60_000 } as const;
const _bootSweepTimeouts: ReturnType<typeof setTimeout>[] = [];
function afterBoot(delayMs: number, run: () => void): void {
    const timer = setTimeout(() => {
        const at = _bootSweepTimeouts.indexOf(timer);
        if (at >= 0) _bootSweepTimeouts.splice(at, 1);
        run();
    }, delayMs);
    timer.unref?.();
    _bootSweepTimeouts.push(timer);
}

export function startSnapshotCron(): void {
    if (scheduledJobsDisabled()) {
        console.log('[cron-scheduler] all scheduled jobs disabled via DISABLE_SCHEDULED_JOBS=1');
        return;
    }
    if (!spriteDispatchInterval && process.env.AVATAR_MODEL_DISPATCH_ENABLED==='1') {
        const tick = () => void tickSpriteDispatch().catch(() => console.warn('[avatar-model] Queue check unavailable'));
        spriteDispatchInterval=setInterval(tick,60_000);
        spriteDispatchInterval.unref();
        tick();
    }
    if(!spriteCleanupInterval && process.env.AVATAR_MODEL_CLEANUP_ENABLED==='1') {
        const tick=()=>void runBackgroundWork(tickModelCleanup)
            .catch(()=>console.warn('[avatar-model] Private cleanup check unavailable'));
        spriteCleanupInterval=setInterval(tick,60_000);
        spriteCleanupInterval.unref();
        tick();
    }
    if (!_kageClockInterval) {
        const tick = async () => {
            if (_kageClockRunning) return;
            _kageClockRunning = true;
            try { await runBackgroundWork(runKageChallengeClocks); }
            catch (error) { console.warn('[cron-scheduler] Kage clocks:', String(error)); }
            finally { _kageClockRunning = false; }
        };
        _kageClockInterval = setInterval(() => void tick(), KAGE_CLOCK_TICK_MS);
        _kageClockInterval.unref?.();
        void tick();
    }
    if (!_settlementInterval) {
        if (process.env.DISABLE_SETTLEMENT_RECONCILIATION !== '1') {
            _settlementInterval = setInterval(() => void fireSettlementReconciliation(), SETTLEMENT_RECONCILIATION_TICK_MS);
            _settlementInterval.unref?.();
            afterBoot(BOOT_SWEEP_STAGGER_MS.settlement, () => void fireSettlementReconciliation(true));
        } else {
            console.log('[cron-scheduler] durable-settlement reconciliation disabled via DISABLE_SETTLEMENT_RECONCILIATION=1');
        }
    }
    if (!_clanBossPartySweepInterval) {
        _clanBossPartySweepInterval = setInterval(() => void fireClanBossPartySweep(), CLAN_BOSS_PARTY_SWEEP_TICK_MS);
        _clanBossPartySweepInterval.unref?.();
        afterBoot(BOOT_SWEEP_STAGGER_MS.clanBossParty, () => void fireClanBossPartySweep());
    }
    if (!_catacombsSweepInterval) {
        // One small row read a minute when no run is open.
        _catacombsSweepInterval = setInterval(() => void fireCatacombsSweep(), CATACOMBS_SWEEP_TICK_MS);
        _catacombsSweepInterval.unref?.();
    }
    if (!_worldBossSettleSweepInterval) {
        _worldBossSettleSweepInterval = setInterval(() => void fireWorldBossSettleSweep(), WORLD_BOSS_SETTLE_SWEEP_TICK_MS);
        _worldBossSettleSweepInterval.unref?.();
    }
    if (!_territoryLifecycleInterval) {
        _territoryLifecycleInterval = setInterval(() => void fireTerritoryLifecycleSweep(), TERRITORY_LIFECYCLE_TICK_MS);
        _territoryLifecycleInterval.unref?.();
        afterBoot(BOOT_SWEEP_STAGGER_MS.territoryLifecycle, () => void fireTerritoryLifecycleSweep());
    }
    if (!_sectorWarSettleInterval) {
        _sectorWarSettleInterval = setInterval(() => void fireSectorWarSettlement(), SECTOR_WAR_SETTLE_TICK_MS);
        _sectorWarSettleInterval.unref?.();
        afterBoot(BOOT_SWEEP_STAGGER_MS.sectorWar, () => void fireSectorWarSettlement());
    }
    if (!_coastLandSettleInterval) {
        _coastLandSettleInterval = setInterval(() => void fireCoastLandSettlement(), COAST_LAND_SETTLE_TICK_MS);
        _coastLandSettleInterval.unref?.();
        afterBoot(BOOT_SWEEP_STAGGER_MS.coastLand, () => void fireCoastLandSettlement());
    }
    if (!_coastHillInterval) {
        _coastHillInterval = setInterval(() => void tickCoastHills(), COAST_HILL_TICK_MS);
        _coastHillInterval.unref?.();
    }
    if (!_villageWarCatchUpInterval) {
        _villageWarCatchUpInterval = setInterval(() => void fireVillageWarDailyCatchUp(), VILLAGE_WAR_CATCHUP_TICK_MS);
        _villageWarCatchUpInterval.unref?.();
        // A restart across 03:00 UTC used to skip the village-war day outright;
        // the first check follows boot closely.
        _villageWarCatchUpBootTimeout = setTimeout(() => {
            _villageWarCatchUpBootTimeout = null;
            void fireVillageWarDailyCatchUp();
        }, VILLAGE_WAR_CATCHUP_BOOT_DELAY_MS);
        _villageWarCatchUpBootTimeout.unref?.();
    }
    if (!_battleLapseInterval) {
        _battleLapseInterval = setInterval(() => void fireBattleLapseSweep(), BATTLE_LAPSE_TICK_MS);
        _battleLapseInterval.unref?.();
        // First pass a minute after boot: a deploy's restart is the classic way
        // for fights to be left behind, and the sweep is cheap.
        _battleLapseBootTimeout = setTimeout(() => {
            _battleLapseBootTimeout = null;
            void fireBattleLapseSweep();
        }, 60_000);
        _battleLapseBootTimeout.unref?.();
    }
    if (!_rankedSettlementInterval) {
        if (process.env.DISABLE_RANKED_SETTLEMENT_SWEEP !== '1') {
            _rankedSettlementInterval = setInterval(() => void fireRankedSettlementSweep(), RANKED_SETTLEMENT_TICK_MS);
            _rankedSettlementInterval.unref?.();
            // A restart mid-saga is exactly what strands a ranked settlement,
            // so the first pass (with discovery) follows boot closely.
            _rankedSettlementBootTimeout = setTimeout(() => {
                _rankedSettlementBootTimeout = null;
                void fireRankedSettlementSweep();
            }, RANKED_SETTLEMENT_BOOT_DELAY_MS);
            _rankedSettlementBootTimeout.unref?.();
        } else {
            console.log('[cron-scheduler] ranked settlement sweep disabled via DISABLE_RANKED_SETTLEMENT_SWEEP=1');
        }
    }
    if (!_currencyLedgerSweepInterval) {
        if (process.env.DISABLE_CURRENCY_LEDGER_SWEEP !== '1') {
            _currencyLedgerSweepInterval = setInterval(() => void fireCurrencyLedgerSweep(), CURRENCY_LEDGER_SWEEP_TICK_MS);
            _currencyLedgerSweepInterval.unref?.();
            _currencyLedgerSweepBootTimeout = setTimeout(() => {
                _currencyLedgerSweepBootTimeout = null;
                void fireCurrencyLedgerSweep();
            }, CURRENCY_LEDGER_SWEEP_BOOT_DELAY_MS);
            _currencyLedgerSweepBootTimeout.unref?.();
        } else {
            console.log('[cron-scheduler] currency ledger sweep disabled via DISABLE_CURRENCY_LEDGER_SWEEP=1');
        }
    }
    const snapshotDisabled = process.env.DISABLE_SNAPSHOT_CRON === '1';
    if (snapshotDisabled) {
        console.log('[cron-scheduler] save-snapshot cron disabled via DISABLE_SNAPSHOT_CRON=1');
    }
    if (!snapshotDisabled && !_snapshotRecoveryInterval) {
        _snapshotRecoveryInterval = setInterval(() => void runBootSnapshotCatchUp(), SNAPSHOT_RECOVERY_TICK_MS);
        _snapshotRecoveryInterval.unref?.();
    }
    if (_timeout || _interval) return;
    // NOTE: ranked seasons do NOT auto-start — an admin starts them from the
    // Admin Panel (/api/admin/ranked-season). The daily fire() still calls the
    // rollover, which no-ops ('inactive') until a season has been started.
    const delay = msUntilNextTargetHour(Date.now());
    _timeout = setTimeout(() => {
        void fire();
        _interval = setInterval(() => void fire(), DAY_MS);
        _interval.unref?.();
    }, delay);
    _timeout.unref?.();
    // If the process was down across 03:00 UTC, do not wait until tomorrow.
    // The durable marker proves freshness and the distributed 20h job lease
    // keeps restarts or a second scheduler from creating duplicate daily copies.
    if (!snapshotDisabled) void runBootSnapshotCatchUp();
    // Cinderhold: on a fresh server (or after a reset) the 30 NPC accounts do not
    // exist yet. Seed once at boot when any is missing; the daily pass rescales.
    if (process.env.DISABLE_NPC_VILLAGE !== '1') {
        // Its eight sectors belong to it on the war map (idempotent: a sector
        // someone captured keeps its owner).
        void seedNpcVillageTerritory()
            .then((r) => { if (r.seeded) console.log(`[cron-scheduler] Cinderhold territory: ${r.seeded} sector${r.seeded === 1 ? '' : 's'} seeded.`); })
            .catch((err) => console.error('[cron-scheduler] Cinderhold territory seed threw:', (err as Error).message));
        // The thirty accounts: one batched read, retried through startup
        // recovery like the Clan Boss and territory boot jobs
        // (api/_startup-initialization.ts initializeNpcVillage).
        void startNpcVillageInitialization();
    }
    // Village War mercenary auto-snipe — a frequent tick so active merc bands hunt
    // low-HP enemy defenders on their own. The Sector Map kill switch makes it a no-op.
    _mercInterval = setInterval(() => {
        void runLeasedJob('merc-auto', LEASE_TTL.mercAuto, () => runMercAutoDeploy())
            .then((r) => { if (r && r.enabled && r.deployed > 0) console.log(`[cron-scheduler] merc auto-snipe: ${r.deployed} deployed.`); })
            .catch((err) => console.error('[cron-scheduler] merc auto-snipe threw:', (err as Error).message));
        // Cinderhold's war party presses its sector wars on the same beat
        // (api/_npc-war-party.ts). A no-op with no Cinderhold war, or with
        // DISABLE_NPC_VILLAGE / the Sector Map switch off.
        void runLeasedJob('npc-war-party', LEASE_TTL.npcWarParty, () => runNpcWarParty())
            .then((r) => { if (r && r.length) console.log(`[cron-scheduler] Cinderhold war party: ${r.length} strike${r.length === 1 ? '' : 's'}.`); })
            .catch((err) => console.error('[cron-scheduler] Cinderhold war party threw:', (err as Error).message));
    }, MERC_TICK_MS);
    _mercInterval.unref?.();
    // Kick the clan-boss weekly pass once on boot so the current week's boss is live
    // immediately (rather than dark until the next 03:00 tick). The core kill switch
    // makes it a no-op; NX guards ensure it never double-spawns.
    void startClanBossInitialization();
    // A restart across 03:00 UTC ran none of the daily jobs until the next day.
    _dailyPassCatchUpBootTimeout = setTimeout(() => {
        _dailyPassCatchUpBootTimeout = null;
        void fireDailyPassCatchUp().catch((err) => console.error('[cron-scheduler] daily pass catch-up threw:', (err as Error).message));
    }, DAILY_PASS_CATCHUP_BOOT_DELAY_MS);
    _dailyPassCatchUpBootTimeout.unref?.();
    console.log(`[cron-scheduler] daily jobs scheduled in ${Math.round(delay / 60000)} min (03:00 UTC).`);
}

/** Stop the scheduler (tests / graceful shutdown). */
export function stopSnapshotCron(): void {
    if (spriteDispatchInterval) { clearInterval(spriteDispatchInterval); spriteDispatchInterval=null; }
    if (spriteCleanupInterval) { clearInterval(spriteCleanupInterval); spriteCleanupInterval=null; }
    if (_kageClockInterval) { clearInterval(_kageClockInterval); _kageClockInterval = null; }
    if (_timeout) { clearTimeout(_timeout); _timeout = null; }
    if (_interval) { clearInterval(_interval); _interval = null; }
    if (_mercInterval) { clearInterval(_mercInterval); _mercInterval = null; }
    if (_settlementInterval) { clearInterval(_settlementInterval); _settlementInterval = null; }
    if (_clanBossPartySweepInterval) { clearInterval(_clanBossPartySweepInterval); _clanBossPartySweepInterval = null; }
    if (_territoryLifecycleInterval) { clearInterval(_territoryLifecycleInterval); _territoryLifecycleInterval = null; }
    if (_catacombsSweepInterval) { clearInterval(_catacombsSweepInterval); _catacombsSweepInterval = null; }
    if (_worldBossSettleSweepInterval) { clearInterval(_worldBossSettleSweepInterval); _worldBossSettleSweepInterval = null; }
    if (_sectorWarSettleInterval) { clearInterval(_sectorWarSettleInterval); _sectorWarSettleInterval = null; }
    if (_coastLandSettleInterval) { clearInterval(_coastLandSettleInterval); _coastLandSettleInterval = null; }
    if (_coastHillInterval) { clearInterval(_coastHillInterval); _coastHillInterval = null; }
    for (const timer of _bootSweepTimeouts.splice(0)) clearTimeout(timer);
    if (_villageWarCatchUpInterval) { clearInterval(_villageWarCatchUpInterval); _villageWarCatchUpInterval = null; }
    if (_villageWarCatchUpBootTimeout) { clearTimeout(_villageWarCatchUpBootTimeout); _villageWarCatchUpBootTimeout = null; }
    if (_dailyPassCatchUpBootTimeout) { clearTimeout(_dailyPassCatchUpBootTimeout); _dailyPassCatchUpBootTimeout = null; }
    if (_battleLapseInterval) { clearInterval(_battleLapseInterval); _battleLapseInterval = null; }
    if (_battleLapseBootTimeout) { clearTimeout(_battleLapseBootTimeout); _battleLapseBootTimeout = null; }
    if (_rankedSettlementInterval) { clearInterval(_rankedSettlementInterval); _rankedSettlementInterval = null; }
    if (_rankedSettlementBootTimeout) { clearTimeout(_rankedSettlementBootTimeout); _rankedSettlementBootTimeout = null; }
    if (_currencyLedgerSweepInterval) { clearInterval(_currencyLedgerSweepInterval); _currencyLedgerSweepInterval = null; }
    if (_currencyLedgerSweepBootTimeout) { clearTimeout(_currencyLedgerSweepBootTimeout); _currencyLedgerSweepBootTimeout = null; }
    if (_snapshotRecoveryInterval) { clearInterval(_snapshotRecoveryInterval); _snapshotRecoveryInterval = null; }
    if (_snapshotRecoveryRetryTimeout) { clearTimeout(_snapshotRecoveryRetryTimeout); _snapshotRecoveryRetryTimeout = null; }
    // Running jobs clear their own flags when they actually finish. Clearing
    // these here could admit a duplicate if the scheduler is restarted while
    // its preceding invocation is still draining.
}
