/**
 * Client Socket.IO presence layer (Phase 2 / Step 3).
 *
 * A thin, framework-agnostic wrapper around one socket connection. It is
 * ADDITIVE over the HTTP `/api/player/heartbeat` poll — if the socket never
 * connects (server has DISABLE_REALTIME=1, cPanel/Passenger, network), the app
 * keeps working on the HTTP heartbeat alone. The socket buys two things:
 *
 *   1. INSTANT sector presence — `presence:sector` snapshots arrive the moment
 *      someone joins / moves / changes state in your sector (no poll wait), and
 *      `presence:gone` removes players the instant the server sweeps them.
 *   2. INSTANT attack/challenge delivery — `presence:kick` nudges the client to
 *      run an off-cycle heartbeat immediately. The HTTP heartbeat remains the
 *      authoritative carrier of pendingAttacker / pendingChallenges, so there is
 *      no double-delivery and nothing is lost if a push is missed.
 *
 * NOTE: this is the SHINOBIX game socket. PvP battles use their own stream
 * (/api/pvp/stream, lib/pvp-stream-transport.ts); no Supabase Realtime client remains.
 *
 * Auth mirrors the HTTP interceptor (token preferred, password fallback) and is
 * re-read on every (re)connect so a token the HTTP path just re-minted is used.
 *
 * Connection target: same-origin in production (Railway serves SPA + socket).
 * Set VITE_REALTIME_URL to point a dev build (localhost:5173) at a remote
 * backend — the server allowlists localhost origins for the socket CORS.
 */
import { io, type Socket } from 'socket.io-client';
import { getSocketAuth, SAVE_VERSION_EVENT, type SaveVersionEventDetail } from '../authFetch';
import { getFingerprintSync } from '../fingerprint';
import { RECONNECT_DELAY_MAX_MS, RECONNECT_RANDOMIZATION_FACTOR, reconnectBaseDelayMs } from './reconnect-spread';
import { SECTOR_CHAT_EVENT } from '../../../shared/sector-chat';
import { CHAT_PUSH_EVENT, parseChatPush, type ChatPush } from '../../../shared/chat-push';
import { ROSTER_REV_EVENT, readRosterRevHint } from '../../../shared/roster-hint';
import type { PlayerRecord } from '../types/character';
import type { WorldPosition } from '../../../shared/world-position';
import { presenceForTransport } from '../../../shared/account-presence';

export type PresenceFrame = {
    journeyTab?: string;
    sector: number;
    /** Explicit navigation intent; a stale sector-0 report is not town entry. */
    enterTown?: boolean;
    /** Already slimmed by presenceCharacter() before it reaches here. */
    character: unknown;
    travelingUntil?: number;
    inBattle?: boolean;
    /** Original-cased name for display; server validates it matches the identity. */
    displayName?: string;
    /** Within-sector tile (0..143) for live peer rendering; display-only. */
    tile?: number;
    continuousWorld?: boolean;
};

type SectorHandler = (sector: number, players: PlayerRecord[]) => void;
type PlayerHandler = (sector: number, player: PlayerRecord) => void;
type MoveHandler = (sector: number, name: string, tile: number, sequence: number) => void;
type WorldMoveHandler = (data: { sector: number; name: string; sequence: number; worldPosition: WorldPosition;
    gaitPresentation?: PlayerRecord['gaitPresentation'] }) => void;
/** `sector` is the sector they left, when the server says (every leave does). */
type GoneHandler = (names: string[], sector?: number) => void;
type KickHandler = (reason: string) => void;
type StatusHandler = (connected: boolean) => void;
export type TowerRealtimeKick =
    | { channel: 'reconcile'; reason: 'socket-connected' }
    | { channel: 'party'; reason: 'created' | 'changed' | 'launched' | 'closed'; partyId?: string; version?: number }
    | { channel: 'session'; reason: 'started' | 'action' | 'afk' | 'settled'; runId: string; actionVersion?: number }
    | { channel: 'pvp'; reason: 'queued' | 'matched' | 'ready' | 'action' | 'settled' | 'closed'; matchId?: string; version?: number };
type TowerKickHandler = (kick: TowerRealtimeKick) => void;
/** A sector's chat has a new line; the payload is a hint, the text is refetched. */
type SectorChatHandler = (sector: number, ts: number) => void;
/** A subscribed tavern or clan chat changed; the payload is a hint (lib/chat-push.ts). */
type ChatPushHandler = (push: ChatPush) => void;

let socket: Socket | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
// Retrying a handshake the server refused (see the connect_error handler).
let handshakeRetryTimer: ReturnType<typeof setTimeout> | null = null;
let handshakeRefusals = 0;
const HANDSHAKE_RETRY_MAX_MS = 30_000;
// A blip clears within a few tries; a credential that is really wrong never
// will, and with the password fallback each try spends the player's login
// budget. Stop after this many; the next connectRealtime() starts afresh.
const HANDSHAKE_RETRY_LIMIT = 8;
let latestFrame: PresenceFrame | null = null;

const sectorHandlers = new Set<SectorHandler>();
const joinHandlers = new Set<PlayerHandler>();
const updateHandlers = new Set<PlayerHandler>();
const moveHandlers = new Set<MoveHandler>();
const worldMoveHandlers = new Set<WorldMoveHandler>();
type RoadHandler=(snapshot:import('../../../shared/first-pact-travelers').RoadRoster)=>void;
const roadHandlers=new Set<RoadHandler>();
const goneHandlers = new Set<GoneHandler>();
const kickHandlers = new Set<KickHandler>();
const towerKickHandlers = new Set<TowerKickHandler>();
const sectorChatHandlers = new Set<SectorChatHandler>();
const chatPushHandlers = new Set<ChatPushHandler>();
const rosterRevHandlers = new Set<(rev: string) => void>();
const statusHandlers = new Set<StatusHandler>();

// Keepalive cadence — the "15-30s client heartbeat" that keeps server presence
// fresh inside the 45-60s offline window.
const PING_MS = 20_000;

const REALTIME_URL = (import.meta.env.VITE_REALTIME_URL as string | undefined) || undefined;

function buildAuth(): Record<string, unknown> {
    const { token, name, password } = getSocketAuth();
    const fp = getFingerprintSync();
    const auth: Record<string, unknown> = {};
    if (token) auth['x-player-token'] = token;
    if (name) auth['x-player-name'] = name;
    if (!token && password) auth['x-player-password'] = password;
    if (fp) auth['x-client-fp'] = fp;
    // This client understands batched `presence:updates` frames
    // (api/_realtime/presence-broadcast.ts); without it the server sends a
    // `presence:update` per change instead. Single `presence:update` frames
    // still arrive either way (a travel start, api/player/travel.ts), so that
    // handler below stays.
    auth.presenceBatch = 1;
    // Also batched world moves: one `presence:worlds` frame per 100 ms instead of
    // a `presence:world` frame per walker step (api/_realtime/world-move-batch.ts).
    auth.worldBatch = 1;
    // Ride initial presence on the handshake for an instant first paint.
    if (latestFrame) auth.presence = presenceForTransport(latestFrame);
    return auth;
}

export function isRealtimeConnected(): boolean {
    return !!socket?.connected;
}

/** Connect (idempotent). Pass current presence so the server places you immediately. */
export function connectRealtime(initialFrame: PresenceFrame): void {
    latestFrame = initialFrame;
    if (socket) {
        // Already have a socket — just refresh presence.
        updatePresence(initialFrame);
        return;
    }
    const opts = {
        // Function form: every handshake, including socket.io's automatic
        // reconnects, carries the CURRENT presence frame and credentials, not
        // the ones captured when this socket was first created.
        auth: (cb: (auth: Record<string, unknown>) => void) => cb(buildAuth()),
        reconnection: true,
        reconnectionDelay: reconnectBaseDelayMs(!!initialFrame.inBattle),
        reconnectionDelayMax: RECONNECT_DELAY_MAX_MS,
        randomizationFactor: RECONNECT_RANDOMIZATION_FACTOR,
        // Let socket.io negotiate the best transport (polling → upgrade) for
        // maximum compatibility behind proxies.
    };
    socket = REALTIME_URL ? io(REALTIME_URL, opts) : io(opts);

    socket.on('connect', () => {
        // Re-assert authoritative presence on every (re)connect, then immediately
        // pull the current sector roster so a reconnecting client repopulates its
        // sector-mates at once instead of waiting up to 20s for the next HTTP
        // reconcile. Without this, peers briefly vanish after any socket blip.
        handshakeRefusals = 0;
        if (latestFrame) {
            socket?.emit('presence', presenceForTransport(latestFrame));
            socket?.emit('presence:request', { sector: latestFrame.sector });
        }
        statusHandlers.forEach((h) => h(true));
    });
    socket.on('disconnect', () => {
        // Runs before socket.io schedules its reconnect, so this drop's first
        // retry uses a freshly spread base delay (lib/reconnect-spread.ts): a
        // deploy that drops everyone at once no longer reconnects everyone in
        // the same second, and a player mid-fight still comes back fast.
        socket?.io.reconnectionDelay(reconnectBaseDelayMs(!!latestFrame?.inBattle));
        statusHandlers.forEach((h) => h(false));
    });
    // A handshake the SERVER refused (the auth middleware's `next(error)`)
    // destroys the socket and socket.io never retries it. Storage hiccups
    // surface there as "unauthorized" (a timed-out session read during a
    // reconnect rush), so without this the player stayed off the live socket
    // until a reload. Retry with a spread, capped backoff; the function-form
    // `auth` above sends fresh credentials each time. Transport errors leave
    // the socket `active` and socket.io's own reconnect handles them.
    socket.on('connect_error', () => {
        const refused = socket;
        if (!refused || refused.active) return;
        handshakeRefusals += 1;
        if (handshakeRefusals > HANDSHAKE_RETRY_LIMIT) return;
        const delay = Math.min(HANDSHAKE_RETRY_MAX_MS,
            reconnectBaseDelayMs(false) * 2 ** Math.min(4, handshakeRefusals - 1));
        if (handshakeRetryTimer) clearTimeout(handshakeRetryTimer);
        handshakeRetryTimer = setTimeout(() => {
            handshakeRetryTimer = null;
            if (socket === refused && !refused.connected && !refused.active) refused.connect();
        }, delay);
    });

    socket.on('presence:sector', (data: { sector: number; players: PlayerRecord[] } | null) => {
        if (!data) return;
        const players = Array.isArray(data.players) ? data.players : [];
        sectorHandlers.forEach((h) => h(data.sector, players));
    });
    socket.on('presence:join', (data: { sector?: number; player?: PlayerRecord } | null) => {
        if (!data?.player || typeof data.sector !== 'number') return;
        joinHandlers.forEach((h) => h(data.sector!, data.player!));
    });
    socket.on('presence:update', (data: { sector?: number; player?: PlayerRecord } | null) => {
        if (!data?.player || typeof data.sector !== 'number') return;
        updateHandlers.forEach((h) => h(data.sector!, data.player!));
    });
    // Batched state changes: one frame per sector flush (~2/s) instead of one per
    // change. Each entry is applied exactly like a single `presence:update`.
    socket.on('presence:updates', (data: { sector?: number; players?: PlayerRecord[] } | null) => {
        if (!data || typeof data.sector !== 'number' || !Array.isArray(data.players)) return;
        for (const player of data.players) {
            // One malformed entry must not cost the rest of the batch.
            if (player && typeof player.name === 'string' && player.name) updateHandlers.forEach((h) => h(data.sector!, player));
        }
    });
    socket.on('presence:move', (data: { sector?: number; name?: string; tile?: number; sequence?: number } | null) => {
        if (!data || typeof data.sector !== 'number' || typeof data.name !== 'string' || typeof data.tile !== 'number') return;
        moveHandlers.forEach((h) => h(data.sector!, data.name!, data.tile!, Number(data.sequence ?? 0)));
    });
    const worldMove = (data: Parameters<WorldMoveHandler>[0] | null) => {
        if (data && typeof data.name === 'string' && Number.isSafeInteger(data.sequence)) worldMoveHandlers.forEach(h => h(data));
    };
    socket.on('presence:world', worldMove);
    // A batch is applied exactly like its moves one by one; one bad entry costs only itself.
    socket.on('presence:worlds', (data: { moves?: Parameters<WorldMoveHandler>[0][] } | null) => {
        if (Array.isArray(data?.moves)) data.moves.forEach(worldMove);
    });
    socket.on('presence:leave', (data: { names?: string[]; sector?: number } | null) => {
        if (!data?.names?.length) return;
        const sector = typeof data.sector === 'number' ? data.sector : undefined;
        goneHandlers.forEach((h) => h(data.names!, sector));
    });
    socket.on('presence:gone', (data: { names?: string[] } | null) => {
        if (!data?.names?.length) return;
        goneHandlers.forEach((h) => h(data.names!));
    });
    socket.on('presence:kick', (data: { reason?: string } | null) => {
        kickHandlers.forEach((h) => h(data?.reason ?? ''));
    });
    socket.on('first-pact:travelers',(data:Parameters<RoadHandler>[0])=>{
        if(data&&typeof data.area==='string'&&Array.isArray(data.travelers))roadHandlers.forEach(h=>h(data));
    });
    socket.on('tower:kick', (data: TowerRealtimeKick | null) => {
        if (!data || typeof data.channel !== 'string') return;
        towerKickHandlers.forEach((handler) => handler(data));
    });
    socket.on(SECTOR_CHAT_EVENT, (data: { sector?: number; ts?: number } | null) => {
        if (!data || typeof data.sector !== 'number') return;
        sectorChatHandlers.forEach((handler) => handler(data.sector!, Number(data.ts ?? 0)));
    });
    socket.on(CHAT_PUSH_EVENT, (data: unknown) => {
        const push = parseChatPush(data);
        if (push) chatPushHandlers.forEach((handler) => handler(push));
    });
    // The Catacombs: a teammate's step, and hints to refetch the party or the run.
    for (const event of CATACOMBS_EVENTS) socket.on(event, (data: unknown) => catacombsHandlers.forEach((handler) => handler(event, data)));
    // The public roster has a new revision; the rows are refetched (lib/roster-rev-hint.ts).
    socket.on(ROSTER_REV_EVENT, (data: unknown) => {
        const rev = readRosterRevHint(data);
        if (rev) rosterRevHandlers.forEach((handler) => handler(rev));
    });
    // A save version the server committed with no response of ours to carry it
    // (a travel arrival settled by the heartbeat). Routed through the same event
    // authFetch raises for `_saveVersion` bodies, so adoption stays monotonic and
    // account-scoped; without it the next autosave took a 409 after every trip.
    socket.on('save:version', (data: { version?: number } | null) => {
        const version = Number(data?.version);
        if (!Number.isSafeInteger(version) || version <= 0) return;
        const detail: SaveVersionEventDetail = { version, accountName: getSocketAuth().name, source: 'mutation' };
        try { window.dispatchEvent(new CustomEvent(SAVE_VERSION_EVENT, { detail })); } catch { /* no window */ }
    });

    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
        if (socket?.connected && latestFrame) socket.emit('presence', presenceForTransport(latestFrame));
    }, PING_MS);
}

/** Push a fresh presence frame (call on sector change / state change). */
export function updatePresence(frame: PresenceFrame): void {
    latestFrame = frame;
    if (socket?.connected) socket.emit('presence', presenceForTransport(frame));
}

/** Push an immediate tile intent without waiting for the 20s reconcile frame. */
export function updatePresenceTile(tile: number): void {
    if (!latestFrame) return;
    latestFrame = { ...latestFrame, tile };
    if (socket?.connected) socket.emit('presence:move', { tile });
}

/** Tear down the connection (call on logout). */
export function disconnectRealtime(): void {
    if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
    }
    if (handshakeRetryTimer) {
        clearTimeout(handshakeRetryTimer);
        handshakeRetryTimer = null;
    }
    handshakeRefusals = 0;
    if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
        socket = null;
    }
    latestFrame = null;
    statusHandlers.forEach((h) => h(false));
}

/**
 * Send an arbitrary event on the SHARED realtime connection.
 *
 * Callers ride this socket rather than open a second one: the handshake is
 * already authenticated with the same token → password → ban path as every HTTP
 * route. Returns false when realtime is unavailable, which is the caller's cue to
 * fall back.
 */
export function emitRealtime(event: string, payload?: unknown): boolean {
    if (!socket || !socket.connected) return false;
    socket.emit(event, payload);
    return true;
}

/** An acknowledged movement request shares the existing authenticated socket. */
export function requestRealtime(event: string, payload: unknown): Promise<unknown> | null {
    if (!socket?.connected) return null;
    return new Promise((resolve, reject) => {
        socket!.timeout(1500).emit(event, payload, (error: Error | null, result: unknown) => error ? reject(error) : resolve(result));
    });
}

const CATACOMBS_EVENTS = ['catacombs:step', 'catacombs:kick', 'catacombs:signal'] as const;
type CatacombsHandler = (event: typeof CATACOMBS_EVENTS[number], data: unknown) => void;
const catacombsHandlers = new Set<CatacombsHandler>();
export function onCatacombs(fn: CatacombsHandler): () => void {
    catacombsHandlers.add(fn);
    return () => { catacombsHandlers.delete(fn); };
}

export function onSector(fn: SectorHandler): () => void {
    sectorHandlers.add(fn);
    return () => { sectorHandlers.delete(fn); };
}
export function onJoin(fn: PlayerHandler): () => void {
    joinHandlers.add(fn);
    return () => { joinHandlers.delete(fn); };
}
export function onUpdate(fn: PlayerHandler): () => void {
    updateHandlers.add(fn);
    return () => { updateHandlers.delete(fn); };
}
export function onMove(fn: MoveHandler): () => void {
    moveHandlers.add(fn);
    return () => { moveHandlers.delete(fn); };
}
export function onWorldMove(fn: WorldMoveHandler): () => void {
    worldMoveHandlers.add(fn);
    return () => { worldMoveHandlers.delete(fn); };
}
export function onGone(fn: GoneHandler): () => void {
    goneHandlers.add(fn);
    return () => { goneHandlers.delete(fn); };
}
export function onKick(fn: KickHandler): () => void {
    kickHandlers.add(fn);
    return () => { kickHandlers.delete(fn); };
}
/** Subscribe before or after the shared socket connects; handlers survive reconnects. */
export function onTowerKick(fn: TowerKickHandler): () => void {
    towerKickHandlers.add(fn);
    return () => { towerKickHandlers.delete(fn); };
}
export function onRoadRoster(fn:RoadHandler):()=>void{
    roadHandlers.add(fn);return ()=>{roadHandlers.delete(fn);};
}
/** Subscribe before or after the shared socket connects; handlers survive reconnects. */
export function onSectorChat(fn: SectorChatHandler): () => void {
    sectorChatHandlers.add(fn);
    return () => { sectorChatHandlers.delete(fn); };
}
/** Subscribe before or after the shared socket connects; handlers survive reconnects. */
export function onChatPush(fn: ChatPushHandler): () => void {
    chatPushHandlers.add(fn);
    return () => { chatPushHandlers.delete(fn); };
}
/** Subscribe before or after the shared socket connects; handlers survive reconnects. */
export function onRosterRev(fn: (rev: string) => void): () => void {
    rosterRevHandlers.add(fn);
    return () => { rosterRevHandlers.delete(fn); };
}
export function onStatus(fn: StatusHandler): () => void {
    statusHandlers.add(fn);
    return () => { statusHandlers.delete(fn); };
}
