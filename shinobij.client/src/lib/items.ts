/*
 * Item catalog + treasury/inventory helpers.
 *
 *   • getAllItems        — merge starter catalog with creator items, preserving
 *                          published art + admin/legacy deletions
 *   • getItemById / itemDisplayName — id → item / display-name lookups
 *   • armor sanitizers   — strip maxHp/strength bonuses off armor & gloves
 *   • treasury helpers   — clean/add/remove stacked treasury item entries
 *   • inventory helpers  — add/remove items, group into named stacks
 *
 * Pure functions depending only on the type/constant modules + the starter
 * item catalog. Extracted from App.tsx (Region A).
 */

import { ADMIN_DELETED_ITEM_MARKER } from "../constants/game";
import { eventItems } from "../data/event-items";
import { starterItems } from "../data/starter-items";
import type { GameItem, EquipmentSlot } from "../types/combat";
import type { Character } from "../types/character";
import { addItems, unifiedItemStacks } from "./inventory";
import { armorReductionForItem, hasGloveName } from "./equipment";
import { parseStepItemId } from "../../../shared/gear-steps";
import { parseMintedGearId } from "../../../shared/schematic-roll";

export function isArmorOrGloveItem(item: GameItem) {
    const armorSlots: EquipmentSlot[] = ["head", "body", "armor", "waist", "legs", "feet"];
    // Gloves ride the "hand" slot (named with glove/gauntlet) or the dedicated
    // "gloves" slot — both are armour for sanitization purposes.
    const isGlove = (item.slot === "hand" || item.slot === "gloves") && hasGloveName(item);
    return Boolean(item.armorQuality) || armorSlots.includes(item.slot) || isGlove;
}

export function sanitizeArmorAndGloveItem(item: GameItem): GameItem {
    if (!isArmorOrGloveItem(item)) return item;
    const { maxHp: _maxHp, strength: _strength, ...bonuses } = item.bonuses;
    return { ...item, bonuses };
}

// IDs that were deleted from starterItems — purge them from any save file that still has them.
const DELETED_ITEM_IDS = new Set([
    "wooden-katana",
    "leg-weapon-earth", "leg-weapon-wind", "leg-weapon-lightning", "leg-weapon-fire", "leg-weapon-water",
    "myth-weapon-earth", "myth-weapon-wind", "myth-weapon-lightning", "myth-weapon-fire", "myth-weapon-water",
]);

function isAdminDeletedItemMarker(item: GameItem) {
    return item.name === ADMIN_DELETED_ITEM_MARKER;
}

export function deletedItemMarker(id: string): GameItem {
    return {
        id,
        name: ADMIN_DELETED_ITEM_MARKER,
        slot: "item",
        rarity: "common",
        cost: 0,
        description: "Admin-deleted item marker.",
        bonuses: {},
    };
}

/** Fixed catalog paintings supersede old shared-image URLs. Other items
 * retain the caller's upload or session image, then their catalog fallback. */
export function resolveItemArtwork(supplied: string | false | undefined, catalog?: string): string {
    return catalog?.startsWith("/items/") ? catalog : supplied || catalog || "";
}

export function getAllItems(creatorItems: GameItem[], weaponElements?: Record<string, string>) {
    // Hydration seeds creator rows with older /api/img references, even on a
    // fresh save. Shipped item paintings take precedence across storefronts,
    // inventory and combat. Keep uploaded art for items without a bundled asset.
    const builtIns = [...starterItems, ...eventItems];
    const starterIds = new Set(builtIns.map((s) => s.id));
    const adminDeletedIds = new Set(creatorItems.filter(isAdminDeletedItemMarker).map((item) => item.id));
    const customOnly = creatorItems.filter((c) =>
        !starterIds.has(c.id) &&
        !DELETED_ITEM_IDS.has(c.id) &&
        !adminDeletedIds.has(c.id) &&
        !isAdminDeletedItemMarker(c)
    );
    const imageOverrides = new Map(
        creatorItems
            .filter(c => starterIds.has(c.id) && c.image && !adminDeletedIds.has(c.id) && !isAdminDeletedItemMarker(c))
            .map(c => [c.id, c.image as string])
    );
    const starterWithImages = builtIns
        .filter(s => !adminDeletedIds.has(s.id))
        .map(s => {
            const image = resolveItemArtwork(imageOverrides.get(s.id), s.image);
            return image && image !== s.image ? { ...s, image } : s;
        });
    // Schematic-built gear wears the art of the built-in that carries its effect.
    const lookArt = new Map(starterWithImages.map(s => [s.id, s.image]));
    const dressed = customOnly.map(c => c.lookId && lookArt.get(c.lookId) ? { ...c, image: lookArt.get(c.lookId) } : c);
    const merged = [...dressed, ...starterWithImages].map(sanitizeArmorAndGloveItem);
    // Per-player weapon attunement overlay (character.weaponElements, set by the
    // Elemental Core flow). Stamps the chosen element onto the weapon's
    // `weaponElement` so PvE combat + the Inventory UI reflect it. PvP is
    // re-derived server-side (resolveEquippedPvpItems), so this is display/PvE only.
    if (!weaponElements) return merged;
    return merged.map((item) => {
        const el = weaponElements[item.id];
        return el ? { ...item, weaponElement: el as GameItem["weaponElement"] } : item;
    });
}

const percentText = (piece: GameItem) => Math.round(armorReductionForItem(piece) * 1000) / 10;

/**
 * One line saying what a gear step item is: its own number, and what it improves on
 * ("Damage 15 EP, up from 14 on the Training Katana"). Null for any other item, so a
 * caller can fall back to its usual text. Shared by the pop-up and both reveals so
 * they always read the same.
 */
export function gearStepSummary(item: GameItem): string | null {
    const step = parseStepItemId(item.id);
    if (!step) return null;
    const base = starterItems.find((candidate) => candidate.id === step.baseId);
    if (item.weaponEp != null) {
        return `Damage ${item.weaponEp} EP${base?.weaponEp != null ? `, up from ${base.weaponEp} on the ${base.name}` : ""}`;
    }
    return `${percentText(item)}% armor protection${base ? `, up from ${percentText(base)}% on the ${base.name}` : ""}`;
}

/** The same line, looked up by item id. Null when the id is not a gear step item. */
export function gearStepSummaryById(itemId: string): string | null {
    const item = starterItems.find((candidate) => candidate.id === itemId);
    return item ? gearStepSummary(item) : null;
}

/**
 * The line a results card shows for an upgrade gear piece the fight, run or
 * assault just granted, so the player finds it with the rest of the winnings.
 * Null when the id is not a gear step item.
 */
export function gearDropRewardLine(itemId: string | null | undefined): string | null {
    const item = itemId ? starterItems.find((candidate) => candidate.id === itemId) : undefined;
    const summary = item ? gearStepSummary(item) : null;
    return item && summary ? `Upgrade gear found: ${item.name} · ${summary}` : null;
}

/** The sub line a reveal shows under an item's name. A step item says it is an upgrade and by how much. */
export function itemRevealSub(item: GameItem): string {
    const summary = gearStepSummary(item);
    if (summary) return `Upgrade gear · ${summary}`;
    return `${item.rarity.charAt(0).toUpperCase() + item.rarity.slice(1)} ${item.slot} · ${item.description.slice(0, 40)}`;
}

export function getItemById(items: GameItem[], id?: string) {
    return items.find((item) => item.id === id);
}

export function itemDisplayName(itemId: string, allItems: GameItem[]) {
    return getItemById(allItems, itemId)?.name ?? forgedItemLabel(itemId) ?? itemId;
}

/** A treasury holds other players' forged pieces by id alone, so name them by tier and kind. */
function forgedItemLabel(itemId: string): string | null {
    const built = parseMintedGearId(itemId);
    const kind = built?.kind ?? /^named-(weapon|armor)-/.exec(itemId)?.[1];
    if (!kind) return null;
    const words = `${built?.tier ?? "named"} ${kind}`;
    return words[0].toUpperCase() + words.slice(1);
}

export type TreasuryItemStack = { itemId: string; count: number };

export function cleanTreasuryItems(items?: TreasuryItemStack[]): TreasuryItemStack[] {
    const counts = new Map<string, number>();
    for (const stack of items ?? []) {
        if (!stack?.itemId) continue;
        counts.set(stack.itemId, (counts.get(stack.itemId) ?? 0) + Math.max(0, Math.floor(Number(stack.count ?? 0))));
    }
    return [...counts.entries()]
        .filter(([, count]) => count > 0)
        .map(([itemId, count]) => ({ itemId, count }));
}

export function removeTreasuryItem(items: TreasuryItemStack[] | undefined, itemId: string, count = 1) {
    let remaining = Math.max(1, Math.floor(count));
    return cleanTreasuryItems(items)
        .map((stack) => {
            if (stack.itemId !== itemId || remaining <= 0) return stack;
            const removed = Math.min(stack.count, remaining);
            remaining -= removed;
            return { ...stack, count: stack.count - removed };
        })
        .filter((stack) => stack.count > 0);
}

// Add items, routing each id to the correct store (uniques → inventory[],
// stackables → itemStacks). Thin wrapper over lib/inventory `addItems`.
export function addInventoryItems(character: Character, itemIds: string[]) {
    return addItems(character, itemIds);
}

// Display stacks across BOTH stores (inventory[] + itemStacks), named + sorted.
export function inventoryItemStacks(character: Character, allItems: GameItem[]) {
    return unifiedItemStacks(character)
        .map(({ itemId, count }) => ({ itemId, count, name: itemDisplayName(itemId, allItems) }))
        .sort((a, b) => a.name.localeCompare(b.name));
}
