import type { Character } from '../types/character';
import type { Pet } from '../types/pet';
import type { ShowdownCommand, ShowdownStateView, ShowdownTurnResponse } from '../../../shared/pet-showdown-contract';

export type WildSealView = {
    id: string;
    name: string;
    /** Multiplier on the binding odds. */
    power: number;
    /** The server's binding chance for this seal right now, 0-100. */
    chance: number;
    count: number;
    available: boolean;
    opportunity: string;
};

export type WildBindingView = {
    name: string;
    rarity: string;
    trait?: string | null;
    traitHint?: string | null;
    hpPercent: number;
    resolvePercent: number;
    tutorial: boolean;
    /** The wild pet is stunned, burning, slowed or similar, which helps the bind. */
    statusBonus?: boolean;
    /** Seals that failed in this fight; each raises the next seal's odds. */
    failedAttempts?: number;
    loanerPet?: Pet;
    /** What a win pays the companion that is out now. */
    winPreview?: import('../../../shared/first-pact-experience').JourneyExperience;
    /** Road party fights: what a win pays each companion, by its id in the battle. A
     *  reserve shows its share if it came in now. One at its training limit is left out. */
    winPreviews?: Record<string, import('../../../shared/first-pact-experience').JourneyExperience>;
    training?: import('../../../shared/first-pact-journey').JourneyWildTraining;
    seals: WildSealView[];
};

export type WildBattleResponse = {
    ok: boolean;
    state: ShowdownStateView;
    wild: WildBindingView;
    events?: ShowdownTurnResponse['events'];
    capture?: {
        success: boolean;
        chance: number;
        sealId: string;
        replayed: boolean;
        pet: Pet | null;
        destination: 'roster' | 'sanctuary' | null;
    };
    character?: Character;
    _saveVersion?: number;
};

async function post(playerName: string, token: string, action: string, fields: Record<string, unknown> = {}):
    Promise<WildBattleResponse | { error: string; uncertain?: boolean }> {
    try {
        const response = await fetch('/api/pet/wild-binding', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: action === 'capture' ? AbortSignal.timeout(20_000) : undefined,
            body: JSON.stringify({ playerName, token, action, ...fields }),
        });
        const data = await response.json().catch(() => null) as (WildBattleResponse & { error?: string }) | null;
        if (!response.ok || !data) return {
            error: data?.error ?? 'The wild encounter could not be reached.',
            uncertain: action === 'capture' && (!data || response.status >= 500 || response.status === 408),
        };
        return data;
    } catch {
        return { error: 'The wild encounter could not be reached. Try again.', uncertain: action === 'capture' };
    }
}

export const startWildBattle = (playerName: string, token: string, petId: string) =>
    post(playerName, token, 'start', { petId });

/** Reads an open battle. Unlike start, it can never begin one. */
export const readWildBattle = (playerName: string, token: string) =>
    post(playerName, token, 'state');

/** Whether this encounter's fight has begun. A reload keeps the encounter either way. */
export const wildBattleOpen = async (playerName: string, token: string) => !('error' in await readWildBattle(playerName, token));

export const turnWildBattle = (playerName: string, token: string, commands: ShowdownCommand[], expectedRound: number) =>
    post(playerName, token, 'turn', { commands, expectedRound });

export const captureWildPet = (playerName: string, token: string, sealId: string, attemptId: string) =>
    post(playerName, token, 'capture', { sealId, attemptId });

export const forfeitWildBattle = (playerName: string, token: string) =>
    post(playerName, token, 'forfeit');
