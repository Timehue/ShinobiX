import { kv } from '../_storage.js';
import { safeName } from '../_utils.js';
import { withKvLock } from '../_lock.js';
import { withoutKvLeaseContext } from '../_kv-lock-context.js';
import { runBackgroundWork } from '../_background-work.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { recordArrivalTile } from './walked-tile.js';
import { pushSaveVersion } from './notify.js';
import { footfallKey, FOOTFALL_TTL_SEC } from '../sector/_traces.js';
import { isWildSector, sectorBiomeOf } from '../../shared/sector-geo.js';
import { coastBiomeOf } from '../../shared/coast-world.js';
import { isCoastSector } from '../../shared/world-maps.js';
import { SECTOR_TILE_COUNT } from '../../shared/sector-links.js';
import { randomUUID } from 'node:crypto';
import { sectorPositionModel } from '../_coast-walk-space.js';
import type { WorldPosition } from '../../shared/world-position.js';

const TRAVEL_LEASE_PREFIX = 'world:travel-lease:';
// An admitted journey is an obligation, not expiring presence. Keep it until
// its arrival commits (including when the player is away for weeks).

export type TravelLease = {
    originSector: number;
    destinationSector: number;
    arrivalAt: number;
    arrivalTile?: number;
    worldPosition?: WorldPosition;
    /** Identity of the exact movement that minted this lease. Cleanup compares
     *  it, so an older attempt's failure path can never delete a newer journey's
     *  lease (leases minted before the field existed simply have none). */
    moveId?: string;
};

/** Thrown by setTravelLease when a DIFFERENT journey's lease is still in flight. */
export class TravelLeaseHeldError extends Error {
    constructor(public readonly lease: TravelLease) {
        super('A travel lease is already in flight for this player.');
        this.name = 'TravelLeaseHeldError';
    }
}

const MOVE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// Read the sector bound from shared/sector-geo (isWildSector) — never hardcode
// it. This validator kept its own `<= 60` through the 61-66 expansion, so
// setTravelLease threw on every crossing that touched one of the new sectors and
// api/player/travel.ts turned that into a 503 "Travel could not be secured" —
// the six sectors were unreachable, and any hunt trail, rift quest or roaming
// boss that routed a player through them dead-ended on the same toast.
function sector(value: unknown, allowSafeZone: boolean): number | null {
    if (typeof value !== 'number' && typeof value !== 'string' || typeof value === 'string' && !value.trim()) return null;
    const parsed = Math.floor(Number(value));
    if (!Number.isFinite(parsed)) return null;
    if (allowSafeZone && parsed === 0) return 0;
    // The coast's sectors (shared/world-maps.ts) are valid at either end. A
    // lease is only a record of a journey the travel handler already admitted;
    // refusing them here would turn every coast trip, and the "Village" return
    // from the coast, into a 503.
    return parsed === 99 || isWildSector(parsed) || isCoastSector(parsed) ? parsed : null;
}

export function parseTravelLease(value: unknown): TravelLease | null {
    const raw = typeof value === 'string'
        ? (() => { try { return JSON.parse(value) as unknown; } catch { return null; } })()
        : value;
    if (!raw || typeof raw !== 'object') return null;
    const input = raw as Partial<TravelLease>;
    const originSector = sector(input.originSector, true);
    const destinationSector = sector(input.destinationSector, true);
    const arrivalAt = Math.floor(Number(input.arrivalAt));
    if (originSector === null || destinationSector === null || !Number.isFinite(arrivalAt) || arrivalAt <= 0) return null;
    // Bound tiles by the board (SECTOR_TILE_COUNT), not a hardcoded 143 — same
    // drift class as the sector bound above.
    const rawTile = typeof input.arrivalTile === 'number' ? Math.floor(input.arrivalTile) : NaN;
    const arrivalTile = Number.isFinite(rawTile) && rawTile >= 0 && rawTile < SECTOR_TILE_COUNT ? rawTile : undefined;
    const moveId = typeof input.moveId === 'string' && MOVE_ID_PATTERN.test(input.moveId) ? input.moveId : undefined;
    const position = input.worldPosition && sectorPositionModel(destinationSector).read(input.worldPosition);
    const worldPosition = position && sectorPositionModel(destinationSector).location(position).sector === destinationSector ? position : undefined;
    return {
        originSector,
        destinationSector,
        arrivalAt,
        ...(arrivalTile === undefined ? {} : { arrivalTile }),
        ...(moveId === undefined ? {} : { moveId }),
        ...(worldPosition ? { worldPosition } : {}),
    };
}

export function travelLeaseKey(name: string): string {
    return `${TRAVEL_LEASE_PREFIX}${safeName(name)}`;
}

/** Authoritative sector while the lease is active, and after it has matured. */
export function travelLeaseSectorAt(lease: TravelLease, now: number): number {
    return now < lease.arrivalAt ? lease.originSector : lease.destinationSector;
}

/** A traveling disconnect is hidden; after arrival it may sleep at the destination. */
export function sleeperSectorForTravelLease(lease: TravelLease, now: number): number | null {
    return now < lease.arrivalAt || lease.destinationSector === 0 ? null : lease.destinationSector;
}

export function travelLeaseReceipt(lease: TravelLease): string {
    return JSON.stringify([lease.moveId ?? '', lease.originSector, lease.destinationSector, lease.arrivalAt, lease.arrivalTile ?? null]);
}

export async function getTravelLease(name: string): Promise<TravelLease | null> {
    return parseTravelLease(await kv.get(travelLeaseKey(name)));
}

/**
 * Retry budget for CLAIMING the lease lock on the player-facing travel path.
 *
 * The default 5 attempts (~375-850ms of backoff) is too short here, and the
 * contention is self-inflicted: `settleTravelLease` holds this same lock across
 * `mutatePlayerSave`, which takes a NESTED `lock:save:<name>` — so the holder
 * can sit on the key for two KV round-trips plus a second lock acquisition.
 * Because an edge crossing is INSTANT, the settle for the crossing you just made
 * (fired by the next ~1s heartbeat) is often still holding the lock when you
 * walk into the next one. `setTravelLease` is failClosed, so losing that race
 * threw LockContendedError → api/player/travel.ts 503 → the player got
 * "ROAD BLOCKED / Travel could not be secured" and simply did not move.
 *
 * The two sides are asymmetric and the budget should match: the settle is
 * fire-and-forget (`void ... .catch()`, retried on the next beat, harmless to
 * lose) but owns the SLOW critical section, while this one is a single `kv.set`
 * that a player is actively waiting on. Waiting costs nothing; failing costs
 * the player their move.
 *
 * ⚠ The backoff is EXPONENTIAL (25ms * 2^attempt, plus up to 25ms of jitter per
 * step), so the ceiling climbs fast — do the arithmetic before changing this
 * number. A fail-closed lock throws right after its LAST try (it used to sleep
 * one more step first, which doubled every answer time below and bought no
 * extra attempt):
 *     attempts=5 (default) → last try  375ms
 *     attempts=8           → last try 3175ms
 *     attempts=9           → last try 6375ms
 *     attempts=10          → last try 12775ms  ← TOO LONG
 * 8 is the ceiling worth having: the last acquire lands ~3.2s in, which covers a
 * settle holding the key across two KV round-trips, well inside the client's 12s
 * AbortSignal. Every step past that doubles the wait for a lock that is
 * probably wedged, until it turns a recoverable wait into "Could not reach the
 * travel server."
 *
 * Mutual exclusion is UNCHANGED: this only affects how long we wait to ACQUIRE,
 * never whether the critical section is locked.
 */
const TRAVEL_LEASE_CLAIM_ATTEMPTS = 8;
export const TRAVEL_ACTION_SETTLE_ATTEMPTS = 8;

/**
 * Persist a journey's lease. This is the DURABLE admission of the move — the
 * player-travel handler secures it BEFORE it publishes the move to live memory,
 * so a persistence failure leaves nothing moved.
 *
 * Refuses (TravelLeaseHeldError) while a DIFFERENT journey's lease is still in
 * flight: two requests from two tabs used to both overwrite the key, and the
 * loser's cleanup then deleted the winner's lease. A matured lease is not held
 * — its arrival is already subsumed by the new lease's originSector, and the
 * settler that reads it back finds the newer journey instead.
 */
export async function setTravelLease(name: string, lease: TravelLease, now: number = Date.now()): Promise<void> {
    const normalized = parseTravelLease(lease);
    const key = travelLeaseKey(name);
    if (!safeName(name) || !normalized) throw new Error('Invalid travel lease.');
    await withKvLock(key, async () => {
        const current = parseTravelLease(await kv.get(key));
        if (current && now < current.arrivalAt && !sameLease(current, normalized)) {
            throw new TravelLeaseHeldError(current);
        }
        await kv.set(key, normalized);
    }, { failClosed: true, maxAttempts: TRAVEL_LEASE_CLAIM_ATTEMPTS });
}

function sameLease(a: TravelLease, b: TravelLease): boolean {
    return a.originSector === b.originSector
        && a.destinationSector === b.destinationSector
        && a.arrivalAt === b.arrivalAt
        && a.arrivalTile === b.arrivalTile
        && (a.moveId ?? '') === (b.moveId ?? '');
}

/**
 * Delete EXACTLY this lease — an atomic compare-and-delete on the stored value.
 * Returns false (and deletes nothing) when the key now holds a different
 * journey, so a stale failure path cannot erase a newer move.
 */
export async function clearTravelLeaseIfSame(name: string, lease: TravelLease): Promise<boolean> {
    const normalized = parseTravelLease(lease);
    if (!safeName(name) || !normalized) return false;
    const key = travelLeaseKey(name);
    const raw = await kv.get(key);
    const current = parseTravelLease(raw);
    if (!current || !sameLease(current, normalized)) return false;
    // Legacy rows can be JSON strings or carry extra metadata. Compare the
    // exact stored value atomically; normalized objects would never delete them.
    return kv.delIfEqual(key, raw);
}

/** Commit a matured destination to the versioned save before deleting its lease. */
export async function settleTravelLease(
    name: string,
    expectedLease?: TravelLease,
    now: number = Date.now(),
    maxAttempts?: number,
): Promise<boolean> {
    const key = travelLeaseKey(name);
    if (!safeName(name)) return false;
    return await withKvLock(key, async () => {
        const lease = parseTravelLease(await kv.get(key));
        if (!lease || now < lease.arrivalAt || (expectedLease && !sameLease(lease, expectedLease))) return false;
        // The arrival TILE is persisted with the sector: a reconnect that finds
        // no live presence used to know only the sector, so the player came
        // back on the board's default tile instead of the road they arrived by.
        const receipt = travelLeaseReceipt(lease);
        const result = await mutatePlayerSave(name, ({ character, record }) => record.worldTravelReceipt === receipt ? {
            ok: true, character, value: false, write: false,
        } : ({
            ok: true,
            character,
            value: true,
            recordPatch: {
                currentSector: lease.destinationSector,
                currentBiome: coastBiomeOf(lease.destinationSector) ?? sectorBiomeOf(lease.destinationSector),
                pendingTravel: null,
                currentTile: lease.arrivalTile ?? null,
                worldPosition: lease.worldPosition ?? null,
                worldTravelReceipt: receipt,
            },
        }));
        if (!result.ok) return false;
        // The settle usually runs fire-and-forget from a heartbeat, so no response
        // carries the bumped version and the player's next autosave used to 409
        // after every trip. Adopting the version without a character is safe:
        // the patch is server-owned top-level fields, and what mutatePlayerSave
        // settles into the character on the way (idle vitals regen, the pet
        // migration, breeding readiness, elder focus) is either server-owned or a
        // server-clamped vital the client regenerates itself, so an autosave at
        // the new base cannot undo it.
        if (result.value) pushSaveVersion(name, result._saveVersion);
        // Refresh the walked-tile checkpoint only for a newly committed arrival.
        // A cleanup retry must preserve steps taken after that arrival.
        if (result.value) await recordArrivalTile(kv, name, lease.destinationSector, lease.arrivalTile,
            lease.worldPosition ? lease.arrivalAt : now, lease.worldPosition).catch(() => undefined);
        await clearTravelLeaseIfSame(name, lease);
        // Footfall is cosmetic and best-effort: recovery of an arrival never counts
        // again. It is deliberately not gameplay progression evidence.
        if (result.value && isWildSector(lease.destinationSector)) {
            void withoutKvLeaseContext(() => runBackgroundWork(() =>
                kv.incr(footfallKey(lease.destinationSector, now), { ex: FOOTFALL_TTL_SEC }),
            )).catch(() => undefined);
        }
        return true;
    }, { failClosed: true, ...(maxAttempts === undefined ? {} : { maxAttempts }) });
}

/** Persist instant town entry through the same admission boundary as travel.
 * The callback rechecks live position and world-duel engagement under the lease
 * lock. An active journey cannot be cancelled by opening a town panel. */
export async function persistSafeZoneEntry(
    name: string,
    originSector: number,
    canEnter: () => Promise<boolean>,
    now: number = Date.now(),
): Promise<boolean> {
    const lease: TravelLease = { originSector, destinationSector: 0, arrivalAt: now, moveId: randomUUID() };
    const admitted = await withKvLock(travelLeaseKey(name), async () => {
        const current = await getTravelLease(name);
        if (current && current.arrivalAt > now) return false;
        if (!(await canEnter())) return false;
        await kv.set(travelLeaseKey(name), lease);
        return true;
    }, { failClosed: true, maxAttempts: TRAVEL_LEASE_CLAIM_ATTEMPTS });
    if (!admitted) return false;
    // Publication waits for the save as well. If settlement fails, the durable
    // lease recovers on the next ingress/read; no client claim is needed.
    return settleTravelLease(name, lease, now, TRAVEL_ACTION_SETTLE_ATTEMPTS);
}

/**
 * Resolve a server-minted arrival before an action validates the player's sector.
 * The longer action retry budget outwaits the normal presence settler. A
 * destination is returned only after this call proves the save commit completed;
 * if another worker won the race, the caller's following save read sees its commit.
 */
export async function settleMaturedTravelForAction(
    name: string,
    now: number = Date.now(),
): Promise<number | null> {
    const lease = await getTravelLease(name);
    if (!lease || now < lease.arrivalAt) return null;
    return await settleTravelLease(name, lease, now, TRAVEL_ACTION_SETTLE_ATTEMPTS).catch(() => false)
        ? lease.destinationSector
        : null;
}

/** A roster snapshot may recover only the journeys it actually read. */
export async function settleTravelLeases(leases: ReadonlyMap<string, TravelLease>, now: number): Promise<Set<string>> {
    const committed = new Set<string>();
    await Promise.all([...leases].map(async ([name, lease]) => {
        if (await settleTravelLease(name, lease, now).catch(() => false)) committed.add(name);
    }));
    return committed;
}

export async function clearTravelLeases(...names: string[]): Promise<void> {
    const keys = [...new Set(names.map(travelLeaseKey).filter((key) => key !== TRAVEL_LEASE_PREFIX))];
    if (keys.length) await kv.del(...keys);
}
