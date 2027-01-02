import type { Character } from '../types/character';
import type { Rank } from '../types/core';
import { confirmedEconomySave } from './economy-request-intent';

export interface BloodlineForgeResult {
    ok: boolean;
    error?: string;
    rank?: Rank;
    currency?: 'boneCharms' | 'auraStones' | 'mythicSeals';
    cost?: number;
    balance?: number;
    resumed?: boolean;
    character?: Character;
    _saveVersion?: number;
}

export async function purchaseBloodlineForge(playerName: string, rank: Rank, resumeOnly = false): Promise<BloodlineForgeResult> {
    try {
        const response = await fetch('/api/bloodlines/forge', {
            method: 'POST', signal: AbortSignal.timeout(20_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, rank, ...(resumeOnly ? { resumeOnly: true } : {}) }),
        });
        const data = await response.json().catch(() => null) as BloodlineForgeResult | null;
        if (!response.ok || data?.ok !== true || data.error || data.rank !== rank
            || !confirmedEconomySave(data, playerName) || (resumeOnly && data.resumed !== true)
            || (data.resumed !== undefined && typeof data.resumed !== 'boolean')) {
            return { ok: false, error: typeof data?.error === 'string' && data.error || 'Could not confirm the ritual. Resume this rank to check for a paid awakening.' };
        }
        return data;
    } catch {
        return { ok: false, error: 'Could not reach Bloodline Awakening. Please try again.' };
    }
}
