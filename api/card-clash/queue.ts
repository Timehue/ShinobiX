import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { activeFreePlay, freePlayHandoff } from './_freeplay-handoff.js';
import { randomUUID } from 'node:crypto';
import { chronicleUnlocked, CHRONICLE_LOCKED_ERROR } from './_starter-cards.js';

/*
 * /api/card-clash/queue — open matchmaking for free-play Chronicle Showdown PvP.
 *
 * Forked from api/pvp/pet-ranked-queue.ts: join/leave/poll against a shared queue
 * blob under withKvLock. Whoever polls first and finds an opponent mints a shared
 * match id, pairs the two, writes a durable per-player match record (so the side
 * that didn't poll first still gets the match) AND a shared "pair" auth record the
 * /api/card-clash/match handler reads to authorise the two joiners. Both players
 * then join /api/card-clash/match with the minted matchId.
 *
 * Chronicle Showdown has no rating, so pairing is by LEVEL proximity (band widens with
 * wait time, falls back to anyone). Free-play is UNRANKED. Its only reward is a
 * small Chronicle Point credit the match handler settles under the free-play
 * participation, reciprocal-win and per-pair day rules (api/card-clash/_card-cp.ts),
 * so trading wins with one partner stops paying within a day.
 *
 * Body: { name, action: 'join' | 'leave' | 'poll', searchOnly?: boolean }
 */

type QueueEntry = {
    name: string;
    level: number;
    joinedAt: number;
    lastSeen: number;
};

const QUEUE_KEY = 'card-clash:queue';
const KV_TTL_SECONDS = 2 * 60 * 60;
const STALE_MS = 3 * 60 * 1000;         // unpolled this long must re-queue (hidden tabs poll ~1/min)
const MATCH_TTL_SECONDS = 5 * 60;       // per-player pairing record (poll handoff)
const PAIR_TTL_SECONDS = 5 * 60;        // shared match-auth record (join window)
const matchKey = (slug: string) => `${QUEUE_KEY}:match:${slug}`;
const pairKey = (matchId: string) => `cc-pair:${matchId}`;
// Level band — mirrors pet-ranked-queue.ts; widens with the caller's wait so a
// sparse queue eventually pairs anyone, but the first pass prefers same-level.
const LEVEL_BAND_BASE = 10;
const LEVEL_BAND_OPEN_INTERVAL_MS = 15_000;
const MATCH_ANYONE_AFTER_MS = 45_000;
const activeQueue = (queue: QueueEntry[], now = Date.now()) =>
    queue.filter(e => now - (e.lastSeen ?? e.joinedAt) < STALE_MS);

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    if (req.method === 'POST') {
        try {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
            const { name, action } = body as { name?: string; action?: 'join' | 'leave' | 'poll' };
            if (!name || !action) return res.status(400).json({ error: 'Missing name or action.' });

            const identity = await authedPlayerOrAdmin(req, name);
            if (!identity) return res.status(401).json({ error: 'Authentication required.' });
            if (!identity.admin && identity.name !== safeName(name)) {
                return res.status(403).json({ error: 'Cannot queue as another player.' });
            }
            // ~60/min covers a ~2-3s poll cadence; without it spam serializes on the
            // shared QUEUE_KEY lock and degrades matchmaking latency for everyone.
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'card-clash-queue', 60, 60_000, identity.name))) return;

            // Pre-derive level from the save before the lock so the lock body stays fast.
            let serverLevel = 1;
            if (action === 'join' && !identity.admin) {
                try {
                    const save = await kv.get<Record<string, unknown>>(`save:${identity.name}`);
                    const char = (save?.character ?? null) as Record<string, unknown> | null;
                    if (char && typeof char.level === 'number') serverLevel = char.level;
                    // The Chronicle stays sealed until the scribe event. Gating the
                    // queue JOIN is what keeps free-play matches locked end-to-end:
                    // match.ts sessions can only form from a queue pairing, so the
                    // hot per-move match endpoint needs no extra save read.
                    if (char && !chronicleUnlocked(char)) {
                        return res.status(409).json({ error: CHRONICLE_LOCKED_ERROR });
                    }
                } catch { /* best-effort; default applies */ }
            }

            const out = await withKvLock<{ status: number; body: Record<string, unknown> }>(QUEUE_KEY, async () => {
                const queue = await kv.get<QueueEntry[]>(QUEUE_KEY) ?? [];
                const active = activeQueue(queue);
                const slug = safeName(name);

                const myMatch = await kv.get<Record<string, unknown>>(matchKey(slug));
                const id = typeof myMatch?.matchId === 'string' ? myMatch.matchId : '';
                const opponent = typeof myMatch?.opponent === 'string' ? safeName(myMatch.opponent) : '';

                if (action === 'leave') {
                    const filtered = active.filter(e => e.name !== slug);
                    // Queue cleanup can arrive after a separate spar was
                    // accepted. An explicit leave may still cancel either kind
                    // of unclaimed pairing. Taking a seat ends both windows.
                    const canceled = id && opponent && await withKvLock(`cc-freeplay:${id}`, async () => {
                        const state = await freePlayHandoff(id, slug, opponent);
                        if (!state) {
                            await kv.del(matchKey(slug));
                            return false;
                        }
                        if (state === 'seated') return false;
                        if (body.searchOnly === true) {
                            const offer = await kv.get<{ status: string; matchId?: string }>(`cc-challenge:${id}`);
                            if (offer?.status === 'accepted' && offer.matchId === id) return false;
                        }
                        const opposite = await kv.get<Record<string, unknown>>(matchKey(opponent));
                        const keys = [matchKey(slug), pairKey(id)];
                        if (opposite?.matchId === id) keys.push(matchKey(opponent));
                        await kv.del(...keys);
                        return true;
                    }, { failClosed: true });
                    await kv.set(QUEUE_KEY, filtered, { ex: KV_TTL_SECONDS });
                    return {
                        status: 200,
                        body: {
                            inQueue: false,
                            queueSize: filtered.length,
                            match: null,
                            reason: 'left',
                            ...(canceled ? { canceledMatchId: id } : {}),
                        },
                    };
                }

                if (action === 'join' || (action === 'poll' && myMatch)) {
                    // Check for a long-running duel on entry, never on the regular
                    // waiting poll. Only the match handler can admit a player.
                    const current = myMatch && await freePlayHandoff(id, slug, opponent)
                        ? myMatch : action === 'join' ? await activeFreePlay(slug) : null;
                    if (current) {
                        const filtered = active.filter(entry => entry.name !== slug);
                        if (filtered.length !== active.length) await kv.set(QUEUE_KEY, filtered, { ex: KV_TTL_SECONDS });
                        return { status: 200, body: { inQueue: false, queueSize: filtered.length, match: current, reason: 'matched' } };
                    }
                    if (myMatch) await kv.del(matchKey(slug));
                }

                if (action === 'join') {
                    const filtered = active.filter(e => e.name !== slug);
                    const now = Date.now();
                    filtered.push({ name: slug, level: serverLevel, joinedAt: now, lastSeen: now });
                    await kv.set(QUEUE_KEY, filtered, { ex: KV_TTL_SECONDS });
                    return { status: 200, body: { inQueue: true, queueSize: filtered.length, match: null, reason: 'joined' } };
                }

                if (action === 'poll') {
                    const me = active.find(e => e.name === slug);
                    if (!me) return { status: 200, body: { inQueue: false, queueSize: active.length, match: null, reason: 'not-queued' } };

                    const others = active.filter(e => e.name !== me.name);
                    if (others.length === 0) {
                        const refreshed = active.map(e => e.name === me.name ? { ...e, lastSeen: Date.now() } : e);
                        await kv.set(QUEUE_KEY, refreshed, { ex: KV_TTL_SECONDS });
                        return { status: 200, body: { inQueue: true, queueSize: active.length, match: null, reason: 'waiting' } };
                    }

                    const waitMs = Math.max(0, Date.now() - me.joinedAt);
                    const band = LEVEL_BAND_BASE + Math.floor(waitMs / LEVEL_BAND_OPEN_INTERVAL_MS) * 15;
                    const inBand = others.filter(e => Math.abs(e.level - me.level) <= band);
                    const candidates = inBand.length > 0
                        ? inBand
                        : waitMs >= MATCH_ANYONE_AFTER_MS
                            ? others
                            : [];
                    if (candidates.length === 0) {
                        const refreshed = active.map(e => e.name === me.name ? { ...e, lastSeen: Date.now() } : e);
                        await kv.set(QUEUE_KEY, refreshed, { ex: KV_TTL_SECONDS });
                        return {
                            status: 200,
                            body: { inQueue: true, queueSize: active.length, match: null, searchBand: band, reason: 'waiting' },
                        };
                    }
                    candidates.sort((a, b) => Math.abs(a.level - me.level) - Math.abs(b.level - me.level));
                    const opponent = candidates[0];
                    const remaining = active.filter(e => e.name !== me.name && e.name !== opponent.name);

                    // Deterministic slot assignment: the lexicographically smaller slug
                    // is p1 (opens the match session), the other is p2 (joins).
                    const matchId = randomUUID();
                    const p1Name = me.name < opponent.name ? me.name : opponent.name;
                    const p2Name = me.name < opponent.name ? opponent.name : me.name;
                    const now = Date.now();
                    const matchForMe = { matchId, opponent: opponent.name, p1: me.name === p1Name, createdAt: now };
                    const matchForOpp = { matchId, opponent: me.name, p1: opponent.name === p1Name, createdAt: now };
                    await Promise.all([
                        kv.set(QUEUE_KEY, remaining, { ex: KV_TTL_SECONDS }),
                        kv.set(matchKey(me.name), matchForMe, { ex: MATCH_TTL_SECONDS }),
                        kv.set(matchKey(opponent.name), matchForOpp, { ex: MATCH_TTL_SECONDS }),
                        // Shared auth record the match handler reads to gate joins.
                        kv.set(pairKey(matchId), { matchId, p1Name, p2Name, createdAt: now }, { ex: PAIR_TTL_SECONDS }),
                    ]);
                    return { status: 200, body: { inQueue: false, queueSize: remaining.length, match: matchForMe, reason: 'matched' } };
                }

                return { status: 400, body: { error: 'Invalid action.' } };
            }, { failClosed: true });
            return res.status(out.status).json(out.body);
        } catch (err) {
            if (err instanceof LockContendedError) {
                // Pairing is one transaction across the queue, two player
                // handoffs, and the shared participant proof. Never fall
                // through unlocked: that can double-pair a player or strand an
                // opponent with only half of the handoff. No mutation occurred,
                // so the client can safely retry the same join/leave/poll.
                return res.status(503).json({ error: 'Chronicle matchmaking is busy. Please retry.' });
            }
            console.error('[card-clash/queue]', err);
            return res.status(500).json({ error: 'Internal server error.' });
        }
    }

    return res.status(405).end();
}
