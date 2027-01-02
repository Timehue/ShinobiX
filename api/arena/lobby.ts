import type { VercelRequest, VercelResponse } from '../_vercel.js';
import crypto from 'node:crypto';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import {
    newLobby, codeFromBytes, openSeat, slotOf, findPlayerSlot, chooseOwnedPets,
    resolveMatch, startBlock, publicView, type Lobby, type Team,
} from './_lobby-core.js';
import { petCombatBusyReason } from '../pet/_pet-busy.js';
import { activeCarriedPets } from '../_entitlements.js';
import { RoomInvitations } from '../_room-invitations.js';

/*
 * Co-op Tactical Pet Arena lobby — server-authoritative coordinator for the
 * deterministic 4v4 replay (see api/arena/_lobby-core.ts for the model). One
 * POST endpoint with an `action`, mirroring api/pvp/pet-ranked-queue.ts:
 *   create  host opens a lobby           → { code, lobby }
 *   invite / revoke-invite {code, target} → { lobby }
 *   invitations / decline                 → { invitations }
 *   join    {code, inviteId, team?}       → { lobby }
 *   pets    {code, petIds:[a,b]}          → { lobby }   (ownership-validated)
 *   start   {code, petIds?}  host only             → { lobby }   (seals seed + rosters)
 *   leave   {code}                        → { ok }
 *   poll    {code}  (read-only)           → { lobby }
 * GET ?code=XXXX also returns the lobby for the authed viewer.
 *
 * NO rewards are paid here — arena is preview. The seal in lobby.match is the
 * hook a future reward path would recompute from (never a client result).
 */

const LOBBY_TTL = 30 * 60;                 // 30-minute lobby lifetime (KV TTL)
const lobbyKey = (code: string) => `arena:lobby:${code}`;
const CODE_RE = /^[A-Z0-9]{4}$/;
const normCode = (v: unknown) => String(v ?? '').trim().toUpperCase();
const asTeam = (v: unknown): Team | undefined => (v === 'blue' || v === 'red' ? v : undefined);
const invitations = new RoomInvitations();
const view = (lobby: Lobby, me: string) => ({
    ...publicView(lobby, me),
    // Only the signed-in viewer can restore their own picks while waiting.
    yourPetIds: findPlayerSlot(lobby, me)?.pets.map(pet => pet.id) ?? [],
    invited: me === lobby.host && lobby.state === 'lobby' ? invitations.pending(lobby.code, me) : [],
});

type LockOut = { status: number; body: Record<string, unknown> };

async function mintLobby(host: string, now: number): Promise<{ code: string; lobby: Lobby } | null> {
    // nx create is atomic, so a collision just retries with a fresh code.
    for (let i = 0; i < 8; i++) {
        const code = codeFromBytes(crypto.randomBytes(8));
        const lobby = newLobby(code, host, now);
        const ok = await kv.set(lobbyKey(code), lobby, { ex: LOBBY_TTL, nx: true });
        if (ok) return { code, lobby };
    }
    return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    // ── GET: read a lobby for the authed viewer ───────────────────────────────
    if (req.method === 'GET') {
        if (!enforceRateLimit(req, res, 'arena-lobby-preauth', 90 * 20, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && !enforceRateLimit(req, res, 'arena-lobby', 90, 60_000, identity.name)) return;
        const me = identity.admin ? safeName(String(req.query.name ?? '')) : identity.name;
        const code = normCode(req.query.code);
        if (!CODE_RE.test(code)) return res.status(400).json({ error: 'Lobby unavailable.' });
        const lobby = await kv.get<Lobby>(lobbyKey(code));
        if (!lobby) return res.status(404).json({ error: 'Lobby not found or expired.' });
        res.setHeader('Cache-Control', 'no-store');
        if (!findPlayerSlot(lobby, me)) return res.status(403).json({ error: 'Join this lobby first.' });
        return res.status(200).json({ lobby: view(lobby, me) });
    }

    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const { name, action } = (body ?? {}) as { name?: string; action?: string };
        if (!name || !action) return res.status(400).json({ error: 'Missing name or action.' });

        if (!enforceRateLimit(req, res, 'arena-lobby-preauth', 90 * 20, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req, name);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== safeName(name)) {
            return res.status(403).json({ error: 'Cannot act as another player.' });
        }
        // Polls and new seat requests have separate budgets.
        if (!identity.admin && !enforceRateLimit(req, res, 'arena-lobby', 90, 60_000, identity.name)) return;
        if (!identity.admin && (action === 'create' || action === 'join')
            && !enforceRateLimit(req, res, 'arena-lobby-join', 20, 60_000, identity.name)) return;
        const me = identity.admin ? safeName(name) : identity.name;
        const now = Date.now();

        // create — no existing key to lock; nx mint is atomic.
        if (action === 'create') {
            const minted = await mintLobby(me, now);
            if (!minted) return res.status(500).json({ error: 'Could not open a lobby. Try again.' });
            return res.status(200).json({ code: minted.code, lobby: view(minted.lobby, me) });
        }

        if (action === 'invitations' || action === 'decline') {
            if (action === 'decline') invitations.decline(body.inviteId, me);
            return res.status(200).json({ invitations: invitations.inbox(me) });
        }
        const code = normCode(body.code);
        if (!CODE_RE.test(code)) return res.status(400).json({ error: 'Lobby unavailable.' });
        const key = lobbyKey(code);

        // poll — lock-free read.
        if (action === 'poll') {
            const lobby = await kv.get<Lobby>(key);
            if (!lobby) return res.status(404).json({ error: 'Lobby not found or expired.' });
            res.setHeader('Cache-Control', 'no-store');
            if (!findPlayerSlot(lobby, me)) return res.status(403).json({ error: 'You are no longer in this lobby.' });
            return res.status(200).json({ lobby: view(lobby, me) });
        }

        // pets — pre-load + snapshot the chosen pets from MY save BEFORE the lock
        // (the save doesn't change within this op), so the lock body stays fast.
        let preChosen: ReturnType<typeof chooseOwnedPets> = null;
        if (action === 'pets') {
            const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${me}`);
            const owned = activeCarriedPets<Record<string, unknown>>(save?.character ?? {});
            preChosen = chooseOwnedPets(owned, (body as { petIds?: unknown }).petIds);
            if (!preChosen) return res.status(400).json({ error: 'Pick exactly 2 pets that you own.' });
            const selectedIds = new Set(preChosen.map((pet) => String(pet.id ?? '')));
            if (owned.some((pet) => selectedIds.has(String(pet.id ?? '')) && petCombatBusyReason(save?.character ?? {}, pet))) {
                return res.status(409).json({ error: 'A selected pet is busy with breeding or an expedition.' });
            }
        }

        const out = await withKvLock<LockOut>(key, async () => {
            const lobby = await kv.get<Lobby>(key);

            if (action === 'leave') {
                if (!lobby) return { status: 200, body: { ok: true } };
                if (me === lobby.host) {
                    await kv.del(key);
                    invitations.revoke(code, me);
                    return { status: 200, body: { ok: true, closed: true } };
                }
                const s = findPlayerSlot(lobby, me);
                if (s) { s.name = null; s.ready = false; s.pets = []; s.joinedAt = 0; await kv.set(key, lobby, { ex: LOBBY_TTL }); }
                return { status: 200, body: { ok: true } };
            }

            if (!lobby) return { status: 404, body: { error: 'Lobby not found or expired.' } };

            if (action === 'invite' || action === 'revoke-invite') {
                if (lobby.host !== me) return { status: 403, body: { error: 'Only the host can invite players.' } };
                if (lobby.state !== 'lobby') return { status: 409, body: { error: 'Match already started.' } };
                if (action === 'revoke-invite') invitations.revoke(code, me, safeName(String(body.target ?? '')));
                else {
                    const error = await invitations.send({ room: code, host: me, target: body.target,
                        members: lobby.slots.flatMap(s => s.name ? [s.name] : []), capacity: lobby.slots.length,
                        expires: now + LOBBY_TTL * 1000, store: kv });
                    if (error) return { status: 400, body: { error } };
                }
                return { status: 200, body: { lobby: view(lobby, me) } };
            }

            if (action === 'join') {
                if (findPlayerSlot(lobby, me)) return { status: 200, body: { lobby: view(lobby, me) } };
                if (lobby.state !== 'lobby') return { status: 409, body: { error: 'Match already started.' } };
                const invite = invitations.forPlayer(body.inviteId, me);
                if (!invite || invite.room !== code || invite.host !== lobby.host) {
                    return { status: 403, body: { error: 'That invitation is no longer available.' } };
                }
                const seat = openSeat(lobby, asTeam((body as { team?: string }).team));
                if (!seat) return { status: 409, body: { error: 'Lobby is full.' } };
                const s = slotOf(lobby, seat.team, seat.slot);
                s.name = me; s.joinedAt = now; s.ready = false; s.pets = [];
                await kv.set(key, lobby, { ex: LOBBY_TTL });
                invitations.decline(invite.id, me);
                return { status: 200, body: { lobby: view(lobby, me) } };
            }

            if (action === 'pets') {
                if (lobby.state !== 'lobby') return { status: 409, body: { error: 'Match already started.' } };
                const s = findPlayerSlot(lobby, me);
                if (!s) return { status: 403, body: { error: 'Join the lobby first.' } };
                s.pets = preChosen!; s.ready = true;
                await kv.set(key, lobby, { ex: LOBBY_TTL });
                return { status: 200, body: { lobby: view(lobby, me) } };
            }

            if (action === 'start') {
                const block = startBlock(lobby, me);
                if (block) return { status: 409, body: { error: block } };
                // A second tab can change the locked pair after the last poll.
                // Older clients omit the check. Always build the match from the save.
                if (body.petIds !== undefined) {
                    const locked = findPlayerSlot(lobby, me)!.pets;
                    if (!Array.isArray(body.petIds) || body.petIds.length !== locked.length ||
                        locked.some((pet, index) => pet.id !== body.petIds[index])) {
                        return { status: 409, body: { error: 'Your locked pair changed. Check your picks before starting.' } };
                    }
                }
                const occupied = lobby.slots.filter((slot) => slot.name);
                const currentPets = await Promise.all(occupied.map(async (slot) => {
                    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${safeName(slot.name ?? '')}`);
                    const character = save?.character;
                    if (!character) return null;
                    const carried = activeCarriedPets<Record<string, unknown>>(character);
                    const ready = slot.pets.every((snapshot) => {
                        const current = carried.find((pet) => String(pet.id ?? '') === snapshot.id);
                        return Boolean(current && !petCombatBusyReason(character, current));
                    });
                    return ready ? chooseOwnedPets(carried, slot.pets.map((pet) => pet.id)) : null;
                }));
                if (currentPets.some((pets) => !pets)) {
                    return { status: 409, body: { error: 'A selected pet became unavailable. Re-select combat-ready pets before starting.' } };
                }
                // Freeze the latest earned stats and kit at the actual start,
                // after every seat passes readiness. Lobby waiting time must
                // not discard training or a changed move loadout.
                occupied.forEach((slot, index) => { slot.pets = currentPets[index]!; });
                const seed = crypto.randomInt(1, 0x7fffffff);   // server-minted — neither client picks it
                lobby.seed = seed;
                lobby.match = resolveMatch(lobby, seed);
                lobby.state = 'running';
                lobby.startedAt = now;
                await kv.set(key, lobby, { ex: LOBBY_TTL });
                invitations.revoke(code, me);
                return { status: 200, body: { lobby: view(lobby, me) } };
            }

            return { status: 400, body: { error: 'Invalid action.' } };
        });
        return res.status(out.status).json(out.body);
    } catch (err) {
        console.error('[arena/lobby]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
