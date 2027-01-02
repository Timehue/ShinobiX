import { isVillageSupplyGood } from '../../shared/gathering.js';
import { gearCraftRyo, supplyCraftRyo } from '../../shared/craft-fees.js';
import { villageStoresEnabled } from '../_release-flags.js';
import { ITEM_CATALOG, type CatalogItem } from '../pvp/_item-catalog.js';
import { effectiveItemLevelReq } from '../../shared/item-level-gate.js';
import { isStepItemId } from '../../shared/gear-steps.js';
import { withGearTierUnlock } from '../_gear-drops.js';
import { SUPPLY_CRAFT_RECIPES, supplyCraftOutput, gearCraftIngredients, planCraftIngredients, planSelectedCraftIngredients, type CraftIngredient } from '../../shared/crafting-recipes.js';
import { buildCraftPointTable } from '../../shared/village-stores-points.js';
import { isPetFood } from '../../shared/pet-food.js';
import { wildBindingSeal, WILD_BINDING_SEAL_HOLD_CAP } from '../../shared/wild-binding.js';
import { grantCountedLoot, heldUnits, itemStackRoom, wholeStackCount as count } from '../../shared/stacked-materials.js';
import { isSchematicOnlyGear } from '../../shared/schematic-roll.js';

// Legacy material-point valuations remain the Village Stores donation contract.
// The Crafter now consumes the exact ingredients in shared/crafting-recipes.ts.
// Hunt materials and forge relics, plus (2026-10 item-use pass) non-story relics
// and gear step drops: shared/village-stores-points.ts, mirrored by the client.
export const CRAFT_POINTS: Record<string, number> = buildCraftPointTable(Object.values(ITEM_CATALOG));

const STACKABLE_OUTPUTS = new Set([...Object.keys(SUPPLY_CRAFT_RECIPES), 'dungeon-legendary-relic']);

export function countOwned(character: Record<string, unknown>, itemId: string): number {
    return heldUnits(character, itemId);
}

export function removeOwned(character: Record<string, unknown>, itemId: string, amountRaw: number): Record<string, unknown> {
    let remaining = count(amountRaw);
    const stacks = Array.isArray(character.itemStacks) ? character.itemStacks as Array<Record<string, unknown>> : [];
    const nextStacks = stacks.map((stack) => {
        if (remaining <= 0 || String(stack?.itemId ?? '') !== itemId) return stack;
        const take = Math.min(count(stack.count), remaining); remaining -= take;
        return { ...stack, count: count(stack.count) - take };
    }).filter((stack) => count(stack?.count) > 0);
    const inventory = Array.isArray(character.inventory) ? character.inventory as string[] : [];
    const nextInventory = inventory.filter((id) => {
        if (id === itemId && remaining > 0) { remaining -= 1; return false; }
        return true;
    });
    return { ...character, inventory: nextInventory, itemStacks: nextStacks };
}

export function addOwned(character: Record<string, unknown>, itemId: string, amountRaw: number, stackable = STACKABLE_OUTPUTS.has(itemId)): Record<string, unknown> {
    const amount = count(amountRaw); if (!amount) return character;
    if (!stackable) {
        const inventory = Array.isArray(character.inventory) ? character.inventory as string[] : [];
        return { ...character, inventory: [...inventory, ...Array.from({ length: amount }, () => itemId)] };
    }
    const stacks = Array.isArray(character.itemStacks) ? character.itemStacks as Array<Record<string, unknown>> : [];
    if (isPetFood(itemId)) return {
        ...character,
        itemStacks: [...stacks.filter(s => String(s?.itemId ?? '') !== itemId), {
            itemId, count: stacks.filter(s => String(s?.itemId ?? '') === itemId).reduce((sum, s) => sum + count(s.count), 0) + amount,
        }],
    };
    return grantCountedLoot(character, itemId, amount);
}

export function craftPointTotal(character: Record<string, unknown>): number {
    return Object.entries(CRAFT_POINTS).reduce((sum, [id, points]) => sum + countOwned(character, id) * points, 0);
}

function ryoFor(item: CatalogItem): number { return gearCraftRyo(item.rarity); }
export function consumeRecipeIngredients(character: Record<string, unknown>, ingredients: readonly CraftIngredient[], quantity = 1, materials?: unknown): Record<string, unknown> | null {
    const owned = (id: string) => countOwned(character, id);
    const plan = materials === undefined ? planCraftIngredients(ingredients, owned, quantity) : planSelectedCraftIngredients(ingredients, owned, quantity, materials);
    return plan ? Object.entries(plan).reduce((next, [id, amount]) => removeOwned(next, id, amount), character) : null;
}

export type CraftKind = 'supply' | 'weapon' | 'armor' | 'relic';
/** The ryo a supply craft costs; the Crafter charges supplyCraftRyo, the keeper workshops their own rate. */
export function supplyForgeRyo(recipeId: string, quantity = 1, fee: typeof supplyCraftRyo = supplyCraftRyo): number {
    return fee(recipeId, ITEM_CATALOG[recipeId]?.cost ?? 0, SUPPLY_CRAFT_RECIPES[recipeId]?.count ?? 1) * quantity;
}

export function applyForge(character: Record<string, unknown>, kind: CraftKind, recipeId: string, quantityRaw: unknown, materials?: unknown, supplyFee: typeof supplyCraftRyo = supplyCraftRyo) {
    // A different quantity changes the price and materials. Only omission
    // means one. A relic is always one five-fragment conversion.
    const quantity = quantityRaw === undefined ? 1 : quantityRaw;
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) return null;
    if (kind === 'relic') {
        if (quantity !== 1 || recipeId !== 'dungeon-legendary-relic' || countOwned(character, 'dungeon-legendary-fragment') < 5) return null;
        const paid = removeOwned(character, 'dungeon-legendary-fragment', 5);
        if (itemStackRoom(paid.itemStacks, recipeId) < 1) return null;
        return addOwned(paid, recipeId, 1, true);
    }
    if (kind === 'supply') {
        const recipe = Object.hasOwn(SUPPLY_CRAFT_RECIPES, recipeId) ? SUPPLY_CRAFT_RECIPES[recipeId] : undefined;
        if (!recipe || count(character.level) < (recipe.levelReq ?? 1)) return null;
        if (isVillageSupplyGood(recipeId) && !villageStoresEnabled()) return null;
        const ryo = supplyForgeRyo(recipeId, quantity, supplyFee);
        if (count(character.ryo) < ryo) return null;
        const output = ITEM_CATALOG[recipeId];
        const units = supplyCraftOutput(recipe, quantity);
        const cap = isPetFood(recipeId) ? 9999 : wildBindingSeal(recipeId) ? WILD_BINDING_SEAL_HOLD_CAP
            : output?.slot === 'thrown' ? 50 : output?.slot === 'potion' ? 2
            : output?.slot === 'item' && (output.weaponEffect != null || output.apCost != null || output.restoreChakra != null || output.restoreStamina != null) ? 50 : null;
        if (cap != null && countOwned(character, recipeId) + units > cap) return null;
        const exact = consumeRecipeIngredients(character, recipe.ingredients, quantity, materials); if (!exact) return null;
        const paid: Record<string, unknown> = { ...exact, ryo: count(character.ryo) - ryo };
        if (recipe.currency) return { ...paid, [recipe.currency]: count(paid[recipe.currency]) + units };
        if (itemStackRoom(paid.itemStacks, recipeId) < units) return null;
        return addOwned(paid, recipeId, units, true);
    }
    // Gear step drops cost 0 and are never a recipe: they only arrive as drops.
    const item = ITEM_CATALOG[recipeId]; if (!item || recipeId.startsWith('named-') || isStepItemId(recipeId)) return null;
    // Owner ruling 2026-12-23: the fixed weapon and rare armor recipes are
    // retired. This gear is built from a schematic (api/craft/schematic.ts).
    if (isSchematicOnlyGear(item)) return null;
    const armor = kind === 'armor';
    const valid = armor
        ? ['body', 'head', 'waist', 'legs', 'feet'].includes(item.slot) && item.rarity === 'rare' && Boolean(item.armorQuality)
        : item.slot === 'hand' && item.weaponEp != null && ['rare', 'epic', 'legendary'].includes(item.rarity);
    // Use the shared ladder, not the raw `levelReq`: crafting is an acquisition
    // path like buying, so it must agree with the shop and the equip gate.
    // Reading the raw field would let a player craft a tier they cannot wear.
    if (!valid || count(character.level) < effectiveItemLevelReq(item)) return null;
    const ryo = ryoFor(item) * quantity; if (count(character.ryo) < ryo) return null;
    const paid = consumeRecipeIngredients(character, gearCraftIngredients(item), quantity, materials); if (!paid) return null;
    return withGearTierUnlock(addOwned({ ...paid, ryo: count(paid.ryo) - ryo }, recipeId, quantity, false), item);
}
