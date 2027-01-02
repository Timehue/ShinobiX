import type { Character, EndlessTowerRun } from '../types/character';
import type { SoloPveSession } from './solo-pve-api';
import { confirmedEconomySave } from './economy-request-intent';
import { playerSlug } from './utils';

export type EndlessMutationResult = { character?: Character; _saveVersion?: number; run?: EndlessTowerRun | null; outcome?: 'win' | 'loss' | 'fled' | 'draw'; reward?: { ryo: number; xp: number }; milestone?: { boneCharms: number; fateShards: number }; creditedXp?: number; creditedRyo?: number; forfeitedWave?: number; replayed?: boolean; error?: string };
export type EndlessWaveStartResult = { ok: boolean; runId: string; wave: number; session: SoloPveSession; error?: string };

type Action = 'start' | 'settle' | 'cashout' | 'abandon';
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const unconfirmed = 'The Endless Tower action could not be confirmed. Reopen the tower to check your run before trying again.';

function confirmed(result: EndlessMutationResult & { ok?: boolean }, name: string, action: Action) {
    if (result?.ok !== true || !confirmedEconomySave(result, name)) return false;
    if (action === 'start') {
        const run = result.run;
        const current = result.character?.endlessTowerRun;
        return typeof run?.runToken === 'string' && !!run.runToken && current?.runToken === run.runToken
            && run.wave === current.wave && count(run.wave) && run.wave > 0 && count(current.bankedRyo);
    }
    if (action === 'cashout') return count(result.creditedRyo) && count(result.creditedXp);
    if (action === 'settle') {
        if (result.outcome === 'win') return count(result.reward?.ryo);
        return result.outcome === 'loss' || result.outcome === 'fled' || result.outcome === 'draw';
    }
    return true;
}

export async function mutateEndlessRun(playerName: string, action: Action, extra: Record<string, unknown> = {}, signal?: AbortSignal): Promise<EndlessMutationResult> {
    const body = JSON.stringify({ ...extra, playerName, action });
    for (let attempt = 0; attempt < 2; attempt++) {
        if (signal?.aborted) break;
        try {
            const timeout = AbortSignal.timeout(30_000);
            const response = await fetch('/api/endless/run', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
                signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            });
            const data = await response.json().catch(() => null);
            if (response.ok && confirmed(data, playerName, action)) return data;
            return { error: typeof data?.error === 'string' && data.error || unconfirmed };
        } catch {
            // A repeated settlement or cash-out uses the same sealed wave or run.
        }
    }
    return { error: unconfirmed };
}

export async function startEndlessWave(playerName: string, runToken: string, signal?: AbortSignal): Promise<EndlessWaveStartResult> {
    const timeout = AbortSignal.timeout(30_000);
    const response = await fetch('/api/endless/wave-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerName, runToken }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await response.json().catch(() => null) as EndlessWaveStartResult | null;
    const session = data?.session;
    if (!response.ok || data?.ok !== true || !data.runId || !count(data.wave) || data.wave < 1
        || session?.runtime !== 'solo-pve' || session.sessionId !== data.runId || session.ownerSlug !== playerSlug(playerName)
        || session.encounter?.kind !== 'endless-wave' || session.encounter.bindingId !== data.runId
        || session.encounter.id !== `${runToken}:${data.wave}`
        || !session.cooldowns?.player || !session.cooldowns.enemy || !session.environment || !session.ap
        || ![session.player, session.enemy].every(fighter => fighter?.character && Array.isArray(fighter.statuses))
        || ![session.log, session.events, session.groundEffects].every(Array.isArray)) {
        throw new Error(data?.error || 'The next Endless Tower wave could not be started. Reopen the tower to check for an active fight.');
    }
    return data;
}
