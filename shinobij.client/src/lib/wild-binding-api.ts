import type { Character } from '../types/character';
import { confirmedTurn, hasBattle, hasPlayerSave } from './showdown-response';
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

/** `retryThrow`: a seal throw may have reached the server, so keep the same attempt
 *  id and ask again. `uncertain`: no readable answer came back at all. A request to
 *  wait or sign in again keeps the throw without being uncertain; a refusal is neither. */
type BindingError = { error: string; uncertain: boolean; retryThrow?: boolean };

function isPercent(value: number) {
    return Number.isFinite(value) && value >= 0 && value <= 100;
}

function hasSeals(wild: WildBindingView) {
    return typeof wild?.name === 'string' && !!wild.name.trim() && typeof wild.rarity === 'string' && typeof wild.tutorial === 'boolean'
        && isPercent(wild.hpPercent) && isPercent(wild.resolvePercent)
        && Array.isArray(wild.seals) && wild.seals.length > 0 && wild.seals.every(seal =>
            typeof seal?.id === 'string' && !!seal.id.trim() && typeof seal.name === 'string' && typeof seal.available === 'boolean'
            && Number.isFinite(seal.power) && seal.power > 0 && isPercent(seal.chance)
            && Number.isSafeInteger(seal.count) && seal.count >= 0 && (!seal.available || (seal.count > 0 && seal.chance > 0))
            && typeof seal.opportunity === 'string')
        && new Set(wild.seals.map(seal => seal.id)).size === wild.seals.length;
}

async function post(playerName: string, token: string, action: string, fields: Record<string, unknown> = {}, checked = true):
    Promise<WildBattleResponse | BindingError> {
    const unconfirmed: BindingError = action === 'capture'
        ? { error: 'The throw is unconfirmed. Retry the same seal to check the result.', uncertain: true, retryThrow: true }
        : { error: 'The wild encounter could not be reached. Try again.', uncertain: false };
    try {
        const response = await fetch('/api/pet/wild-binding', {
            method: 'POST', signal: AbortSignal.timeout(30_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, token, action, ...fields }),
        });
        const data = await response.json().catch(() => null) as (WildBattleResponse & { error?: string }) | null;
        if (!response.ok) {
            // A retry may be throttled or need a new session after the first throw committed.
            // Keep the original attempt id until the server confirms the spend or refuses the action.
            if (action === 'capture' && response.status === 401) {
                return { ...unconfirmed, uncertain: false, error: 'Sign in again, then retry the same seal to check the throw.' };
            }
            if (action === 'capture' && (response.status === 425 || response.status === 429)) {
                return { ...unconfirmed, uncertain: false, error: 'Wait a moment, then retry the same seal to check the throw.' };
            }
            // Only a throw can have spent something. Any other refusal is shown in the server's own words.
            if (action === 'capture' && (response.status === 408 || response.status >= 500)) return unconfirmed;
            return typeof data?.error === 'string' && data.error ? { error: data.error, uncertain: false } : unconfirmed;
        }
        // Only asked whether the battle exists: the reply itself is never drawn.
        if (!checked) return data?.ok === true ? data : unconfirmed;
        if (data?.ok !== true || !hasBattle(data, token)) return unconfirmed;
        const capture = data.capture;
        if (data.character != null || capture != null || action === 'capture') {
            if (!hasPlayerSave(data, playerName)) return unconfirmed;
        }
        if (action === 'capture' && (!capture || capture.sealId !== fields.sealId)) return unconfirmed;
        if (capture != null) {
            if (typeof capture.success !== 'boolean' || typeof capture.sealId !== 'string' || !capture.sealId.trim()
                || typeof capture.replayed !== 'boolean' || !isPercent(capture.chance)
                || (!capture.success && (capture.pet !== null || capture.destination !== null))
                || (action !== 'capture' && !(capture.success && capture.replayed === true))) return unconfirmed;
            if (capture.success) {
                const placed = (capture.destination === 'roster' || capture.destination === 'sanctuary')
                    && typeof capture.pet?.id === 'string' && !!capture.pet.id;
                const released = capture.replayed === true && capture.destination === null && capture.pet === null;
                if (data.state.outcome !== 'win' || (!placed && !released)) return unconfirmed;
            }
        }
        // Concession omits the seal panel, even if a bind beat it to the server.
        if (action === 'forfeit') return data.state.finished ? data : unconfirmed;
        if (!hasSeals(data.wild)) return unconfirmed;
        if (action === 'turn' && !confirmedTurn(data as ShowdownTurnResponse, playerName, token, Number(fields.expectedRound))) return unconfirmed;
        return data;
    } catch {
        return unconfirmed;
    }
}

export const startWildBattle = (playerName: string, token: string, petId: string) =>
    post(playerName, token, 'start', { petId });

/** Reads an open battle. Unlike start, it can never begin one. */
export const readWildBattle = (playerName: string, token: string) =>
    post(playerName, token, 'state');

/** Whether this encounter's fight has begun. A reload keeps the encounter either way. */
export const wildBattleOpen = async (playerName: string, token: string) => !('error' in await post(playerName, token, 'state', {}, false));

export const turnWildBattle = (playerName: string, token: string, commands: ShowdownCommand[], expectedRound: number, pendingAttemptId?: string) =>
    post(playerName, token, 'turn', { commands, expectedRound, pendingAttemptId });

export const captureWildPet = (playerName: string, token: string, sealId: string, attemptId: string) =>
    post(playerName, token, 'capture', { sealId, attemptId });

export const forfeitWildBattle = (playerName: string, token: string, pendingAttemptId?: string) =>
    post(playerName, token, 'forfeit', { pendingAttemptId });
