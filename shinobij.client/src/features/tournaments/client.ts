import { TOURNAMENT_MODES, tournamentEntryReady, type TournamentResponse, type TournamentMode } from '../../../../shared/tournaments';
import type { ShowdownReplayScript } from '../../../../shared/pet-showdown-contract';
import { isArenaMatchView, type TowerPvpMatch } from '../../lib/tower-pvp-api';

async function request(action?: Record<string, unknown>, credential?: string): Promise<unknown> {
    const response = await fetch('/api/tournaments/event', {
        method: action ? 'POST' : 'GET', signal: AbortSignal.timeout(20_000),
        headers: { ...(action ? { 'Content-Type': 'application/json' } : {}), ...(credential ? { 'x-admin-password': credential } : {}) },
        ...(action ? { body: JSON.stringify(action) } : {}),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error || 'Unable to reach tournaments.');
    return body;
}

function validBoard(data: TournamentResponse): boolean {
    if (!data || typeof data.playerId !== 'string' || !Number.isSafeInteger(data.serverNow)) return false;
    const event = data.event;
    if (event === null) return true;
    return !!event && typeof event.id === 'string' && !!event.id.trim() && typeof event.name === 'string'
        && TOURNAMENT_MODES.includes(event.mode) && ['signup', 'live', 'complete', 'cancelled'].includes(event.status)
        && [event.signupEndsAt, event.endsAt, event.maxEntries, event.readySeconds].every(Number.isSafeInteger)
        && Number.isInteger(event.rounds) && event.rounds >= 0 && event.rounds <= 6
        && Array.isArray(event.entries) && event.entries.every(entry => typeof entry?.id === 'string'
            && Array.isArray(entry.members) && entry.members.every(m => typeof m?.id === 'string'
                && typeof m.name === 'string' && typeof m.accepted === 'boolean'))
        && new Set(event.entries.map(entry => entry.id)).size === event.entries.length
        && (event.champion == null || (event.status === 'complete' && event.entries.some(entry =>
            entry.id === event.champion && !!entry.id.trim() && tournamentEntryReady(entry, event.mode))))
        && Array.isArray(event.matches) && event.matches.every(m => typeof m?.id === 'string'
            && typeof m.battleId === 'string' && Array.isArray(m.ready) && Number.isSafeInteger(m.round)
            && ['waiting', 'active', 'done'].includes(m.status)
            && Number.isSafeInteger(m.readyEndsAt) && Number.isSafeInteger(m.endsAt));
}

export async function tournamentRequest(action?: Record<string, unknown>, credential?: string): Promise<TournamentResponse> {
    const data = await request(action, credential) as TournamentResponse;
    if (!validBoard(data) || (action?.eventId && action.eventId !== data.event?.id)) {
        throw new Error('Could not confirm this tournament board. Refresh to check the current round.');
    }
    return data;
}

export type TournamentRound = {
    eventId: string;
    matchId: string;
    battleId: string;
    playerId: string;
    mode: TournamentMode;
};

type BattleReply = { match?: TowerPvpMatch | null; script?: ShowdownReplayScript | null; settled?: boolean };

function confirmedReplay(script: ShowdownReplayScript | null | undefined, round: TournamentRound): boolean {
    if (!script || !Array.isArray(script.events) || !script.events.some(e => e?.t === 'end')) return false;
    const sessionId = `pet-pvp:${round.matchId}`;
    return [script.initialState, script.finalState].every(state => state?.sessionId === sessionId
        && Array.isArray(state.player) && state.player.length && Array.isArray(state.enemy) && state.enemy.length)
        && script.finalState.finished === true && (script.finalState.outcome === 'win' || script.finalState.outcome === 'loss');
}

/** The bracket ID and the combat session ID serve different purposes. Keep
 * both from the selected round, including when viewing an archived final. */
export async function tournamentFightRequest(action: 'battle' | 'settle', round: TournamentRound): Promise<BattleReply> {
    const { eventId, matchId, battleId, playerId } = round;
    const result = await request({ action, eventId, matchId }) as BattleReply;
    if (round.mode === 'pet') {
        if (action === 'battle' && confirmedReplay(result?.script, round)) return result;
        throw new Error('Could not confirm this Colosseum replay. Refresh and try again.');
    }
    const match = result?.match;
    if (result?.script || !isArenaMatchView(match) || match.matchId !== battleId
        || match.binding?.kind !== 'tournament' || match.binding.eventId !== eventId
        || match.binding.bracketMatchId !== matchId
        || !match.roster.some(m => m.slug === playerId && m.actorId === match.viewer.actorId && m.teamId === match.viewer.teamId)) {
        throw new Error('Could not confirm a battle for this tournament round. Try again.');
    }
    if (action === 'settle') {
        if (result.settled !== true || (match.status !== 'done' && match.status !== 'cancelled')
            || !Array.isArray(match.settlement?.acknowledgements) || !match.settlement.acknowledgements.includes(playerId)) {
            throw new Error('Could not confirm your tournament result. Try again.');
        }
    } else if (match.status !== 'active' && match.status !== 'done') {
        throw new Error('This battle is unavailable. Refresh the bracket to check the round.');
    }
    return result;
}
