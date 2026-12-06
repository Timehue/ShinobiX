/**
 * Tiny realtime-notify shim (Phase 2 / Step 3).
 *
 * Lets request handlers (attack.ts, challenge.ts, …) push an instant "something
 * is waiting for you, poll now" KICK to a specific player WITHOUT importing the
 * socket.io server library into their bundle. socket.ts registers the actual
 * emitter at boot via setRealtimeEmitter(); until then (and in tests or
 * harnesses where the socket never attaches) every kick is a silent no-op.
 *
 * Design note — why a kick and not the payload itself:
 *   The HTTP heartbeat stays the SINGLE authoritative delivery+clear path for
 *   pendingAttacker / pendingChallenges (reliable, one-shot). The socket merely
 *   nudges the client to run an off-cycle heartbeat immediately, so delivery is
 *   instant without any double-delivery or lost-on-dropped-socket risk.
 */

import { safeName } from '../_utils.js';
import { SECTOR_CHAT_EVENT } from '../../shared/sector-chat.js';
import { CHAT_PUSH_EVENT, chatPushRoom, villageChatSlug, type ChatPush, type ChatPushChannel } from '../../shared/chat-push.js';
import { CATACOMBS_KICK_EVENT, CATACOMBS_STEP_EVENT, catacombsRoom, type CatacombsKick, type CatacombsStep } from '../../shared/catacombs.js';
import type { WorldPosition } from '../../shared/world-position.js';
import { seamRoomsForMove } from './world-seam-rooms.js';
import { queueWorldMove, worldMoveBatchingActive } from './world-move-batch.js';
import { countGameMetric, observeGameMetric } from '../_game-metrics.js';

type Emitter = (room: string, event: string, payload: unknown) => void;

export function pushRoadRoster(name:string,roster:import('../../shared/first-pact-travelers.js').RoadRoster){
    try{_emit?.('user:'+safeName(name),'first-pact:travelers',roster);}catch{ /* Heartbeat repairs a dropped frame. */ }
}

export type TowerRealtimeKick =
    | { channel: 'reconcile'; reason: 'socket-connected' }
    | {
        channel: 'party';
        reason: 'created' | 'changed' | 'launched' | 'closed';
        partyId?: string;
        version?: number;
    }
    | {
        channel: 'session';
        reason: 'started' | 'action' | 'afk' | 'settled';
        runId: string;
        actionVersion?: number;
    }
    | {
        channel: 'pvp';
        reason: 'queued' | 'matched' | 'ready' | 'action' | 'settled' | 'closed';
        matchId?: string;
        version?: number;
    };

export const TOWER_RECONNECT_KICK: TowerRealtimeKick = Object.freeze({
    channel: 'reconcile',
    reason: 'socket-connected',
});

let _emit: Emitter | null = null;

/** socket.ts calls this once at attach; pass null to detach (tests). */
export function setRealtimeEmitter(fn: Emitter | null): void {
    _emit = fn;
}

type Disconnector = (room: string) => void;
let _disconnect: Disconnector | null = null;

/** socket.ts registers this at attach; null detaches (tests). */
export function setRealtimeDisconnector(fn: Disconnector | null): void {
    _disconnect = fn;
}

/**
 * Close every live socket of a player whose credentials were just revoked
 * (ban, "sign out other devices", password change, account recovery or
 * deletion). The socket handshake is the only place a socket is
 * authenticated, so before this an open socket outlived its revocation and
 * kept placing that player in the world.
 *
 * The transport is closed, not the socket.io session, so the client's own
 * reconnect runs: the player's current device reconnects with the fresh token
 * it was just given, and a revoked token or a banned player is refused at the
 * handshake. No-op without a socket layer.
 */
export function disconnectPlayerSockets(name: string | undefined | null): void {
    if (!_disconnect || !name) return;
    const slug = safeName(name);
    if (!slug) return;
    try { _disconnect(`user:${slug}`); } catch { /* best-effort */ }
}

/**
 * Accepted world movement is a compact delta, not a full character/roster.
 * It goes to the mover's sector, and to any neighbouring sector whose edge is
 * within view of the mover (world-seam-rooms.ts), so a player just over a
 * border is seen walking without waiting for the nearby poll. The payload's
 * `sector` stays the mover's own; a neighbour's client tells the two apart.
 */
export function pushWorldMovement(sector: number, name: string, tile: number | undefined, sequence: number, worldPosition: WorldPosition,
    gaitPresentation?: import('../../shared/player-model-ref.js').WorldGaitPresentation): void {
    if (!_emit) return;
    try {
        const payload = { sector, name, tile, sequence, worldPosition, gaitPresentation };
        const rooms = [`sector:${sector}`, ...seamRoomsForMove(name, sector, worldPosition).map(s => `sector:${s}`)];
        countGameMetric('world.move');
        observeGameMetric('world.seamRooms', rooms.length - 1);
        // With the socket layer up, moves go out batched per room (world-move-batch.ts).
        if (worldMoveBatchingActive()) for (const room of rooms) queueWorldMove(room, payload);
        else { for (const room of rooms) _emit(room, 'presence:world', payload); countGameMetric('world.frame', rooms.length); }
    }
    catch { /* Presence delivery is best-effort; HTTP always carries authority. */ }
}

/** Publish a server NPC's accepted within-sector tile step. */
export function pushTileMovement(sector: number, name: string, tile: number, sequence: number): void {
    try { _emit?.(`sector:${sector}`, 'presence:move', { sector, name, tile, sequence }); }
    catch { /* The roster carries the tile too. */ }
}

// Same safeName slug used for the socket's `user:<slug>` room join, so a kick
// reaches a player whose display name contains spaces / stripped chars.
function canon(name: string): string {
    return safeName(name);
}

/**
 * Nudge a player to run an immediate heartbeat (instant attack/challenge
 * delivery). No-op if no socket layer is attached or the player has no socket.
 */
export function kickPlayer(name: string | undefined | null, reason: 'attack' | 'challenge' | 'heal' | 'exchange-sale' | 'mention'): void {
    if (!_emit || !name) return;
    try {
        _emit(`user:${canon(name)}`, 'presence:kick', { reason });
    } catch {
        /* best-effort — never let a push failure break the request path */
    }
}

/**
 * Tell a player's own tabs about a save version the server committed with NO
 * response of theirs to carry it: a travel arrival settled by the
 * heartbeat/socket settler, or a held fight settled by the start of their next
 * one, whose reply carries the new fight (api/pve/_held-fights.ts). Only for
 * writes whose changes an autosave cannot undo (server-owned fields,
 * server-clamped vitals): the client adopts the version alone, without a
 * character. No-op without a socket; the 409 → refetch recovery stays the
 * fallback.
 */
export function pushSaveVersion(name: string | undefined | null, version: number): void {
    if (!_emit || !name || !Number.isSafeInteger(version) || version <= 0) return;
    try {
        _emit(`user:${canon(name)}`, 'save:version', { version });
    } catch {
        /* best-effort — the save route's 409 recovery remains authoritative */
    }
}

/**
 * Tell everyone in a sector that its chat has a new line. A hint, not the
 * line: each reader refetches through api/sector/chat.ts, which applies that
 * reader's block list. Broadcasting the text itself would show a blocked
 * author's message to the person who blocked them.
 */
export function kickSectorChat(sector: number, ts: number): void {
    if (!_emit || !Number.isInteger(sector) || sector < 1) return;
    try {
        _emit(`sector:${sector}`, SECTOR_CHAT_EVENT, { sector, ts });
    } catch {
        /* best-effort — the chat's own poll is the fallback */
    }
}

function kickChat(channel: ChatPushChannel, slug: string, ts: number): void {
    if (!_emit || !slug) return;
    const payload: ChatPush = { channel, key: slug, ts };
    try {
        _emit(chatPushRoom(channel, slug), CHAT_PUSH_EVENT, payload);
    } catch {
        /* best-effort — the chat's own poll is the fallback */
    }
}

/**
 * Tell every reader with this village's tavern open that its chat changed. A
 * hint, not the line, for the same reason as kickSectorChat: the tavern GET
 * applies the reader's block list and the guest lock. `village` is the
 * trimmed name the chat key was built from (api/village/chat.ts chatKey).
 */
export function kickVillageChat(village: string, ts: number): void {
    kickChat('village', villageChatSlug(village), ts);
}

/** Same hint for a clan's chat; `slug` is the clanBareSlug its key was built from. */
export function kickClanChat(slug: string, ts: number): void {
    kickChat('clan', slug, ts);
}

/** Tell these players their Catacombs party or run changed; each refetches it over HTTP. */
export function kickCatacombsPlayers(names: Iterable<string | undefined | null>, payload: CatacombsKick): void {
    if (!_emit) return;
    for (const name of new Set(names)) {
        if (!name) continue;
        try { _emit(`user:${canon(name)}`, CATACOMBS_KICK_EVENT, payload); }
        catch { /* best-effort: the entrance and the run both poll */ }
    }
}

/**
 * Show a member's accepted step to the rest of the party. Only members are in
 * the room (catacombs-room.ts), and the step endpoint stays the authority: a
 * dropped frame is repaired by the run's next poll.
 */
export function pushCatacombsStep(step: CatacombsStep): void {
    try { _emit?.(catacombsRoom(step.runId), CATACOMBS_STEP_EVENT, step); }
    catch { /* best-effort */ }
}

/** Publish only a revision hint; clients refetch authenticated Tower authority. */
export function kickTowerPlayers(
    names: Iterable<string | undefined | null>,
    payload: TowerRealtimeKick,
): void {
    if (!_emit) return;
    const rooms = new Set<string>();
    for (const name of names) {
        if (!name) continue;
        const slug = canon(name);
        if (slug) rooms.add(`user:${slug}`);
    }
    for (const room of rooms) {
        try {
            _emit(room, 'tower:kick', payload);
        } catch {
            /* best-effort — HTTP reconciliation remains authoritative */
        }
    }
}
