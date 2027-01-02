import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { isDeepStrictEqual } from 'node:util';
import { kv } from '../_storage.js';
import { storyKeyFor, type StoryRecord } from '../_story-record.js';
import { cors, safeName } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { getLegacyStats, legacyStatsKey, legacyEventsKey, appendLegacyEvent, legacyEnabled, LEGACY_SUSPECTS_KEY, type LegacyEvent, type LegacyStats } from '../_legacy-track.js';
import { evaluateAllLegacies, LEGACY_OVERLAY_KEY, type LegacyOverlay } from '../_legacy-score.js';
import { LEGACY_BY_ID, LEGACY_DEFS } from '../_legacy-defs.js';
import { legacyAcceptedKey, legacyTrialKey, type CharacterLegacy } from '../_legacy-core.js';
import { currentEraNumber } from '../_era.js';
import { recordAudit } from '../_audit.js';
import { updateHallEntry, readHallEntries, announce } from '../_announce.js';
import { isKnownEarnedTitle } from '../_titles-registry.js';
import { EraStatusChanged, effectiveRequired, effectiveStatus, getEraViews, getEraState, checkEraUnlocks, unlockEra, ERA_STATE_KEY, ERA_BY_ID } from '../_era.js';
import type { EraMetric, EraStatus } from '../_era-defs.js';
import { CUSTOM_TITLE_LOG_KEY, type CustomTitleLogEntry } from '../_titles-registry.js';
import { sageMetricKey } from '../legacy/sage.js';
import { recordEconomySaveDeltas } from '../_economy.js';

/*
 * POST /api/admin/legacy — the Legacy admin MVP (docs/legacy-system-plan.md §16).
 * Full-admin only. Every mutating action records an audit entry in the
 * 'legacy' domain; emergency-change additionally requires a reason (design
 * rule: admin correction exists only for bugs, and it leaves a trail).
 *
 * Actions:
 *   view              { player }                    → stats/evals/offer/trial/events
 *   recalc            { player }                    → fresh evaluation summary
 *   force-spawn       { player }                    → note: use sage roll with force
 *   emergency-change  { player, legacyId|null, reason }
 *   get-overlay       {}                            → shared:legacy-defs tuning
 *   set-overlay       { overlay }
 *   hall-correct      { entryId, status?, correctionNote?, reason }
 */

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

class SelectionChanged extends Error {
    constructor() {
        super('The selected record has changed. Refresh and review it again.');
    }
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function validOverlay(value: unknown): value is LegacyOverlay {
    if (!object(value) || Object.keys(value).some(k => !['disabled', 'thresholds', 'sage'].includes(k))) return false;
    if (value.disabled !== undefined && (!Array.isArray(value.disabled)
        || value.disabled.some(id => typeof id !== 'string' || !LEGACY_BY_ID.has(id)))) return false;
    if (value.thresholds !== undefined) {
        if (!object(value.thresholds)) return false;
        for (const [id, floors] of Object.entries(value.thresholds)) {
            const def = LEGACY_BY_ID.get(id);
            if (!def || !object(floors)) return false;
            const stats = new Set<string>(def.reqs.flatMap(r => 'stat' in r ? [r.stat] : r.anyOf.map(f => f.stat)));
            for (const [key, n] of Object.entries(floors)) {
                if (!stats.has(key) || typeof n !== 'number' || !Number.isFinite(n) || n < 0) return false;
            }
        }
    }
    if (value.sage !== undefined) {
        if (!object(value.sage)) return false;
        for (const [key, n] of Object.entries(value.sage)) {
            if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return false;
            if (key === 'baseChance' || key === 'pityPerDay') {
                if (n > 1) return false;
            } else if (['guaranteeDays', 'dailyRollCap', 'declineCooldownDays'].includes(key)) {
                if (!Number.isSafeInteger(n)) return false;
            } else return false;
        }
    }
    return true;
}

// An editor must distinguish a missing overlay from a failed read. The
// gameplay fallback would let a temporary read failure erase live settings.
async function readTuning() {
    const saved = await kv.get<LegacyOverlay>(LEGACY_OVERLAY_KEY);
    if (saved != null && !object(saved)) throw new Error('Unreadable Legacy overlay.');
    return saved ?? {};
}

function wholeNumber(value: unknown) {
    if (typeof value === 'string' && /^[0-9]+$/.test(value.trim())) value = Number(value);
    return typeof value === 'number' && Number.isSafeInteger(value) ? value : NaN;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(401).json({ error: 'Admin authentication required.' });

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = typeof body.action === 'string' ? body.action : '';

        // Moderation + read tooling must SURVIVE a rollback: if launch week
        // goes wrong and ENABLE_LEGACY is unset, custom titles minted during
        // the on-window keep rendering (customTitle predates Legacy), so the
        // operator still needs to see and revoke them, inspect players, and
        // correct Hall history. Only gameplay-mutating actions stay gated.
        const FLAG_OFF_ALLOWED = new Set(['definitions', 'view', 'recalc', 'suspects', 'clear-suspicion', 'titles-log', 'title-revoke', 'hall-list', 'hall-correct', 'metrics']);
        if (!legacyEnabled() && !FLAG_OFF_ALLOWED.has(action)) {
            return res.status(404).json({ error: 'ENABLE_LEGACY is not set.' });
        }

        // Rarity and raw requirement formulas are operator-only. The public
        // codex intentionally omits both; authenticated admins receive the
        // complete roster here for correction and tuning tools.
        if (action === 'definitions') {
            return res.status(200).json({ definitions: LEGACY_DEFS, enabled: legacyEnabled() });
        }

        if (action === 'view' || action === 'recalc') {
            const player = safeName(String(body.player ?? ''));
            if (!player) return res.status(400).json({ error: 'Missing player.' });
            const rec = await kv.get<Record<string, unknown>>(`save:${player}`);
            const char = (rec?.character ?? null) as Record<string, unknown> | null;
            if (!char) return res.status(404).json({ error: 'Save not found.' });
            const [stats, overlay, story] = await Promise.all([
                getLegacyStats(player, char), readTuning(), kv.get<StoryRecord>(storyKeyFor(player)),
            ]);
            const evals = evaluateAllLegacies(stats, {
                level: num(char.level), village: typeof char.village === 'string' ? char.village : null, overlay, storyLanes: story?.lanes ?? null,
            });
            const [offer, trial, sealed, events] = await Promise.all([
                kv.get(`legacy:sage-offer:${player}`),
                kv.get(legacyTrialKey(player)),
                kv.get(legacyAcceptedKey(player)),
                kv.get<LegacyEvent[]>(legacyEventsKey(player)),
            ]);
            return res.status(200).json({
                player, stats,
                legacy: (char.legacy ?? null) as CharacterLegacy | null,
                // Moderation surface: the worn title (revocable from the
                // inspector even when it predates the titles log's 100-row cap).
                customTitle: typeof char.customTitle === 'string' ? char.customTitle : '',
                sealed: sealed ?? null,
                offer: offer ?? null,
                trial: trial ?? null,
                events: Array.isArray(events) ? events.slice(0, 50) : [],
                eligible: evals.filter((e) => e.eligible),
                nearMisses: evals.filter((e) => !e.eligible && e.score >= 0.6).slice(0, 15),
            });
        }

        if (action === 'emergency-change') {
            const player = safeName(String(body.player ?? ''));
            const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
            const legacyId = body.legacyId === null ? null : String(body.legacyId ?? '');
            if (!player) return res.status(400).json({ error: 'Missing player.' });
            if (!reason) return res.status(400).json({ error: 'A reason is required for emergency corrections.' });
            if (legacyId !== null && !LEGACY_BY_ID.has(legacyId)) return res.status(400).json({ error: 'Unknown legacy.' });

            const out = await withKvLock<{ status: number; body: unknown }>(`legacy:accept:${player}`, async () => {
                const prev = await kv.get<{ legacyId: string }>(legacyAcceptedKey(player));
                if (body.expectedSeal !== undefined && body.expectedSeal !== (prev?.legacyId ?? null)) throw new SelectionChanged();
                // Stamp the world era, matching the player-accept path (sage.ts) so an
                // admin-corrected legacy isn't left with a blank era-of-origin.
                const eraBorn = legacyId === null ? undefined : await currentEraNumber();
                // The correction sets a value rather than adding to one, so
                // re-running it after a lost compare-and-set lands it once.
                const saved = await retryOnSaveVersionConflict(() => mutatePlayerSave<null>(player, ({ character: char }) => {
                    if (body.expectedLegacy !== undefined && !isDeepStrictEqual(body.expectedLegacy, char.legacy ?? null)) {
                        throw new SelectionChanged();
                    }
                    const now = Date.now();
                    const legacy: CharacterLegacy | null = legacyId === null ? null : {
                        legacyId, stage: 1, acceptedAt: now, eraBorn, titles: [],
                    };
                    return {
                        ok: true,
                        character: { ...char, legacy },
                        value: null,
                        // Marker + trial reset written in the SAME save lock, right
                        // after the save commits, so a mid-op crash can't leave the
                        // accepted-marker and the save pointing at different
                        // legacies (self-consistent either way).
                        afterCommit: async () => {
                            if (legacyId === null) await kv.del(legacyAcceptedKey(player));
                            else await kv.set(legacyAcceptedKey(player), { legacyId, ts: now, adminSet: true });
                            await kv.del(legacyTrialKey(player));
                        },
                    };
                }));
                if (!saved.ok) return { status: 404, body: { error: 'Save not found.' } };
                await appendLegacyEvent(player, { type: 'admin-correction', key: legacyId ?? 'cleared', meta: { reason } });
                await recordAudit({
                    actor: 'admin', domain: 'legacy', action: 'legacy.emergency-change',
                    entityType: 'player', entityId: player,
                    before: prev?.legacyId ?? null, after: legacyId, reason,
                });
                return { status: 200, body: { ok: true, previous: prev?.legacyId ?? null, current: legacyId } };
            }, { failClosed: true });
            return res.status(out.status).json(out.body);
        }

        if (action === 'get-overlay') {
            return res.status(200).json({ overlay: await readTuning() });
        }

        if (action === 'set-overlay') {
            const overlay = body.overlay;
            if (!validOverlay(overlay)) {
                return res.status(400).json({ error: 'Check the Legacy IDs, requirement names, nonnegative thresholds, odds and whole-number limits.' });
            }
            const before = await withKvLock(LEGACY_OVERLAY_KEY, async () => {
                const previous = await readTuning();
                if (body.expectedOverlay !== undefined && !isDeepStrictEqual(body.expectedOverlay, previous)) throw new SelectionChanged();
                if (await kv.set(LEGACY_OVERLAY_KEY, overlay) !== 'OK') throw new Error('Legacy overlay was not committed.');
                return previous;
            }, { failClosed: true });
            await recordAudit({
                actor: 'admin', domain: 'legacy', action: 'legacy.overlay-set',
                before, after: overlay,
            });
            return res.status(200).json({ ok: true });
        }

        if (action === 'reset-tracking') {
            // Testing tool: wipe a player's side-car counters (NOT their legacy).
            const player = safeName(String(body.player ?? ''));
            if (!player) return res.status(400).json({ error: 'Missing player.' });
            await kv.del(legacyStatsKey(player));
            await recordAudit({ actor: 'admin', domain: 'legacy', action: 'legacy.reset-tracking', entityType: 'player', entityId: player });
            return res.status(200).json({ ok: true });
        }

        if (action === 'suspects') {
            const suspects = (await kv.get<Array<{ player: string; ts: number; flags: number }>>(LEGACY_SUSPECTS_KEY)) ?? [];
            return res.status(200).json({ suspects: Array.isArray(suspects) ? suspects : [] });
        }

        if (action === 'clear-suspicion') {
            // Small-server relief valve: a trio of honest regulars dueling each
            // other can trip the ring detector; this clears the flags WITHOUT
            // wiping their earned progression (unlike reset-tracking). Audited.
            const player = safeName(String(body.player ?? ''));
            const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
            if (!player) return res.status(400).json({ error: 'Missing player.' });
            if (!reason) return res.status(400).json({ error: 'A reason is required.' });
            // Match the tracker lock order. A new flag cannot arrive between
            // clearing this player's counters and retiring the reviewed row.
            const cleared = await withKvLock(legacyStatsKey(player), () => withKvLock(LEGACY_SUSPECTS_KEY, async () => {
                const suspects = (await kv.get<Array<{ player: string; ts: number }>>(LEGACY_SUSPECTS_KEY)) ?? [];
                if (!Array.isArray(suspects)) throw new Error('Unreadable Legacy review queue.');
                if (body.expectedAt !== undefined && suspects.find(s => s.player === player)?.ts !== body.expectedAt) {
                    throw new SelectionChanged();
                }
                const stats = await kv.get<LegacyStats>(legacyStatsKey(player));
                if (stats && !await kv.compareSet(legacyStatsKey(player), stats,
                    { ...stats, suspicionFlags: 0, ringFlagAt: 0, recentWinTargets: [] })) return false;
                return await kv.set(LEGACY_SUSPECTS_KEY, suspects.filter(s => s.player !== player)) === 'OK';
            }, { ttlSec: 5, failClosed: true }), { failClosed: true });
            if (!cleared) return res.status(503).json({ error: 'Could not confirm the review. Refresh and retry.' });
            await recordAudit({ actor: 'admin', domain: 'legacy', action: 'legacy.clear-suspicion', entityType: 'player', entityId: player, reason });
            return res.status(200).json({ ok: true });
        }

        // ── Custom-title moderation (§11.4: filter-first + post-hoc review) ──
        if (action === 'titles-log') {
            const log = (await kv.get<CustomTitleLogEntry[]>(CUSTOM_TITLE_LOG_KEY)) ?? [];
            return res.status(200).json({ log: Array.isArray(log) ? log.slice(0, 100) : [] });
        }

        // ── Hall entries for the corrections list ────────────────────────────
        // Reads directly (hidden included) rather than via the PUBLIC hall
        // endpoint, which returns [] while ENABLE_LEGACY is off — corrections
        // must survive a rollback (final-gate finding).
        if (action === 'hall-list') {
            const entries = await readHallEntries({ includeHidden: true, limit: 200, strict: true });
            return res.status(200).json({ entries });
        }

        // ── Sage funnel counters (launch-week observability) ────────────────
        if (action === 'metrics') {
            const day = (offset: number) => new Date(Date.now() - offset * 24 * 60 * 60 * 1000);
            const read = async (d: Date) => {
                const [offers, accepts, declines] = await Promise.all([
                    kv.get<number>(sageMetricKey('offers', d)),
                    kv.get<number>(sageMetricKey('accepts', d)),
                    kv.get<number>(sageMetricKey('declines', d)),
                ]);
                return { date: d.toISOString().slice(0, 10), offers: num(offers), accepts: num(accepts), declines: num(declines) };
            };
            return res.status(200).json({ days: [await read(day(0)), await read(day(1)), await read(day(2))] });
        }

        if (action === 'title-revoke') {
            const player = safeName(String(body.player ?? ''));
            const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
            const refund = body.refund !== false; // default: refund the 10 shards
            if (!player) return res.status(400).json({ error: 'Missing player.' });
            if (!reason) return res.status(400).json({ error: 'A reason is required to revoke a title.' });
            // The cleared title is the receipt (a repeat finds 'no-title'), so
            // re-running the whole revoke after a lost compare-and-set refunds once.
            const revoked = await retryOnSaveVersionConflict(() => mutatePlayerSave<{ status: number; body: unknown }>(player, ({ character: char }) => {
                const previous = String(char.customTitle ?? '');
                if (!previous) return { ok: true, write: false, character: char, value: { status: 200, body: { ok: false, reason: 'no-title' } } };
                if (body.expectedTitle !== undefined && body.expectedTitle !== previous) throw new SelectionChanged();
                const updated = {
                    ...char,
                    customTitle: '',
                    ...(refund ? { fateShards: Math.max(0, Number(char.fateShards ?? 0)) + 10 } : {}),
                };
                return {
                    ok: true, character: updated, value: { status: 200, body: { ok: true, previous, refunded: refund ? 10 : 0 } },
                    // Economy telemetry for the admin-granted Fate Shard refund
                    // (nothing moves when refund is false). Logging only. Keyed by
                    // commit time: this route must not name the save version
                    // (api/save/_version-echo-coverage.test.ts), and afterCommit
                    // runs once, only for the attempt that committed.
                    afterCommit: (committed) => {
                        void recordEconomySaveDeltas({ txnBase: `admin.title-revoke.refund:${player}:${Date.now()}`, player, source: 'admin.title-revoke.refund', before: char, after: committed.character });
                    },
                };
            }));
            const out = revoked.ok ? revoked.value : { status: 404, body: { error: 'Save not found.' } };
            if (out.status === 200 && (out.body as { ok?: boolean }).ok) {
                await recordAudit({
                    actor: 'admin', domain: 'legacy', action: 'title.revoke',
                    entityType: 'player', entityId: player,
                    before: (out.body as { previous?: string }).previous, after: '', reason,
                    meta: { refunded: (out.body as { refunded?: number }).refunded },
                });
            }
            return res.status(out.status).json(out.body);
        }

        if (action === 'title-grant') {
            // Manual grant of a REGISTERED earned title (handoff Admin MVP:
            // "grant/revoke titles"). Registry-only so an admin can't mint an
            // arbitrary string that dodges moderation; lands in the
            // server-owned vault so strict titles become wearable. Audited.
            const player = safeName(String(body.player ?? ''));
            const title = typeof body.title === 'string' ? body.title.trim() : '';
            const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
            if (!player || !title) return res.status(400).json({ error: 'Missing player or title.' });
            if (!reason) return res.status(400).json({ error: 'A reason is required to grant a title.' });
            if (!isKnownEarnedTitle(title)) return res.status(400).json({ error: 'Unknown title — only registered earned titles can be granted.' });
            // The title itself is the receipt, so re-running the whole grant after a
            // lost compare-and-set grants it once.
            const granted = await retryOnSaveVersionConflict(() => mutatePlayerSave<{ status: number; body: unknown }>(player, ({ character: char }) => {
                const earned = Array.isArray(char.earnedTitles) ? (char.earnedTitles as string[]) : [];
                const server = Array.isArray(char.serverTitles) ? (char.serverTitles as string[]) : [];
                if (server.includes(title)) return { ok: true, write: false, character: char, value: { status: 200, body: { ok: false, reason: 'already-granted' } } };
                const updated = {
                    ...char,
                    serverTitles: [...server, title],
                    earnedTitles: earned.includes(title) ? earned : [...earned, title],
                };
                return { ok: true, character: updated, value: { status: 200, body: { ok: true } } };
            }));
            const out = granted.ok ? granted.value : { status: 404, body: { error: 'Save not found.' } };
            if (out.status === 200 && (out.body as { ok?: boolean }).ok) {
                await recordAudit({ actor: 'admin', domain: 'legacy', action: 'title.grant', entityType: 'player', entityId: player, after: title, reason });
            }
            return res.status(out.status).json(out.body);
        }

        if (action === 'announce') {
            // Manual announcement (handoff Admin MVP). Importance allowlisted;
            // rides the normal announce() pipeline (news feed + chat lines +
            // webhook per importance). Audited.
            const importance = String(body.importance ?? 'high');
            const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
            const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
            if (!title || !message) return res.status(400).json({ error: 'Missing title or message.' });
            if (!['low', 'medium', 'high', 'mythic'].includes(importance)) return res.status(400).json({ error: 'Bad importance.' });
            const posted = await announce({
                type: 'event', importance: importance as 'low' | 'medium' | 'high' | 'mythic',
                title, message,
                ...(body.player ? { player: safeName(String(body.player)) } : {}),
                ...(typeof body.village === 'string' && body.village ? { village: body.village } : {}),
                meta: { manual: true },
            });
            await recordAudit({ actor: 'admin', domain: 'legacy', action: 'announcement.create', after: { importance, title }, meta: { posted: !!posted } });
            return res.status(200).json({ ok: !!posted, announcement: posted });
        }

        // ── Era controls (docs/legacy-system-plan.md §14, admin-tunable) ─────
        if (action === 'era-view') {
            const [views, state] = await Promise.all([getEraViews(), getEraState()]);
            return res.status(200).json({ eras: views, overrides: state.overrides });
        }

        if (action === 'era-set-status') {
            const eraId = String(body.eraId ?? '');
            const status = String(body.status ?? '');
            const def = ERA_BY_ID.get(eraId);
            if (!def) return res.status(400).json({ error: 'Unknown era.' });
            if (!['locked', 'admin_available', 'milestone_active', 'unlocked'].includes(status)) {
                return res.status(400).json({ error: 'Bad status.' });
            }
            await withKvLock(ERA_STATE_KEY, async () => {
                const state = await getEraState();
                if (body.expectedStatus !== undefined && body.expectedStatus !== effectiveStatus(def, state.overrides[eraId])) throw new SelectionChanged();
                state.overrides[eraId] = { ...state.overrides[eraId], status: status as EraStatus };
                if (await kv.set(ERA_STATE_KEY, state) !== 'OK') throw new Error('Era status was not committed.');
            }, { failClosed: true });
            await recordAudit({ actor: 'admin', domain: 'legacy', action: 'era.set-status', entityType: 'era', entityId: eraId, after: status });
            return res.status(200).json({ ok: true });
        }

        if (action === 'era-set-milestone') {
            const eraId = String(body.eraId ?? '');
            const metric = String(body.metric ?? '') as EraMetric;
            const required = wholeNumber(body.required);
            const def = ERA_BY_ID.get(eraId);
            if (!def) return res.status(400).json({ error: 'Unknown era.' });
            if (!def.milestones.some((m) => m.metric === metric)) return res.status(400).json({ error: 'Unknown metric for this era.' });
            if (!Number.isFinite(required) || required < 0) return res.status(400).json({ error: 'Bad required value (0 waives the milestone).' });
            await withKvLock(ERA_STATE_KEY, async () => {
                const state = await getEraState();
                const prev = state.overrides[eraId] ?? {};
                if (body.expectedStatus !== undefined && body.expectedStatus !== effectiveStatus(def, prev)) throw new SelectionChanged();
                if (body.expectedRequired !== undefined && body.expectedRequired !== effectiveRequired(def, metric, prev)) throw new SelectionChanged();
                state.overrides[eraId] = {
                    ...prev,
                    milestoneOverrides: { ...prev.milestoneOverrides, [metric]: required },
                };
                if (await kv.set(ERA_STATE_KEY, state) !== 'OK') throw new Error('Era milestone was not committed.');
            }, { failClosed: true });
            await recordAudit({ actor: 'admin', domain: 'legacy', action: 'era.set-milestone', entityType: 'era', entityId: eraId, after: { metric, required } });
            // Lowering a floor may complete the era right away.
            await checkEraUnlocks();
            return res.status(200).json({ ok: true });
        }

        if (action === 'era-force-unlock') {
            const eraId = String(body.eraId ?? '');
            const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
            const def = ERA_BY_ID.get(eraId);
            if (!def) return res.status(400).json({ error: 'Unknown era.' });
            if (!reason) return res.status(400).json({ error: 'A reason is required to force an era unlock.' });
            const player = body.player ? safeName(String(body.player)) : '';
            const did = await unlockEra(def, player ? { player, village: typeof body.village === 'string' ? body.village : undefined, ts: Date.now() } : null, 'admin', body.expectedStatus);
            await recordAudit({ actor: 'admin', domain: 'legacy', action: 'era.force-unlock', entityType: 'era', entityId: eraId, reason, meta: { credited: player || null, applied: did } });
            return res.status(200).json({ ok: true, applied: did });
        }

        if (action === 'hall-correct') {
            const entryId = wholeNumber(body.entryId);
            const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
            if (!(entryId > 0)) return res.status(400).json({ error: 'Missing entryId.' });
            if (!reason) return res.status(400).json({ error: 'A reason is required for hall corrections.' });
            const status = typeof body.status === 'string' ? body.status : undefined;
            if (status && !['active', 'corrected', 'revoked', 'hidden'].includes(status)) {
                return res.status(400).json({ error: 'Bad status.' });
            }
            const patch: Record<string, unknown> = {};
            if (status) patch.status = status;
            if (typeof body.correctionNote === 'string') patch.correctionNote = body.correctionNote.slice(0, 300);
            if (!Object.keys(patch).length) return res.status(400).json({ error: 'No Hall correction was supplied.' });
            const updated = await updateHallEntry(entryId, patch, body.expectedStatus);
            if (!updated && body.expectedStatus !== undefined) throw new SelectionChanged();
            if (!updated) return res.status(404).json({ error: 'Entry not found.' });
            await recordAudit({
                actor: 'admin', domain: 'legacy', action: 'hall.correct',
                entityType: 'hall-entry', entityId: String(entryId), after: patch, reason,
            });
            return res.status(200).json({ ok: true, entry: updated });
        }

        return res.status(400).json({ error: 'Unknown action.' });
    } catch (err) {
        if (err instanceof SelectionChanged || err instanceof EraStatusChanged) return res.status(409).json({ error: err.message });
        if (err instanceof LockContendedError || isPlayerSaveVersionConflict(err)) {
            return res.status(503).json({ error: 'Contended — please retry.' });
        }
        console.error('[admin/legacy]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
