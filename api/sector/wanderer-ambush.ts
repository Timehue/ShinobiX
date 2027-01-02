import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { LockContendedError } from '../_lock.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict } from '../save/_projected-write.js';
import { rollAmbushReward, ambushCleared, AMBUSH_REWARDS_PER_DAY } from './_wanderer-ambush.js';
import { bumpLegacyStats } from '../_legacy-track.js';
import { bumpEraDiscoveryContribution } from '../_era.js';
import { recordEconomyTxn } from '../_economy.js';
import { cleanWorldAiPendingOutcome, completedWorldChain } from '../missions/_world-ai-fight.js';

/*
 * /api/sector/wanderer-ambush — POST { action: 'start' | 'claim', playerName }
 *
 * A sealed four-wave win earns one server-rolled, daily-capped reward.
 * The saved receipt and reward commit together. Only a matching temporary
 * start token can be retired after the commit.
 */

const tokenKeyFor = (player: string) => `wanderer-ambush:${player}`;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const utcDateKey = () => new Date().toISOString().slice(0, 10);

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = typeof body.action === 'string' ? body.action : '';
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Missing playerName.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only act for your own account.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, `wanderer-ambush-${action}`, 20, 60_000, identity.name))) return;

        const tokenKey = tokenKeyFor(playerName);

        // ── START: seal the foe-kill baseline ─────────────────────────────────
        if (action === 'start') {
            // New runs are sealed by the World AI chain. Baseline-only tokens
            // allowed unrelated fights to impersonate the four-wave ambush.
            return res.status(200).json({ ok: false, reason: 'sealed-combat-required' });
        }

        // ── CLAIM: verify the gauntlet was cleared, then pay ──────────────────
        if (action === 'claim') {
            const requested = body.claimId;
            if (requested !== undefined && (typeof requested !== 'string' || !/^ambush:[A-Za-z0-9_-]{8,96}:[1-9]\d{0,5}$/.test(requested))) {
                return res.status(200).json({ ok: false, reason: 'wrong-encounter' });
            }
            const today = utcDateKey();
            let legacyReceiptId = '';

            type Reply = Record<string, unknown>;
            const committed = await mutatePlayerSave<Reply>(playerName, async ({ character: char }) => {
                const answer = (body: Reply) => ({ ok: true as const, write: false, character: char, value: body });
                const receipts = Array.isArray(char.redeemedWandererAmbushes) ? char.redeemedWandererAmbushes as Array<Record<string, unknown>> : [];
                const pending = cleanWorldAiPendingOutcome(char.worldAiPendingOutcome);
                const fresh = await kv.get<{ baseline: number; at?: number; authority?: string; chainId?: string; kind?: string; sourceId?: string; sector?: number }>(tokenKey);
                // Both the handoff and the temporary start token describe the
                // same four waves. A crash after payout may leave just the token.
                const sealedToken = fresh?.authority === 'world-ai-chain'
                    && fresh.kind === 'wanderer-ambush' && fresh.sourceId === 'wanderer-ambush'
                    && typeof fresh.chainId === 'string' && typeof fresh.sector === 'number' && Number.isInteger(fresh.sector)
                    ? { chainId: fresh.chainId, sector: fresh.sector } : null;
                const chain = pending ?? sealedToken;
                const claimId = chain ? `ambush:${chain.chainId}:${chain.sector}` : undefined;
                // A slow tab can retry after a different four-wave win. Look up
                // only its own payment, never touch the current handoff or token.
                // Older clients without an id can still resume the last payment.
                if ((!pending && !fresh) || (requested !== undefined && requested !== claimId)) {
                    const prior = [...receipts].reverse().find(entry => entry?.source === 'world-ai-chain'
                        && (requested === undefined || entry.id === `world:${requested}`));
                    if (!prior) return answer({ ok: false, reason: requested === undefined ? 'none' : 'wrong-encounter' });
                    legacyReceiptId = String(prior.id ?? '');
                    return answer({ ok: true, replayed: true, claimId: requested ?? prior.claimId, reward: prior.reward,
                        totals: { ryo: num(char.ryo), fateShards: num(char.fateShards), boneCharms: num(char.boneCharms) } });
                }
                if (!chain && fresh?.authority === 'world-ai-chain') return answer({ ok: false, reason: 'incomplete' });
                const matchingToken = !pending || (sealedToken?.chainId === pending.chainId && sealedToken.sector === pending.sector)
                    ? fresh : null;
                const clearToken = async () => {
                    if (matchingToken) await kv.delIfEqual(tokenKey, matchingToken).catch(() => false);
                };
                const oldId = matchingToken ? `${matchingToken.baseline}:${Number(matchingToken.at ?? 0)}` : undefined;
                const receiptId = claimId ? `world:${claimId}` : oldId;
                if (!receiptId) return answer({ ok: false, reason: 'none' });
                // A previously paid token-only claim may still use the old id.
                // Keep the original id for the Legacy and discovery receipts too.
                const prior = receipts.find(entry => entry?.id === receiptId
                    || (oldId && entry?.id === oldId) || (pending && entry?.id === `world:${pending.claimId}`));
                legacyReceiptId = String(prior?.id ?? receiptId);
                if (prior) {
                    const replay = { ok: true, replayed: true, claimId, reward: prior.reward,
                        totals: { ryo: num(char.ryo), fateShards: num(char.fateShards), boneCharms: num(char.boneCharms) } };
                    if (pending) {
                        // A save paid before the pending outcome was cleared on
                        // claim still carries it, so every resume probe offered the
                        // paid ambush again. Clear it now; the payout stays as is.
                        return {
                            ok: true,
                            character: { ...char, worldAiPendingOutcome: null },
                            value: replay,
                            afterCommit: clearToken,
                        };
                    }
                    await clearToken();
                    return answer(replay);
                }

                // A baseline without a chain exists only on pre-migration tokens.
                const verified = chain
                    ? completedWorldChain(char, { kind: 'wanderer-ambush', sourceId: 'wanderer-ambush', sector: chain.sector }, chain.chainId)
                    : ambushCleared(num(fresh?.baseline), num(char.totalAiKills));
                if (!verified) {
                    return answer({ ok: false, reason: 'incomplete' });
                }

                // The in-save receipt below is the single-use gate: it commits
                // with the payout, and a replay finds it above. The legacy token
                // is burned only after that commit, still under the save lock.
                const claimedSoFar = char.wandererAmbushRewardDate === today ? Math.max(0, num(char.wandererAmbushRewardCount)) : 0;
                if (claimedSoFar >= AMBUSH_REWARDS_PER_DAY) {
                    const retryAfterMs = Math.max(1, Date.parse(today + 'T00:00:00Z') + 86_400_000 - Date.now());
                    return answer({ ok: false, reason: 'daily-cap', retryAfterMs });
                }

                const reward = rollAmbushReward(num(char.level) || 1, Math.random);
                const updated = {
                    ...char,
                    // Null, not an omitted key: the save write deep-merges over the
                    // stored record, so a dropped key would keep the paid outcome
                    // and the resume probe would offer this claim again.
                    worldAiPendingOutcome: null,
                    ryo: num(char.ryo) + reward.ryo,
                    fateShards: num(char.fateShards) + reward.fateShards,
                    boneCharms: num(char.boneCharms) + reward.boneCharms,
                    wandererAmbushRewardDate: today,
                    wandererAmbushRewardCount: claimedSoFar + 1,
                    redeemedWandererAmbushes: [...receipts.slice(-49), { id: receiptId, source: claimId ? 'world-ai-chain' : 'legacy', claimId, reward }],
                };
                return {
                    ok: true,
                    character: updated,
                    value: {
                        ok: true,
                        claimId,
                        reward,
                        totals: { ryo: updated.ryo, fateShards: updated.fateShards, boneCharms: updated.boneCharms },
                    },
                    afterCommit: clearToken,
                };
            });
            if (!committed.ok) {
                if (committed.status === 404) return res.status(404).json({ error: 'Your save was not found.' });
                return res.status(committed.status).json({ error: committed.error });
            }
            // Every paid or replayed claim answers with the save it reflects.
            const out = { status: 200, body: committed.value };
            if (committed.value.ok === true) {
                committed.value.character = committed.character;
                committed.value._saveVersion = committed._saveVersion;
            }
            // Telemetry (I-19) for a fresh payout only, before the Legacy step: a
            // Legacy 503 is retried as a replay, which must not log it twice.
            if (committed.value.ok === true && committed.value.replayed !== true && legacyReceiptId) {
                const reward = committed.value.reward as Record<string, unknown>;
                const totals = committed.value.totals as Record<string, unknown>;
                for (const currency of ['ryo', 'fateShards', 'boneCharms'] as const) {
                    await recordEconomyTxn({ txnId: `wanderer-ambush:${legacyReceiptId}:${currency}`, player: playerName, currency, delta: num(reward[currency]), source: 'wanderer.ambush', balanceAfter: num(totals[currency]) });
                }
            }

            // Legacy tracking (ENABLE_LEGACY): a cleared ambush gauntlet is a
            // hidden find + an elite takedown (the warlord boss).
            if (out.status === 200 && (out.body as { ok?: boolean })?.ok === true && legacyReceiptId) {
                const receiptId = `wanderer-ambush:${legacyReceiptId}`;
                const delivered = await bumpLegacyStats(
                    playerName,
                    { hiddenFinds: 1, eliteKills: 1 },
                    {
                        receiptId,
                        characterForBootstrap: (out.body as { character?: Record<string, unknown> }).character ?? null,
                    },
                );
                if (!delivered || !(await bumpEraDiscoveryContribution(playerName, receiptId))) {
                    return res.status(503).json({
                        error: 'The ambush reward is safe, but its Legacy record is still being sealed. Retry the same claim.',
                        code: 'legacy-delivery-pending',
                        retryable: true,
                    });
                }
            }
            return res.status(out.status).json(out.body);
        }

        return res.status(400).json({ error: 'Unknown action.' });
    } catch (err) {
        if (err instanceof LockContendedError || isPlayerSaveVersionConflict(err)) {
            return res.status(503).json({ error: 'Could not grant the reward. Please retry.' });
        }
        console.error('[sector/wanderer-ambush]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
