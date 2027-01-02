import { randomUUID } from 'node:crypto';
import { readWorldGaitPresentation } from '../../shared/player-model-ref.js';
import { sectorPositionModel } from '../_coast-walk-space.js';
import { coastExits } from '../../shared/coast-world.js';
import { sameWorldMap, isCoastSector } from '../../shared/world-maps.js';
import { coastEntryRefusalFor } from '../_coast-admission.js';
import { sectorExits } from '../../shared/sector-links.js';
import { onlineStore } from './online-store.js';
import { createWorldMovementGate } from './world-movement.js';
import { clearTravelLeaseIfSame, setTravelLease, type TravelLease } from './travel-lease.js';
import { kv } from '../_storage.js';
import { noteWalkedTile } from './walked-tile.js';
import type { OnlinePlayer } from './types.js';
import { pushWorldMovement } from './notify.js';
import { toPlayerRecord } from './presence-input.js';
import { worldDistance } from '../../shared/continuous-world-space.js';
import { worldRunWindow } from './world-run.js';
import { sectorPlayerGaitsEnabled } from '../_release-flags.js';

const gate = createWorldMovementGate(), pending = new Set<string>();
export function worldMovementSnapshot(player: OnlinePlayer) {
    const model = sectorPositionModel(player.sector);
    const worldPosition = model.read(player.worldPosition) ?? model.fallback(player.sector, player.tile ?? 78);
    return { sector: player.sector, tile: player.tile ?? (worldPosition ? model.location(worldPosition).tile : undefined),
        sequence: player.movementSeq ?? 0, worldPosition };
}

/** Owner approved nearby presentation. Combat still uses authoritative sectors. */
export function nearbyWorldPlayers(viewer: OnlinePlayer) {
    const model = sectorPositionModel(viewer.sector), cursor = worldMovementSnapshot(viewer).worldPosition;
    if (!cursor) return [];
    const origin = model.point(cursor), now = Date.now();
    // Preserve roster order on ties. Only the nearest 24 can reach the client.
    const limit = 24;
    const nearest: { player: OnlinePlayer; position: NonNullable<typeof cursor>; distance: number }[] = [];
    for (const player of onlineStore.list()) {
        if (player.name === viewer.name || !sameWorldMap(viewer.sector, player.sector) || !((player.travelingUntil ?? 0) <= now)) continue;
        const position = model.read(player.worldPosition) ?? model.fallback(player.sector, player.tile ?? 78);
        if (!position) continue;
        const distance = worldDistance(origin, model.point(position));
        if (!(distance <= 10) || (nearest.length === limit && distance >= nearest[limit - 1]!.distance)) continue;
        let index = nearest.length;
        while (index && nearest[index - 1]!.distance > distance) index--;
        nearest.splice(index, 0, { player, position, distance });
        if (nearest.length > limit) nearest.pop();
        // Once all slots are at the viewer's point, nobody later can be closer.
        if (nearest.length === limit && nearest[limit - 1]!.distance === 0) break;
    }
    return nearest.map(({ player, position }) => ({ ...toPlayerRecord(player), worldPosition: position, movementSequence: player.movementSeq ?? 0 }));
}

/**
 * Map startup in one round trip. The client used to read the server cursor (GET) and then
 * post that same cursor back to adopt it, which starts the speed clock. This does both on
 * the server, from the server's own record: the request carries no position or sequence,
 * and the adoption still goes through the same gate as every step.
 */
export async function adoptWorldPosition(name: string) {
    const player = onlineStore.get(name);
    if (!player) return { ok: false as const, reason: 'offline' };
    const { worldPosition, sequence } = worldMovementSnapshot(player);
    return applyWorldMovement(name, { worldPosition, expectedSequence: sequence });
}

/** Both transports use this authority boundary. Only zone changes mint a durable lease. */
export async function applyWorldMovement(name: string, payload: unknown) {
    const player = onlineStore.get(name);
    if (!player) return { ok: false as const, reason: 'offline' };
    if (pending.has(player.name)) return { ok: false as const, reason: 'busy', ...worldMovementSnapshot(player) };
    pending.add(player.name);
    try {
        const body = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
        const now = Date.now(), sequence = player.movementSeq ?? 0;
        const admitted = gate.admit(player, body.worldPosition, body.expectedSequence, now);
        if (!admitted.ok) return { ...admitted, ...worldMovementSnapshot(player) };
        const requestedGait = readWorldGaitPresentation(body.gaitPresentation);
        const gaitPresentation = requestedGait?.gait === 'run' &&
            (!sectorPlayerGaitsEnabled() || worldRunWindow(player.name, now).endsAt <= now)
            ? { ...requestedGait, gait: 'walk' as const } : requestedGait;
        const origin = player.sector;
        let moved: OnlinePlayer | null;
        if (admitted.sector !== origin) {
            const exit = (isCoastSector(origin) ? coastExits(origin) : sectorExits(origin)).find(e => e.destinationSector === admitted.sector);
            if (!exit) return { ok: false as const, reason: 'road', ...worldMovementSnapshot(player) };
            if (isCoastSector(admitted.sector)) {
                const refusal = await coastEntryRefusalFor(name, admitted.sector, now);
                if (refusal) return { ok: false as const, reason: 'coast-locked', error: refusal.error, ...worldMovementSnapshot(player) };
                const current = onlineStore.get(name);
                if (!current || current.sector !== origin || (current.movementSeq ?? 0) !== sequence || current.inBattle || (current.travelingUntil ?? 0) > now)
                    return { ok: false as const, reason: 'superseded', ...(current ? worldMovementSnapshot(current) : {}) };
            }
            const lease: TravelLease = { originSector: origin, destinationSector: admitted.sector, arrivalAt: now,
                arrivalTile: admitted.tile, worldPosition: admitted.position, moveId: randomUUID().replace(/-/g, '') };
            await setTravelLease(name, lease, now);
            const current = onlineStore.get(name);
            if (!current || current.sector !== origin || (current.movementSeq ?? 0) !== sequence || current.inBattle) {
                await clearTravelLeaseIfSame(name, lease);
                return { ok: false as const, reason: 'superseded', ...(current ? worldMovementSnapshot(current) : {}) };
            }
            const crossed = onlineStore.startTravel(name, admitted.sector, now, origin, admitted.tile, admitted.position, gaitPresentation);
            if (!crossed) {
                await clearTravelLeaseIfSame(name, lease);
                return { ok: false as const, reason: 'locked', ...worldMovementSnapshot(current) };
            }
            moved = crossed;
        } else {
            moved = onlineStore.commitWorldPosition(name, admitted.position, sequence, gaitPresentation);
        }
        if (!moved) return { ok: false as const, reason: 'superseded', ...worldMovementSnapshot(onlineStore.get(name) ?? player) };
        void noteWalkedTile(kv, name, moved.sector, moved.tile, now, moved.worldPosition);
        pushWorldMovement(moved.sector, moved.displayName, moved.tile, moved.movementSeq ?? 0, admitted.position, moved.gaitPresentation);
        return { ok: true as const, ...worldMovementSnapshot(moved), originSector: origin };
    } catch {
        return { ok: false as const, reason: 'unavailable', ...worldMovementSnapshot(onlineStore.get(name) ?? player) };
    } finally { pending.delete(player.name); }
}
