import { wholeStackCount } from '../../shared/stacked-materials.js';
import { BUILTIN_CLASH } from '../clan/war/_card-catalog.js';
import { CACHE_ITEM_IDS } from '../_hush-infiltration.js';
import { countEquippedItems } from '../_equipment-ownership.js';
import { HOLLOW_BEAST_CACHE_ID } from '../../shared/world-boss-cache.js';
import { MODEL_MEDALLIONS } from '../../shared/model-medallions.js';
import { ELEMENTAL_DUNGEON_KEY_IDS } from '../../shared/elemental-dungeons.js';

const SERVER_OWNED_ITEM_IDS = new Set([
    'weekly-boss-core',
    'dungeon-key',
    // The five elemental Relic Dungeon keys: minted only by the weekly boss,
    // war crates and Hollow Beast Caches, like the wildcard key above.
    ...ELEMENTAL_DUNGEON_KEY_IDS,
    'dungeon-legendary-fragment',
    'hollow-gate-key',
    'veil-of-the-hollow',
    'warforged-relic',
    'legendary-war-crate',
    HOLLOW_BEAST_CACHE_ID,
    ...Object.values(MODEL_MEDALLIONS).map(item => item.id),
    'hunt-legendary-material',
    'hunt-ancient-beast-core',
    'hunt-titan-bone',
    // Minted only by authoritative Clan War shinobi PvP settlement. Players may
    // spend/donate existing scrolls, but an ordinary client save cannot add any.
    'territory-control-scroll',
    // Anbu Vault Infiltration war caches — minted ONLY by the raid settle
    // (api/_hush-infiltration-store.ts), redeemed only by its turn-in. A client
    // save can spend them, never mint them.
    CACHE_ITEM_IDS.warSupply,
    CACHE_ITEM_IDS.warResources,
]);

function countStrings(raw: unknown): Map<string, number> {
    const counts = new Map<string, number>();
    if (!Array.isArray(raw)) return counts;
    for (const value of raw) {
        const id = typeof value === 'string' ? value : '';
        if (!id) continue;
        counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
}

function stackCounts(raw: unknown): Map<string, number> {
    const counts = new Map<string, number>();
    if (!Array.isArray(raw)) return counts;
    for (const value of raw) {
        if (!value || typeof value !== 'object') continue;
        const entry = value as Record<string, unknown>;
        const itemId = typeof entry.itemId === 'string' ? entry.itemId : '';
        const count = wholeStackCount(entry.count);
        if (!itemId || count <= 0) continue;
        counts.set(itemId, (counts.get(itemId) ?? 0) + count);
    }
    return counts;
}

export function preserveOwnedItems(
    incomingInventory: unknown,
    incomingStacks: unknown,
    existingInventory: unknown,
    existingStacks: unknown,
    existingEquipment?: unknown,
): { inventory: string[]; itemStacks: Array<{ itemId: string; count: number }> } {
    const allowed = countStrings(existingInventory);
    for (const [id, count] of stackCounts(existingStacks)) allowed.set(id, (allowed.get(id) ?? 0) + count);
    for (const [id, count] of countEquippedItems(existingEquipment)) allowed.set(id, (allowed.get(id) ?? 0) + count);
    const used = new Map<string, number>();
    const inventory: string[] = [];
    if (Array.isArray(incomingInventory)) {
        for (const raw of incomingInventory) {
            const id = typeof raw === 'string' ? raw : '';
            if (!id || (used.get(id) ?? 0) >= (allowed.get(id) ?? 0)) continue;
            used.set(id, (used.get(id) ?? 0) + 1);
            inventory.push(id);
        }
    }
    const itemStacks: Array<{ itemId: string; count: number }> = [];
    for (const [itemId, requested] of stackCounts(incomingStacks)) {
        const remaining = Math.max(0, (allowed.get(itemId) ?? 0) - (used.get(itemId) ?? 0));
        const count = Math.min(requested, remaining);
        if (count > 0) itemStacks.push({ itemId, count });
    }
    return { inventory, itemStacks };
}

export function isServerOwnedItemId(itemId: string): boolean {
    return SERVER_OWNED_ITEM_IDS.has(itemId);
}

export function isHighRiskTileCardId(cardId: string): boolean {
    const rarity = BUILTIN_CLASH[cardId]?.rarity;
    return rarity === 'epic' || rarity === 'legendary';
}

export function capStringArrayItemGain(
    incoming: unknown,
    existing: unknown,
    itemId: string,
    maxGain: number,
): string[] | null {
    if (!Array.isArray(incoming)) return null;
    const allowed = (countStrings(existing).get(itemId) ?? 0) + Math.max(0, Math.floor(maxGain));
    let kept = 0;
    const out: string[] = [];
    for (const raw of incoming) {
        if (typeof raw !== 'string' || !raw) continue;
        if (raw !== itemId) {
            out.push(raw);
            continue;
        }
        if (kept >= allowed) continue;
        kept += 1;
        out.push(raw);
    }
    return out;
}

export function preserveEntitledStringArray(
    incoming: unknown,
    existing: unknown,
    isGuardedId: (id: string) => boolean,
): string[] | null {
    if (!Array.isArray(incoming)) return null;
    const existingCounts = countStrings(existing);
    const keptGuarded = new Map<string, number>();
    const out: string[] = [];
    for (const raw of incoming) {
        const id = typeof raw === 'string' ? raw : '';
        if (!id) continue;
        if (!isGuardedId(id)) {
            out.push(id);
            continue;
        }
        const used = keptGuarded.get(id) ?? 0;
        const allowed = existingCounts.get(id) ?? 0;
        if (used >= allowed) continue;
        keptGuarded.set(id, used + 1);
        out.push(id);
    }
    return out;
}

export function preserveEntitledStacks(
    incoming: unknown,
    existing: unknown,
    isGuardedId: (id: string) => boolean,
): Array<{ itemId: string; count: number }> | null {
    if (!Array.isArray(incoming)) return null;
    const incomingCounts = stackCounts(incoming);
    const existingCounts = stackCounts(existing);
    const out: Array<{ itemId: string; count: number }> = [];
    for (const [itemId, count] of incomingCounts.entries()) {
        const guarded = isGuardedId(itemId);
        const allowed = guarded ? Math.min(count, existingCounts.get(itemId) ?? 0) : count;
        if (allowed > 0) out.push({ itemId, count: allowed });
    }
    return out;
}
