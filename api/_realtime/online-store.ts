/**
 * In-memory online-player store (Phase 2).
 *
 * Holds live presence in process memory on the single always-on Railway
 * instance. Replaces the per-second `presence:<name>` DB write/read once the
 * heartbeat + presence consumers are wired to it.
 *
 * Single-instance only: correct because Railway runs ONE process and every
 * handler imports the same `onlineStore` singleton below. Going multi-instance
 * later (Phase 9) means swapping in a Redis-backed implementation of the same
 * `OnlineStateStore` interface — no consumer changes.
 *
 * ⚠️ DEPLOYMENT INVARIANT: the host serving player API traffic
 * (heartbeat / roster / attack / challenge / heal / pvp-move) MUST run a single
 * process. Railway does (one container). cPanel/Passenger spawns MANY workers
 * (see .env.example "Pool size PER process. … cPanel's many worker processes")
 * and is therefore for image + KV-proxy storage ONLY — it must NOT serve those
 * routes, or presence splits across workers (heartbeat lands on worker A,
 * roster/attack read worker B → players show offline, "Target not online",
 * sector-mates vanish). If cPanel ever needs to serve the game API, either pin
 * Passenger to one worker (passenger_max_pool_size=1) on that box or swap in the
 * Redis-backed store first.
 */
import type { OnlinePlayer, OnlineStateStore, PresenceStoreEvent, PresenceUpsert } from './types.js';
import { safeName } from '../_utils.js';
import { serverWalkableTile, serverWalkTile } from '../_sector-obstacles.js';
import { sectorPositionModel } from '../_coast-walk-space.js';
import type { WorldPosition } from '../../shared/world-position.js';
import type { PlayerModel } from '../../shared/player-model-ref.js';

/** One persisted presence row — identity and position only, no character blob. */
export type PresenceSnapshotRow = {
    name: string;
    displayName: string;
    sector: number;
    lastSeenAt: number;
    connectedAt: number;
};

// A player is considered offline if not seen within this window. Clients keepalive
// every ~20s (socket ping + HTTP reconcile), so a 60s window evicts an active peer
// after a SINGLE missed beat — the root of the sector "pop in/out" flicker. 90s
// tolerates ~4 missed beats (background-tab throttling, a transient socket drop,
// latency) before a live player is dropped from everyone's sector, while still
// clearing a genuinely-closed tab within a beat or two of a minute.
export const OFFLINE_AFTER_MS = 90_000;

// Canonical presence key = the safeName slug, matching the identity returned by
// authedPlayer and every `save:`/`user:` key, so a display name with spaces
// resolves to the same presence entry the heartbeat and kick paths use.
function canon(name: string): string {
    return safeName(name);
}

const beforeMutationListeners = new Set<() => void>();
const afterMutationListeners = new Set<() => void>();
let checkingMutationBoundary = false;
/** Freeze due objective deadlines before a later presence change can alter them. */
export function checkpointOnlinePresence(): void {
    if (checkingMutationBoundary) return;
    checkingMutationBoundary = true;
    try { for (const listener of beforeMutationListeners) {
        try { listener(); } catch (error) { console.error('[online-store] deadline checkpoint failed:', (error as Error)?.message ?? error); }
    } }
    finally { checkingMutationBoundary = false; }
}
export function subscribeBeforeOnlinePresenceMutation(listener: () => void): () => void {
    beforeMutationListeners.add(listener);
    return () => { beforeMutationListeners.delete(listener); };
}
/** Start the next objective interval after a synchronous presence change. */
export function refreshOnlinePresence(): void {
    if (checkingMutationBoundary) return;
    checkingMutationBoundary = true;
    try { for (const listener of afterMutationListeners) {
        try { listener(); } catch (error) { console.error('[online-store] objective refresh failed:', (error as Error)?.message ?? error); }
    } } finally { checkingMutationBoundary = false; }
}
export function subscribeAfterOnlinePresenceMutation(listener: () => void): () => void {
    afterMutationListeners.add(listener);
    return () => { afterMutationListeners.delete(listener); };
}

export class MemoryOnlineStateStore implements OnlineStateStore {
    private coldModelChanges = new Map<string, { model: PlayerModel | null; expiry: NodeJS.Timeout }>();
    private players = new Map<string, OnlinePlayer>();
    private sectors = new Map<number, Set<string>>();
    private settledTravelKeys = new Set<string>();
    private observer: ((event: PresenceStoreEvent) => void) | null = null;
    private readonly offlineAfterMs: number;
    // Injectable clock so tests can advance time deterministically without sleeps.
    private readonly now: () => number;

    constructor(opts?: { offlineAfterMs?: number; now?: () => number }) {
        this.offlineAfterMs = opts?.offlineAfterMs ?? OFFLINE_AFTER_MS;
        this.now = opts?.now ?? Date.now;
    }

    /** The store's own clock, for a server-side mover (api/_npc-presence.ts) timing a travel lease on it. */
    clockNow(): number {
        return this.now();
    }

    setObserver(observer: ((event: PresenceStoreEvent) => void) | null): void {
        this.observer = observer;
    }

    // Called from inside reads (a matured trip settles on whichever get/list
    // notices it), so a listener fault must never surface to that caller.
    private emit(event: PresenceStoreEvent): void {
        if (!this.observer) return;
        try {
            this.observer(event);
        } catch (error) {
            console.error('[online-store] presence observer failed:', (error as Error)?.message ?? error);
        }
    }

    private isFresh(p: OnlinePlayer | undefined, now: number): p is OnlinePlayer {
        return !!p && now - p.lastSeenAt <= this.offlineAfterMs;
    }

    private addToSector(key: string, sector: number): void {
        const names = this.sectors.get(sector) ?? new Set<string>();
        names.add(key);
        this.sectors.set(sector, names);
    }

    private removeFromSector(key: string, sector: number): void {
        const names = this.sectors.get(sector);
        if (!names) return;
        names.delete(key);
        if (!names.size) this.sectors.delete(sector);
    }

    private settleMaturedTravel(key: string, player: OnlinePlayer, now: number, notify = true): void {
        if (player.travelDestinationSector === undefined || player.travelingUntil === undefined || now < player.travelingUntil) return;
        if (this === onlineStore) checkpointOnlinePresence();
        const previousSector = player.sector;
        player.sector = player.travelDestinationSector;
        player.tile = serverWalkTile(player.sector, player.travelDestinationTile ?? player.tile);
        const position = player.travelDestinationWorldPosition;
        if (position) player.worldPosition = position;
        else delete player.worldPosition;
        player.travelingUntil = undefined;
        player.travelDestinationSector = undefined;
        player.travelDestinationTile = undefined;
        player.travelDestinationWorldPosition = undefined;
        this.settledTravelKeys.add(key);
        if (previousSector !== player.sector) {
            this.removeFromSector(key, previousSector);
            this.addToSector(key, player.sector);
            if (notify) this.emit({ type: 'moved', name: key, from: previousSector, to: player.sector });
        }
        if (this === onlineStore) refreshOnlinePresence();
    }

    private applyTravel(
        key: string,
        player: OnlinePlayer,
        destinationSector: number,
        arrivalAt: number,
        originSector?: number,
        arrivalTile?: number,
        worldPosition?: WorldPosition,
        gaitPresentation?: OnlinePlayer['gaitPresentation'],
    ): OnlinePlayer {
        if (this === onlineStore) checkpointOnlinePresence();
        player.resourceEpoch = (player.resourceEpoch ?? 0) + 1;
        delete player.activity;
        // Tile-only NPC journeys keep the server's walking presentation across
        // borders. Continuous player travel takes the accepted gait for its cursor.
        if (gaitPresentation || player.worldPosition || worldPosition) player.gaitPresentation = gaitPresentation;
        if (originSector !== undefined && originSector !== player.sector) {
            const previousSector = player.sector;
            this.removeFromSector(key, previousSector);
            player.sector = originSector;
            this.addToSector(key, player.sector);
            this.emit({ type: 'moved', name: key, from: previousSector, to: player.sector });
        }
        player.travelDestinationSector = destinationSector;
        player.travelDestinationTile = serverWalkTile(destinationSector, arrivalTile);
        const position = worldPosition && sectorPositionModel(destinationSector).read(worldPosition);
        player.travelDestinationWorldPosition = position && sectorPositionModel(destinationSector).location(position).sector === destinationSector ? position : undefined;
        if (player.travelDestinationWorldPosition) player.movementSeq = (player.movementSeq ?? 0) + 1;
        player.travelingUntil = arrivalAt;
        player.lastWorldSeenAt = player.lastSeenAt = this.now();
        if (player.sector > 0) player.lastFieldActionAt = player.lastSeenAt;
        this.settledTravelKeys.delete(key);
        this.settleMaturedTravel(key, player, this.now());
        if (this === onlineStore) refreshOnlinePresence();
        return player;
    }

    upsert(entry: PresenceUpsert): OnlinePlayer {
        if (this === onlineStore) checkpointOnlinePresence();
        const key = canon(entry.name);
        const now = this.now();
        const prev = this.players.get(key);
        const coldChange = this.coldModelChanges.get(key);
        if (coldChange) {
            clearTimeout(coldChange.expiry);
            this.coldModelChanges.delete(key);
        }
        const preSettleSector = prev?.sector;
        if (prev) this.settleMaturedTravel(key, prev, now);
        // True when THIS beat is the one whose matured lease just advanced the
        // player to their destination (settleMaturedTravel moved prev.sector). On
        // that arrival beat the client can still be reporting its stale origin, so
        // its sector must not be trusted — see the lease-authoritative guard below.
        const justSettledTravel = prev !== undefined && preSettleSector !== prev.sector;
        let sector = entry.sector;
        let travelingUntil = prev?.travelingUntil;
        let travelDestinationSector = prev?.travelDestinationSector;
        let travelDestinationTile = prev?.travelDestinationTile;
        let travelDestinationWorldPosition = prev?.travelDestinationWorldPosition;
        if (prev && !prev.locationUnverified && this.isFresh(prev, now)) {
            // Presence is no longer allowed to teleport a live session. A sector
            // change must either be a safe-zone exit (sector 0) or the matured
            // destination of a lease minted by /player/travel.
            sector = prev.sector;
            // While a travel lease is authoritative — still in flight, OR matured
            // on this very beat — the client's reported sector is NOT trusted for a
            // sector change. For the whole 3s travel mask the client keeps
            // reporting its ORIGIN (currentSector only flips to the destination
            // when the mask ends), and for a village departure that origin is
            // sector 0. Honored, that 0 would look like a safe-zone exit and wipe
            // the outbound lease (mid-flight) or bounce the just-arrived player
            // straight back out of their destination (on the arrival beat) — either
            // way stranding them at 0, invisible to their real sector and everyone
            // in it (the outage this guards). So keep prev.sector: the origin while
            // travelling, the settled destination once matured. This also keeps
            // a village-bound trip in the field until its safe-zone arrival.
            const travelingOut = travelDestinationSector !== undefined
                && travelingUntil !== undefined
                && now < travelingUntil;
            if (justSettledTravel || travelingOut) {
                // Lease authoritative — keep sector = prev.sector and leave the
                // lease fields as-is (intact while travelling; already cleared by
                // settleMaturedTravel on the arrival beat).
            } else if (entry.sector === 0) {
                if (travelingUntil !== undefined || travelDestinationSector !== undefined) this.settledTravelKeys.add(key);
                sector = 0;
                travelingUntil = undefined;
                travelDestinationSector = undefined;
                travelDestinationTile = undefined;
                travelDestinationWorldPosition = undefined;
            } else if (entry.sector === prev.sector) {
                // ordinary presence refresh
            } else if (
                travelDestinationSector === entry.sector
                && travelingUntil !== undefined
                && now >= travelingUntil
            ) {
                sector = entry.sector;
                if (travelDestinationTile !== undefined) entry.tile = travelDestinationTile;
                travelingUntil = undefined;
                travelDestinationSector = undefined;
                travelDestinationTile = undefined;
                travelDestinationWorldPosition = undefined;
                this.settledTravelKeys.add(key);
            }
        }
        const next: OnlinePlayer = {
            name: key,
            displayName: entry.name,
            sector,
            // Fall back to the previously-stored slim character if this beat sent none.
            character: entry.character ?? prev?.character ?? null,
            playerModel: entry.serverPlayerModel !== undefined ? entry.serverPlayerModel ?? undefined :
                coldChange ? coldChange.model ?? undefined :
                prev && !prev.locationUnverified && this.isFresh(prev, now) ? prev.playerModel : entry.restoredPlayerModel,
            starterWorldModel: entry.restoredStarterWorldModel ?? prev?.starterWorldModel,
            lastSeenAt: now,
            lastWorldSeenAt: entry.accountOnly ? prev?.lastWorldSeenAt ?? prev?.lastSeenAt ?? 0 : now,
            lastFieldActionAt: sector > 0 && prev?.sector ? prev.lastFieldActionAt : undefined,
            connectedAt: prev?.connectedAt ?? now,
            // pendingAttacker survives a refresh — only attack/clear-attack touch it.
            pendingAttacker: prev?.pendingAttacker ?? null,
            travelingUntil,
            travelDestinationSector,
            travelDestinationTile,
            ...(travelDestinationWorldPosition ? { travelDestinationWorldPosition } : {}),
            // SERVER-OWNED (F01): a beat cannot set or clear it. The heartbeat
            // derives it from the combat stores (battle-authority.ts) and fight
            // hosts set it at start/terminal via setInBattle; `entry.inBattle`
            // is a client claim and is ignored, exactly like `travelingUntil`.
            inBattle: prev?.inBattle,
            // Within-sector tile for live peer rendering; keep the last known tile
            // if this beat didn't carry one (older client / non-sector screen).
            tile: serverWalkTile(sector, prev?.worldPosition && sector === prev.sector ? prev.tile : (entry.tileSector ?? entry.sector) === sector && !(travelingUntil !== undefined && travelingUntil > now)
                ? entry.tile ?? prev?.tile : prev?.tile),
            movementSeq: prev?.movementSeq ?? 0,
            gaitPresentation: entry.serverPlayerModel === undefined ? prev?.gaitPresentation
                : entry.serverPlayerModel === null ? undefined : { gait: 'walk', style: 'A' },
            // Battle/travel interruptions remain authoritative across heartbeats
            // and reconnects. A client presence refresh cannot clear this epoch.
            resourceEpoch: prev?.resourceEpoch ?? 0,
            ...(prev?.worldPosition && sector === prev.sector ? { worldPosition: prev.worldPosition } : {}),
            // SERVER-OWNED and cosmetic (setActivity): never read from `entry`,
            // and dropped once the row leaves the sector it was set in.
            ...(prev?.activity && sector === prev.sector ? { activity: prev.activity } : {}),
        };
        if (!prev && entry.restoredWorldPosition) {
            const restored = sectorPositionModel(sector).read(entry.restoredWorldPosition);
            if (restored && sectorPositionModel(sector).location(restored).sector === sector) next.worldPosition = restored;
        }
        const movedFrom = prev && prev.sector !== next.sector ? prev.sector : undefined;
        if (movedFrom !== undefined) this.removeFromSector(key, movedFrom);
        this.players.set(key, next);
        this.addToSector(key, next.sector);
        // Covers what the caller cannot see: get() hides a restored boot row,
        // so its owner coming back elsewhere is a move from the snapshot sector.
        if (movedFrom !== undefined) this.emit({ type: 'moved', name: key, from: movedFrom, to: next.sector });
        if (this === onlineStore) refreshOnlinePresence();
        return next;
    }

    get(name: string, at?: number): OnlinePlayer | null {
        const key = canon(name);
        const p = this.players.get(key);
        const now = at ?? this.now();
        if (!this.isFresh(p, now) || p.locationUnverified) return null;
        this.settleMaturedTravel(key, p, now);
        return p;
    }

    list(): OnlinePlayer[] {
        const now = this.now();
        const out: OnlinePlayer[] = [];
        for (const [key, p] of this.players) {
            if (!this.isFresh(p, now)) continue;
            this.settleMaturedTravel(key, p, now);
            out.push(p);
        }
        return out;
    }

    /**
     * Minimal presence rows for persisting across a process restart.
     *
     * Identity + sector + timestamps ONLY — deliberately NOT the `character` blob.
     * Restoring exact display data is not worth the write amplification (200 players ×
     * a slim character every snapshot); the point is that the world is not EMPTY for
     * the first beat after a deploy. Each player's next heartbeat (~20s) refills the
     * display fields anyway.
     */
    snapshot(): PresenceSnapshotRow[] {
        const now = this.now();
        const rows: PresenceSnapshotRow[] = [];
        for (const [, p] of this.players) {
            if (!this.isFresh(p, now)) continue;
            rows.push({ name: p.name, displayName: p.displayName, sector: p.sector, lastSeenAt: p.lastSeenAt, connectedAt: p.connectedAt });
        }
        return rows;
    }

    /**
     * Rehydrate rows saved by `snapshot()`. Rows already past the offline window are
     * dropped, so a snapshot older than OFFLINE_AFTER_MS restores nothing rather than
     * resurrecting ghosts. Never overwrites a live entry — a player whose heartbeat
     * already landed on the new process is fresher than any snapshot.
     */
    restore(rows: readonly PresenceSnapshotRow[]): number {
        if (this === onlineStore) checkpointOnlinePresence();
        const now = this.now();
        let restored = 0;
        for (const row of rows) {
            const key = canon(String(row?.name ?? ''));
            if (!key || this.players.has(key)) continue;
            // A corrupt or future heartbeat can otherwise survive every sweep and be checkpointed again.
            const lastSeenAt = Number(row.lastSeenAt);
            if (!Number.isFinite(lastSeenAt) || lastSeenAt > now || now - lastSeenAt > this.offlineAfterMs) continue;
            const sector = Number.isFinite(Number(row.sector)) ? Math.max(0, Math.floor(Number(row.sector))) : 0;
            this.players.set(key, {
                name: key,
                displayName: String(row.displayName || row.name || key),
                sector,
                character: null,
                locationUnverified: true,
                lastSeenAt,
                connectedAt: Number(row.connectedAt) || lastSeenAt,
                pendingAttacker: null,
                inBattle: false,
            } as OnlinePlayer);
            this.addToSector(key, sector);
            restored++;
        }
        if (this === onlineStore) refreshOnlinePresence();
        return restored;
    }

    listSector(sector: number, at?: number): OnlinePlayer[] {
        const now = at ?? this.now();
        const names = this.sectors.get(sector);
        if (!names) return [];
        const out: OnlinePlayer[] = [];
        for (const key of names) {
            const player = this.players.get(key);
            if (this.isFresh(player, now)) out.push(player);
        }
        return out;
    }

    remove(name: string): void {
        if (this === onlineStore) checkpointOnlinePresence();
        const key = canon(name);
        const player = this.players.get(key);
        if (player) this.removeFromSector(key, player.sector);
        this.players.delete(key);
        this.settledTravelKeys.delete(key);
        if (player) this.emit({ type: 'removed', name: key, sector: player.sector });
        if (this === onlineStore) refreshOnlinePresence();
    }

    setPendingAttacker(name: string, attacker: unknown): boolean {
        const p = this.get(name);
        if (!p) return false;
        p.pendingAttacker = attacker;
        return true;
    }

    clearPendingAttacker(name: string): void {
        const p = this.players.get(canon(name));
        if (p) p.pendingAttacker = null;
    }

    setPlayerModel(name: string, model: PlayerModel | null): void {
        const key = canon(name);
        const player = this.get(key);
        if (!player) {
            // The first heartbeat may already be restoring the previous save.
            // Preserve this later commit until that heartbeat arrives.
            clearTimeout(this.coldModelChanges.get(key)?.expiry);
            const expiry = setTimeout(() => this.coldModelChanges.delete(key), this.offlineAfterMs);
            expiry.unref();
            this.coldModelChanges.set(key, { model, expiry });
            return;
        }
        if (player.playerModel?.assetId === model?.assetId && player.playerModel?.version === model?.version) return;
        player.playerModel = model ?? undefined;
        if (this.isFresh(player, this.now())) this.emit({ type: 'changed', name: key, sector: player.sector });
    }

    setInBattle(name: string, inBattle: boolean): void {
        if (this === onlineStore) checkpointOnlinePresence();
        const key = canon(name);
        const p = this.players.get(key);
        if (!p) return;
        const changed = !!p.inBattle !== inBattle;
        if (changed && inBattle) p.resourceEpoch = (p.resourceEpoch ?? 0) + 1;
        p.inBattle = inBattle ? true : undefined;
        // Fight hosts flip this between beats, and the next beat compares
        // against the already-flipped record, so only here is the change seen.
        if (changed) this.emit({ type: 'changed', name: key, sector: p.sector });
        if (this === onlineStore) refreshOnlinePresence();
    }

    setActivity(name: string, activity: OnlinePlayer['activity'] | undefined): void {
        const player = this.players.get(canon(name));
        if (!player) return;
        if (activity === 'mining' || activity === 'fishing' || activity === 'harvesting') player.activity = activity;
        else delete player.activity;
    }

    startTravel(name: string, destinationSector: number, arrivalAt: number, originSector?: number, arrivalTile?: number, worldPosition?: WorldPosition,
        gaitPresentation?: OnlinePlayer['gaitPresentation']): OnlinePlayer | null {
        const key = canon(name);
        const p = this.get(name);
        if (!p || p.inBattle || (p.travelingUntil !== undefined && p.travelingUntil > this.now())) return null;
        return this.applyTravel(key, p, destinationSector, arrivalAt, originSector, arrivalTile, worldPosition, gaitPresentation);
    }

    restoreTravel(name: string, destinationSector: number, arrivalAt: number, originSector: number, arrivalTile?: number, worldPosition?: WorldPosition): OnlinePlayer | null {
        const key = canon(name);
        const p = this.players.get(key);
        if (!p) return null;
        return this.applyTravel(key, p, destinationSector, arrivalAt, originSector, arrivalTile, worldPosition);
    }

    cancelTravel(name: string, arrivalAt: number): void {
        if (this === onlineStore) checkpointOnlinePresence();
        const key = canon(name);
        const p = this.players.get(key);
        if (!p || p.travelingUntil !== arrivalAt) return;
        p.travelingUntil = undefined;
        p.travelDestinationSector = undefined;
        p.travelDestinationTile = undefined;
        p.travelDestinationWorldPosition = undefined;
        this.settledTravelKeys.delete(key);
        if (this === onlineStore) refreshOnlinePresence();
    }

    consumeSettledTravel(name: string): boolean {
        const key = canon(name);
        if (!this.settledTravelKeys.has(key)) return false;
        this.settledTravelKeys.delete(key);
        return true;
    }

    hasSettledTravel(name: string): boolean {
        return this.settledTravelKeys.has(canon(name));
    }

    retryTravelSettlement(name: string): void {
        if (this.players.has(canon(name))) this.settledTravelKeys.add(canon(name));
    }

    moveToTile(name: string, tile: number): OnlinePlayer | null {
        if (this === onlineStore) checkpointOnlinePresence();
        const p = this.get(name);
        if (!p || p.inBattle || (p.travelingUntil !== undefined && p.travelingUntil > this.now())) return null;
        // Once the continuous client owns a cursor, an old queued tile delta
        // cannot re-anchor it or bypass movement admission.
        if (p.worldPosition) return null;
        // Clients publish the chosen destination, not each animation step. Tiles
        // carry no rewards or combat weight; speed checks would reject honest lag.
        if (!serverWalkableTile(p.sector, tile)) return null;
        p.tile = tile;
        p.movementSeq = (p.movementSeq ?? 0) + 1;
        p.lastWorldSeenAt = p.lastSeenAt = this.now();
        if (p.sector > 0) p.lastFieldActionAt = p.lastSeenAt;
        if (this === onlineStore) refreshOnlinePresence();
        return p;
    }

    commitWorldPosition(name: string, rawPosition: WorldPosition, expectedSequence: number, gaitPresentation?: OnlinePlayer['gaitPresentation']): OnlinePlayer | null {
        if (this === onlineStore) checkpointOnlinePresence();
        const p = this.get(name), model = sectorPositionModel(p?.sector ?? 0), position = model.read(rawPosition);
        if (!p || !position || p.inBattle || (p.movementSeq ?? 0) !== expectedSequence
            || (p.travelingUntil !== undefined && p.travelingUntil > this.now())) return null;
        const location = model.location(position);
        if (location.sector !== p.sector || location.tile === undefined) return null;
        const previous = model.read(p.worldPosition) ?? model.fallback(p.sector, p.tile ?? 78);
        // Map startup adopts the stationary server cursor to start its speed
        // clock. That acknowledgement is not movement. A real fractional
        // step on the same tile still counts as an interruption.
        // The walker's point/cursor round-trip can differ by ~1e-14 tiles.
        // Keep the canonical cursor for this tiny tolerance, so repeated
        // acknowledgements cannot accumulate movement without a sequence tick.
        const distance = previous ? model.distanceWithin(previous, position, 0) : null;
        const stationary = distance !== null && distance <= 1e-9;
        p.worldPosition = stationary ? previous! : position;
        p.tile = stationary ? model.location(previous!).tile : location.tile;
        if (!stationary) {
            p.movementSeq = (p.movementSeq ?? 0) + 1;
            p.gaitPresentation = gaitPresentation;
        }
        p.lastWorldSeenAt = p.lastSeenAt = this.now();
        if (p.sector > 0) p.lastFieldActionAt = p.lastSeenAt;
        if (this === onlineStore) refreshOnlinePresence();
        return p;
    }

    sweepStale(): OnlinePlayer[] {
        if (this === onlineStore) checkpointOnlinePresence();
        const now = this.now();
        const removed: OnlinePlayer[] = [];
        for (const [k, p] of this.players) {
            if (now - p.lastSeenAt > this.offlineAfterMs) {
                const departureSector = p.sector;
                // Silent: the sweep's own onSweep announces this departure.
                this.settleMaturedTravel(k, p, now, false);
                this.players.delete(k);
                this.removeFromSector(k, p.sector);
                this.settledTravelKeys.delete(k);
                // Include boot rows in departure notifications. Camp creation
                // revalidates their location separately from the display row.
                removed.push(departureSector === p.sector ? p : { ...p, departureSector });
            }
        }
        if (this === onlineStore) refreshOnlinePresence();
        return removed;
    }

    size(): number {
        return this.players.size;
    }
}

/**
 * Process-wide singleton. Import this from the heartbeat + presence consumers.
 * On the single Railway instance every handler shares this exact map.
 */
export const onlineStore: OnlineStateStore = new MemoryOnlineStateStore();
