import { hasPlayerSave } from './save-version';
import type { Character } from '../types/character';

export async function buyHollowGateAttunementServer(playerName: string, id: string, intendedRank: number): Promise<{ character?: Character; _saveVersion?: number; error?: string; replayed?: boolean }> {
    try {
        const response = await fetch('/api/hollow-gate/attune', {
            method: 'POST', signal: AbortSignal.timeout(15_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, id, intendedRank }),
        });
        const data = await response.json().catch(() => null) as { ok?: boolean; rank?: number; character?: Character;
            _saveVersion?: number; error?: string; replayed?: boolean } | null;
        if (!response.ok) return { error: typeof data?.error === 'string' && data.error ? data.error : 'The attunement was rejected.' };
        if (data?.ok !== true || data.error || !hasPlayerSave(data, playerName) || data._saveVersion <= 0
            || (data.replayed !== undefined && typeof data.replayed !== 'boolean')
            || !Number.isSafeInteger(data.rank) || data.rank !== data.character.hollowGateAttunement?.[id]
            || (data.rank !== intendedRank && !(data.replayed === true && Number(data.rank) > intendedRank))) {
            return { error: 'The shrine could not confirm this rank. Retry the same purchase to check it.' };
        }
        return data;
    } catch {
        return { error: 'The shrine could not confirm this rank. Retry the same purchase to check it.' };
    }
}
