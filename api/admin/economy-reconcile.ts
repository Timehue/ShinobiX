import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { cors, safeName } from '../_utils.js';
import { completeEconomyTx, economyTxKey, type EconomyTxRecord } from '../_economy-tx.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { recordEconomyTxn, type EconCurrency } from '../_economy.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { resumeSaveDebitSaga, SaveDebitRefusal } from '../_save-debit-saga.js';
import { settlementFingerprint, settlementTransactionId } from '../_durable-settlement.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { SAVE_DEBIT_SAGAS } from '../_save-debit-kinds.js';
import { BOUNTY_KEY, normalizeBoard, type BountyBoard } from '../pvp/_bounty.js';
import { sweepPendingBountyClaims } from '../pvp/_bounty-claim.js';
import { reconcilePlayerTrade } from '../player/_trade-settlement.js';
import { reconcileResourceAdmission } from '../world/_resource-reconcile.js';

function num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}

/** Journal kinds whose `needs-reconcile` state means "refund the stake", and the currency staked. */
const LEGACY_STAKE_REFUNDS: Readonly<Record<string, string>> = {
    'hollow-gate-unlock': 'honorSeals',
    'kage-challenge-declare': 'ryo',
};

/*
 * /api/admin/economy-reconcile - POST
 *
 * Admin-only one-shot reconciliation for known economy transactions that failed
 * after the debit side landed. Supports:
 *   - { txId } for a retry-safe save->shared settlement (api/_save-debit-saga.ts:
 *     shrine offerings, bounty placements, clan and village treasury
 *     donations). It runs the same idempotent credit step the player's own
 *     retry would, so it can never credit twice; an unprovable one is reported,
 *     not guessed. Find ids under `economyTx.stuck` in GET /api/admin/economy.
 *   - { txId } for clan territory War Supply collection records and the two
 *     stake refunds (`state: needs-reconcile`): the Hollow Gate unlock's Honor
 *     Seals and the Kage declaration's ryo. A refund writes a receipt, so
 *     reconciling the same journal twice pays once.
 *   - { bountyClaims: true } to finish every bounty payout left pending on the
 *     board (api/pvp/_bounty-claim.ts), each exactly once.
 *   - { txId } for a `player-trade` journal: a trade interrupted between its
 *     debit and its credit. It is finished from the receipts its writes left in
 *     both saves, exactly as a retry of the player's own nonce would finish it
 *     (api/player/_trade-settlement.ts): the credit rolls forward, a trade whose
 *     debit provably never landed is cancelled, and anything the receipts cannot
 *     prove is refused for a human. It never moves value twice. The recovery
 *     sweep finishes these on its own; this runs the same step on demand.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-economy-reconcile', 30, 60_000)) return;

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        if (body.bountyClaims === true) {
            const result = await withKvLock(BOUNTY_KEY, async () => {
                const board = normalizeBoard(await kv.get<BountyBoard>(BOUNTY_KEY));
                const before = (board.pendingClaims ?? []).map((p) => p.id);
                const swept = await sweepPendingBountyClaims(board, Date.now());
                if (swept !== board) await kv.set(BOUNTY_KEY, swept);
                const { pendingBountyOwnerRefunds } = await import('../pvp/_bounty-deleted-target.js');
                const remaining = [...(swept.pendingClaims ?? []).map((p) => p.id), ...await pendingBountyOwnerRefunds()];
                return { finished: before.filter((id) => !remaining.includes(id)), remaining };
            }, { failClosed: true });
            console.log('[admin/economy-reconcile] bounty claims swept', JSON.stringify(result));
            return res.status(200).json({ ok: true, ...result });
        }
        const txId = typeof body.txId === 'string' ? body.txId.trim().slice(0, 180) : '';
        if (!txId) return res.status(400).json({ error: 'Missing txId.' });

        const sagaTx = await kv.get<EconomyTxRecord>(economyTxKey(txId));
        if (sagaTx?.kind === 'resource-gathering') {
            const result = await reconcileResourceAdmission(txId);
            return res.status(result.ok ? 200 : 409).json(result);
        }
        if (sagaTx && SAVE_DEBIT_SAGAS[sagaTx.kind] && typeof sagaTx.meta?.fingerprint === 'string') {
            const outcome = await resumeSaveDebitSaga(txId, SAVE_DEBIT_SAGAS);
            console.log('[admin/economy-reconcile] save-debit settlement', txId, outcome.status);
            if (outcome.status === 'unprovable') return res.status(409).json({ error: outcome.reason, ...outcome });
            return res.status(200).json({ ok: true, ...outcome });
        }
        if (sagaTx?.kind === 'player-trade') {
            const outcome = await reconcilePlayerTrade(txId);
            console.log('[admin/economy-reconcile] player trade', txId, outcome.status, outcome.body.status ?? outcome.body.error);
            return res.status(outcome.status).json(outcome.body);
        }

        const result = await withKvLock(economyTxKey(txId), async () => {
            const tx = await kv.get<EconomyTxRecord>(economyTxKey(txId));
            if (!tx) return { status: 404, body: { error: 'Economy transaction not found.' } };
            if (tx.state === 'complete') return { status: 200, body: { ok: true, tx, alreadyComplete: true } };
            if (tx.state !== 'needs-reconcile') return { status: 409, body: { error: `Transaction is ${tx.state}, not needs-reconcile.` } };
            const amount = Math.max(0, Math.floor(Number(tx.amount) || 0));
            if (amount <= 0) return { status: 400, body: { error: 'Transaction has no amount to reconcile.' } };

            // A stake whose handler could not open what it paid for, and whose
            // own automatic refund failed too. The Kage declaration stakes ryo
            // (a check for Honor Seals alone could never match it), the Hollow
            // Gate unlock Honor Seals.
            const refundResource = LEGACY_STAKE_REFUNDS[tx.kind];
            if (refundResource && tx.resource === refundResource) {
                const saveKey = String(tx.debitKey ?? '');
                if (!saveKey.startsWith('save:')) return { status: 400, body: { error: 'Transaction has no valid player save key.' } };
                // A receipt in the same write makes a repeated reconcile (a
                // lost answer, a second click) pay nothing the second time.
                const playerName = saveKey.slice('save:'.length);
                // Only the exact key the journal names; never a normalized neighbour.
                if (!playerName || safeName(playerName) !== playerName) {
                    return { status: 400, body: { error: 'Transaction has no valid player save key.' } };
                }
                const requestId = settlementTransactionId('economy-reconcile-refund', tx.id);
                const fingerprint = settlementFingerprint({ txId: tx.id, resource: refundResource, amount });
                // The receipt commits with the refund, so re-running the whole
                // refund after a lost compare-and-set pays it once.
                const refunded = await retryOnSaveVersionConflict(() => mutatePlayerSave<{ alreadyRefunded: boolean }>(playerName, ({ character: current }) => {
                    const receipt = inspectSettlementReceipt(current, requestId, fingerprint);
                    if (receipt.status === 'replay') return { ok: true, write: false, character: current, value: { alreadyRefunded: true } };
                    if (receipt.status !== 'fresh') {
                        return { ok: false, status: 409, error: `The player's settlement receipts are ${receipt.status}; refund by hand.` };
                    }
                    const character = appendSettlementReceipt(
                        { ...current, [refundResource]: Math.max(0, num(current[refundResource])) + amount },
                        receipt.receipts,
                        { requestId, fingerprint, value: { txId: tx.id, resource: refundResource, amount }, settledAt: Date.now() },
                    );
                    return { ok: true, character, value: { alreadyRefunded: false } };
                }));
                if (!refunded.ok) throw new Error(refunded.status === 404 ? 'Player save not found.' : refunded.error);
                const { alreadyRefunded } = refunded.value;
                const character = refunded.character;
                // An admin correction, logged under its own admin source so it
                // never counts as play-earned income (see isAdminEconSource).
                if (!alreadyRefunded) {
                    void recordEconomyTxn({
                        txnId: `admin.reconcile.stake-refund:${tx.id}`,
                        player: playerName,
                        currency: refundResource as EconCurrency,
                        delta: amount,
                        source: 'admin.reconcile.stake-refund',
                        balanceAfter: num((character as Record<string, unknown> | undefined)?.[refundResource]),
                    });
                }
                const completed = await completeEconomyTx(tx.id, {
                    note: `Admin reconciled a failed ${refundResource} stake refund.`,
                    meta: { ...(tx.meta ?? {}), reconciledAt: Date.now(), reconciledBy: 'admin' },
                });
                return { status: 200, body: { ok: true, tx: completed, credited: alreadyRefunded ? 0 : amount, alreadyRefunded, resource: refundResource, character } };
            }
            if (tx.kind !== 'clan-territory-collect-supply' || tx.resource !== 'warSupply') {
                return { status: 400, body: { error: 'This transaction type cannot be reconciled automatically.' } };
            }
            const creditKey = String(tx.creditKey ?? '');
            if (!creditKey) return { status: 400, body: { error: 'Transaction has no credit key.' } };

            let treasury: Record<string, unknown> | null = null;
            await withKvLock(creditKey, async () => {
                const clan = await kv.get<Record<string, unknown>>(creditKey);
                if (!clan) throw new Error('Clan record not found.');
                const prevTreasury = (clan.treasury ?? {}) as Record<string, unknown>;
                treasury = { ...prevTreasury, warSupply: Math.max(0, num(prevTreasury.warSupply)) + amount };
                await kv.set(creditKey, { ...clan, treasury });
            }, { failClosed: true });

            const completed = await completeEconomyTx(tx.id, {
                note: 'Admin reconciled clan territory War Supply credit.',
                meta: { ...(tx.meta ?? {}), reconciledAt: Date.now(), reconciledBy: 'admin' },
            });
            return { status: 200, body: { ok: true, tx: completed, credited: amount, treasury } };
        }, { failClosed: true });

        return res.status(result.status).json(result.body);
    } catch (err) {
        if (err instanceof SaveDebitRefusal) return res.status(err.status).json({ ...err.details, error: err.message });
        console.error('[admin/economy-reconcile]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
