/*
 * Hunt materials and the Weekly Boss Core are counted stacks (owner ruling A12,
 * 2026-10 economy rebalance). They used to land as one `inventory[]` entry per
 * unit, so a 20-hunt day added 60-100 entries against the 500-slot cap and
 * pushed the surplus toward the NPC. They now live in the existing `itemStacks`
 * array (`{ itemId, count }`), which is not an inventory slot.
 *
 * One list for both sides. The client stores them through lib/inventory.ts
 * (data/pet-config.ts `stackableItemIds` includes this list) and folds a loaded
 * save with normalizeInventory. The server folds every save write
 * (api/save/[name].ts) and every grant it makes through grantItemIds below.
 *
 * The fold moves units, it never creates or drops one: a unit that does not fit
 * (a full 9,999 stack, or no free stack key) stays in `inventory[]`, where every
 * reader already counts it.
 */
import { HUNT_MATERIAL_SELL_RYO } from './hunt-material-sale.js';
import { allSchematicItems, schematicItemId, STAT_SEAL_ID } from './schematic-roll.js';

export const WEEKLY_BOSS_CORE_ID = 'weekly-boss-core';

/**
 * Every hunt-* material (the NPC sale table names all of them), the Weekly Boss
 * Core, and every gear schematic plus the Stat Seal: drops hand those out, so
 * they must not take an inventory slot each.
 */
export const STACKED_MATERIAL_IDS: readonly string[] = Object.freeze([
    ...Object.keys(HUNT_MATERIAL_SELL_RYO), WEEKLY_BOSS_CORE_ID,
    ...allSchematicItems().map(item => schematicItemId(item.tier, item.kind, item.effect)), STAT_SEAL_ID,
]);
const STACKED = new Set(STACKED_MATERIAL_IDS);

export function isStackedMaterialId(id: unknown): id is string {
    return typeof id === 'string' && STACKED.has(id);
}

/** Units one stack holds, and distinct stacks one save holds. The save validator
 *  (api/save/_sanitize-inventory.ts) clamps to both. */
export const ITEM_STACK_MAX = 9999;
export const ITEM_STACK_KEY_CAP = 200;

type Holder = { inventory?: unknown; itemStacks?: unknown };
type Row = Record<string, unknown>;

/** The same positive, whole units must be counted on both sides of a spend. */
export function wholeStackCount(raw: unknown): number {
    if (typeof raw !== 'number' && typeof raw !== 'string') return 0;
    const count = Math.floor(Number(raw));
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

/** Remaining room after the save merges duplicate rows and enforces its key limit. */
export function itemStackRoom(raw: unknown, itemId: string): number {
    if (raw === undefined) return ITEM_STACK_MAX;
    if (!Array.isArray(raw)) return 0;
    if (raw.length >= ITEM_STACK_KEY_CAP) {
        const ids = new Set(raw.flatMap(row => typeof row?.itemId === 'string' && row.itemId ? [row.itemId] : []));
        if (!ids.has(itemId) && ids.size >= ITEM_STACK_KEY_CAP) return 0;
    }
    return Math.max(0, ITEM_STACK_MAX - heldUnits({ itemStacks: raw }, itemId));
}

/** Apply one grant even when an older save has multiple rows for the same item. */
export function creditItemStack(raw: unknown, itemId: string, amountRaw: unknown): Row[] {
    const stacks = Array.isArray(raw) ? raw as Row[] : [];
    const amount = wholeStackCount(amountRaw);
    if (!amount) return stacks;
    const index = stacks.findIndex(row => row?.itemId === itemId);
    if (index < 0) return [...stacks, { itemId, count: amount }];
    const next = stacks.slice();
    next[index] = { ...stacks[index], count: wholeStackCount(stacks[index].count) + amount };
    return next;
}

/** A server reward is already earned. Keep its overflow as loose copies, just as a full material stack does on load. */
export function grantCountedLoot<T extends Holder>(character: T, itemId: string, amount: number): T {
    if (!Number.isSafeInteger(amount) || amount <= 0) return character;
    const fit = Math.min(amount, itemStackRoom(character.itemStacks, itemId));
    const next = fit ? { ...character, itemStacks: creditItemStack(character.itemStacks, itemId, fit) } : character;
    if (fit === amount) return next;
    const inventory = Array.isArray(character.inventory) ? character.inventory : [];
    return { ...next, inventory: [...inventory, ...Array<string>(amount - fit).fill(itemId)] };
}

/** Spend stacks first, then loose copies. A short balance leaves both stores untouched. */
export function spendStoredItems(character: Holder, itemId: string, amount = 1): { itemStacks: Row[]; inventory: string[] } | null {
    if (!Number.isSafeInteger(amount) || amount < 1) return null;
    if (character.itemStacks !== undefined && !Array.isArray(character.itemStacks)) return null;
    if (character.inventory !== undefined && !Array.isArray(character.inventory)) return null;
    const stacks = (character.itemStacks ?? []) as Row[];
    const copies = (character.inventory ?? []) as string[];
    let remaining = amount;
    const itemStacks = stacks.flatMap(row => {
        if (row?.itemId !== itemId) return [row];
        const count = wholeStackCount(row.count);
        if (!count) return [];
        if (!remaining) return [row];
        const spent = Math.min(count, remaining);
        remaining -= spent;
        return count === spent ? [] : [{ ...row, count: count - spent }];
    });
    const inventory = copies.filter(id => {
        if (id !== itemId || !remaining) return true;
        remaining--;
        return false;
    });
    return remaining ? null : { itemStacks, inventory };
}

/**
 * Move every `inventory[]` copy of a stacked material into its `itemStacks`
 * entry. Idempotent and unit-conserving: for every id, inventory copies plus
 * stack count are the same before and after. Returns the character itself when
 * nothing moves, and leaves a malformed store (not an array) untouched.
 */
export function foldStackedMaterials<T extends Holder>(character: T): T {
    return foldItemCopies(character, STACKED);
}

/** Include loose copies before sealing a counted balance for a dungeon run. */
export function foldItemCopies<T extends Holder>(character: T, ids: ReadonlySet<string>): T {
    if (!Array.isArray(character.inventory)) return character;
    if (character.itemStacks !== undefined && !Array.isArray(character.itemStacks)) return character;
    const copies = new Map<string, number>();
    for (const entry of character.inventory as unknown[]) {
        if (typeof entry === 'string' && ids.has(entry)) copies.set(entry, (copies.get(entry) ?? 0) + 1);
    }
    if (copies.size === 0) return character;

    const stacks: Row[] = ((character.itemStacks as unknown[] | undefined) ?? []).map((row) =>
        row && typeof row === 'object' && !Array.isArray(row) ? { ...(row as Row) } : row as Row);
    const keys = new Set(stacks.flatMap((row) => typeof row?.itemId === 'string' && row.itemId ? [row.itemId] : []));
    const moving = new Map<string, number>();
    for (const [id, held] of copies) {
        let index = stacks.findIndex((row) => row?.itemId === id);
        if (index < 0) {
            if (keys.size >= ITEM_STACK_KEY_CAP) continue;
            stacks.push({ itemId: id, count: 0 });
            keys.add(id);
            index = stacks.length - 1;
        }
        const current = wholeStackCount(stacks[index].count);
        const move = Math.min(held, itemStackRoom(stacks, id));
        if (move <= 0) continue;
        stacks[index] = { ...stacks[index], count: current + move };
        moving.set(id, move);
    }
    if (moving.size === 0) return character;

    const inventory = (character.inventory as unknown[]).filter((entry) => {
        if (typeof entry !== 'string' || !ids.has(entry)) return true;
        const left = moving.get(entry) ?? 0;
        if (left <= 0) return true;
        moving.set(entry, left - 1);
        return false;
    });
    return { ...character, inventory, itemStacks: stacks } as T;
}

/**
 * Grant item ids: a stacked material joins its stack, anything else is appended
 * to `inventory[]` as before. Legacy `inventory[]` copies of stacked materials
 * fold in the same step. Blank and non-string ids are dropped. Never refuses and
 * never loses a unit, so a settlement credit may call it after its debit.
 */
export function grantItemIds<T extends Holder>(character: T, ids: readonly unknown[] | undefined): T {
    const add = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && !!id) : [];
    const inventory = Array.isArray(character.inventory) ? character.inventory as unknown[] : [];
    if (add.length === 0 && !Array.isArray(character.inventory)) return character;
    return foldStackedMaterials({ ...character, inventory: [...inventory, ...add] } as T);
}

/** Units of `itemId` held across both stores (inventory[] copies + stack counts). */
export function heldUnits(character: Holder, itemId: string): number {
    let n = 0;
    if (Array.isArray(character.inventory)) for (const entry of character.inventory) if (entry === itemId) n += 1;
    if (Array.isArray(character.itemStacks)) {
        for (const row of character.itemStacks as unknown[]) {
            if (row && typeof row === 'object' && (row as Row).itemId === itemId) n += wholeStackCount((row as Row).count);
        }
    }
    return n;
}
