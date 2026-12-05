import { grantRelic, ownsRelic, DUPLICATE_RELIC_SHARDS } from '../../shared/relics.js';
import { relicDropPool, relicForDropRoll } from '../_relic-rewards.js';
import { WILDCARD_DUNGEON_KEY_ID, dungeonElementForRoll, elementalDungeonKeyId } from '../../shared/elemental-dungeons.js';

export const LEGENDARY_WAR_CRATE_ID = 'legendary-war-crate';
export const WARFORGED_RELIC_ID = 'warforged-relic';
/** The wildcard key. A crate now drops an elemental key instead (owner ruling 2026-12-03). */
export const DUNGEON_KEY_ID = WILDCARD_DUNGEON_KEY_ID;
export const WAR_CRATE_RYO = 500;
// Honor on a winner's crate: 10 before the 2026-10 rebalance, which moves Honor
// Seals from PvE toward war (framework #28). The crate's Bone Charm is its own
// constant: it was derived from the honor (floor(10 / 8) = 1), so raising the
// honor would have raised the charms too, which the rebalance never priced.
export const WAR_CRATE_HONOR = 25;
export const WAR_CRATE_BONE_CHARMS = 1;
export const WAR_CRATE_KEY_CHANCE = 0.35;
const MAX_ITEM_STACK = 9999;

export type WarCrateOpenResult =
    | {
        ok: true;
        character: Record<string, unknown>;
        rewards: { ryo: number; honorSeals: number; boneCharms: number; relic: true; dungeonKey: boolean; dungeonKeyId?: string; equippableRelicId?: string; fateShards?: number };
    }
    | { ok: false; status: 400 | 409; error: string };

function whole(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function storedItems(character: Record<string, unknown>): { inventory: string[]; stacks: Map<string, number> } | null {
    if (!Array.isArray(character.inventory) || !Array.isArray(character.itemStacks ?? [])) return null;
    if (!character.inventory.every((entry) => typeof entry === 'string' && entry.length > 0)) return null;
    const stacks = new Map<string, number>();
    for (const raw of (character.itemStacks ?? []) as unknown[]) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const entry = raw as Record<string, unknown>;
        if (typeof entry.itemId !== 'string' || !entry.itemId) return null;
        const count = whole(entry.count);
        if (count === null || count === 0 || count > MAX_ITEM_STACK) return null;
        const next = (stacks.get(entry.itemId) ?? 0) + count;
        if (next > MAX_ITEM_STACK) return null;
        stacks.set(entry.itemId, next);
    }
    return { inventory: [...character.inventory as string[]], stacks };
}

function addStack(stacks: Map<string, number>, itemId: string, count: number): boolean {
    const next = (stacks.get(itemId) ?? 0) + count;
    if (!Number.isSafeInteger(next) || next > MAX_ITEM_STACK) return false;
    stacks.set(itemId, next);
    return true;
}

/** Consume exactly one stored crate and apply its sealed server-side payout. */
export function applyWarCrateOpen(character: Record<string, unknown>, randomValue: number, relicRoll = 1, keyElementRoll = 0): WarCrateOpenResult {
    const items = storedItems(character);
    if (!items) return { ok: false, status: 409, error: 'Stored inventory is invalid. Contact support.' };

    const stackedCrates = items.stacks.get(LEGENDARY_WAR_CRATE_ID) ?? 0;
    const inventoryIndex = items.inventory.indexOf(LEGENDARY_WAR_CRATE_ID);
    if (stackedCrates <= 0 && inventoryIndex < 0) return { ok: false, status: 400, error: 'You do not own a Legendary War Crate.' };
    if (stackedCrates > 1) items.stacks.set(LEGENDARY_WAR_CRATE_ID, stackedCrates - 1);
    else if (stackedCrates === 1) items.stacks.delete(LEGENDARY_WAR_CRATE_ID);
    else items.inventory.splice(inventoryIndex, 1);

    const ryo = whole(character.ryo);
    const honorSeals = whole(character.honorSeals ?? 0);
    const boneCharms = whole(character.boneCharms ?? 0);
    if (ryo === null || honorSeals === null || boneCharms === null) {
        return { ok: false, status: 409, error: 'Stored reward balances are invalid. Contact support.' };
    }
    const honorGain = character.profession === 'vanguard' ? WAR_CRATE_HONOR : 0;
    const charmGain = WAR_CRATE_BONE_CHARMS;
    const gotKey = Number.isFinite(randomValue) && randomValue >= 0 && randomValue < WAR_CRATE_KEY_CHANCE;
    // Same 35% chance as before; the key's element is a separate server roll.
    const keyId = elementalDungeonKeyId(dungeonElementForRoll(keyElementRoll));
    if (!Number.isSafeInteger(ryo + WAR_CRATE_RYO)
        || !Number.isSafeInteger(honorSeals + honorGain)
        || !Number.isSafeInteger(boneCharms + charmGain)
        || !addStack(items.stacks, WARFORGED_RELIC_ID, 1)
        || (gotKey && !addStack(items.stacks, keyId, 1))) {
        return { ok: false, status: 409, error: 'A reward balance is too large to update safely.' };
    }

    const next = {
        ...character,
        inventory: items.inventory,
        itemStacks: [...items.stacks.entries()].map(([itemId, count]) => ({ itemId, count })),
        ryo: ryo + WAR_CRATE_RYO,
        honorSeals: honorSeals + honorGain,
        boneCharms: boneCharms + charmGain,
    };
    const relicId = relicForDropRoll(relicDropPool('war-crate', Number(character.level)), relicRoll);
    if (relicId && ownsRelic(character, relicId)) {
        const shards = whole(character.fateShards ?? 0);
        if (shards === null || !Number.isSafeInteger(shards + DUPLICATE_RELIC_SHARDS)) {
            return { ok: false, status: 409, error: 'Stored Fate Shards cannot be updated safely.' };
        }
    }
    const bonus: ReturnType<typeof grantRelic> = relicId ? grantRelic(next, relicId) : { character: next };
    return {
        ok: true,
        rewards: { ryo: WAR_CRATE_RYO, honorSeals: honorGain, boneCharms: charmGain, relic: true, dungeonKey: gotKey,
            ...(gotKey ? { dungeonKeyId: keyId } : {}),
            ...(bonus.itemId ? { equippableRelicId: bonus.itemId } : {}),
            ...(bonus.fateShards ? { fateShards: bonus.fateShards } : {}),
        },
        character: bonus.character,
    };
}
