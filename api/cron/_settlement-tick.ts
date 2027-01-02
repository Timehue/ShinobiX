import { runSettlementReconciliation } from './_settlement-reconciliation.js';
import { recoverExpiredExchangeAuctions, recoverPendingExchangeListings } from '../festival/_exchange.js';
import { recoverPendingMentorSettlements } from '../clan/_mentor-settlement.js';
import { recoverPendingPlayerTrades } from '../player/_trade-settlement.js';
import { logTickFailure, withScheduledJobLease } from './_job-lease.js';

// A recovery worker needs the settlement pass without registering or loading the other jobs.
const LEASE_SECONDS = 4 * 60;
let _settlementScanRunning = false;
// Keep legacy scan and mentor discovery pending across missed leases and transient storage failures.
let _settlementLegacyScanPending = true;

/** Run a single leased pass over transactions that may have been interrupted. */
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
            { ttlSec: LEASE_SECONDS, holdUntilExpiryOnSuccess: true },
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
