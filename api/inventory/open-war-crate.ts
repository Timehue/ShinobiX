import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { recordEconomyTxn } from '../_economy.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { cors, safeName } from '../_utils.js';
import { mutatePlayerSave, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { applyWarCrateOpen, type WarCrateOpenResult } from './_war-crate.js';
import { appendSettlementReceipt, inspectSettlementReceipt, ownReceiptValue, parseSettlementRequestId } from '../_settlement-receipts.js';

type CrateRewards = Extract<WarCrateOpenResult, { ok: true }>['rewards'];

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Missing playerName.' });
        const requestId = parseSettlementRequestId(body.requestId);
        if (body.requestId !== undefined && !requestId) return res.status(400).json({ error: 'Invalid war crate request ID.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'You can only open your own war crates.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'open-war-crate', 10, 60_000, identity.name, { strict: true }))) return;

        // A retry may arrive after the save committed but before the client
        // saw the loot. An older client omits the ID and opens a single crate.
        const fingerprint = `war-crate-open:${playerName}`;
        const out = await mutatePlayerSave(playerName, ({ character }): PlayerSaveMutation<{ rewards: CrateRewards; replayed: boolean }> => {
            const receipt = requestId ? inspectSettlementReceipt(character, requestId, fingerprint) : null;
            if (receipt?.status === 'replay') {
                const rewards = ownReceiptValue(receipt.receipt.value, [
                    'ryo', 'honorSeals', 'boneCharms', 'relic', 'dungeonKey', 'dungeonKeyId', 'equippableRelicId', 'fateShards',
                ]) as CrateRewards;
                return { ok: true, write: false, character, value: { rewards, replayed: true } };
            }
            if (receipt && receipt.status !== 'fresh') {
                return { ok: false, status: 409, error: 'This war crate request cannot be replayed safely.' };
            }
            const opened = applyWarCrateOpen(character, Math.random(), Math.random(), Math.random());
            if (!opened.ok) return opened;
            const next = receipt && requestId ? appendSettlementReceipt(opened.character, receipt.receipts, {
                requestId, fingerprint, value: opened.rewards, settledAt: Date.now(),
            }) : opened.character;
            return { ok: true, character: next, value: { rewards: opened.rewards, replayed: false } };
        });
        if (!out.ok) return res.status(out.status).json({ error: out.error });

        const now = Date.now();
        const balances = out.character;
        const { rewards, replayed } = out.value;
        const entries = replayed ? [] : [
            { currency: 'ryo', delta: rewards.ryo, balanceAfter: Number(balances.ryo ?? 0) },
            { currency: 'honorSeals', delta: rewards.honorSeals, balanceAfter: Number(balances.honorSeals ?? 0) },
            { currency: 'boneCharms', delta: rewards.boneCharms, balanceAfter: Number(balances.boneCharms ?? 0) },
            { currency: 'fateShards', delta: rewards.fateShards ?? 0, balanceAfter: Number(balances.fateShards ?? 0) },
        ];
        // The save mutation above is the authoritative transaction. Economy
        // records are observability/audit projections and must never turn a
        // committed crate opening into a reported failure: the caller would
        // retry, discover that the crate is already gone, and be told that
        // nothing changed even though the reward was applied. Record every
        // projection best-effort and return the committed snapshot regardless.
        const telemetry = await Promise.allSettled(entries.filter((entry) => entry.delta > 0).map((entry) => recordEconomyTxn({
            txnId: `war-crate-open:${playerName}:${entry.currency}:${now}`,
            player: playerName,
            currency: entry.currency,
            delta: entry.delta,
            source: 'inventory.war-crate-open',
            balanceAfter: entry.balanceAfter,
        })));
        for (const failed of telemetry) {
            if (failed.status === 'rejected') {
                console.error('[inventory/open-war-crate] economy projection failed after committed settlement', safeLogValue(failed.reason));
            }
        }
        return res.status(200).json({
            ok: true,
            rewards,
            // Rolling-deploy compatibility for older clients that still call
            // /api/village/open-war-crate and read the singular reward shape.
            reward: {
                ryo: rewards.ryo,
                honorSeals: rewards.honorSeals,
                boneCharms: rewards.boneCharms,
                gotDungeonKey: rewards.dungeonKey,
            },
            character: out.character,
            _saveVersion: out._saveVersion,
        });
    } catch (error) {
        console.error('[inventory/open-war-crate]', safeLogValue(error));
        return res.status(503).json({ error: 'The war crate opening could not be confirmed. Refresh your inventory and retry the same opening.' });
    }
}
