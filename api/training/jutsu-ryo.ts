import { homeTrainingBusy } from '../../shared/residence.js';
import { liveHomeCharacter } from '../village/_home-visit.js';
import { safeLogValue } from '../_safe-log.js';
import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { advanceQueuedJutsuRyoTraining, cancelQueuedJutsuRyoTraining, promoteQueuedLesson, queueJutsuHighRyoTraining, queueJutsuRyoTraining, queueJutsuSealTraining, settleJutsuRyoTraining, startJutsuHighRyoTraining, startJutsuRyoTraining, startJutsuSealTraining, type ServerJutsuTraining } from './_jutsu-ryo.js';
import { JUTSU_CATALOG } from '../pvp/_jutsu-catalog.js';
import { loadAdminJutsuObjects, type AdminJutsu } from '../_admin-jutsu-catalog.js';
import { characterMayUseJutsu } from '../pvp/_bloodline-gate.js';
import { moraleForCharacter } from '../_war-morale.js';
import { boostMultiplier } from '../_boost-event.js';
import { LockContendedError } from '../_lock.js';
import { currentJutsuLevel, jutsuTrainingBonusPct } from './_jutsu-ryo.js';
import { recordEconomySaveDeltas } from '../_economy.js';

const JUTSU_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
const REQUEST_ID = /^[A-Za-z0-9-]{12,80}$/;
type Receipt = { requestId: string; action: string };

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end(); if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? '')); const action = String(body.action ?? ''); const requestId = String(body.requestId ?? '');
        if (!playerName || !['start', 'complete', 'cancel', 'finish', 'queue', 'cancel-queue', 'advance'].includes(action) || !REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'Invalid jutsu training request.' });
        const identity = await authedPlayerOrAdmin(req, playerName); if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your training.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'jutsu-ryo', 20, 60_000, identity.name))) return;
        // Admin-authored jutsu are shared content stored on save:admin1/admin2 — a
        // player's own record never holds a copy (creatorJutsus is server-owned),
        // so the ownership check below has to consult those slots or every custom
        // jutsu the client lists is rejected as unknown. Loaded outside the save
        // lock (and memoized) so it costs nothing on the built-in path.
        // Ids come back exactly as authored, so key a lowercase map to match the
        // normalized jutsuId the checks below compare against. The full objects
        // (not just ids) are needed so the bloodline gate can read the element.
        const adminJutsuById = new Map<string, AdminJutsu>();
        if (action === 'start' || action === 'queue') {
            for (const [id, jutsu] of await loadAdminJutsuObjects()) adminJutsuById.set(id.toLowerCase(), jutsu);
        }
        const adminJutsuIds = new Set(adminJutsuById.keys());
        // Timed boost event (api/_boost-event.ts): a lesson started or queued
        // during a jutsu-speed event takes duration ÷ multiplier. It rides the
        // same time-multiplier argument as war morale, so the lesson engine's
        // own clamp still bounds how short a lesson can get. Read outside the lock.
        const jutsuEventBoost = action === 'start' || action === 'queue' ? await boostMultiplier('jutsu') : 1;
        const result = await mutatePlayerSave<Record<string, unknown>>(playerName, async ({ record, character }) => {
            const receipts = Array.isArray(character.redeemedJutsuTrainingActions) ? character.redeemedJutsuTrainingActions as Receipt[] : [];
            if (receipts.some((entry) => entry?.requestId === requestId)) return {
                ok: true as const, write: false, character,
                value: { activeJutsuTraining: record.activeJutsuTraining ?? null, replayed: true, cost: 0, refund: 0 },
            };
            if ((action === 'start' || action === 'queue') && homeTrainingBusy(await liveHomeCharacter(playerName, character), 'jutsu', String(body.jutsuId ?? '').trim().toLowerCase())) {
                return { ok: false as const, status: 409, error: 'Stop Home practice before scheduling this jutsu.' };
            }
            let changed;
            const jutsuIsKnown = (jutsuId: string) => {
                const learned = Array.isArray(character.jutsuMastery) && (character.jutsuMastery as Array<{ jutsuId?: unknown }>).some((row) => row?.jutsuId === jutsuId);
                const customJutsus = [
                    ...(Array.isArray(record.creatorJutsus) ? record.creatorJutsus as unknown[] : []),
                    ...(Array.isArray(record.savedBloodlines) ? (record.savedBloodlines as Array<{ jutsus?: unknown[] }>).flatMap((bloodline) => Array.isArray(bloodline?.jutsus) ? bloodline.jutsus : []) : []),
                ];
                const customKnown = customJutsus.some((entry) => entry && typeof entry === 'object' && String((entry as Record<string, unknown>).id ?? '').toLowerCase() === jutsuId);
                return Boolean(JUTSU_CATALOG[jutsuId] || customKnown || learned || adminJutsuIds.has(jutsuId));
            };
            // Bloodline access gate (api/pvp/_bloodline-gate.ts): an id EXISTING is
            // not enough — a bloodline-only jutsu can be trained only when the save
            // carries the granting bloodline. Combat resolution now drops ungated
            // jutsu too (resolveEquippedLoadout); rejecting here as well keeps the
            // player from sinking ryo into a jutsu that will never seal into a fight.
            const jutsuBloodlineBlocked = (jutsuId: string) => {
                const fromSave = [
                    ...(Array.isArray(record.creatorJutsus) ? record.creatorJutsus as unknown[] : []),
                    ...(Array.isArray(record.savedBloodlines) ? (record.savedBloodlines as Array<{ jutsus?: unknown[] }>).flatMap((bloodline) => Array.isArray(bloodline?.jutsus) ? bloodline.jutsus : []) : []),
                ].find((entry) => entry && typeof entry === 'object' && String((entry as Record<string, unknown>).id ?? '').toLowerCase() === jutsuId) as Record<string, unknown> | undefined;
                const def = JUTSU_CATALOG[jutsuId] ?? adminJutsuById.get(jutsuId) ?? fromSave;
                if (!def || typeof def !== 'object') return false;
                return !characterMayUseJutsu(character, record, { id: jutsuId, element: (def as Record<string, unknown>).element });
            };
            // Village war MORALE, resolved SERVER-SIDE from village-state: a
            // rallying village trains faster while legacy winner morale is neutral,
            // independently of the player's verified village/focus/aura bonuses.
            const jutsuMorale = await moraleForCharacter(character, Date.now());
            const trainingBonus = jutsuTrainingBonusPct(character);
            // Levels 30-40 are bought with Honor Seals as the same timed lesson.
            const paysWithSeals = body.payWith === 'honorSeals';
            // ...or with ryo, as the late-game ryo sink (owner 2026-11-29). Without
            // `payWith`, a lesson is the ordinary 1-30 ryo lesson, as before.
            const paysHighRyo = body.payWith === 'ryo';
            if (action === 'start') {
                if (record.activeJutsuTraining) return { ok: false as const, status: 409, error: 'jutsu-training-already-active' };
                const jutsuId = String(body.jutsuId ?? '').trim().toLowerCase(); if (!JUTSU_ID.test(jutsuId)) return { ok: false as const, status: 400, error: 'invalid-jutsu-id' };
                if (!jutsuIsKnown(jutsuId)) return { ok: false as const, status: 409, error: 'unknown-or-unowned-jutsu' };
                if (jutsuBloodlineBlocked(jutsuId)) return { ok: false as const, status: 409, error: 'bloodline-required' };
                // A second tab may have unlocked this technique after a free quote.
                if (body.expectedFromLevel !== undefined && body.expectedFromLevel !== currentJutsuLevel(character, jutsuId)) {
                    return { ok: false as const, status: 409, error: 'lesson-changed' };
                }
                const start = paysWithSeals ? startJutsuSealTraining : paysHighRyo ? startJutsuHighRyoTraining : startJutsuRyoTraining;
                changed = start(character, jutsuId, String(body.label ?? jutsuId), randomUUID().replace(/-/g, ''), Date.now(), trainingBonus, jutsuMorale.jutsuTimeMult / jutsuEventBoost);
            } else {
                const active = record.activeJutsuTraining && typeof record.activeJutsuTraining === 'object' ? record.activeJutsuTraining as ServerJutsuTraining : null;
                // A pre-modern lease carries no serverToken at all, so token matching
                // can never admit it — which refused `complete` AND `cancel` alike and
                // left the player unable to start anything new, with the ryo already
                // spent. Settlement reads only the record's own sealed fields
                // (jutsuId/toLevel/ryoCost/endsAt) and clears the lease, and the
                // requestId receipt above plus the cleared lease block any replay, so
                // admitting these two actions cannot inflate or repeat a payout.
                // queue/advance/finish still require a real token.
                const legacySettle = !!active
                    && !String(active.serverToken ?? '').trim()
                    && (action === 'complete' || action === 'cancel');
                if (!active || (!legacySettle && active.serverToken !== String(body.serverToken ?? ''))) return { ok: false as const, status: 409, error: 'invalid-or-legacy-jutsu-training' };
                // A queued lesson can be removed and replaced without changing the active token.
                if (body.queuedToken !== undefined && body.queuedToken !== (active.next?.serverToken ?? '')) {
                    return { ok: false as const, status: 409, error: 'lesson-changed' };
                }
                if (action === 'queue') {
                    const jutsuId = String(body.jutsuId ?? '').trim().toLowerCase();
                    if (!JUTSU_ID.test(jutsuId) || !jutsuIsKnown(jutsuId)) return { ok: false as const, status: 409, error: 'unknown-or-unowned-jutsu' };
                    if (jutsuBloodlineBlocked(jutsuId)) return { ok: false as const, status: 409, error: 'bloodline-required' };
                    const fromLevel = active.jutsuId === jutsuId ? active.toLevel : currentJutsuLevel(character, jutsuId);
                    if (body.expectedFromLevel !== undefined && body.expectedFromLevel !== fromLevel) {
                        return { ok: false as const, status: 409, error: 'lesson-changed' };
                    }
                    const queue = paysWithSeals ? queueJutsuSealTraining : paysHighRyo ? queueJutsuHighRyoTraining : queueJutsuRyoTraining;
                    // Promotion starts at the preceding deadline. If that lesson
                    // was already ready, time before this reservation is unpaid.
                    const predecessor = { ...active, endsAt: Math.max(active.endsAt, Date.now()) };
                    changed = queue(character, predecessor, jutsuId, String(body.label ?? jutsuId), randomUUID().replace(/-/g, ''), trainingBonus, jutsuMorale.jutsuTimeMult / jutsuEventBoost);
                } else if (action === 'cancel-queue') {
                    changed = cancelQueuedJutsuRyoTraining(character, active);
                } else if (action === 'advance') {
                    changed = advanceQueuedJutsuRyoTraining(character, active, Date.now());
                } else {
                    changed = settleJutsuRyoTraining(character, active, action as 'complete' | 'cancel' | 'finish', Date.now());
                    if (changed.ok && (action === 'complete' || action === 'finish') && active.next) {
                        changed = { ...changed, active: promoteQueuedLesson(active.next, Date.now()) };
                    }
                }
            }
            if (!changed.ok) return { ok: false as const, status: 409, error: changed.reason };
            const nextCharacter = { ...(changed.character as Record<string, unknown>), redeemedJutsuTrainingActions: [...receipts, { requestId, action }].slice(-128) };
            return {
                ok: true as const, character: nextCharacter, recordPatch: { activeJutsuTraining: changed.active }, value: { activeJutsuTraining: changed.active, replayed: false, cost: changed.cost, refund: 'refund' in changed ? changed.refund : 0 },
                // Lesson fees (ryo or Honor Seals) on start/queue, their refunds on a
                // cancel, and the ryo finish-now fee; complete/advance move nothing.
                afterCommit: (committed) => {
                    const after = committed.character;
                    if (action === 'finish') void recordEconomySaveDeltas({ txnBase: `training.jutsu-finish:${playerName}:${requestId}`, player: playerName, source: 'training.jutsu-finish', before: character, after });
                    else if (action === 'cancel' || action === 'cancel-queue') void recordEconomySaveDeltas({ txnBase: `training.jutsu-refund:${playerName}:${requestId}`, player: playerName, source: 'training.jutsu-refund', before: character, after });
                    else void recordEconomySaveDeltas({ txnBase: `training.jutsu:${playerName}:${requestId}`, player: playerName, source: 'training.jutsu', before: character, after });
                },
            };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion });
    } catch (error) {
        if (error instanceof LockContendedError) {
            res.setHeader('Retry-After', '1');
            return res.status(503).json({ error: 'Your save is being updated. Retrying is safe.' });
        }
        console.error('[training/jutsu-ryo]', safeLogValue(error));
        return res.status(500).json({ error: 'Jutsu training could not be saved. Please retry.' });
    }
}
