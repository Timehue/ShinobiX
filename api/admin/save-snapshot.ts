import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { jsonValueEqual, kv, type KvLike } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { nextSaveVersion } from '../save/_save-version.js';
import { recordHollowGateExternalCredits } from '../hollow-gate/_external-credits.js';
import { commitPlayerSaveRecord } from '../save/_commit-player-save.js';
import { recordEconomySaveDeltas } from '../_economy.js';

/*
 * /api/admin/save-snapshot  — admin-only POST
 *
 * Recovery path for the "my character disappeared" support flow. The
 * normal save endpoint already prevents wholesale data loss (partial-
 * payload merge + lifetime counter floors + per-row locks), but if a
 * save *does* get corrupted by a future bug or admin mistake, we want
 * a way to roll it back.
 *
 * Three actions, all FULL-admin only (Admin 1, constant-time password compare
 * via isFullAdmin). Snapshot/restore can overwrite any player's live save, so
 * content admins (Admin 2) must NOT have access — this is a destructive
 * recovery tool, not a content-curation one:
 *
 *   { action: 'snapshot', playerName }     — copies save:<name> to
 *                                            save-snapshot:<name>:<ts>
 *                                            with 90-day TTL. Returns
 *                                            the snapshot key.
 *
 *   { action: 'list', playerName }         — lists existing snapshots
 *                                            for a player (key + ts +
 *                                            character level for quick
 *                                            triage).
 *
 *   { action: 'restore', snapshotKey,      — copies a snapshot back to
 *     playerName }                           save:<name>. The current
 *                                            live save is first snapshotted
 *                                            to save-snapshot:<name>:<ts>
 *                                            so the restore itself is
 *                                            reversible.
 *
 *   { action: 'list' | 'restore',          — the same for a shared clan row
 *     sharedName: 'clan-<slug>', ... }       (`save-snapshot-shared:<name>:<ts>`,
 *                                            written by the nightly job). See
 *                                            handleShared below; admin content
 *                                            slots are list-only.
 *
 * Snapshots are stored under `save-snapshot:<name>:<ts>` with a 90-day
 * TTL. The server-reset endpoint deliberately doesn't touch this prefix
 * so admin recovery survives a reset.
 *
 * The nightly job (api/cron/snapshot-saves.ts) adds one per CHANGED save and
 * renews the newest copy of an unchanged one, so a key's ts is when its state
 * was first captured, not when it was last true. `list` reports `validUntil`
 * (when that state stopped being current) and `restore` measures age from it.
 */

const SNAPSHOT_PREFIX = 'save-snapshot:';
/** Must equal SHARED_SNAPSHOT_PREFIX in api/cron/snapshot-saves.ts (asserted by the test). */
export const SHARED_SNAPSHOT_PREFIX = 'save-snapshot-shared:';
const SNAPSHOT_TTL_SECONDS = 90 * 24 * 60 * 60;
/** Same 30-day trail the clan treasury donate/transfer endpoints keep. */
const CLAN_TREASURY_AUDIT_PREFIX = 'audit:clan-treasury:';
const AUDIT_TTL_SECONDS = 30 * 24 * 60 * 60;

type SnapshotAction = 'snapshot' | 'list' | 'restore';

function snapshotKeyFor(playerName: string, ts: number, prefix: string = SNAPSHOT_PREFIX): string {
    return `${prefix}${playerName}:${ts}`;
}

function snapshotPrefixFor(playerName: string, prefix: string = SNAPSHOT_PREFIX): string {
    return `${prefix}${playerName}:`;
}

function snapshotTs(playerName: string, key: string, prefix: string = SNAPSHOT_PREFIX): number {
    const ts = Number(key.slice(snapshotPrefixFor(playerName, prefix).length));
    return Number.isFinite(ts) ? ts : 0;
}

/**
 * Shared rows an admin may restore from `save-snapshot-shared:`: clan records
 * only. The admin content slots (`admin1`/`admin2`) are refused: their
 * canonical content lives in `content:<field>` rows (api/admin/content-publish.ts)
 * that a slot restore would leave behind, so the two would disagree. Republish
 * content through content-publish instead.
 */
export function isRestorableSharedRow(name: string): boolean {
    return /^clan-[a-z0-9_-]+$/.test(name);
}

/**
 * When a snapshot's state stopped being current: the capture time of the next
 * newer snapshot, or `now` for the newest one while it still equals the live
 * save. Restoring a snapshot only erases progress made AFTER this time, which is
 * what the restore age check is about. `newestMatchesLive` is ignored for any
 * snapshot that has a newer one.
 */
export function snapshotValidUntil(ts: number, allTs: readonly number[], newestMatchesLive: boolean, now: number): number {
    let next = Infinity;
    for (const other of allTs) if (other > ts && other < next) next = other;
    if (next !== Infinity) return next;
    return newestMatchesLive ? Math.max(ts, now) : ts;
}

export function buildRestoredSave(
    snapshot: Record<string, unknown>,
    live: Record<string, unknown> | null,
    now: number,
): Record<string, unknown> {
    const restored = structuredClone(snapshot);
    const character = restored.character;
    if (character && typeof character === 'object' && !Array.isArray(character)) {
        restored.character = recordHollowGateExternalCredits(
            (live?.character ?? {}) as Record<string, unknown>,
            character as Record<string, unknown>,
        );
    }
    return {
        ...restored,
        _saveVersion: nextSaveVersion(live?._saveVersion, snapshot._saveVersion),
        _saveAt: now,
    };
}

type RestoreLock = <T>(
    target: string,
    fn: () => Promise<T>,
    opts: { failClosed: true },
) => Promise<T>;

/** The live save changed after the restore read it (its lock lapsed); nothing was written. */
export class RestoreConflictError extends Error {
    constructor() {
        super('The live save changed during the restore; nothing was written.');
        this.name = 'RestoreConflictError';
    }
}

function asCharacter(v: unknown): Record<string, unknown> {
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
}

export async function restoreSnapshotUnderLock(args: {
    playerName: string;
    saveKey: string;
    snapshotKey: string;
    snapshot: Record<string, unknown>;
    store?: Pick<KvLike, 'get' | 'set' | 'compareSet'> & Partial<Pick<KvLike, 'compareSetMany'>>;
    lock?: RestoreLock;
    now?: () => number;
}): Promise<{ restoredVersion: number; preRestoreKey: string | null; before: Record<string, unknown>; after: Record<string, unknown> }> {
    const store = args.store ?? kv;
    const lock = args.lock ?? withKvLock;
    const now = args.now ?? Date.now;
    return lock(args.saveKey, async () => {
        const live = await store.get<Record<string, unknown>>(args.saveKey);
        const ts = now();
        let preRestoreKey: string | null = null;
        if (live) {
            // Avoid replacing the source snapshot in the extremely unlikely
            // event both timestamps land in the same millisecond.
            const safeTs = snapshotKeyFor(args.playerName, ts) === args.snapshotKey ? ts + 1 : ts;
            preRestoreKey = snapshotKeyFor(args.playerName, safeTs);
            await store.set(preRestoreKey, live, { ex: SNAPSHOT_TTL_SECONDS });
        }
        const restored = buildRestoredSave(args.snapshot, live, ts);
        // Compare-and-set over the exact live row read under the lock, with the
        // currency ledger following the restored balances in the same
        // transaction: a restore is the admin's statement of the truth.
        // The commit writes the restored row with a write counter above BOTH
        // the live row and the snapshot (nextSaveWriteSeq), never the
        // snapshot's own: a writer still holding either cannot match it.
        const committed = await commitPlayerSaveRecord(store, {
            playerName: args.playerName,
            saveKey: args.saveKey,
            expected: live,
            intended: restored,
        });
        if (!committed) throw new RestoreConflictError();
        await store.set(`reset-signal:${args.playerName.toLowerCase()}`, 1, { ex: 300 });
        return {
            restoredVersion: Number(restored._saveVersion),
            preRestoreKey,
            before: asCharacter(live?.character),
            after: asCharacter(restored.character),
        };
    }, { failClosed: true });
}

/**
 * Restore a shared clan row (`save:clan-<slug>`) from `save-snapshot-shared:`.
 *
 * Locks the clan row exactly as every treasury/membership writer does
 * (withKvLock on `save:clan-<slug>`, fail-closed), copies the current row to a
 * fresh shared snapshot so the restore is reversible, then compare-and-sets
 * the restored row over the exact value read under the lock.
 *
 * No currency ledger moves: `ledger:currency:<name>` tracks a player
 * character's balances, and a clan row has no character (the commit helper
 * itself skips its ledger for `save:clan-*`). Clan writers use a plain write
 * under this same lock, so a whole-document compare-and-set is the strictest
 * match available.
 */
export async function restoreSharedSnapshotUnderLock(args: {
    name: string;
    snapshotKey: string;
    snapshot: unknown;
    store?: Pick<KvLike, 'get' | 'set' | 'compareSet'>;
    lock?: RestoreLock;
    now?: () => number;
}): Promise<{ preRestoreKey: string | null; before: unknown; after: unknown }> {
    if (!isRestorableSharedRow(args.name)) throw new Error('Only clan rows can be restored from a shared snapshot.');
    const store = args.store ?? kv;
    const lock = args.lock ?? withKvLock;
    const now = args.now ?? Date.now;
    // Spelled `save:clan-…` so the raw-write guard (api/save/_versioned-save-writes.test.ts)
    // can see this is the shared clan namespace, not a player save.
    const clanRowKey = `save:clan-${args.name.slice('clan-'.length)}`;
    return lock(clanRowKey, async () => {
        const live = await store.get<unknown>(clanRowKey);
        const ts = now();
        let preRestoreKey: string | null = null;
        if (live !== null && live !== undefined) {
            const safeTs = snapshotKeyFor(args.name, ts, SHARED_SNAPSHOT_PREFIX) === args.snapshotKey ? ts + 1 : ts;
            preRestoreKey = snapshotKeyFor(args.name, safeTs, SHARED_SNAPSHOT_PREFIX);
            await store.set(preRestoreKey, live, { ex: SNAPSHOT_TTL_SECONDS });
        }
        let restored: unknown = structuredClone(args.snapshot);
        // A row that carries a save version keeps it moving forward, so a
        // client holding the pre-restore version cannot match the restored row.
        if (restored && typeof restored === 'object' && !Array.isArray(restored)) {
            const liveObj = live && typeof live === 'object' ? live as Record<string, unknown> : null;
            const snapObj = restored as Record<string, unknown>;
            if ('_saveVersion' in snapObj || (liveObj && '_saveVersion' in liveObj)) {
                restored = { ...snapObj, _saveVersion: nextSaveVersion(liveObj?._saveVersion, snapObj._saveVersion) };
            }
        }
        const committed = live === null || live === undefined
            ? await store.set(clanRowKey, restored, { nx: true }) === 'OK'
            : await store.compareSet(clanRowKey, live, restored);
        if (!committed) throw new RestoreConflictError();
        return { preRestoreKey, before: live ?? null, after: restored };
    }, { failClosed: true });
}

function treasuryOf(row: unknown): unknown {
    return row && typeof row === 'object' && !Array.isArray(row) ? (row as Record<string, unknown>).treasury ?? null : null;
}

async function listSnapshots(name: string, liveKey: string, prefix: string) {
    const keys = await kv.keys(`${snapshotPrefixFor(name, prefix)}*`);
    if (keys.length === 0) return [];
    // mget all snapshots in one round-trip; surface only metadata
    // (ts + character.level + character.name) so the response stays
    // small even for players with many snapshots.
    const [values, live] = await Promise.all([
        kv.mget<Record<string, unknown>[]>(...keys),
        kv.get<Record<string, unknown>>(liveKey),
    ]);
    const allTs = keys.map((k) => snapshotTs(name, k, prefix));
    const newestTs = Math.max(...allTs);
    const now = Date.now();
    return keys.map((k, i) => {
        const v = values[i];
        const char = (v && typeof v === 'object' && 'character' in v)
            ? (v.character as Record<string, unknown> | undefined)
            : undefined;
        const ts = allTs[i];
        const matchesLive = ts === newestTs && !!live && jsonValueEqual(v, live);
        const shared = prefix === SHARED_SNAPSHOT_PREFIX && v && typeof v === 'object' ? v as Record<string, unknown> : null;
        return {
            key: k,
            ts,
            // When this state stopped being current (now, if it still is).
            validUntil: snapshotValidUntil(ts, allTs, matchesLive, now),
            ...(ts === newestTs ? { matchesLive } : {}),
            ...(shared
                ? { displayName: shared.name, level: shared.level, members: Array.isArray(shared.members) ? shared.members.length : undefined }
                : { level: char?.level, displayName: char?.name }),
        };
    }).sort((a, b) => b.ts - a.ts);
}

/** How long ago a snapshot's state stopped being current (see validUntil). */
async function snapshotAgeMs(name: string, liveKey: string, snapshotKey: string, snap: unknown, prefix: string): Promise<number> {
    const tsMatch = snapshotKey.match(/:(\d+)$/);
    const snapTs = tsMatch ? Number(tsMatch[1]) : 0;
    if (!snapTs) return 0;
    const [keys, live] = await Promise.all([
        kv.keys(`${snapshotPrefixFor(name, prefix)}*`),
        kv.get<Record<string, unknown>>(liveKey),
    ]);
    const allTs = keys.map((k) => snapshotTs(name, k, prefix));
    const isNewest = !allTs.some((ts) => ts > snapTs);
    const matchesLive = isNewest && !!live && jsonValueEqual(snap, live);
    const now = Date.now();
    return Math.max(0, now - snapshotValidUntil(snapTs, allTs, matchesLive, now));
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * `{ action: 'list' | 'restore', sharedName: 'clan-<slug>', snapshotKey?, confirmOldSnapshot? }`
 * — the shared-row (clan) counterpart of the player actions, reading the
 * nightly `save-snapshot-shared:<name>:<ts>` copies. Same full-admin gate (the
 * caller checked it), same 7-day age confirmation, same reversible
 * pre-restore copy.
 */
async function handleShared(body: Record<string, unknown>, action: SnapshotAction | undefined, res: VercelResponse) {
    const name = safeName(String(body.sharedName ?? ''));
    if (!name) return res.status(400).json({ error: 'Invalid sharedName.' });
    const liveKey = `save:${name}`;
    if (action === 'list') {
        return res.status(200).json({ ok: true, shared: true, snapshots: await listSnapshots(name, liveKey, SHARED_SNAPSHOT_PREFIX) });
    }
    if (action === 'restore') {
        if (!isRestorableSharedRow(name)) {
            return res.status(400).json({ error: 'Only clan rows (clan-<slug>) can be restored here. Admin content slots are republished through content-publish.' });
        }
        const snapshotKey = typeof body.snapshotKey === 'string' ? body.snapshotKey.trim() : '';
        if (!snapshotKey.startsWith(snapshotPrefixFor(name, SHARED_SNAPSHOT_PREFIX))) {
            return res.status(400).json({ error: 'snapshotKey does not match sharedName.' });
        }
        const snap = await kv.get<unknown>(snapshotKey);
        if (snap === null || snap === undefined) return res.status(404).json({ error: 'Snapshot not found or expired.' });
        const ageMs = await snapshotAgeMs(name, liveKey, snapshotKey, snap, SHARED_SNAPSHOT_PREFIX);
        if (ageMs > SEVEN_DAYS_MS && body.confirmOldSnapshot !== true) {
            return res.status(400).json({
                error: `Snapshot is ${Math.floor(ageMs / (24 * 60 * 60 * 1000))} days old. Pass confirmOldSnapshot: true to proceed.`,
                ageMs,
            });
        }
        const restored = await restoreSharedSnapshotUnderLock({ name, snapshotKey, snapshot: snap });
        // The clan treasury's own audit trail, so a member reading the
        // treasury history sees the admin restore beside donations/transfers.
        const at = Date.now();
        await kv.set(`${CLAN_TREASURY_AUDIT_PREFIX}${name.slice('clan-'.length)}:${at}`, {
            ts: at,
            actor: 'admin',
            action: 'snapshot-restore',
            restoredFrom: snapshotKey,
            preRestoreSnapshotKey: restored.preRestoreKey,
            treasuryBefore: treasuryOf(restored.before),
            treasuryAfter: treasuryOf(restored.after),
        }, { ex: AUDIT_TTL_SECONDS }).catch(() => undefined);
        console.info(`[admin/save-snapshot] restored shared row ${liveKey} from ${snapshotKey}; previous row kept at ${restored.preRestoreKey ?? '(none)'}`);
        return res.status(200).json({ ok: true, shared: true, restoredFrom: snapshotKey, preRestoreSnapshotKey: restored.preRestoreKey });
    }
    return res.status(400).json({ error: 'Invalid action for a shared row. Use list or restore.' });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    if (!isFullAdmin(req)) {
        return res.status(401).json({ error: 'Full admin authentication required.' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const action = body.action as SnapshotAction | undefined;
        if (body.sharedName !== undefined) return await handleShared(body, action, res);
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid playerName.' });

        const saveKey = `save:${playerName}`;

        if (action === 'snapshot') {
            const live = await kv.get<Record<string, unknown>>(saveKey);
            if (!live) return res.status(404).json({ error: 'No live save for that player.' });
            const ts = Date.now();
            const key = snapshotKeyFor(playerName, ts);
            await kv.set(key, live, { ex: SNAPSHOT_TTL_SECONDS });
            return res.status(200).json({ ok: true, snapshotKey: key, ts });
        }

        if (action === 'list') {
            return res.status(200).json({ ok: true, snapshots: await listSnapshots(playerName, saveKey, SNAPSHOT_PREFIX) });
        }

        if (action === 'restore') {
            const snapshotKey = typeof body.snapshotKey === 'string' ? body.snapshotKey.trim() : '';
            if (!snapshotKey.startsWith(snapshotPrefixFor(playerName))) {
                return res.status(400).json({ error: 'snapshotKey does not match playerName.' });
            }
            const snap = await kv.get<Record<string, unknown>>(snapshotKey);
            if (!snap) return res.status(404).json({ error: 'Snapshot not found or expired.' });

            // Age check. Snapshots have a 90-day TTL but restoring a 60-day-old
            // snapshot would silently erase weeks of progress. Require explicit
            // confirmation in the request body when the snapshot is older than
            // 7 days. The admin sees the snapshot age on the list and can pass
            // `confirmOldSnapshot: true` if they really mean it.
            //
            // Age runs from when the state stopped being current (validUntil),
            // not from its capture: an unchanged save keeps its first nightly
            // copy, so a key's ts can be weeks old for a state that was still
            // true last night.
            const ageMs = await snapshotAgeMs(playerName, saveKey, snapshotKey, snap, SNAPSHOT_PREFIX);
            if (ageMs > SEVEN_DAYS_MS && body.confirmOldSnapshot !== true) {
                return res.status(400).json({
                    error: `Snapshot is ${Math.floor(ageMs / (24 * 60 * 60 * 1000))} days old. Pass confirmOldSnapshot: true to proceed.`,
                    ageMs,
                });
            }

            // Lock the live save while we (a) snapshot the current state,
            // then (b) overwrite with the requested snapshot. Both steps
            // happen under the same lock so a player autosave landing
            // mid-restore can't slip in between.
            const restored = await restoreSnapshotUnderLock({
                playerName,
                saveKey,
                snapshotKey,
                snapshot: snap,
            });
            // An admin correction: log what the restore moved under its own
            // admin source, so it never counts as play-earned income.
            void recordEconomySaveDeltas({
                txnBase: `admin.snapshot-restore:${playerName}:${restored.restoredVersion}`,
                player: playerName,
                source: 'admin.snapshot-restore',
                before: restored.before,
                after: restored.after,
            });

            return res.status(200).json({
                ok: true,
                restoredFrom: snapshotKey,
                _saveVersion: restored.restoredVersion,
                preRestoreSnapshotKey: restored.preRestoreKey,
            });
        }

        return res.status(400).json({ error: 'Invalid action.' });
    } catch (err) {
        if (err instanceof LockContendedError || err instanceof RestoreConflictError) {
            return res.status(503).json({ error: 'Save is busy. Restore was not applied; retry.' });
        }
        console.error('[admin/save-snapshot]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
