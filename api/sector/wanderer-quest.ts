import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { LockContendedError } from '../_lock.js';
import { mutatePlayerSave, type PlayerSaveMutationResult } from '../save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict } from '../save/_projected-write.js';
import { WANDERER_QUESTS, isWandererQuestId, wandererQuestRyo, wandererQuestComplete, parseWandererQuestSeal, wandererQuestRewardLevel, RESET_ON_ACCEPT_METRICS, SURVEY_RESET_FIELDS, validateWandererQuestPick, type WandererQuestSeal } from './_wanderer-quest.js';
import { currentWandererCooldownUntil, naturalWandererOffers, parseNaturalWandererId, resolveNaturalWanderer, withWandererUseState } from './_wanderer-encounter.js';
import { legacyEnabled } from '../_legacy-track.js';
import { legacyActivityCommit } from '../_legacy-activity-commit.js';
import { eraDiscoveryOperations } from '../_era.js';
import { sectorPresenceBlock } from '../_sector-presence-gate.js';
import { recordEconomyTxn } from '../_economy.js';
import { MAX_WILD_SECTOR } from '../../shared/sector-geo.js';
import { ROAD_CLERK } from '../../shared/wanderer-quest-offer.js';

/*
 * /api/sector/wanderer-quest — POST { action: 'accept' | 'claim', playerName, questId? }
 *
 * Server-authoritative sector-wanderer quest. The baseline (foe-kills at accept)
 * and quest id are sealed in KV; the reward is recomputed from the catalog at
 * claim. The character.activeWandererQuest field is a DISPLAY mirror only — the
 * server never trusts it (see docs/auth-and-anti-cheat-patterns.md). The quest
 * id the client names must be the errand this NPC offers (I-13,
 * validateWandererQuestPick), and a road sage must stand in the claimed sector.
 *
 *   accept → { ok:true, id, target, baseline } | { ok:false, reason }
 *   claim  → { ok:true, ryo, totalRyo } | { ok:false, reason, progress?, target? }
 */

const QUEST_TTL_SECONDS = 7 * 24 * 60 * 60;
const questKeyFor = (player: string) => `wanderer-quest:${player}`;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function matchesErrand(expected: unknown, sealed: WandererQuestSeal): boolean {
    if (expected === undefined) return true;
    if (!expected || typeof expected !== 'object') return false;
    const seen = expected as Record<string, unknown>;
    return seen.id === sealed.id && seen.baseline === sealed.baseline;
}

/** A quest reply; `echo` acknowledges the save version, `withCharacter` hands back the character. */
type Reply = { body: Record<string, unknown>; echo?: boolean; withCharacter?: boolean };

function replyFor(committed: PlayerSaveMutationResult<Reply>): { status: number; body: Record<string, unknown> } {
    if (!committed.ok) {
        return committed.status === 404
            ? { status: 404, body: { error: 'Your save was not found.' } }
            : { status: committed.status, body: { error: committed.error } };
    }
    const { body, echo, withCharacter } = committed.value;
    return {
        status: 200,
        body: {
            ...body,
            ...(withCharacter ? { character: committed.character } : {}),
            ...(echo ? { _saveVersion: committed._saveVersion } : {}),
        },
    };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = typeof body.action === 'string' ? body.action : '';
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Missing playerName.' });
        const wandererId = typeof body.wandererId === 'string' ? body.wandererId.trim() : '';
        const naturalWanderer = parseNaturalWandererId(wandererId);
        // A road wanderer must survive the server's own re-roll, claimed
        // archetype/verb/level/name included — a shape check alone let a forged
        // NPC drive the cooldown/relocation and the ryo payout below. Synthetic
        // ids (Legacy Sage / Emissary errands) never enter this path. A road
        // wanderer must also BE a quest-giver by the server's roll: a bandit's
        // id with no echoed verb no longer accepts or pays a quest.
        if (naturalWanderer && !naturalWandererOffers(wandererId, Date.now(), body, ['quest'])) {
            return res.status(200).json({ ok: false, reason: 'invalid-wanderer' });
        }
        const sector = Math.max(1, Math.min(MAX_WILD_SECTOR, Math.floor(Number(body.sector ?? 0)) || 0));
        // A local hand-in only. Presence, the durable seal, objective check and
        // single-use receipt below are the same ones used at an emissary.
        if (wandererId === ROAD_CLERK.id && (action !== 'claim' || body.sector !== ROAD_CLERK.sector)) {
            return res.status(200).json({ ok: false, reason: 'invalid-wanderer' });
        }

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only act for your own account.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, `wanderer-quest-${action}`, 20, 60_000, identity.name))) return;

        // Wanderer encounters happen in the wild and pay out, so they follow the
        // same rule as exploring and attacking: you must actually be standing in
        // the sector you are claiming (api/_sector-presence-gate.ts).
        const presenceBlock = sectorPresenceBlock(playerName, sector);
        if (presenceBlock && !identity.admin) {
            return res.status(presenceBlock.status).json({ error: presenceBlock.error, reason: presenceBlock.reason });
        }

        const questKey = questKeyFor(playerName);

        // ── ACCEPT ───────────────────────────────────────────────────────────
        if (action === 'accept') {
            const questId = typeof body.questId === 'string' ? body.questId : '';
            if (!isWandererQuestId(questId)) return res.status(400).json({ error: 'Unknown quest.' });
            // Emissary errands (eq-*) belong to the Legacy wave: no new accepts
            // while ENABLE_LEGACY is off (already-sealed ones still claim, so a
            // kill-switch flip mid-quest never eats a player's progress).
            if (questId.startsWith('eq-') && !legacyEnabled()) {
                return res.status(400).json({ error: 'Unknown quest.' });
            }
            const def = WANDERER_QUESTS[questId];

            const committed = await mutatePlayerSave<Reply>(playerName, async ({ record: rec, character: char }) => {
                const answer = (reply: Record<string, unknown>) => ({ ok: true as const, write: false, character: char, value: { body: reply } });
                const now = Date.now();
                const existing = rec.activeWandererQuestSeal === null ? null : parseWandererQuestSeal(rec.activeWandererQuestSeal)
                    ?? parseWandererQuestSeal(await kv.get(questKey));
                if (existing) {
                    const activeWandererQuest = { id: existing.id, baseline: existing.baseline, target: WANDERER_QUESTS[existing.id].target };
                    return { ok: true, write: false, character: { ...char, activeWandererQuest },
                        value: { body: { ok: false, reason: 'busy' }, echo: true, withCharacter: true } };
                }
                if (naturalWanderer) {
                    const cooldownUntil = currentWandererCooldownUntil(char, wandererId, now);
                    if (cooldownUntil) return answer({ ok: false, reason: 'cooldown', cooldownUntil });
                    // The sage must stand where the player says they met it
                    // (relocation honoured), not merely exist somewhere today.
                    if (!resolveNaturalWanderer(wandererId, now, char, sector)) return answer({ ok: false, reason: 'invalid-wanderer' });
                }
                const pick = validateWandererQuestPick(questId, wandererId, !!naturalWanderer, char);
                if (!pick.ok) return answer({ ok: false, reason: pick.reason });

                // A SURVEY metric (relicSurveyCount) is zeroed on accept, so progress
                // only ever counts work done after the errand was taken — otherwise a
                // well-travelled player would complete it the moment they accepted.
                // Both the counter and its backing set are server-mirrored fields, so
                // clearing them here is authoritative.
                const surveyReset = RESET_ON_ACCEPT_METRICS.has(def.metric);
                const clearedSurvey: Record<string, unknown> = surveyReset
                    ? {
                        [def.metric]: 0,
                        ...Object.fromEntries((SURVEY_RESET_FIELDS[def.metric] ?? []).map((f) => [f, []])),
                    }
                    : {};
                const baseline = surveyReset ? 0 : num(char[def.metric]);
                const sealed: WandererQuestSeal = { id: questId, baseline, at: now, level: Math.max(1, num(char.level) || 1) };
                // Display mirror on the save (server never trusts this back).
                let updated: Record<string, unknown> = { ...char, ...clearedSurvey, activeWandererQuest: { id: questId, target: def.target, baseline } };
                const reply: Record<string, unknown> = { ok: true, id: questId, target: def.target, baseline };
                if (naturalWanderer) {
                    const used = withWandererUseState(updated, wandererId, now, sector);
                    updated = used.character;
                    reply.cooldownUntil = used.cooldownUntil;
                    reply.moveToSector = used.moveToSector;
                }
                return {
                    ok: true,
                    character: updated,
                    recordPatch: { activeWandererQuestSeal: sealed },
                    value: { body: reply, echo: true, withCharacter: true },
                    // The save-resident seal is authoritative. The TTL cache is
                    // populated only after that durable write, best-effort: written
                    // first, a failed save write left a phantom seal answering
                    // "busy" to every new accept until it expired a week later.
                    afterCommit: () => kv.set(questKey, sealed, { ex: QUEST_TTL_SECONDS }).then(() => undefined, () => undefined),
                };
            });

            const out = replyFor(committed);
            return res.status(out.status).json(out.body);
        }

        // ── CLAIM ────────────────────────────────────────────────────────────
        if (action === 'claim') {
            let completedReceiptId = '';
            const committed = await mutatePlayerSave<Reply>(playerName, async ({ record: rec, character: char }) => {
                const answer = (reply: Record<string, unknown>, extra: Omit<Reply, 'body'> = {}) =>
                    ({ ok: true as const, write: false, character: char, value: { body: reply, ...extra } });
                // Clears the mirror and the durable seal, or answers as is when
                // both are already clear.
                const closeOut = (reply: Record<string, unknown>) => {
                    if (!char.activeWandererQuest && rec.activeWandererQuestSeal == null) {
                        return answer(reply, { echo: true, withCharacter: true });
                    }
                    return {
                        ok: true as const,
                        character: { ...char, activeWandererQuest: null },
                        recordPatch: { activeWandererQuestSeal: null },
                        value: { body: reply, echo: true, withCharacter: true },
                    };
                };
                const now = Date.now();
                const durable = parseWandererQuestSeal(rec.activeWandererQuestSeal);
                const sealed = rec.activeWandererQuestSeal === null ? null : durable ?? parseWandererQuestSeal(await kv.get(questKey));
                if (!sealed) {
                    await kv.del(questKey).catch(() => undefined);
                    return closeOut({ ok: false, reason: 'none', activeWandererQuest: null });
                }
                if (!matchesErrand(body.expectedQuest, sealed)) {
                    return answer({ ok: false, reason: 'changed' }, { echo: true, withCharacter: true });
                }
                const def = WANDERER_QUESTS[sealed.id];
                const receiptId = `${sealed.id}:${sealed.baseline}:${Number(sealed.at ?? 0)}`;
                completedReceiptId = receiptId;
                const receipts: Array<Record<string, unknown>> = Array.isArray(char.redeemedWandererQuests)
                    ? char.redeemedWandererQuests.filter(entry => typeof entry?.id === 'string') : [];
                const prior = receipts.find((entry) => entry.id === receiptId);
                if (prior) {
                    await kv.del(questKey).catch(() => undefined);
                    return closeOut({ ok: true, replayed: true, ryo: num(prior.ryo), totalRyo: num(char.ryo), activeWandererQuest: null });
                }
                if (naturalWanderer) {
                    const cooldownUntil = currentWandererCooldownUntil(char, wandererId, now);
                    if (cooldownUntil) return answer({ ok: false, reason: 'cooldown', cooldownUntil });
                    if (!resolveNaturalWanderer(wandererId, now, char, sector)) return answer({ ok: false, reason: 'invalid-wanderer' });
                }

                const current = num(char[def.metric]);
                if (!wandererQuestComplete(num(sealed.baseline), current, def.target)) {
                    const reply = { ok: false, reason: 'incomplete', progress: Math.max(0, current - num(sealed.baseline)), target: def.target };
                    if (durable) return answer(reply);
                    // Migrate a KV-only seal onto the durable save.
                    return { ok: true, character: char, recordPatch: { activeWandererQuestSeal: sealed }, value: { body: reply, echo: true } };
                }

                const reward = wandererQuestRyo(wandererQuestRewardLevel(sealed, num(char.level) || 1), def.weight);
                const totalRyo = num(char.ryo) + reward;
                let updated: Record<string, unknown> = { ...char, ryo: totalRyo, activeWandererQuest: null, redeemedWandererQuests: [...receipts.slice(-49), { id: receiptId, ryo: reward }] };
                const reply: Record<string, unknown> = { ok: true, ryo: reward, totalRyo, activeWandererQuest: null };
                if (naturalWanderer) {
                    const used = withWandererUseState(updated, wandererId, now, sector);
                    updated = used.character;
                    reply.cooldownUntil = used.cooldownUntil;
                    reply.moveToSector = used.moveToSector;
                }
                // An interruption cannot strand the discovery after the wallet
                // and the source receipt have already closed the errand.
                const activity = await legacyActivityCommit(playerName, char, { wandererQuests: 1 });
                const discovery = activity.atomicProof
                    ? await eraDiscoveryOperations(playerName, `wanderer-quest:${receiptId}`)
                    : [];
                return {
                    ok: true,
                    character: updated,
                    recordPatch: { activeWandererQuestSeal: null },
                    value: { body: reply, echo: true, withCharacter: true },
                    atomicProof: activity.atomicProof && { ...activity.atomicProof, additionalOps: discovery },
                    afterCommit: async () => {
                        await kv.del(questKey).catch(() => undefined);
                        await activity.afterCommit?.();
                    },
                };
            });
            const out = replyFor(committed);
            const paid = out.body as { ok?: boolean; replayed?: boolean; ryo?: number; totalRyo?: number };
            // Record a fresh payout once, after the committed save.
            if (out.status === 200 && paid.ok === true && paid.replayed !== true && completedReceiptId) {
                await recordEconomyTxn({ txnId: `wanderer-quest:${completedReceiptId}`, player: playerName, currency: 'ryo', delta: num(paid.ryo), source: 'wanderer.quest', balanceAfter: num(paid.totalRyo) });
            }

            return res.status(out.status).json(out.body);
        }

        if (action === 'abandon') {
            const committed = await mutatePlayerSave<Reply>(playerName, async ({ record: rec, character: char }) => {
                const active = rec.activeWandererQuestSeal === null ? null : parseWandererQuestSeal(rec.activeWandererQuestSeal)
                    ?? parseWandererQuestSeal(await kv.get(questKey));
                if (active && !matchesErrand(body.expectedQuest, active)) {
                    return { ok: true, write: false, character: char,
                        value: { body: { ok: false, reason: 'changed' }, echo: true, withCharacter: true } };
                }
                const reply = { ok: true, activeWandererQuest: null };
                if (!active && !char.activeWandererQuest && rec.activeWandererQuestSeal == null) {
                    return { ok: true, write: false, character: char, value: { body: reply, echo: true, withCharacter: true } };
                }
                return {
                    ok: true,
                    character: { ...char, activeWandererQuest: null },
                    recordPatch: { activeWandererQuestSeal: null },
                    value: { body: reply, echo: true, withCharacter: true },
                    afterCommit: () => kv.del(questKey).then(() => undefined, () => undefined),
                };
            });
            const out = replyFor(committed);
            return res.status(out.status).json(out.body);
        }

        return res.status(400).json({ error: 'Unknown action.' });
    } catch (err) {
        if (err instanceof LockContendedError || isPlayerSaveVersionConflict(err)) {
            return res.status(503).json({ error: 'Could not update the quest. Please retry.' });
        }
        console.error('[sector/wanderer-quest]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
