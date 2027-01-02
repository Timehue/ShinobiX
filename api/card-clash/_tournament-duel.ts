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
import type { Tournament } from '../../shared/tournaments.js';
import type { FreePlayTerminalReason } from './_freeplay-join-window.js';
import { TOURNAMENT_KEY } from '../tournaments/_bracket.js';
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
    terminalReason?: FreePlayTerminalReason; noShowWinner?: string;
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

/** Recover only the pair published for this exact bracket and these two seats. */
export async function publishedTournamentCardDuel(binding: CardTournamentBinding, a: string, b: string) {
    const id = tournamentCardMatchId(binding.bracketMatchId);
    const pair = await kv.get<Pick<Session, 'matchId' | 'p1Name' | 'p2Name' | 'tournament'>>(pairKey(id));
    const [p1, p2] = [a, b].sort();
    return pair?.matchId === id && pair.p1Name === p1 && pair.p2Name === p2
        && pair.tournament?.eventId === binding.eventId && pair.tournament.bracketMatchId === binding.bracketMatchId
        ? id : undefined;
}

/** A pair can outlive its round. The bracket controls the cutoff even between ticks. */
export async function activeTournamentCardRound(binding: CardTournamentBinding, id: string) {
    const event = await kv.get<Tournament>(TOURNAMENT_KEY);
    if (event?.mode !== 'card' || event.id !== binding.eventId || event.status !== 'live' || event.cancelRequested) return false;
    const match = event.matches.find(m => m.id === binding.bracketMatchId);
    return match?.status === 'active' && match.cardMatchId === id && match.round === event.round && Date.now() < match.endsAt;
}

export type CardTournamentResult =
    | { status: 'done'; winner: string | 'draw' }
    | { status: 'open'; joined: string[]; lifePoints?: Record<string, number> };

/** Where the duel stands, after its own turn clock has run. */
export async function readTournamentCardDuel(matchId: string, now = Date.now(), endsAt = Infinity): Promise<CardTournamentResult> {
    return withKvLock(sessionKey(matchId), async () => {
        const session = await kv.get<Session>(sessionKey(matchId));
        if (!session) return { status: 'open' as const, joined: [] };
        const until = Math.min(now, endsAt);
        const before = session.state;
        const state = before?.status === 'active' ? advanceExpiredChronicleTurn(before, until) : before;
        const joined = [session.p1Deck ? session.p1Name : '', session.p2Deck ? session.p2Name : ''].filter(Boolean);
        const expired = now >= endsAt && state?.status !== 'complete' && session.status !== 'done';
        if (state !== before || expired) {
            session.updatedAt = until;
            if (state) {
                session.state = state;
                if (expired) {
                    const diff = state.p1.lifePoints - state.p2.lifePoints;
                    session.state = { ...state, status: 'complete', responseWindow: null,
                        winner: diff > 0 ? 'p1' : diff < 0 ? 'p2' : 'draw',
                        log: [...state.log, diff ? 'The round ended. More life points win.' : 'Life points tied. The bracket seed decides.'] };
                }
                session.status = session.state.status === 'complete' ? 'done' : 'active';
                if (session.status === 'done' && session.participation) session.participation.endedBy = 'timeout';
            } else {
                session.status = 'done';
                session.terminalReason = joined.length === 1 ? 'no-show' : 'cancelled-unjoined';
                if (joined.length === 1) session.noShowWinner = joined[0];
            }
            await kv.set(sessionKey(matchId), session, { ex: SESSION_TTL_SEC });
            await syncCardDuelPresence(kv, sessionKey(matchId), session, SESSION_TTL_SEC);
        }
        if (state && state.status === 'complete') {
            return { status: 'done' as const, winner: state.winner === 'p1' ? session.p1Name : state.winner === 'p2' ? session.p2Name : 'draw' };
        }
        return { status: 'open' as const, joined, ...(state ? { lifePoints: { [session.p1Name]: state.p1.lifePoints, [session.p2Name]: state.p2.lifePoints } } : {}) };
    }, { failClosed: true });
}
