import { randomBytes } from 'node:crypto';
import { repairRankedArenaAdmission } from '../_pet-tactics/ranked.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { cors, safeName } from '../_utils.js';
import { RoomInvitations } from '../_room-invitations.js';
import { kv } from '../_storage.js';
import { LockContendedError, withKvLock } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { TacticsError } from '../_pet-tactics/engine.js';
import { chooseArenaPets, sealArenaTeam } from '../_pet-tactics/arena-showdown.js';
import { acknowledgeTacticsRound, advanceTacticsSession, concedeTacticsSession, createArenaSession, joinArenaSession, lockTacticsLeads, lockTacticsOrders,
    sessionSeat, tacticsPlayerKey, tacticsRoomKey, tacticsView, TACTICS_SESSION_TTL_SECONDS, type TacticsSession } from '../_pet-tactics/session.js';

type Store = { get(key: string): Promise<unknown>; set(key: string, value: unknown, options: { ex?: number }): Promise<unknown> };
type Dependencies = {
    store: Store; lock<T>(key: string, fn: () => Promise<T>): Promise<T>;
    authenticate(req: VercelRequest): Promise<string | null>;
    limit(req: VercelRequest, res: VercelResponse, name: string): Promise<boolean>;
    now(): number; roomId(): string; seed(): number;
    beforeAdmission?(): Promise<void>;
};
/** Factory supports an isolated local two-browser harness; production always supplies real auth and KV. */
export function createTacticsHandler(deps: Dependencies) {
    const invitations = new RoomInvitations(deps.now);
    const present = (session: TacticsSession, seat: 'a' | 'b', now: number, after = -1) => ({
        ...tacticsView(session, seat, now, after),
        ...(seat === 'a' && session.phase === 'waiting' ? { invited: invitations.pending(session.roomId, session.names.a) } : {}),
    });
    const invite = async (session: TacticsSession, target: unknown) => {
        const error = await invitations.send({ room: session.roomId, host: session.names.a, target,
            members: [session.names.a], capacity: 2, expires: session.deadline, store: deps.store });
        if (error) throw new TacticsError(error);
    };
    const save = (session: TacticsSession) => { session.revision++; return deps.store.set(tacticsRoomKey(session.roomId), session,
        session.ranked && !session.ranked.settled ? {} : { ex: TACTICS_SESSION_TTL_SECONDS }); };
    const read = async (id: string): Promise<TacticsSession> => {
        const session = await deps.store.get(tacticsRoomKey(id)) as TacticsSession | null;
        if (!session || session.ruleset !== 'pet-tactics-v1') throw new TacticsError('That arena room was not found.', 404);
        return session;
    };
    return async (req: VercelRequest, res: VercelResponse) => {
        cors(res, req);
        if (req.method === 'OPTIONS') return res.status(200).end();
        if (req.method !== 'POST') return res.status(405).end();
        res.setHeader('Cache-Control', 'private, no-store');
        try {
            const name = await deps.authenticate(req);
            if (!name) return res.status(401).json({ error: 'A player session is required.' });
            if (!await deps.limit(req, res, name)) return;
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {};
            const action = body.action ?? 'recover';
            if (action === 'invitations' || action === 'decline') {
                if (action === 'decline') invitations.decline(body.inviteId, name);
                return res.status(200).json({ invitations: invitations.inbox(name) });
            }
            if (!['create', 'invite', 'revoke-invite', 'join', 'recover', 'poll', 'leads', 'orders', 'ack', 'concede'].includes(action)) throw new TacticsError('Unknown arena action.');
            const now = deps.now();
            if (action === 'create' || action === 'join') {
                // Owner ruling 2026-10-26: Pet Arena fights with the player's
                // real companions. The browser names four carried pets; the
                // team is sealed from the player's own save, never from the body.
                const record = await deps.store.get(`save:${name}`) as { character?: Record<string, unknown> } | null;
                if (!record?.character) throw new TacticsError('Your character save was not found.', 404);
                const team = sealArenaTeam(chooseArenaPets(record.character, body.petIds), action === 'create' ? 'a' : 'b');
                const view = await deps.lock('pet:tactics:admission', async () => {
                    await deps.beforeAdmission?.();
                    const pointer = await deps.store.get(tacticsPlayerKey(name));
                    if (typeof pointer === 'string') {
                        const existing = await deps.lock(tacticsRoomKey(pointer), async () => {
                            const current = await read(pointer).catch(error => { if (error instanceof TacticsError && error.status === 404) return null; throw error; });
                            if (current) { advanceTacticsSession(current, now); await save(current); }
                            return current;
                        });
                        if (existing) {
                            if (existing.phase !== 'finished' || existing.ranked && !existing.ranked.settled) return present(existing, sessionSeat(existing, name), now);
                        }
                    }
                    if (action === 'create') {
                        const roomId = deps.roomId();
                        if (await deps.store.get(tacticsRoomKey(roomId))) throw new TacticsError('Could not open an arena. Try again.', 503);
                        const session = createArenaSession(roomId, name, team, deps.seed(), now);
                        if (body.target != null) await invite(session, body.target);
                        try {
                            await save(session);
                            await deps.store.set(tacticsPlayerKey(name), roomId, { ex: TACTICS_SESSION_TTL_SECONDS });
                        } catch (error) {
                            invitations.revoke(roomId, name);
                            throw error;
                        }
                        return present(session, 'a', now);
                    }
                    const id = String(body.roomId ?? '').trim().toLowerCase();
                    if (!/^[0-9a-f]{8}$/.test(id)) throw new TacticsError('This invitation is no longer available.');
                    return deps.lock(tacticsRoomKey(id), async () => {
                        const session = await read(id);
                        if (session.phase !== 'waiting' || session.ranked || session.names.b || now >= session.deadline) {
                            throw new TacticsError('This room is full or has expired.', 409);
                        }
                        const pending = invitations.forPlayer(body.inviteId, name);
                        if (!pending || pending.host !== session.names.a || pending.room !== id) {
                            throw new TacticsError('This invitation is no longer available.', 403);
                        }
                        joinArenaSession(session, name, team, now); await save(session);
                        invitations.revoke(id, session.names.a);
                        await deps.store.set(tacticsPlayerKey(name), id, { ex: TACTICS_SESSION_TTL_SECONDS });
                        return present(session, 'b', now);
                    });
                });
                return res.status(200).json(view);
            }
            const id = action === 'recover' ? await deps.store.get(tacticsPlayerKey(name)) : body.roomId;
            if (action === 'recover' && !id) return res.status(200).json({ idle: true });
            if (typeof id !== 'string' || !/^[0-9a-f]{8}$/.test(id)) throw new TacticsError('A valid arena room is required.');
            const view = await deps.lock(tacticsRoomKey(id), async () => {
                const session = await read(id);
                const seat = sessionSeat(session, name); // Authorize before advancing or touching private state.
                advanceTacticsSession(session, now);
                // A stale action must still persist an elapsed deadline's transition.
                try {
                    if (action === 'invite' || action === 'revoke-invite') {
                        if (seat !== 'a' || session.phase !== 'waiting' || session.ranked) throw new TacticsError('The room is no longer open.', 409);
                        if (action === 'invite') await invite(session, body.target);
                        else invitations.revoke(id, name, safeName(String(body.target ?? '')));
                    }
                    if (action === 'concede' && body.waitingOnly === true && session.phase !== 'waiting') {
                        throw new TacticsError('The room has changed. Check the current match.', 409);
                    }
                    if (action === 'leads') lockTacticsLeads(session, seat, body.leads, now);
                    if (action === 'orders') lockTacticsOrders(session, seat, body.round, body.orders, now);
                    if (action === 'ack') acknowledgeTacticsRound(session, seat, body.round, now);
                    if (action === 'concede') concedeTacticsSession(session, seat);
                } catch (error) { await save(session); throw error; }
                await save(session);
                if (action === 'concede') invitations.revoke(id, session.names.a);
                const after = Number.isSafeInteger(body.afterRound) ? Math.max(-1, body.afterRound) : -1;
                return present(session, seat, now, after);
            });
            return res.status(200).json(view);
        } catch (error) {
            if (error instanceof TacticsError) return res.status(error.status).json({ error: error.message });
            if (error instanceof SyntaxError) return res.status(400).json({ error: 'Invalid request JSON.' });
            if (error instanceof LockContendedError) return res.status(503).json({ error: 'The arena is updating. Retry your request.' });
            console.error('[pet-tactics] request failed', error);
            return res.status(503).json({ error: 'The arena could not answer. Your accepted orders remain locked; reconnect to recover them.' });
        }
    };
}

export default createTacticsHandler({
    store: kv, lock: (key, fn) => withKvLock(key, fn, { failClosed: true }),
    authenticate: async req => { const identity = await authedPlayerOrAdmin(req, ''); return identity && !identity.admin ? identity.name : null; },
    limit: (req, res, name) => enforceRateLimitKv(req, res, 'pet-tactics', 100, 60_000, name, { strict: true }),
    now: Date.now, roomId: () => randomBytes(4).toString('hex'), seed: () => randomBytes(4).readInt32LE(),
    beforeAdmission: () => repairRankedArenaAdmission(kv),
});
