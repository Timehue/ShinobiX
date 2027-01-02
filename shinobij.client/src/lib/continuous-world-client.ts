import { sectorMapOf } from '../../../shared/world-maps';
import { SECTOR_TILE_COUNT } from '../../../shared/sector-grid';
import layoutUrl from '../../../shared/continuous-world-layout.json?url';
import { buildWorldNavigationInSlices, worldGraphVersion } from '../../../shared/continuous-world-navigation';
import { createWorldPositionModel, type WorldPosition } from '../../../shared/world-position';
import type { VersionedWorldSpace } from '../../../shared/continuous-world-space';
import type { PlayerRecord } from '../types/character';
import type { WorldRunAction, WorldRunWindow } from '../../../shared/world-run';

export type WorldMovementReply = { ok: boolean; reason?: string; error?: string; sector?: number; tile?: number; sequence?: number; worldPosition?: WorldPosition | null; players?: PlayerRecord[]; run?: WorldRunWindow;
    /** Only on the startup `adopt` action: whether this server adopted its cursor. Missing = a server without the action. */
    adopted?: boolean };
let loaded: Promise<Awaited<ReturnType<typeof readLayout>>> | undefined;
/** A fresh task: unlike setTimeout(0), a channel message is not clamped to 4 ms once nested. */
const nextTask = () => new Promise<void>(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(null);
});
async function readLayout() {
    const response = await fetch(layoutUrl, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error('World layout unavailable');
    const raw = await response.json() as VersionedWorldSpace;
    const space = { ...raw, layoutVersion: worldGraphVersion(raw.layoutVersion) };
    return prepareSpace(space);
}
async function prepareSpace(space: VersionedWorldSpace) {
    // About 33k walkable cells: built in short slices so a phone keeps painting meanwhile.
    const navigation = await buildWorldNavigationInSlices(space, nextTask), nodes = navigation.byId;
    return { space, nodes, navigation, model: createWorldPositionModel(space.layoutVersion, nodes, space.roads, space.chunks) };
}
const planes = new WeakMap<VersionedWorldSpace, ReturnType<typeof prepareSpace>>();
export function loadContinuousWorld(space?: VersionedWorldSpace) {
    if (space) {
        const world = planes.get(space) ?? prepareSpace(space).catch(error => { planes.delete(space); throw error; });
        planes.set(space, world);
        return world;
    }
    loaded ??= readLayout().catch(error => { loaded = undefined; throw error; });
    return loaded;
}
function checkedReply(reply: WorldMovementReply, success: boolean, runOnly = false) {
    const valid = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
    const run = reply?.run;
    if (typeof reply?.ok !== 'boolean' || (reply.ok && !success)
        || (reply.worldPosition && (!valid(reply.sector) || !sectorMapOf(reply.sector) || !valid(reply.tile) || reply.tile >= SECTOR_TILE_COUNT || !valid(reply.sequence)))
        || (reply.ok && !runOnly && !reply.worldPosition)
        || (runOnly && !run)
        || (run && (!valid(run.serverTime) || !valid(run.endsAt) || !valid(run.readyAt) || run.readyAt < run.endsAt))) {
        throw new Error('The map could not confirm your movement. Try again.');
    }
    return reply;
}

async function readMovement(body?: object, signal?: AbortSignal, runOnly = false, step = false): Promise<WorldMovementReply> {
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(15_000);
    const response = await fetch('/api/player/world-move', {
        method: body ? 'POST' : 'GET', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    }).catch((error: unknown) => { if (step && !signal?.aborted) return null; throw error; });
    // A step the server never judged (no connection, a timeout, a 429 or a 5xx) was not refused.
    // Answered without a cursor, the walker keeps its route and sends the same update again.
    if (!response || (step && (response.status === 429 || response.status >= 500))) return { ok: false, reason: 'unanswered' };
    // A 409 still carries the authoritative position or the remaining cooldown.
    if (!response.ok && response.status !== 409) throw new Error('World connection unavailable.');
    return checkedReply(await response.json(), response.ok, runOnly);
}

/**
 * Map startup in one round trip: the server reads its own cursor for this player and adopts it
 * (which starts its speed clock), and answers with that cursor. The request carries no position.
 */
export function worldAdoptRequest(signal?: AbortSignal): Promise<WorldMovementReply> {
    return readMovement({ action: 'adopt' }, signal);
}
export async function worldMovementRequest(position?: WorldPosition, expectedSequence?: number, signal?: AbortSignal,
    gaitPresentation?: PlayerRecord['gaitPresentation']): Promise<WorldMovementReply> {
    if (!position) return readMovement(undefined, signal);
    const payload = { worldPosition: position, expectedSequence, gaitPresentation };
    signal?.throwIfAborted();
    const socket = await import('./presence-socket');
    signal?.throwIfAborted();
    const request = socket.requestRealtime('world:move', payload);
    if (request) {
        const reply = await request.catch(() => null);
        signal?.throwIfAborted();
        if (reply) return checkedReply(reply as WorldMovementReply, true);
    }
    // Retry a lost acknowledgement with the same sequence while the map is still open.
    return readMovement(payload, signal, false, true);
}

export function worldRunRequest(action: WorldRunAction, signal: AbortSignal): Promise<{ ok: boolean; run?: WorldRunWindow }> {
    return readMovement({ action }, signal, true);
}
