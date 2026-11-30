import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { safeLogValue } from '../_safe-log.js';
import { inspectCurrencyLedger, isPlayerSaveName, reconcileCurrencyLedger } from '../cron/_currency-ledger-sweep.js';
import { readEconomySnapshot } from '../_economy.js';
import { readEconomyTxSnapshot } from '../_economy-tx.js';
import { readWarEcoSnapshot } from '../_war-telemetry.js';
import { WAR_VILLAGES } from '../_war-map-sectors.js';
import { readCurrencyLedgerTelemetry } from '../_currency-ledger.js';

// Admin-only economy telemetry reader (docs/economy-telemetry-plan.md).
//
// Surfaces the running created/destroyed aggregates per currency (faucet-vs-sink
// / inflation), a slice of the recent currency-delta transactions, and the
// duplicate-txnId anomaly flag. Also folds in the Village-War economy snapshot
// (WR + treasury-seal faucet-vs-sink, tax split, maintenance, dormancy per
// village — plan §8). Read-only, admin-gated.
//
// The 2026-10 rebalance adds three report-only sections from api/_economy.ts:
// `today` (per-source counters), `players` (PvP purse percentiles, the exploit
// alarm, FS earned and sink participation per player) and `exchange` (the
// Exchange FS / BC / AS medians, the black-market loop product and dial signal,
// and gift-priced resource lots for anti-RMT review). None of them acts on
// its own; the owner reads them. `recent` holds at most MAX_ECON_TXNS (1,000).
//
//   GET /api/admin/economy?limit=200   (x-admin-password header)
//   → 200 { aggregates, recent, duplicateTxnIds, today, players, exchange, war, currencyLedger }
//
//   POST /api/admin/economy { action: 'inspect-currency-ledger', name }  → 200 { ledger }
//   POST /api/admin/economy { action: 'repair-currency-ledger', name }   → 200 { before, outcome, after }
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-economy', 60, 60_000)) return;

    const body = typeof req.body === 'string'
        ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
        : (req.body ?? {});
    // The currency-ledger operator path (step 4 of the cutover runbook). Once
    // the gate is enforced, a `divergent` account's money writes are refused
    // and the sweep holds its row instead of repairing it; this is how a person
    // releases one, without a deploy. `inspect` is read-only. `repair` rebuilds
    // the ledger row from the save (the save's balances win, as they did while
    // the gate was report-only), under the save's lock, asserting that save in
    // the same transaction. It never writes the save itself.
    const action = typeof body?.action === 'string' ? body.action : '';
    if (action === 'inspect-currency-ledger' || action === 'repair-currency-ledger') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
        res.setHeader('Cache-Control', 'no-store');
        const name = safeName(String(body?.name ?? ''));
        if (!name || !isPlayerSaveName(name)) return res.status(400).json({ error: 'A player name is required.' });
        const before = await inspectCurrencyLedger(name);
        if (action === 'inspect-currency-ledger') return res.status(200).json({ ok: true, ledger: before });
        let outcome;
        try {
            outcome = await reconcileCurrencyLedger(name, { gateEnforced: false });
        } catch (error) {
            // The save lock is taken fail-closed: a busy save is a retry, not a 500.
            console.warn('[admin-economy] currency ledger repair deferred', safeLogValue(name), safeLogValue((error as Error)?.message ?? String(error)));
            return res.status(503).json({ error: 'That save is busy. Try again in a moment.', retryable: true, ledger: before });
        }
        console.warn('[admin-economy] currency ledger repaired by an admin', safeLogValue(name),
            safeLogValue(JSON.stringify({ before: { status: before.status, mismatched: before.mismatched }, outcome })));
        return res.status(200).json({ ok: true, before, outcome, after: await inspectCurrencyLedger(name) });
    }

    const limit = Math.max(1, Math.min(Number(req.query?.limit ?? body?.limit ?? 200) || 200, 5000));

    const snapshot = await readEconomySnapshot(limit);
    const economyTx = await readEconomyTxSnapshot(limit);
    // Village-War economy telemetry (Phase 8) — per-village WR/seal faucet-vs-sink,
    // tax split, maintenance, dormancy. Empty until the campaign has activity.
    const war = await readWarEcoSnapshot(WAR_VILLAGES, limit);
    // Currency-ledger cutover evidence (docs/runbooks/currency-ledger-cutover.md):
    // the last eight days of each counted ledger event.
    const currencyLedger = await readCurrencyLedgerTelemetry(8);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, ...snapshot, economyTx, war, currencyLedger });
}
