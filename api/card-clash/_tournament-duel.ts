/*
 * Tile-card tournament duels. A bracket match in a 'card' tournament is an
 * ordinary Chronicle showdown (api/card-clash/match.ts) between the two
 * entrants, opened by the tournament instead of the queue, and bound to it:
 *
 *   - the pair record carries `tournament`, which the session copies, and a
 *     bound session pays nothing (no Legacy, Chronicle Points, Circuit or clan
 *     credit), the same as every other tournament round;
 *   - the pair record lives until the round deadline, not five minutes, so
 *     either player may open the duel any time in the round;
 *   - the tournament reads the result here, running the duel's own turn clock
 *     first, so an abandoned duel still ends by the two-miss forfeit.
 */
import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { syncCardDuelPresence } from './_presence.js';
import { advanceExpiredChronicleTurn, type ChronicleMatch } from '../../shared/chronicle-duel.js';

export type CardTournamentBinding = { eventId: string; bracketMatchId: string };
type Session = {
    matchId: string; p1Name: string; p2Name: string; p1Deck?: string[]; p2Deck?: string[];
    state?: ChronicleMatch; status: 'awaiting-opponent' | 'active' | 'done'; updatedAt: number;
    participation?: { endedBy?: string };
    tournament?: CardTournamentBinding;
};
const SESSION_TTL_SEC = 2 * 60 * 60;
const sessionKey = (id: string) => `cc-freeplay:${id}`;
const pairKey = (id: string) => `cc-pair:${id}`;

/** The duel's id: a fixed UUID (v4 form, which match.ts accepts) derived from the bracket match. */
export function tournamentCardMatchId(bracketMatchId: string): string {
    const hex = createHash('sha256').update(`tournament-card:${bracketMatchId}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16]!, 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Authorize the duel between the two entrant slugs until the round deadline. Safe to repeat. */
export async function openTournamentCardDuel(input: { matchId: string; a: string; b: string; binding: CardTournamentBinding; endsAt: number; now: number }) {
    const [p1Name, p2Name] = [input.a, input.b].sort();
    const ex = Math.max(60, Math.ceil((input.endsAt - input.now) / 1000) + 600);
    await kv.set(pairKey(input.matchId), { matchId: input.matchId, p1Name, p2Name, createdAt: input.now, tournament: input.binding }, { ex });
}

export type CardTournamentResult =
    | { status: 'done'; winner: string | 'draw' }
    | { status: 'open'; joined: string[]; lifePoints?: Record<string, number> };

/** Where the duel stands, after its own turn clock has run. */
export async function readTournamentCardDuel(matchId: string, now = Date.now()): Promise<CardTournamentResult> {
    return withKvLock(sessionKey(matchId), async () => {
        const session = await kv.get<Session>(sessionKey(matchId));
        if (!session) return { status: 'open' as const, joined: [] };
        if (session.state && session.state.status === 'active') {
            const state = advanceExpiredChronicleTurn(session.state, now);
            if (state !== session.state) {
                session.state = state;
                session.status = state.status === 'complete' ? 'done' : 'active';
                if (session.status === 'done' && session.participation) session.participation.endedBy = 'timeout';
                session.updatedAt = now;
                await kv.set(sessionKey(matchId), session, { ex: SESSION_TTL_SEC });
                await syncCardDuelPresence(kv, sessionKey(matchId), session as never, SESSION_TTL_SEC);
            }
        }
        const state = session.state;
        if (state && state.status === 'complete') {
            return { status: 'done' as const, winner: state.winner === 'p1' ? session.p1Name : state.winner === 'p2' ? session.p2Name : 'draw' };
        }
        const joined = [session.p1Deck ? session.p1Name : '', session.p2Deck ? session.p2Name : ''].filter(Boolean);
        return { status: 'open' as const, joined, ...(state ? { lifePoints: { [session.p1Name]: state.p1.lifePoints, [session.p2Name]: state.p2.lifePoints } } : {}) };
    }, { failClosed: true });
}
