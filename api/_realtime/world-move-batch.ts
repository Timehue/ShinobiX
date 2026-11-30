/**
 * Batched world-move delivery.
 *
 * Every accepted world move used to go out as its own `presence:world` frame to
 * every socket in the sector (plus any neighbouring sector within view, see
 * world-seam-rooms.ts). A walker sends a move about every 150 ms, so W walkers
 * cost about 6.7 x W frames a second per recipient: the O(N^2) shape that set
 * the 09-18 capacity ceiling (docs/security-performance-audit-2026-11-04.md #2).
 *
 * Moves are now collected per room and flushed every WORLD_MOVE_BATCH_MS as ONE
 * `presence:worlds` frame per recipient, however many walkers moved: about 10
 * frames a second each. Within one window only a mover's newest position is
 * kept; the client already walks the graph path between accepted positions
 * (world-peer-motion.ts), so nothing visible is lost, and 100 ms is under one
 * move interval.
 *
 * Clients declare `worldBatch: 1` in the socket handshake. A tab still running
 * an older bundle does not know `presence:worlds`, so while any such tab is
 * connected it keeps getting the per-move frames, sent to the room minus the
 * batched clients. Same two-room pattern as presence-broadcast.ts.
 * Single-instance only, like the rest of api/_realtime.
 */
import type { Server as IOServer, Socket } from 'socket.io';
import { countGameMetric } from '../_game-metrics.js';

export const WORLD_MOVE_BATCH_MS = 100;
// socket.io targets are unions (`to(a).to(b)` is a OR b), so each kind of client
// gets the sector room MINUS the other kind's room.
export const WORLD_BATCHED_ROOM = 'world:batched';
export const WORLD_LEGACY_ROOM = 'world:legacy';

export type WorldMoveFrame = { sector: number; name: string; sequence: number; [key: string]: unknown };
type BroadcastTarget = Pick<IOServer, 'to'>;

let io: BroadcastTarget | null = null;
let legacyClients = 0;
const pending = new Map<string, Map<string, WorldMoveFrame>>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function setWorldMoveBatchIo(next: BroadcastTarget | null): void {
    io = next;
    if (!next) {
        pending.clear();
        legacyClients = 0;
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = null;
    }
}

export function worldMoveBatchingActive(): boolean { return io !== null; }

/** Put a connected socket in the batched room, or count it as a per-move client. */
export function registerWorldMoveClient(socket: Pick<Socket, 'join' | 'on'>, batched: boolean): void {
    socket.join(batched ? WORLD_BATCHED_ROOM : WORLD_LEGACY_ROOM);
    if (batched) return;
    legacyClients += 1;
    socket.on('disconnect', () => { legacyClients = Math.max(0, legacyClients - 1); });
}

/** Queue one accepted move for `room`; per-move clients still get it at once. */
export function queueWorldMove(room: string, frame: WorldMoveFrame): void {
    const target = io;
    if (!target) return;
    if (legacyClients > 0) { target.to(room).except(WORLD_BATCHED_ROOM).emit('presence:world', frame); countGameMetric('world.frame'); }
    let moves = pending.get(room);
    if (!moves) { moves = new Map(); pending.set(room, moves); }
    const key = frame.name.toLowerCase(), previous = moves.get(key);
    if (!previous || frame.sequence >= previous.sequence) moves.set(key, frame);
    if (!flushTimer) {
        flushTimer = setTimeout(flushFromTimer, WORLD_MOVE_BATCH_MS);
        flushTimer.unref?.();
    }
}

// A throw inside a timer callback is an uncaught exception, which would take
// the whole single-instance server down over one bad frame.
function flushFromTimer(): void {
    try { flushWorldMoves(); }
    catch (error) { console.error('[world-move] batch flush failed:', (error as Error)?.message ?? error); }
}

export function flushWorldMoves(): void {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    const target = io, batch = [...pending];
    pending.clear();
    if (!target) return;
    for (const [room, moves] of batch) {
        target.to(room).except(WORLD_LEGACY_ROOM).emit('presence:worlds', { moves: [...moves.values()] });
    }
    // Room broadcasts, not per-socket frames (api/_game-metrics.ts derives frames per move).
    countGameMetric('world.frame', batch.length);
}

/** Test-only: pending room -> moves, and the live per-move client count. */
export function __worldMoveBatchStateForTest(): { pending: Map<string, Map<string, WorldMoveFrame>>; legacyClients: number } {
    return { pending, legacyClients };
}
