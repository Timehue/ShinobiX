import type { Character } from '../types/character';
import { type EconomyIntent, confirmedEconomySave, economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from './economy-request-intent';

type ForgeEndpoint = '/api/craft/forge' | '/api/weapon/forge-elemental-core' | '/api/hollow-gate/forge-key';
type ForgeReply = { ok?: boolean; character?: Character; _saveVersion?: number; error?: string; replayed?: boolean };
export const FORGE_TIMEOUT_MS = 20_000;

export function hasPendingForge(player: string, recipe: readonly unknown[]): boolean {
    return readPendingEconomyIntent('craft-forge', [player, ...recipe]) !== null;
}

/** Only a matching, versioned save confirms success. Replays can legitimately
 * omit a piece that is no longer in the creator's inventory. */
export async function readForgeReceipt<T extends ForgeReply>(
    response: Response, intent: EconomyIntent, player: string, fallback: string,
    validResult?: (data: T) => boolean,
): Promise<T | { error: string }> {
    const data = await response.json().catch(() => null) as T | null;
    if (!response.ok) {
        if (economyIntentSettled(response.status, data)) intent.complete();
        return { error: typeof data?.error === 'string' && data.error ? data.error : fallback };
    }
    if (data && data.ok !== false && !data.error && confirmedEconomySave(data, player)
        && (data.replayed === undefined || typeof data.replayed === 'boolean') && (!validResult || validResult(data))) {
        intent.complete();
        return data;
    }
    return { error: 'The forge did not confirm the result. Retry the same recipe to check it.' };
}

/** The recipe identity includes the payment source or exact materials. Keep
 * the id after a lost reply, even when a refreshed balance is below the cost. */
export async function postForge(
    url: ForgeEndpoint, playerName: string, recipe: readonly unknown[], fields: Record<string, unknown>, retryId?: string,
): Promise<ForgeReply> {
    const parts = [playerName, ...recipe];
    const intent = retryId === undefined ? pendingEconomyIntent('craft-forge', parts) : readPendingEconomyIntent('craft-forge', parts);
    if (!intent || (retryId !== undefined && intent.requestId !== retryId)) return { error: 'That order is no longer pending.' };
    try {
        const response = await fetch(url, {
            method: 'POST', signal: AbortSignal.timeout(FORGE_TIMEOUT_MS), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...fields, playerName, requestId: intent.requestId }),
        });
        return await readForgeReceipt<ForgeReply>(response, intent, playerName, 'The forge could not complete this recipe.');
    } catch { /* Keep the original id until the server confirms the craft. */ }
    return { error: 'The forge did not confirm the result. Retry the same recipe to check it.' };
}
