import type { Character } from '../types/character';
import { confirmedEconomySave } from './economy-request-intent';
import { confirmedTurn, hasBattle } from './showdown-response';
import type { ShowdownCommand, ShowdownStateView, ShowdownTurnResponse } from '../../../shared/pet-showdown-contract';

/** The Crystal Bear ambush on a new player's first trip out (api/story/academy-ambush). */
export type AcademyAmbushResponse = {
    ok: true;
    state: ShowdownStateView | null;
    events?: ShowdownTurnResponse['events'];
    /** Present once the fight is over: the save with `academyAmbushCleared` set. */
    character?: Character;
    _saveVersion?: number;
};

type AmbushRequest =
    | { action: 'start' }
    | { action: 'turn'; commands: ShowdownCommand[]; expectedRound: number; sessionId: string }
    | { action: 'leave'; sessionId?: string };

type AmbushError = { error: string; expired?: true };

function confirmed(data: AcademyAmbushResponse, playerName: string, request: AmbushRequest): boolean {
    const { state } = data;
    const cleared = confirmedEconomySave(data, playerName) && data.character?.academyAmbushCleared === true;
    if (request.action === 'leave') return state === null && cleared;
    if (!state || !hasBattle({ state }) || state.format !== '1v1' || state.player.length !== 1 || state.enemy.length !== 1) return false;
    if (state.finished ? !cleared : data.character != null) return false;
    if (request.action === 'start') return true;
    return Array.isArray(data.events) && (state.finished || state.round > request.expectedRound)
        && confirmedTurn({ ...data, state, events: data.events }, playerName, request.sessionId, request.expectedRound);
}

async function post(playerName: string, request: AmbushRequest): Promise<AcademyAmbushResponse | AmbushError> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
        const response = await fetch('/api/story/academy-ambush', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, ...request }),
            signal: controller.signal,
        });
        const data = await response.json().catch(() => null) as (AcademyAmbushResponse & { error?: string; expired?: boolean }) | null;
        if (!response.ok || data?.ok !== true || data.error || !confirmed(data, playerName, request)) {
            const error = typeof data?.error === 'string' && data.error ? data.error : 'The fight could not be reached. Try again.';
            if (request.action === 'turn' && (response.status === 404 || (response.status === 409 && data?.expired === true))) {
                return { error, expired: true };
            }
            return { error };
        }
        return data;
    } catch {
        return { error: 'The fight could not be reached. Try again.' };
    } finally {
        clearTimeout(timeout);
    }
}

export const startAcademyAmbush = (playerName: string) => post(playerName, { action: 'start' });

export const turnAcademyAmbush = (playerName: string, commands: ShowdownCommand[], expectedRound: number, sessionId: string) =>
    post(playerName, { action: 'turn', commands, expectedRound, sessionId });

/** A failed start may offer passage before the client has received a session. */
export const leaveAcademyAmbush = (playerName: string, sessionId?: string) => post(playerName, { action: 'leave', sessionId });
