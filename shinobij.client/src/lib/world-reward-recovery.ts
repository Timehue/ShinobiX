import type { ExploreCredit, ExternalExploreProof } from "./world-reward-api";
import { playerSlug } from "./utils";
import type { Pet } from "../types/pet";
import { isWildSector } from "../../../shared/sector-geo";
import { isCoastSector } from "../../../shared/world-maps";

/** Gathering claims live on the authoritative character, independently of this
 * short-lived discovery outbox. A replay adopts that save; never auto-claim or
 * prune a find when retiring its explored-tile operation. */
// The map reads pending finds directly from shared/gathering when opened.

export type WorldRewardRecoveryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type PendingWorldRewardOperation = {
    id: string;
    playerName: string;
    kind: "explore" | "chest";
    sector: number;
    credit?: ExploreCredit;
    resolveOutcome?: boolean;
    /** Durable pre-outcome stage. Lost probe ACKs replay this exact request id. */
    discoveryStage?: "dungeon" | "pet";
    externalOutcomeProof?: ExternalExploreProof;
    /** Presentation only; `/pet/befriend` still resolves the token's sealed pet. */
    petEncounter?: Pet;
    /** Chest payout is bound to this exact server-rolled discovery. */
    worldExploreRequestId?: string;
    createdAt: number;
};

const KEY_PREFIX = "worldRewardRecovery.v1:";
// Server receipts/discovery authority can remain valid for weeks. Pruning at
// 24h silently converted a recoverable lost ACK into a second payable action.
export const WORLD_REWARD_RECOVERY_MAX_AGE_MS = 31 * 24 * 60 * 60 * 1000;
const SETTLED_KEY_PREFIX = "worldRewardSettled.v1:";
const volatileOperations = new Map<string, PendingWorldRewardOperation[]>();
export const volatileSettled = new Map<string, SettledWorldDiscovery[]>();

type SettledWorldDiscovery = { id: string; at: number };

export const playerKey = (playerName: string) => playerSlug(playerName);
const storageKey = (playerName: string) => `${KEY_PREFIX}${playerKey(playerName)}`;
export const settledStorageKey = (playerName: string) => `${SETTLED_KEY_PREFIX}${playerKey(playerName)}`;

export function defaultStorage(): WorldRewardRecoveryStorage | null {
    try {
        return typeof localStorage === "undefined" ? null : localStorage;
    } catch {
        return null;
    }
}

// A full store can remain readable. Its old value must not supersede a
// newer in-memory stage, receipt or removal that failed to persist.
const unsaved = new WeakMap<WorldRewardRecoveryStorage, Map<string, string | null>>();

function readRewardCache(storage: WorldRewardRecoveryStorage, key: string): string | null {
    const latest = unsaved.get(storage)?.get(key);
    return latest === undefined ? storage.getItem(key) : latest;
}

export function writeRewardCache(storage: WorldRewardRecoveryStorage | null, key: string, value: string | null): void {
    if (!storage) return;
    try {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
        unsaved.get(storage)?.delete(key);
    } catch {
        const latest = unsaved.get(storage) ?? new Map<string, string | null>();
        latest.set(key, value);
        unsaved.set(storage, latest);
    }
}

const recoverySector = (sector: unknown): sector is number =>
    typeof sector === "number" && (isWildSector(sector) || isCoastSector(sector));

export function readPendingWorldRewards(
    playerName: string,
    storage: WorldRewardRecoveryStorage | null = defaultStorage(),
): PendingWorldRewardOperation[] {
    if (!playerName) return [];
    const key = playerKey(playerName);
    if (!storage) return [...(volatileOperations.get(key) ?? [])];
    try {
        const raw = readRewardCache(storage, storageKey(playerName));
        const parsed = raw ? JSON.parse(raw) as unknown : [];
        if (!Array.isArray(parsed)) return [];
        const now = Date.now();
        const expectedPlayer = playerKey(playerName);
        const seen = new Set<string>();
        const valid = parsed
            .filter((entry): entry is PendingWorldRewardOperation => !!entry && typeof entry === "object"
                && typeof (entry as PendingWorldRewardOperation).id === "string"
                && /^[A-Za-z0-9_-]{8,96}$/.test((entry as PendingWorldRewardOperation).id)
                && typeof (entry as PendingWorldRewardOperation).playerName === "string"
                && playerKey((entry as PendingWorldRewardOperation).playerName) === expectedPlayer
                && ((entry as PendingWorldRewardOperation).kind === "explore" || (entry as PendingWorldRewardOperation).kind === "chest")
                && recoverySector((entry as PendingWorldRewardOperation).sector)
                && ((entry as PendingWorldRewardOperation).discoveryStage === undefined
                    || (entry as PendingWorldRewardOperation).discoveryStage === "dungeon"
                    || (entry as PendingWorldRewardOperation).discoveryStage === "pet")
                && Number.isFinite((entry as PendingWorldRewardOperation).createdAt)
                && now - (entry as PendingWorldRewardOperation).createdAt <= WORLD_REWARD_RECOVERY_MAX_AGE_MS)
            .filter((entry) => {
                if (entry.kind === "chest") {
                    return typeof entry.worldExploreRequestId === "string"
                        && /^[A-Za-z0-9_-]{8,96}$/.test(entry.worldExploreRequestId);
                }
                if (entry.credit !== "full" && entry.credit !== "tile") return false;
                const proof = entry.externalOutcomeProof;
                return !proof || ((proof.kind === "dungeon" || proof.kind === "pet")
                    && typeof proof.token === "string" && /^[A-Za-z0-9]{8,96}$/.test(proof.token));
            })
            .filter(entry => {
                if (seen.has(entry.id)) return false;
                seen.add(entry.id);
                return true;
            })
            .slice(-8);
        if (JSON.stringify(valid) !== JSON.stringify(parsed)) writePendingWorldRewards(playerName, valid, storage);
        return valid;
    } catch {
        return [...(volatileOperations.get(key) ?? [])];
    }
}

export function writePendingWorldRewards(
    playerName: string,
    operations: PendingWorldRewardOperation[],
    storage: WorldRewardRecoveryStorage | null,
): void {
    if (!playerName) return;
    const key = playerKey(playerName);
    if (operations.length === 0) volatileOperations.delete(key);
    else volatileOperations.set(key, operations.slice(-8));
    writeRewardCache(storage, storageKey(playerName), operations.length ? JSON.stringify(operations.slice(-8)) : null);
}

export function completeWorldRewardOperation(
    playerName: string,
    operationId: string,
    storage: WorldRewardRecoveryStorage | null = defaultStorage(),
): void {
    writePendingWorldRewards(
        playerName,
        readPendingWorldRewards(playerName, storage).filter((entry) => entry.id !== operationId),
        storage,
    );
}

export function readSettledWorldDiscoveries(
    playerName: string,
    storage: WorldRewardRecoveryStorage | null,
): SettledWorldDiscovery[] {
    const volatile = volatileSettled.get(playerKey(playerName)) ?? [];
    try {
        if (!storage) return volatile;
        const parsed = JSON.parse(readRewardCache(storage, settledStorageKey(playerName)) ?? "0") as SettledWorldDiscovery[];
        // A malformed entry has no numeric `at`, so the age test drops it too.
        return Array.isArray(parsed)
            ? parsed.filter((entry) => Date.now() - entry?.at <= WORLD_REWARD_RECOVERY_MAX_AGE_MS)
            : volatile;
    } catch {
        return volatile;
    }
}

/** Shape the authenticated save GET piggybacks as `pendingWorldRewards`. */
export type ServerPendingWorldReward = {
    kind: "explore" | "chest";
    requestId: string;
    sector: number;
    createdAt: number;
};

/**
 * Merge the account-side mirror (server `pendingWorldRewards`) into this
 * device's queue so the normal drain re-posts ids that were minted on another
 * device or lost with cleared storage. localStorage stays the fast path: a
 * local entry wins on id (it carries the richer proof/stage metadata), server
 * entries are appended oldest-first BEFORE the local ones so the 8-entry cap
 * never evicts live local work. Returns the merged queue.
 */
export function mergeServerPendingWorldRewards(
    playerName: string,
    entries: unknown,
    storage: WorldRewardRecoveryStorage | null = defaultStorage(),
): PendingWorldRewardOperation[] {
    if (!playerName || !Array.isArray(entries) || entries.length === 0) return readPendingWorldRewards(playerName, storage);
    const local = readPendingWorldRewards(playerName, storage);
    const known = new Set([
        ...local.map((entry) => entry.id),
        // A local chest already carries its tile receipt. A late mirror
        // must not recreate a second operation for the same discovery.
        ...local.filter(entry => entry.kind === "chest").map(entry => entry.worldExploreRequestId),
        ...readSettledWorldDiscoveries(playerName, storage).map((entry) => entry.id),
    ]);
    const now = Date.now();
    const imported: PendingWorldRewardOperation[] = [];
    for (const raw of entries as unknown[]) {
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as Partial<ServerPendingWorldReward>;
        const requestId = typeof entry.requestId === "string" ? entry.requestId : "";
        const sector = entry.sector;
        if (!/^[A-Za-z0-9_-]{8,96}$/.test(requestId) || known.has(requestId)) continue;
        if ((entry.kind !== "explore" && entry.kind !== "chest") || !recoverySector(sector)) continue;
        const createdAt = Number.isFinite(entry.createdAt) && Number(entry.createdAt) > 0
            ? Math.min(Number(entry.createdAt), now)
            : now;
        if (now - createdAt > WORLD_REWARD_RECOVERY_MAX_AGE_MS) continue;
        known.add(requestId);
        // The explore replay re-posts the exact receipt id, so the server
        // returns the sealed outcome (chest → open, battle → launch, none →
        // done); a `chest` id is the discovery itself, opened directly.
        imported.push(entry.kind === "chest"
            ? { id: requestId, playerName, kind: "chest", sector, worldExploreRequestId: requestId, createdAt }
            : { id: requestId, playerName, kind: "explore", sector, credit: "tile", resolveOutcome: true, createdAt });
    }
    if (imported.length === 0) return local;
    imported.sort((a, b) => a.createdAt - b.createdAt);
    const merged = [...imported, ...local];
    writePendingWorldRewards(playerName, merged, storage);
    return readPendingWorldRewards(playerName, storage);
}
