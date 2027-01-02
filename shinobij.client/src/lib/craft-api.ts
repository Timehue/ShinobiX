import type { Character } from '../types/character';
import type { GameItem } from '../types/combat';
import { FORGE_TIMEOUT_MS, hasPendingForge, postForge, readForgeReceipt } from './forge-request';
import { planSelectedCraftIngredients, SUPPLY_CRAFT_RECIPES, type CraftMaterialSelection } from '../../../shared/crafting-recipes';
import { pendingEconomyIntent, pendingEconomyOrders, readPendingEconomyIntent } from './economy-request-intent';

export type CraftKind = 'supply' | 'weapon' | 'armor' | 'relic';
export { NAMED_WEAPON_TAGS } from '../../../shared/named-forge-roll';
import { NAMED_ARMOR_SPECIALS as ARMOR_SPECIALS } from '../../../shared/named-forge-roll';
export const NAMED_ARMOR_SPECIALS = ARMOR_SPECIALS.map((special) => special.kind);
/** A refreshed inventory may already reflect this unconfirmed craft's cost. */
export function hasPendingForgeCraft(playerName: string, kind: CraftKind, recipeId: string, quantity: number, materials?: CraftMaterialSelection): boolean {
    return hasPendingForge(playerName, [kind, recipeId, quantity, materials]);
}

export type SupplyOrder = {
    requestId: string; recipeId: string; quantity: number; materials: CraftMaterialSelection;
};

export function pendingSupplyOrders(playerName: string): SupplyOrder[] {
    const orders: SupplyOrder[] = [];
    for (const { requestId, fields } of pendingEconomyOrders('craft-forge', [playerName, 'supply'])) {
        const [recipeId, quantity, materials] = fields;
        if (fields.length !== 3 || typeof recipeId !== 'string' || !Object.hasOwn(SUPPLY_CRAFT_RECIPES, recipeId)
            || typeof quantity !== 'number' || !Array.isArray(materials)) continue;
        // Check the exact recipe independently of today's stock. The server
        // may have spent the ingredients before the original reply was lost.
        const recipe = SUPPLY_CRAFT_RECIPES[recipeId];
        if (planSelectedCraftIngredients(recipe.ingredients, () => Number.MAX_SAFE_INTEGER, quantity, materials)) {
            orders.push({ requestId, recipeId, quantity, materials });
        }
    }
    return orders;
}

export function forgeServer(playerName: string, kind: CraftKind, recipeId: string, quantity = 1, materials?: CraftMaterialSelection, retryId?: string) {
    return postForge('/api/craft/forge', playerName, [kind, recipeId, quantity, materials], { kind, recipeId, quantity, materials }, retryId);
}

export type NamedRollResult<T> = { character?: Character; _saveVersion?: number; item?: GameItem | null; roll?: T | null; replayed?: boolean; error?: string };

/** A fresh gear order must identify the exact item placed in this save. A
 * replay can arrive after the piece has been traded or its definition retired. */
function confirmedGear({ character, item, replayed }: NamedRollResult<unknown>) {
    if (item == null) return replayed === true;
    return typeof item.id === 'string' && !!item.id.trim() && typeof item.name === 'string' && !!item.name.trim()
        && typeof item.slot === 'string' && !!item.slot.trim()
        && (replayed === true || (Array.isArray(character?.inventory) && character.inventory.includes(item.id)));
}

function namedRollIntentParts(playerName: string, kind: 'weapon' | 'armor', slot?: string) {
    return [playerName, kind, slot ?? ''];
}

/** A depleted wallet may already reflect this exact unconfirmed roll's price. */
export function hasPendingNamedForgeRoll(playerName: string, kind: 'weapon' | 'armor', slot?: string): boolean {
    return readPendingEconomyIntent('named-roll', namedRollIntentParts(playerName, kind, slot)) !== null;
}

/**
 * One paid named-gear roll (owner ruling 2026-10-15): the server charges the
 * roll, rolls it and keeps the item in one write — there is no discard. The
 * name and flavor text are chosen before rolling. The request id survives a
 * retry, so a lost response returns the same item instead of charging twice.
 */
export async function rollNamedForgeServer<T>(playerName: string, kind: 'weapon' | 'armor', options: { slot?: string; name: string; flavorText: string; fateCord?: 1 | 2 }): Promise<NamedRollResult<T>> {
    const intent = pendingEconomyIntent('named-roll', namedRollIntentParts(playerName, kind, options.slot));
    try {
        const response = await fetch('/api/craft/named', {
            method: 'POST', signal: AbortSignal.timeout(FORGE_TIMEOUT_MS), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, action: 'roll', kind, slot: options.slot, name: options.name, flavorText: options.flavorText,
                // A coast Fate Cord: the weapon rolls exactly this many tags, and one cord is spent with the roll.
                ...(options.fateCord ? { fateCord: options.fateCord } : {}), requestId: intent.requestId.replace(/-/g, '') }),
        });
        return await readForgeReceipt<NamedRollResult<T>>(response, intent, playerName, 'The named forge roll failed.', confirmedGear);
    } catch { return { error: 'The named forge is unreachable.' }; }
}

export type SchematicBuildResult = { character?: Character; _saveVersion?: number; item?: GameItem | null; replayed?: boolean; error?: string };

type SchematicOptions = { slot?: string; stat?: string };
const schematicParts = (player: string, id: string, options: SchematicOptions) => [player, id, options.slot ?? '', options.stat ?? ''];

export function pendingSchematicOrder(player: string, id: string, options: SchematicOptions): string | undefined {
    return readPendingEconomyIntent('schematic-build', schematicParts(player, id, options))?.requestId;
}

/**
 * Build one schematic. The server spends the schematic, the Stat Seal, the
 * materials and the fee, rolls the piece and keeps it, all in one write. The
 * request id survives a retry, so a lost response returns the same piece.
 */
export async function buildSchematicServer(playerName: string, schematicId: string, options: SchematicOptions, retryId?: string): Promise<SchematicBuildResult> {
    const parts = schematicParts(playerName, schematicId, options);
    const intent = retryId ? readPendingEconomyIntent('schematic-build', parts) : pendingEconomyIntent('schematic-build', parts);
    if (!intent || (retryId && intent.requestId !== retryId)) return { error: 'That order is no longer pending.' };
    try {
        const response = await fetch('/api/craft/schematic', {
            method: 'POST', signal: AbortSignal.timeout(FORGE_TIMEOUT_MS), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, schematicId, ...options, requestId: intent.requestId.replace(/-/g, '') }),
        });
        return await readForgeReceipt<SchematicBuildResult>(response, intent, playerName, 'The build failed.', confirmedGear);
    } catch { return { error: 'The forge is unreachable.' }; }
}
