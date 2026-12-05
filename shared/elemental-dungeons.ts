/**
 * Elemental Relic Dungeons: the five dungeons, their keys and the rules for
 * spending a key (docs/elemental-relic-dungeons-plan.md, owner rulings
 * 2026-12-03).
 *
 * Pure and shared: the server decides which key a run spends and which element
 * a drop rolls; the client only reads these tables to label doors and items.
 * Rewards are NOT here. A clear pays exactly what it always has
 * (api/dungeon/_run.ts DUNGEON_CLEAR_REWARD); the element changes the look and
 * the fights, never the pay.
 */

import { ELEMENTAL_DUNGEON_KEY_IDS } from './elemental-dungeon-keys.js';

export const DUNGEON_ELEMENTS =['Fire', 'Water', 'Wind', 'Earth', 'Lightning'] as const;
export type DungeonElement = typeof DUNGEON_ELEMENTS[number];

/** The pre-2026-12 Dungeon Key. It stays in every bag as a wildcard that opens any element. */
export const WILDCARD_DUNGEON_KEY_ID = 'dungeon-key';

export type ElementalDungeon = {
    element: DungeonElement;
    /** Stable id for the run and its art (`relic-dungeon-fire`, ...). */
    id: string;
    keyId: string;
    keyName: string;
    /** The boss's name (owner kept these working names, 2026-12-04). */
    bossName: string;
    /** The element that beats this one on the shared advantage wheel. */
    weakTo: DungeonElement;
};

// The wheel cards and pets already use (shared/chronicle-duel.ts,
// shared/pet-showdown-contract.ts): Fire > Wind > Lightning > Earth > Water > Fire.
export const ELEMENTAL_DUNGEONS: Readonly<Record<DungeonElement, ElementalDungeon>> = Object.freeze({
    Fire: { element: 'Fire', id: 'relic-dungeon-fire', keyId: 'dungeon-key-fire', keyName: 'Ember Key', bossName: 'Cinder Warden', weakTo: 'Water' },
    Water: { element: 'Water', id: 'relic-dungeon-water', keyId: 'dungeon-key-water', keyName: 'Tide Key', bossName: 'Drowned Warden', weakTo: 'Earth' },
    Wind: { element: 'Wind', id: 'relic-dungeon-wind', keyId: 'dungeon-key-wind', keyName: 'Gale Key', bossName: 'Howling Warden', weakTo: 'Fire' },
    Earth: { element: 'Earth', id: 'relic-dungeon-earth', keyId: 'dungeon-key-earth', keyName: 'Stone Key', bossName: 'Bedrock Warden', weakTo: 'Lightning' },
    Lightning: { element: 'Lightning', id: 'relic-dungeon-lightning', keyId: 'dungeon-key-lightning', keyName: 'Storm Key', bossName: 'Thunder Warden', weakTo: 'Wind' },
});

export { ELEMENTAL_DUNGEON_KEY_IDS };

/** Every item that can open a relic dungeon: the five elemental keys and the wildcard. */
export const ALL_DUNGEON_KEY_IDS: readonly string[] = Object.freeze([WILDCARD_DUNGEON_KEY_ID, ...ELEMENTAL_DUNGEON_KEY_IDS]);

export function isDungeonElement(value: unknown): value is DungeonElement {
    return typeof value === 'string' && (DUNGEON_ELEMENTS as readonly string[]).includes(value);
}

export function isDungeonKeyId(value: unknown): boolean {
    return typeof value === 'string' && ALL_DUNGEON_KEY_IDS.includes(value);
}

export function elementalDungeonKeyId(element: DungeonElement): string {
    return ELEMENTAL_DUNGEONS[element].keyId;
}

/** The element an elemental key opens, or null for the wildcard and any other item. */
export function elementOfDungeonKey(itemId: unknown): DungeonElement | null {
    return DUNGEON_ELEMENTS.find((element) => ELEMENTAL_DUNGEONS[element].keyId === itemId) ?? null;
}

/**
 * Map a server roll in [0, 1) to an element. Callers pass server-only entropy
 * (a stable hash for receipt-guarded payouts, fresh randomness otherwise); a
 * value outside [0, 1) clamps into range instead of throwing.
 */
export function dungeonElementForRoll(roll: number): DungeonElement {
    const value = Number.isFinite(roll) ? Math.min(Math.max(roll, 0), 0.999_999_999) : 0;
    return DUNGEON_ELEMENTS[Math.floor(value * DUNGEON_ELEMENTS.length)]!;
}

type KeyHolder = { inventory?: unknown; itemStacks?: unknown };

export function countHeldItem(character: KeyHolder, itemId: string): number {
    const inline = Array.isArray(character.inventory) ? character.inventory.filter((id) => id === itemId).length : 0;
    const stacked = Array.isArray(character.itemStacks)
        ? (character.itemStacks as unknown[]).reduce<number>((sum, raw) => {
            if (!raw || typeof raw !== 'object') return sum;
            const row = raw as Record<string, unknown>;
            return row.itemId === itemId ? sum + Math.max(0, Math.floor(Number(row.count) || 0)) : sum;
        }, 0)
        : 0;
    return inline + stacked;
}

/** Keys that open this element's door: its own key first, then the wildcard. */
export function dungeonKeysFor(character: KeyHolder, element: DungeonElement): { elemental: number; wildcard: number } {
    return {
        elemental: countHeldItem(character, ELEMENTAL_DUNGEONS[element].keyId),
        wildcard: countHeldItem(character, WILDCARD_DUNGEON_KEY_ID),
    };
}

/**
 * Which item a run of this element spends: the matching elemental key when the
 * player holds one, otherwise a wildcard Dungeon Key, otherwise null.
 */
export function dungeonKeyToSpend(character: KeyHolder, element: DungeonElement): string | null {
    const held = dungeonKeysFor(character, element);
    if (held.elemental > 0) return ELEMENTAL_DUNGEONS[element].keyId;
    if (held.wildcard > 0) return WILDCARD_DUNGEON_KEY_ID;
    return null;
}

/** Every dungeon key the player holds, elemental and wildcard together (the Hollow Gate forge counts these). */
export function totalDungeonKeys(character: KeyHolder): number {
    return ALL_DUNGEON_KEY_IDS.reduce((sum, id) => sum + countHeldItem(character, id), 0);
}

/**
 * Take `amount` dungeon keys of any kind for the Hollow Gate forge. It spends
 * wildcards first, since they are the oldest and least specific keys, and then
 * the elemental keys of which the player holds the most.
 * Returns null when there are not enough keys.
 */
export function planDungeonKeySpend(character: KeyHolder, amount: number): Array<{ itemId: string; count: number }> | null {
    let remaining = Math.max(0, Math.floor(amount));
    if (totalDungeonKeys(character) < remaining) return null;
    const order = [
        WILDCARD_DUNGEON_KEY_ID,
        ...[...ELEMENTAL_DUNGEON_KEY_IDS].sort((a, b) => countHeldItem(character, b) - countHeldItem(character, a)),
    ];
    const plan: Array<{ itemId: string; count: number }> = [];
    for (const itemId of order) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, countHeldItem(character, itemId));
        if (take > 0) { plan.push({ itemId, count: take }); remaining -= take; }
    }
    return plan;
}
