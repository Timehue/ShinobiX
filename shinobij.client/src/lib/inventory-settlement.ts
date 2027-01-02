import type { Character } from '../types/character';
import { confirmedEconomySave, economyIntentSettled, pendingEconomyIntent } from './economy-request-intent';

export type WarCrateRewards = {
    ryo: number;
    honorSeals: number;
    boneCharms: number;
    relic: true;
    dungeonKey: boolean;
    /** The elemental key that dropped. Older servers omit it and paid the wildcard Dungeon Key. */
    dungeonKeyId?: string;
    equippableRelicId?: string;
    fateShards?: number;
};

function amount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function itemId(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim();
}

function validBase(rewards: WarCrateRewards | HollowBeastCacheRewards) {
    return amount(rewards.ryo) && amount(rewards.boneCharms) && typeof rewards.dungeonKey === 'boolean'
        && (rewards.dungeonKeyId === undefined || (rewards.dungeonKey && itemId(rewards.dungeonKeyId)));
}

function validCrate(rewards: WarCrateRewards) {
    return validBase(rewards) && rewards.relic === true && amount(rewards.honorSeals)
        && (rewards.equippableRelicId === undefined || itemId(rewards.equippableRelicId))
        && (rewards.fateShards === undefined || amount(rewards.fateShards));
}

export async function openWarCrate(playerName: string): Promise<
    { ok: true; character: Character; rewards: WarCrateRewards; _saveVersion?: number } | { ok: false; error: string }
> {
    try {
        const intent = pendingEconomyIntent('war-crate', [playerName.trim().toLowerCase()]);
        const response = await fetch('/api/inventory/open-war-crate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, requestId: intent.requestId }),
        });
        const data = await response.json().catch(() => ({})) as {
            ok?: boolean;
            error?: string;
            character?: Character;
            rewards?: WarCrateRewards;
            _saveVersion?: number;
        };
        if (!response.ok && economyIntentSettled(response.status, data)) intent.complete();
        if (!response.ok || data.ok !== true || !data.character || !confirmedEconomySave(data, playerName)
            || !data.rewards || !validCrate(data.rewards)) {
            return { ok: false, error: data.error || 'The war crate opening could not be confirmed. Refresh your inventory before opening another crate.' };
        }
        intent.complete();
        return { ok: true, character: data.character, rewards: data.rewards, _saveVersion: data._saveVersion };
    } catch {
        return { ok: false, error: 'The war crate opening could not be confirmed. Refresh your inventory before opening another crate.' };
    }
}

export type HollowBeastCacheRewards = {
    ryo: number;
    boneCharms: number;
    materialId: string;
    dungeonKey: boolean;
    /** The elemental key that dropped. Older receipts omit it and paid the wildcard Dungeon Key. */
    dungeonKeyId?: string;
};

export async function openHollowBeastCache(playerName: string, requestId: string): Promise<
    { ok: true; character: Character; rewards: HollowBeastCacheRewards; _saveVersion?: number } | { ok: false; error: string }
> {
    try {
        const response = await fetch('/api/inventory/open-hollow-beast-cache', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, requestId }),
        });
        const data = await response.json().catch(() => ({})) as {
            ok?: boolean;
            error?: string;
            character?: Character;
            rewards?: HollowBeastCacheRewards;
            _saveVersion?: number;
        };
        if (!response.ok || data.ok !== true || !data.character || !confirmedEconomySave(data, playerName)
            || !data.rewards || !validBase(data.rewards) || !itemId(data.rewards.materialId)) {
            return { ok: false, error: data.error || 'Could not open the Hollow Beast Cache. Retry the same request.' };
        }
        return { ok: true, character: data.character, rewards: data.rewards, _saveVersion: data._saveVersion };
    } catch {
        return { ok: false, error: 'Could not confirm the Hollow Beast Cache opening. Retry the same request.' };
    }
}
