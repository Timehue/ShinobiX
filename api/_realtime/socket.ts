/**
 * Socket.IO realtime layer (Phase 2 / Step 3).
 *
 * Adds a PUSH channel for live sector presence on top of — not instead of — the
 * HTTP `/api/player/heartbeat` poll. The socket:
 *   • authenticates the handshake with the EXACT same auth as every HTTP route
 *     (authedPlayerOrAdmin over a {headers} built from the handshake auth), so
 *     token → password → ban all behave identically and a socket can't spoof a
 *     different player;
 *   • upserts presence into the shared in-memory onlineStore on connect and on
 *     each `presence` ping (the client pings every ~20s = the "15-30s heartbeat",
 *     and immediately on a sector change);
 *   • keeps each socket in a `sector:<n>` room and broadcasts the sector's live
 *     roster to that room whenever someone joins / moves / changes state, so
 *     other players see a newcomer INSTANTLY instead of on their next poll;
 *   • pushes `presence:gone` when the 1s game-loop sweep drops a timed-out
 *     player (offline within the 45-60s window).
 *
 * Degrades safely: if this never attaches (cPanel/Passenger, or
 * DISABLE_REALTIME=1) the client falls back to the HTTP heartbeat with no loss
 * of correctness — only the "instant" feel. The HTTP heartbeat remains the
 * authoritative reconcile + the carrier for forceReload / pendingChallenges /
 * pendingAttacker.
 *
 * Single-instance only (same constraint as onlineStore): correct because
 * Railway runs ONE process. Multi-instance later means a Redis adapter +
 * shared store (Phase 9); consumers don't change.
 */
import type { Server as HttpServer } from 'node:http';
import { endJourneyForWorldAction } from '../first-pact/_journey-presence.js';
import { isAccountOnlyPresence } from '../../shared/account-presence.js';
// TYPE-ONLY import — erased at compile time. The socket.io VALUE is loaded via a
// dynamic import() inside attachSocketServer so that merely importing this module
// (server.ts does, on every target including cPanel/Passenger) never hard-requires
// the socket.io package. If it isn't installed, realtime simply stays off and the
// rest of the server (the HTTP API and the SPA) boots normally.
import type { Server as IOServer, Socket } from 'socket.io';
import { authedPlayerOrAdmin, isFullAdmin } from '../_auth.js';
import { kv } from '../_storage.js';
import { onlineStore } from './online-store.js';
import { stampPresenceBeat } from './_presence-beat.js';
import { normalizeSector, normalizeTile, slimPresenceCharacter, capTravelingUntil, presenceBroadcastSignature, toPlayerRecord } from './presence-input.js';
import { queuePresenceUpdate, registerPresenceClient, setPresenceBroadcastIo } from './presence-broadcast.js';
import { setOnSweep } from './game-loop.js';
import { wireChatRooms } from './chat-rooms.js';
import { wireCatacombsRoom } from './catacombs-room.js';
import { setRealtimeDisconnector, setRealtimeEmitter } from './notify.js';
import { requestRosterRebuild, setRosterHintBroadcast } from './roster-hint.js';
import { warmSeamGrids } from './world-seam-rooms.js';
import { registerWorldMoveClient, setWorldMoveBatchIo } from './world-move-batch.js';
import { clearSleeperCampOnBeat } from './sleeper-camps.js';
import { refreshCoastTownVisit } from '../coast/_town-presence.js';
import { getTravelLease, settleTravelLease, travelLeaseSectorAt } from './travel-lease.js';
import { readSavedLocation } from './saved-location.js';
import { durablePresenceSectorForWrite } from './world-duel-engagement.js';
import { readWalkedTile, resumeTileFor, resumeWorldPositionFor } from './walked-tile.js';
import { applyWorldMovement } from './world-movement-service.js';
// CORS origin predicate — single source of truth in api/_utils.ts, shared with
// cors() and the Express middleware. Even when production serves the SPA and the
// socket from the SAME origin (Railway), the browser still sends an Origin
// header on the Socket.IO polling handshake, so that origin must pass the
// predicate or the handshake fails while the page itself loads fine. The shared
// isAllowedOrigin() covers the static allowlist + EXTRA_ALLOWED_ORIGINS (plus
// localhost outside production). There is no *.up.railway.app wildcard any
// more: a deploy opened at its Railway URL needs that exact origin listed in
// EXTRA_ALLOWED_ORIGINS, or its socket handshake is refused.
import { isAllowedOrigin, safeName } from '../_utils.js';

let _io: IOServer | null = null;

export function getIo(): IOServer | null {
    return _io;
}

export async function closeSocketServer(): Promise<void> {
    const io = _io;
    _io = null;
    setOnSweep(null);
    setRosterHintBroadcast(null);
    setRealtimeEmitter(null);
    setRealtimeDisconnector(null);
    setPresenceBroadcastIo(null);
    setWorldMoveBatchIo(null);
    if (!io) return;
    await new Promise<void>((resolve) => io.close(() => resolve()));
}

function sectorRoom(sector: number): string {
    return `sector:${sector}`;
}

function sectorSnapshot(sector: number) {
    return onlineStore.listSector(sector).map(toPlayerRecord);
}

type HandshakeAuth = Record<string, unknown>;
function authStr(auth: HandshakeAuth, key: string): string | undefined {
    const v = auth[key];
    return typeof v === 'string' && v.length ? v : undefined;
}

/**
 * Attach a Socket.IO server to the given HTTP server. Idempotent and
 * fire-and-forget: socket.io is loaded via dynamic import(), so this returns
 * immediately and wires everything up once the import resolves. A no-op when
 * DISABLE_REALTIME=1 or socket.io isn't installed (the server keeps running on
 * the HTTP heartbeat). Call once at server boot — the http.Server may already
 * be listening.
 */
export function attachSocketServer(httpServer: HttpServer): void {
    if (process.env.DISABLE_REALTIME === '1') {
        console.log('[socket] realtime disabled via DISABLE_REALTIME=1 — HTTP heartbeat only');
        return;
    }
    if (_io) return;

    void (async () => {
        let IOServerCtor: typeof import('socket.io').Server;
        try {
            ({ Server: IOServerCtor } = await import('socket.io'));
        } catch (err) {
            console.warn('[socket] socket.io unavailable — realtime disabled, HTTP heartbeat only:', (err as Error).message);
            return;
        }
        // Guard against a double-attach racing two async imports.
        if (_io) return;

        const io = new IOServerCtor(httpServer, {
            cors: {
                // Function form so the same isAllowedOrigin() predicate gates the
                // handshake (static allowlist + EXTRA_ALLOWED_ORIGINS). A missing Origin (native/server clients) is
                // allowed — CORS only governs browsers, which always send one.
                // Params typed explicitly (compatible with @types/cors
                // CustomOrigin) so this compiles even when socket.io's own types
                // aren't resolvable in a given build env.
                origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
                    cb(null, !origin || isAllowedOrigin(origin)),
                methods: ['GET', 'POST'],
                credentials: true,
            },
            // Detect dead sockets within ~45s (matches the offline window). The
            // client ping cadence (~20s) sits well inside this.
            pingInterval: 25_000,
            pingTimeout: 20_000,
            // Cap inbound frame size (default 1 MB). The presence frame is the
            // only client→server payload, and now that pet image data URLs are
            // dropped from it (see presence-input.ts PRESENCE_PET_KEEP) it's a few
            // KB of display scalars + pet stats. 64 KB is generous headroom while
            // refusing an oversized frame that would otherwise buffer per socket.
            maxHttpBufferSize: 64 * 1024,
        });
        _io = io;
        wireRealtime(io);
        console.log('[socket] Socket.IO realtime layer attached');
    })();
}

/** Wire the sweep/notify hooks + connection handlers onto an io instance. */
function wireRealtime(io: IOServer): void {
    // Same-sector state changes are batched (presence-broadcast.ts).
    setPresenceBroadcastIo(io);
    setWorldMoveBatchIo(io);

    // Push departures the instant the game loop sweeps timed-out players. Names
    // are canonical (lowercase); the client compares case-insensitively.
    setOnSweep((removedPlayers) => {
        const bySector = new Map<number, string[]>();
        for (const player of removedPlayers) {
            const departureSector = player.departureSector ?? player.sector;
            const names = bySector.get(departureSector) ?? [];
            names.push(player.name);
            bySector.set(departureSector, names);
        }
        for (const [sector, names] of bySector) {
            io.to(sectorRoom(sector)).emit('presence:leave', { sector, names });
        }
        // They went offline: the public roster's online dots follow soon after.
        if (removedPlayers.length) requestRosterRebuild();
    });

    // A new roster revision is announced to every socket as `roster:rev`
    // (roster-hint.ts); each client then fetches only the changed rows.
    setRosterHintBroadcast((event, payload) => { io.emit(event, payload); });

    // Let request handlers (attack.ts / challenge.ts) kick a specific player to
    // poll immediately — emit to that player's `user:<canonical>` room.
    setRealtimeEmitter((room, event, payload) => {
        io.to(room).emit(event, payload);
    });
    // Border pushes read a walk-graph grid; build it now, off any player's move.
    setTimeout(warmSeamGrids, 0).unref?.();
    // Revocation closes the player's sockets (notify.ts disconnectPlayerSockets).
    // A Socket.IO DISCONNECT packet disables automatic reconnection even when
    // disconnectSockets(true) also closes the transport. Close Engine.IO alone
    // so the client retries with its current auth; the handshake rejects revoked
    // tokens and bans. This server uses the local, single-instance adapter.
    setRealtimeDisconnector((room) => {
        for (const socket of io.sockets.sockets.values()) {
            if (socket.rooms.has(room)) socket.conn.close();
        }
    });

    // ── Handshake auth: reuse the EXACT HTTP auth (token → password → ban). ──
    io.use(async (socket, next) => {
        try {
            const auth = (socket.handshake.auth ?? {}) as HandshakeAuth;
            const headers: Record<string, string | string[] | undefined> = {
                // The upgrade request's own transport headers (x-real-ip and
                // friends), so the admin and password failure budgets charge the
                // caller's address rather than one shared 'unknown' bucket.
                // Credentials come ONLY from the handshake auth payload below,
                // which overwrites any same-named transport header.
                ...socket.handshake.headers,
                'x-player-token': authStr(auth, 'x-player-token'),
                'x-player-name': authStr(auth, 'x-player-name'),
                'x-player-password': authStr(auth, 'x-player-password'),
                'x-admin-token': authStr(auth, 'x-admin-token'),
                'x-admin-password': authStr(auth, 'x-admin-password'),
                'x-client-fp': authStr(auth, 'x-client-fp'),
            };
            const req = { headers, socket: { remoteAddress: socket.handshake.address } };
            const identity = await authedPlayerOrAdmin(req, undefined, { allowContentAdmin: true });
            if (!identity) return next(new Error('unauthorized'));

            // Presence is keyed by the safeName slug. An admin-only connection has
            // no name — derive it from the claimed x-player-name. Only the full
            // admin may claim any name; the content admin is held to its own two
            // admin slots, as the save route holds it (adminSaveTargetAllowed).
            const claimed = safeName(authStr(auth, 'x-player-name') ?? '');
            if (identity.admin && !isFullAdmin(req) && claimed !== 'admin1' && claimed !== 'admin2') {
                return next(new Error('unauthorized'));
            }
            const canonicalName = identity.admin ? claimed : identity.name;
            if (!canonicalName) return next(new Error('no player name'));

            socket.data.name = canonicalName;
            socket.data.sector = -1; // not yet placed in a sector room
            // Position is loaded at ingress, not handshake time: a socket may
            // sit idle while another device travels or its presence expires.
            next();
        } catch {
            next(new Error('auth error'));
        }
    });

    io.on('connection', (socket: Socket) => {
        const name: string = socket.data.name;

        // Per-player room so attack.ts / challenge.ts can kick THIS player to
        // poll immediately (instant attack/challenge delivery). A player with
        // multiple tabs has multiple sockets in the same room — all get kicked.
        socket.join(`user:${name}`);
        // Current clients take batched `presence:updates`; older open tabs keep
        // the per-player `presence:update` frames (presence-broadcast.ts).
        registerPresenceClient(socket, (socket.handshake.auth as HandshakeAuth)?.presenceBatch === 1);
        registerWorldMoveClient(socket, (socket.handshake.auth as HandshakeAuth)?.worldBatch === 1);
        // A login: rebuild the public roster soon (debounced and capped in roster-hint.ts).
        requestRosterRebuild();

        // Accept the client's display-cased name ONLY when it canonicalizes to
        // this socket's authed identity — preserves nice casing, blocks anyone
        // rendering as a different player.
        const displayNameFor = (claimed: unknown): string => {
            if (typeof claimed === 'string' && claimed.trim() && safeName(claimed) === name) {
                return claimed.trim();
            }
            const stored = onlineStore.get(name)?.displayName;
            return stored && safeName(stored) === name ? stored : name;
        };

        const applyPresence = async (payload: unknown): Promise<void> => {
            const p = (payload ?? {}) as {
                sector?: unknown; character?: unknown; travelingUntil?: number;
                inBattle?: boolean; displayName?: unknown; tile?: unknown; continuousWorld?: boolean; journeyTab?: unknown;
                enterTown?: boolean;
            };
            const prevSector: number = socket.data.sector;
            let previous = onlineStore.get(name);
            let [saved, persistedTravel, walkedTile] = previous ? [null, null, null] : await Promise.all([
                readSavedLocation(name),
                getTravelLease(name),
                readWalkedTile(kv, name).catch(() => null),
            ]);
            const now = Date.now();
            // Same rule as the HTTP heartbeat: town entry stays instant unless a
            // world duel is engaging the player (world-duel-engagement.ts).
            const requestedSector = await durablePresenceSectorForWrite(
                kv,
                name,
                previous,
                previous
                    ? normalizeSector(p.sector, previous.sector)
                    : persistedTravel ? travelLeaseSectorAt(persistedTravel, now)
                        : normalizeSector(saved?.currentSector, 40),
                now,
                typeof p.enterTown === 'boolean' ? p.enterTown : undefined,
            );
            const latest = onlineStore.get(name);
            const superseded = !!latest && latest !== previous;
            if (superseded) {
                previous = latest;
                persistedTravel = null;
            }
            const slim = slimPresenceCharacter(p.character) ?? previous?.character ?? null;
            const displayName = displayNameFor(
                p.displayName ?? (slim && typeof (slim as Record<string, unknown>).name === 'string'
                    ? (slim as Record<string, unknown>).name
                    : undefined),
            );

            // Captured before the upsert, as a plain value: a later read can settle
            // a matured trip on this record in place. A trip that matured before
            // this point was settled, and announced, by the get() above (the store
            // observer in presence-broadcast.ts).
            const previousSignature = presenceBroadcastSignature(previous);
            // NAME is the authed socket identity — never the client body. No spoofing.
            const accountOnly = isAccountOnlyPresence(p);
            if (!accountOnly) endJourneyForWorldAction(name,'presence');
            let stored = onlineStore.upsert({
                accountOnly,
                name: displayName,
                sector: superseded ? previous!.sector : requestedSector,
                character: slim as Record<string, unknown> | null,
                travelingUntil: capTravelingUntil(p.travelingUntil, now),
                // Client hint only — upsert ignores it (F01). The flag is
                // server-owned: the HTTP heartbeat derives it from the combat
                // stores every beat, and fight hosts set it at start/terminal.
                inBattle: p.inBattle === true ? true : undefined,
                tile: superseded ? previous!.tile : previous ? normalizeTile(p.tile, previous.tile)
                    : normalizeTile(persistedTravel && now >= persistedTravel.arrivalAt
                        ? persistedTravel.arrivalTile : resumeTileFor(walkedTile, requestedSector, saved?.currentTile)),
                tileSector: previous && !superseded ? normalizeSector(p.sector, previous.sector) : requestedSector,
                restoredPlayerModel: !previous ? saved?.playerModel : undefined,
                restoredStarterWorldModel: saved?.starterWorldModel,
                restoredWorldPosition: !previous && p.continuousWorld === true
                    ? persistedTravel && now >= persistedTravel.arrivalAt ? persistedTravel.worldPosition
                        : resumeWorldPositionFor(walkedTile, requestedSector, saved?.worldPosition) : undefined,
            });
            if (!previous && persistedTravel) {
                stored = onlineStore.restoreTravel(
                    name,
                    persistedTravel.destinationSector,
                    persistedTravel.arrivalAt,
                    persistedTravel.originSector,
                    persistedTravel.arrivalTile,
                    persistedTravel.worldPosition,
                ) ?? stored;
            }
            if (onlineStore.consumeSettledTravel(name)) {
                void settleTravelLease(name).catch(() => onlineStore.retryTravelSettlement(name));
            }
            // Throttled cross-worker presence beat (see _realtime/_presence-beat.ts).
            stampPresenceBeat(displayName);
            void clearSleeperCampOnBeat(displayName).catch(() => undefined);
            // Renews a clan-town visit; reads nothing for a player who is not in one.
            void refreshCoastTownVisit(displayName).catch(() => undefined);
            const newSector = stored.sector;

            if (newSector !== prevSector) {
                if (prevSector >= 0) {
                    socket.to(sectorRoom(prevSector)).emit('presence:leave', { sector: prevSector, names: [name] });
                    socket.leave(sectorRoom(prevSector));
                }
                socket.join(sectorRoom(newSector));
                socket.data.sector = newSector;
                // The joining socket gets the fresh snapshot immediately…
                socket.emit('presence:sector', { sector: newSector, players: sectorSnapshot(newSector) });
                // …and the new room learns of the arrival on the next batch flush.
                // Clients apply a join and an update identically (upsert), and a
                // deploy reconnects every player at once: one frame per arrival
                // per sector-mate was an O(N²) burst (presence-broadcast.ts).
                queuePresenceUpdate(name, newSector);
            } else if (!previous || previousSignature !== presenceBroadcastSignature(stored)) {
                // Same sector — peers need a state change they can SEE (level,
                // travel…). HP/chakra ticks change the stored character but
                // nothing in the record peers receive, so they no longer fan out.
                // inBattle is flipped by fight hosts and the HTTP beat, and the
                // store announces it. Delivered on the next batch flush.
                queuePresenceUpdate(name, newSector);
            }
        };
        const publishPresence = (payload: unknown): void => {
            void applyPresence(payload).catch((error) => {
                console.warn('[socket] presence reconciliation deferred:', (error as Error).message);
            });
        };

        // Per-socket throttle for the `presence` event. Each applyPresence runs
        // an O(n) onlineStore scan plus a sector room broadcast, and — unlike the
        // HTTP heartbeat (180/min cap, see api/player/heartbeat.ts) — the socket
        // path is otherwise uncapped, so an authed client could loop `presence`
        // emits to amplify broadcasts far past the heartbeat budget. Bound it to
        // one apply per PRESENCE_MIN_INTERVAL_MS with a LEADING edge (first emit
        // applies instantly, so a real sector change is never delayed) plus a
        // TRAILING edge that applies the latest coalesced payload at the window
        // boundary (so the final state in a burst still lands — just collapsed
        // into one broadcast). Legitimate clients ping ~every 20s and on sector
        // change, so normal play is never throttled.
        const PRESENCE_MIN_INTERVAL_MS = 1000;
        const onPresence = (payload: unknown): void => {
            const now = Date.now();
            const elapsed = now - (socket.data.lastPresenceAt ?? 0);
            if (elapsed >= PRESENCE_MIN_INTERVAL_MS) {
                socket.data.lastPresenceAt = now;
                publishPresence(payload);
                return;
            }
            // Inside the window: keep only the latest payload and schedule a
            // single trailing apply at the boundary (coalescing a burst).
            socket.data.pendingPresence = payload;
            if (!socket.data.presenceTimer) {
                socket.data.presenceTimer = setTimeout(() => {
                    socket.data.presenceTimer = null;
                    socket.data.lastPresenceAt = Date.now();
                    const pending = socket.data.pendingPresence;
                    socket.data.pendingPresence = undefined;
                    publishPresence(pending);
                }, PRESENCE_MIN_INTERVAL_MS - elapsed);
            }
        };

        // Initial presence may ride on the handshake for an instant first paint,
        // or arrive as the first 'presence' event.
        const initialPresence = (socket.handshake.auth as HandshakeAuth)?.presence;
        if (initialPresence) {
            socket.data.lastPresenceAt = Date.now();
            publishPresence(initialPresence);
        }

        socket.on('presence', onPresence);

        // Tavern + clan chat hints (chat-rooms.ts): join on request, after the
        // same membership check the chat's GET applies.
        wireChatRooms(socket);
        // The Catacombs party room: members see each other's steps.
        wireCatacombsRoom(socket);

        // Tile movement has a dedicated tiny delta path. This avoids rebuilding
        // and broadcasting the whole sector roster for every click/WASD step.
        let lastMoveAt = 0;
        let pendingMove: unknown;
        let moveTimer: ReturnType<typeof setTimeout> | null = null;
        const applyMove = (payload: unknown): void => {
            const current = onlineStore.get(name);
            if (!current || current.sector !== socket.data.sector) return;
            const tile = normalizeTile((payload as { tile?: unknown })?.tile);
            if (tile === undefined || tile === current.tile) return;
            const moved = onlineStore.moveToTile(name, tile);
            if (!moved) return;
            // A coalesced older frame must not undo a newer accepted tile intent.
            const pending = socket.data.pendingPresence;
            if (pending?.sector === moved.sector) socket.data.pendingPresence = { ...pending, tile: moved.tile };
            socket.to(sectorRoom(moved.sector)).emit('presence:move', {
                sector: moved.sector,
                name: moved.displayName,
                tile: moved.tile,
                sequence: moved.movementSeq ?? 0,
            });
        };
        const onMove = (payload: unknown): void => {
            const now = Date.now();
            const elapsed = now - lastMoveAt;
            const minInterval = 80;
            if (elapsed >= minInterval) {
                lastMoveAt = now;
                applyMove(payload);
                return;
            }
            pendingMove = payload;
            if (!moveTimer) {
                moveTimer = setTimeout(() => {
                    moveTimer = null;
                    lastMoveAt = Date.now();
                    applyMove(pendingMove);
                    pendingMove = undefined;
                }, minInterval - elapsed);
            }
        };
        socket.on('presence:move', onMove);

        // Dedicated cursor deltas share the HTTP admission service. Existing
        // tile clients keep their established channel and pacing unchanged.
        let lastWorldMoveAt = 0;
        socket.on('world:move', async (payload: unknown, acknowledge?: (result: unknown) => void) => {
            const now = Date.now();
            if (now - lastWorldMoveAt < 80) {
                if (typeof acknowledge === 'function') acknowledge({ ok: false, reason: 'throttled' });
                return;
            }
            lastWorldMoveAt = now;
            const result = await applyWorldMovement(name, payload);
            if (result.ok && result.sector !== socket.data.sector) {
                socket.leave(sectorRoom(socket.data.sector));
                socket.join(sectorRoom(result.sector)); socket.data.sector = result.sector;
                socket.emit('presence:sector', { sector: result.sector, players: sectorSnapshot(result.sector) });
            }
            if (typeof acknowledge === 'function') acknowledge(result);
        });

        // On-demand snapshot (e.g. right after a reconnect). Each answer is an
        // O(sector) build and a frame that can reach ~200 KB in a crowded
        // sector, so one socket may ask at most once a second; the client only
        // asks on reconnect or sector entry. A request inside the window is
        // answered once at its end (with the latest payload), never dropped.
        let lastPresenceRequestAt = 0;
        let pendingPresenceRequest: unknown;
        let presenceRequestTimer: ReturnType<typeof setTimeout> | null = null;
        const answerPresenceRequest = (payload: unknown): void => {
            lastPresenceRequestAt = Date.now();
            if (!socket.connected) return;
            const requested = normalizeSector(
                (payload as { sector?: unknown })?.sector,
                socket.data.sector >= 0 ? socket.data.sector : 40,
            );
            const sector = socket.data.sector >= 0 ? socket.data.sector : requested;
            socket.emit('presence:sector', { sector, players: sectorSnapshot(sector) });
        };
        socket.on('presence:request', (payload: unknown) => {
            const elapsed = Date.now() - lastPresenceRequestAt;
            if (elapsed >= 1_000 && !presenceRequestTimer) {
                answerPresenceRequest(payload);
                return;
            }
            pendingPresenceRequest = payload;
            presenceRequestTimer ??= setTimeout(() => {
                presenceRequestTimer = null;
                answerPresenceRequest(pendingPresenceRequest);
                pendingPresenceRequest = undefined;
            }, Math.max(0, 1_000 - elapsed));
        });

        socket.on('disconnect', () => {
            // Cancel any pending trailing presence apply so the timer can't fire
            // (and broadcast) for an already-departed socket.
            if (socket.data.presenceTimer) {
                clearTimeout(socket.data.presenceTimer);
                socket.data.presenceTimer = null;
            }
            if (moveTimer) clearTimeout(moveTimer);
            if (presenceRequestTimer) clearTimeout(presenceRequestTimer);
            // Do NOT remove from the store here. Per the presence spec the player
            // stays "online" until the 45-60s sweep (they may reconnect, and the
            // HTTP heartbeat may still own the row). Just leave the room; the
            // sweep's presence:gone drives the offline transition for peers.
            const s: number = socket.data.sector;
            if (s >= 0) socket.leave(sectorRoom(s));
        });
    });
}
