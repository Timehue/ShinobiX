import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { safeName, cors } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { LockContendedError, withKvLock } from '../_lock.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { isTowerBattleLock, towerBattleActiveErrorBody } from '../_tower-battle-guard.js';

/*
 * /api/battle/lock  — POST only, multiplexed by `action`
 *
 * Compatibility marker for the remaining non-session battle screens. Current
 * Solo PvE, PvP, and Tower combat persists and resumes through dedicated sealed
 * session stores; this record is never combat-state or reward authority. The
 * marker lives under `battle-lock:<player>`, outside the client-writable save.
 *
 * App reads the marker during boot to resume the one supported legacy snapshot
 * or to retire pre-cutover Arena/Endless/story records without recreating local
 * combat. This endpoint pays no rewards. A caller may explicitly resolve a
 * cleared-state loss, which atomically hospitalizes the authoritative save.
 *
 * Actions (POST body `{ action, playerName, ... }`):
 *   - start   { battleId, kind, screen, meta? } → set the lock (idempotent; if a
 *               DIFFERENT unresolved battle is already locked, returns THAT one
 *               instead of overwriting, so a cheater can't supersede a losing
 *               fight with a trivial new one).
 *   - resolve { battleId }                       → clear the lock iff battleId
 *               matches (called on win / loss / flee). Never rate-limited so a
 *               lock always clears.
 *   - status  {}                                 → read the current lock (called
 *               on boot to decide whether to force re-entry).
 *
 * The compatibility marker self-heals after one hour so an abandoned legacy
 * flow cannot trap the account indefinitely.
 *
 * NOT a Battle Towers release path. Tower runs and Tower MPvP matches keep their
 * account-wide lease under this same `battle-lock:<slug>` key, but own it through
 * towers/_battle-lease.ts and free it only via an exact-run compare-delete. Both
 * `start` and `resolve` therefore refuse a well-formed Tower lease with 409
 * tower-battle-active: a run's own client knows its runId, so an unguarded
 * endpoint here would let it drop or overwrite the lease and open a second
 * concurrent fight that findTowerBattleStartConflict() could no longer see.
 */

export type BattleLock = {
    battleId: string;
    kind: string;     // e.g. "arena" | "endlessTower" | "weeklyBoss" | "dungeon" | …
    screen: string;   // the Screen value to force re-entry into
    startedAt: number;
    meta?: Record<string, unknown>; // optional encounter params for reconstruct-on-load
};

// One-hour safety expiry for this compatibility marker. It is not coupled to a
// retired Arena snapshot; unsupported markers are cleared by boot migration,
// while sealed combat sessions own their independent server-side lifetimes.
const LOCK_TTL_SECONDS = 60 * 60;
/** The stay every defeat path applies (player/heal.ts, pvp/_vitals-settlement.ts). */
const HOSPITAL_DURATION_MS = 60_000;
const BATTLE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const KIND_RE = /^[A-Za-z0-9:_-]{1,40}$/;
const SCREEN_RE = /^[A-Za-z0-9_]{1,40}$/;
/** The only kind (and screen) `start` still accepts: the Hollow Gate rift card screen. */
const LEGACY_LOCK_KIND = 'hollowGateTiles';
// Cap on the serialized meta blob so a client can't stuff the lock record.
const MAX_META_BYTES = 2048;

function lockKey(playerName: string): string {
    return `battle-lock:${playerName}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    const body = typeof req.body === 'string'
        ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
        : (req.body ?? {});

    const action = String(body.action ?? '');
    const playerName = safeName(String(body.playerName ?? ''));

    // Lenient throttle on the boot/write actions; `resolve` is intentionally
    // NOT throttled — a blocked resolve would strand the player in a re-fight.
    if (action !== 'resolve') {
        if (!enforceRateLimit(req, res, 'battle-lock-preauth', 200, 10_000)) return;
    }

    if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });

    const identity = await authedPlayerOrAdmin(req, playerName);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    if (!identity.admin && identity.name !== playerName) {
        return res.status(403).json({ error: 'Can only manage your own battle lock.' });
    }
    if (action !== 'resolve' && !enforceRateLimit(req, res, 'battle-lock', 10, 10_000, identity.admin ? playerName : identity.name)) return;

    const key = lockKey(playerName);

    try {
        if (action === 'status') {
            const lock = await kv.get<BattleLock>(key);
            return res.status(200).json({ ok: true, lock: lock ?? null });
        }

        if (action === 'start') {
            const battleId = String(body.battleId ?? '');
            const kind = String(body.kind ?? '');
            const screen = String(body.screen ?? '');
            if (!BATTLE_ID_RE.test(battleId) || !KIND_RE.test(kind) || !SCREEN_RE.test(screen)) {
                return res.status(400).json({ error: 'Invalid battle parameters.' });
            }
            // The rift card screen is the one live writer (App's BattleLockKeeper).
            // Any other kind is retired, and an open kind let a client write a
            // record shaped exactly like a Tower lease, which presence treats
            // as proof of a fight.
            if (kind !== LEGACY_LOCK_KIND || screen !== LEGACY_LOCK_KIND) {
                return res.status(400).json({ error: 'This battle no longer uses a compatibility lock.' });
            }
            let meta: Record<string, unknown> | undefined;
            if (body.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)) {
                try {
                    if (JSON.stringify(body.meta).length <= MAX_META_BYTES) {
                        meta = body.meta as Record<string, unknown>;
                    }
                } catch { /* unserializable meta — drop it */ }
            }

            const result = await withKvLock(key, async () => {
                // The read and write share one fail-closed lock, so concurrent
                // starts cannot both observe an empty record and overwrite it.
                const existing = await kv.get<BattleLock>(key);
                if (existing && existing.battleId !== battleId) {
                    return { lock: existing, alreadyLocked: true };
                }
                // A Battle Towers lease shares this key but is server-owned (see
                // towers/_battle-lease.ts). A matching battleId would otherwise
                // fall through and OVERWRITE the lease with this client-shaped
                // record, stripping meta.runId — after which isTowerBattleLock()
                // no longer recognises it and findTowerBattleStartConflict()
                // stops blocking a second fight. The run ID is known to its own
                // client, so this has to be refused rather than trusted.
                if (isTowerBattleLock(existing)) {
                    return { lock: existing, alreadyLocked: true, towerLease: true };
                }

                const lock: BattleLock = {
                    battleId,
                    kind,
                    screen,
                    startedAt: Date.now(),
                    ...(meta ? { meta } : {}),
                };
                await kv.set(key, lock, { ex: LOCK_TTL_SECONDS });
                return { lock, alreadyLocked: false };
            }, { failClosed: true });
            if ('towerLease' in result && result.towerLease) {
                return res.status(409).json(towerBattleActiveErrorBody());
            }
            return res.status(200).json({ ok: true, ...result });
        }

        if (action === 'resolve') {
            const battleId = String(body.battleId ?? '');
            const outcome = String(body.outcome ?? '');
            const resolved = await withKvLock(key, async () => {
                const existing = await kv.get<BattleLock>(key);
                // Only the matching battleId clears the lock. A mismatch is a
                // stale/replayed report and must not clear a newer fight.
                const result: { version: number | null; towerLease: boolean } = { version: null, towerLease: false };
                // A Battle Towers lease is released ONLY by its own exact-run
                // compare-delete (towers/settle, my-run recovery, the party
                // lifecycle). Clearing it from this compatibility endpoint would
                // drop the account-wide one-battle-at-a-time lease while the run
                // is still live, letting the same account open a second fight.
                // App's boot path already returns early on kind === 'battleTowers',
                // so no legitimate caller reaches this.
                if (existing && existing.battleId === battleId && isTowerBattleLock(existing)) {
                    result.towerLease = true;
                    return result;
                }
                if (existing && existing.battleId === battleId) {
                    if (outcome === 'loss') {
                        // A cleared-state defeat updates the save and removes the
                        // battle marker under deterministic battle→save locking.
                        // The battle lock is still held while the save settles,
                        // so no idle recovery is credited for the fight. The
                        // admission is a value, not a delta, so re-running it
                        // after a lost compare-and-set lands it once.
                        const defeated = await retryOnSaveVersionConflict(() => mutatePlayerSave<null>(playerName, ({ character: freshChar }) => {
                            // Admission carries its discharge clock. Without
                            // hospitalizedAt/Until this wrote a timer-less
                            // stay: the Hospital UI had no countdown to run
                            // down, so the only way out was paying to skip.
                            // 60s matches every other defeat path
                            // (player/heal.ts, missions/_ai-fight-outcome.ts,
                            // pvp/_vitals-settlement.ts).
                            const admittedAt = Date.now();
                            return {
                                ok: true,
                                character: {
                                    ...freshChar,
                                    hp: 0,
                                    hospitalized: true,
                                    hospitalizedAt: admittedAt,
                                    hospitalizedUntil: admittedAt + HOSPITAL_DURATION_MS,
                                },
                                value: null,
                                afterCommit: () => kv.del(key).then(() => undefined),
                            };
                        }));
                        if (defeated.ok) result.version = defeated._saveVersion;
                        // No character to mark: still clear the marker.
                        else await kv.del(key);
                    } else {
                        await kv.del(key);
                    }
                }
                return result;
            }, { failClosed: true, ttlSec: 15 });
            if (resolved.towerLease) return res.status(409).json(towerBattleActiveErrorBody());
            return res.status(200).json({
                ok: true,
                ...(resolved.version !== null ? { _saveVersion: resolved.version } : {}),
            });
        }

        return res.status(400).json({ error: 'Unknown action.' });
    } catch (err) {
        if (err instanceof LockContendedError || isPlayerSaveVersionConflict(err)) {
            res.setHeader('Retry-After', '1');
            return res.status(503).json({ error: 'Battle state is being updated. Please retry.' });
        }
        console.error('[battle/lock]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
