/**
 * Players just over a sector border ("seam peers").
 *
 * The live socket store holds only the current sector. Players near a border
 * in the next sector came from a nearby poll (`GET /api/player/world-move`)
 * every 2 s, about half of a player's requests. The server now also pushes an
 * accepted world move to every neighbouring sector within view of the mover
 * (api/_realtime/world-seam-rooms.ts), so with the socket live:
 *   - a known seam peer's move is applied straight from the push;
 *   - a peer the client has never seen, and who is within view, asks for one
 *     poll at once (the push carries no avatar or level);
 *   - a push that lands out of view (beyond the server's nearby radius, or the
 *     server's farewell frame) drops that peer at once, as the 2 s poll did;
 *   - the poll itself slows to a 10 s reconcile, which also drops anyone who
 *     went offline or walked out of range.
 * Without the socket the poll keeps its 2 s pace.
 */
import type { PlayerRecord } from '../types/character';
import type { WorldPosition } from '../../../shared/world-position';
import { playerSlug } from './utils';

export type SeamMove = { sector: number; name: string; sequence: number; worldPosition: WorldPosition;
    tile?: number; gaitPresentation?: PlayerRecord['gaitPresentation'] };

export const SEAM_POLL_MS = 2_000;
export const SEAM_POLL_LIVE_MS = 10_000;
/** Fastest a push may pull the poll forward. */
export const SEAM_POLL_MIN_GAP_MS = 1_500;
/** With no accepted reply for this long, the shown peers are cleared. */
export const seamStaleAfterMs = (socketLive: boolean) => socketLive ? SEAM_POLL_LIVE_MS * 2 + 5_000 : 6_000;
/** The server's nearby radius (api/_realtime/world-movement-service.ts). */
export const SEAM_VIEW_RADIUS = 10;

// ── Small module-level channel, fed by use-presence-socket ──────────────────
const moveHandlers = new Set<(move: SeamMove) => void>();
const liveHandlers = new Set<(live: boolean) => void>();
let socketLive = false;
let localPosition: WorldPosition | null = null;

export function publishSeamMove(move: SeamMove): void { moveHandlers.forEach(h => h(move)); }
export function onSeamMove(fn: (move: SeamMove) => void): () => void { moveHandlers.add(fn); return () => { moveHandlers.delete(fn); }; }
export function setSeamSocketLive(live: boolean): void {
    if (live === socketLive) return;
    socketLive = live;
    liveHandlers.forEach(h => h(live));
}
export function seamSocketLive(): boolean { return socketLive; }
export function onSeamSocketLive(fn: (live: boolean) => void): () => void { liveHandlers.add(fn); return () => { liveHandlers.delete(fn); }; }
/** The local player's last server-confirmed world position. */
export function setLocalWorldPosition(position: WorldPosition | null | undefined): void { localPosition = position ?? null; }
export function getLocalWorldPosition(): WorldPosition | null { return localPosition; }

/**
 * Apply a seam push to the shown nearby list.
 * `known` holds full records seen recently (nearby replies and the live
 * sector), so a player who just walked out of this sector keeps their
 * avatar instead of waiting for a poll.
 */
export function applySeamMove(players: readonly PlayerRecord[], move: SeamMove,
    known: ReadonlyMap<string, PlayerRecord>, visible = true): { players: readonly PlayerRecord[]; unknown: boolean; record?: PlayerRecord } {
    const key = playerSlug(move.name);
    const index = players.findIndex(p => playerSlug(p.name) === key);
    const base = index >= 0 ? players[index] : known.get(key);
    if (!base) return { players, unknown: visible };
    if (move.sequence <= (base.movementSequence ?? -1)) return { players, unknown: false };
    const next: PlayerRecord = { ...base, currentSector: move.sector, worldPosition: move.worldPosition, movementSequence: move.sequence,
        gaitPresentation: move.gaitPresentation, ...(move.tile !== undefined ? { tile: move.tile } : {}) };
    const shown = !visible ? dropSeamPeer(players, move.name)
        : index >= 0 ? players.map((p, i) => i === index ? next : p) : [...players, next];
    return { players: shown, unknown: false, record: next };
}

/** Remove a border player who walked out of view; the same list when they were not shown. */
export function dropSeamPeer(players: readonly PlayerRecord[], name: string): readonly PlayerRecord[] {
    const key = playerSlug(name);
    return players.some(p => playerSlug(p.name) === key) ? players.filter(p => playerSlug(p.name) !== key) : players;
}

type PollReply ={ ok: boolean; players?: PlayerRecord[]; worldPosition?: WorldPosition | null };

/** The nearby reconcile poll: 2 s without the socket, 10 s with it, sooner on demand. */
export function startSeamPoller({ request, onPlayers, onExpire, hidden = () => document.hidden, live = seamSocketLive,
    now = Date.now, setTimer = setTimeout as (fn: () => void, ms: number) => unknown, clearTimer = clearTimeout as (timer: unknown) => void }: {
    request: (signal: AbortSignal) => Promise<PollReply>;
    onPlayers: (players: PlayerRecord[]) => void;
    onExpire: () => void;
    hidden?: () => boolean;
    live?: () => boolean;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (timer: unknown) => void;
}) {
    const abort = new AbortController();
    const moves = new Map<string, { sequence: number; record: PlayerRecord | null }>();
    let timer: unknown, acceptedAt = 0, inFlight = false, again = false, startedAt = -Infinity;
    const schedule = (ms: number) => { clearTimer(timer); timer = setTimer(() => void run(), ms); };
    const soonDelay = () => Math.max(0, SEAM_POLL_MIN_GAP_MS - (now() - startedAt));
    async function run(): Promise<void> {
        if (abort.signal.aborted) return;
        if (inFlight) { again = true; return; }
        inFlight = true; startedAt = now(); moves.clear();
        try {
            if (!hidden()) {
                const before = localPosition;
                const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(8_000)]);
                const reply = await request(signal);
                if (!signal.aborted && reply.ok === true && Array.isArray(reply.players)
                    && reply.players.every(p => typeof p?.name === 'string' && playerSlug(p.name))) {
                    // A poll started before a step may include an earlier position,
                    // or may omit a new arrival. Only merge pushes for this poll.
                    const peers = new Map(reply.players.map(p => [playerSlug(p.name), p]));
                    for (const [key, move] of moves) {
                        if ((peers.get(key)?.movementSequence ?? -1) > move.sequence) continue;
                        if (move.record) peers.set(key, move.record);
                        else peers.delete(key);
                    }
                    if (before === localPosition && reply.worldPosition !== undefined) setLocalWorldPosition(reply.worldPosition);
                    onPlayers([...peers.values()]);
                    acceptedAt = now();
                }
            }
        } catch { /* Reconcile below, including expiry after a lost connection. */ }
        inFlight = false;
        if (abort.signal.aborted) return;
        const isLive = live();
        if (now() - acceptedAt > seamStaleAfterMs(isLive)) onExpire();
        if (again) { again = false; schedule(soonDelay()); }
        else schedule(isLive ? SEAM_POLL_LIVE_MS : SEAM_POLL_MS);
    }
    void run();
    return {
        noteMove(move: SeamMove, record: PlayerRecord | null) {
            const key = playerSlug(move.name);
            if (inFlight && move.sequence > (moves.get(key)?.sequence ?? -1)) moves.set(key, { sequence: move.sequence, record });
        },
        /** Poll as soon as the minimum gap allows (a new peer came into view). */
        soon(): void { if (inFlight) again = true; else schedule(soonDelay()); },
        stop(): void { abort.abort(); clearTimer(timer); },
    };
}
