import type { Character } from '../types/character';
import { gatherYield, type GatherChoice, type GatherYield, type PendingGatherFind } from '../../../shared/gathering';
import { confirmedEconomySave } from './economy-request-intent';

export async function claimGatherFind(playerName: string, find: PendingGatherFind, choice: GatherChoice): Promise<{
    character?: Character; saveVersion?: number; rewards?: GatherYield; error?: string;
}> {
    try {
        const response = await fetch('/api/world/claim-gather', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
            body: JSON.stringify({ playerName, findId: find.id, sector: find.sector, ...choice }),
        });
        const data = await response.json();
        if (!response.ok || data?.ok !== true) return {
            error: typeof data?.error === 'string' && data.error ? data.error : 'Harvest unconfirmed. Retry the same choice.',
        };
        // A replay pays nothing again and returns the original material counts.
        const rewards = gatherYield(find, choice);
        if (!confirmedEconomySave(data, playerName) || !rewards || !Array.isArray(data.rewards)
            || data.rewards.length !== rewards.length || rewards.some(({ itemId, count }, i) =>
                data.rewards[i]?.itemId !== itemId || data.rewards[i]?.count !== count)) {
            return { error: 'Harvest unconfirmed. Retry the same choice.' };
        }
        return { character: data.character, saveVersion: data._saveVersion, rewards };
    } catch { return { error: 'Connection lost. Retry the same choice to confirm your harvest.' }; }
}
