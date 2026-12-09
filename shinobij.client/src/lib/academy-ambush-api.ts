import type { Character } from '../types/character';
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

async function post(playerName: string, action: string, fields: Record<string, unknown> = {}):
    Promise<AcademyAmbushResponse | { error: string }> {
    try {
        const response = await fetch('/api/story/academy-ambush', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, action, ...fields }),
        });
        const data = await response.json().catch(() => null) as (AcademyAmbushResponse & { error?: string }) | null;
        if (!response.ok || !data) return { error: data?.error ?? 'The fight could not be reached.' };
        return data;
    } catch {
        return { error: 'The fight could not be reached. Try again.' };
    }
}

export const startAcademyAmbush = (playerName: string) => post(playerName, 'start');

export const turnAcademyAmbush = (playerName: string, commands: ShowdownCommand[], expectedRound: number) =>
    post(playerName, 'turn', { commands, expectedRound });

/** Walk away from the bear. It does not come back. */
export const leaveAcademyAmbush = (playerName: string) => post(playerName, 'leave');
