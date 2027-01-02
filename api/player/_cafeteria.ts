import { addOwned, countOwned, removeOwned } from '../craft/_forge.js';
import { COOK_RECIPES as SHARED_COOK_RECIPES, FUEL_IDS, type CookRecipeId, type CookRecipe } from '../../shared/cooking-recipes.js';
import { planCraftIngredients } from '../../shared/crafting-recipes.js';
import { RESOURCE_ITEMS } from '../../shared/resource-gathering.js';
import {
    COOK_COUNT_FIELD, COOK_DATE_FIELD, DAILY_RATION_COOK_CAP, RATION_ITEM_ID,
    dailyCounter, stampDailyCounter, utcDay,
} from '../_village-stores.js';

import { CAFETERIA_MEALS, mealRestoreAmount, type CafeteriaMeal, type CafeteriaMealId } from '../../shared/cafeteria-meals.js';
export { CAFETERIA_MEALS, type CafeteriaMeal, type CafeteriaMealId };

function num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}

// ── Village Stores: COOK recipes (rations) ────────────────────────────────────
// Hunt materials + ryo → ration-pack stacks the player donates to the Town Hall
// (api/village/treasury/donate.ts → treasury.provisions). Per-player 40
// rations/day (UTC), a server counter on the save that only grows within a day.
export type { CookRecipeId, CookRecipe };
export const COOK_RECIPES: Record<string, CookRecipe> = Object.fromEntries(SHARED_COOK_RECIPES.map(recipe => [recipe.id, recipe]));

/** Display names for the edible cook materials. A refusal reaches the player as a
 *  sentence, so it must never carry a raw item id.
 *  Mirrored by COOK_MATERIAL_NAMES in shinobij.client/src/lib/cafeteria.ts. */
export const COOK_MATERIAL_NAMES: Record<string, string> = {
    ...Object.fromEntries(RESOURCE_ITEMS.filter(item => item.activity === 'fishing').map(item => [item.id, item.name])),
    'hunt-beast-meat': 'Beast Meat',
};

export function cookMaterialName(itemId: string): string {
    const id = String(itemId ?? '');
    return COOK_MATERIAL_NAMES[id] ?? id;
}

/** A recipe's accepted edible inputs, in words. */
export function cookMaterialChoiceName(recipe: CookRecipe): string {
    return recipe.materials.map(cookMaterialName).join(' or ');
}

export function cookRecipe(id: unknown): CookRecipe | null {
    return typeof id === 'string' && Object.hasOwn(COOK_RECIPES, id) ? COOK_RECIPES[id] : null;
}

export type CookOutcome =
    | { ok: true; character: Record<string, unknown>; cooked: number; dailyCooked: number; dailyCap: number; materialUsed: string }
    | { ok: false; error: string; dailyCooked?: number; dailyCap?: number };

/** Pure: debit ryo, food, herbs and cooking fuel; credit ration-pack, bump the
 *  UTC-day cook counter. Refuses when the day's cap can't fit the whole batch. */
export function applyCookRecipe(character: Record<string, unknown>, recipe: CookRecipe, now: number = Date.now()): CookOutcome {
    const today = utcDay(now);
    const dailyCooked = dailyCounter(character, COOK_DATE_FIELD, COOK_COUNT_FIELD, today);
    if (dailyCooked + recipe.rations > DAILY_RATION_COOK_CAP) {
        return { ok: false, error: `Daily ration limit reached (${dailyCooked}/${DAILY_RATION_COOK_CAP} cooked today).`, dailyCooked, dailyCap: DAILY_RATION_COOK_CAP };
    }
    const ryo = num(character.ryo);
    if (ryo < recipe.ryo) return { ok: false, error: `Not enough ryo. ${recipe.name} costs ${recipe.ryo}.`, dailyCooked, dailyCap: DAILY_RATION_COOK_CAP };
    const materialCount = recipe.materialCount ?? 1;
    const materialUsed = recipe.materials.find((m) => countOwned(character, m) >= materialCount);
    if (!materialUsed) return { ok: false, error: `${recipe.name} needs ${materialCount} ${cookMaterialChoiceName(recipe)}.`, dailyCooked, dailyCap: DAILY_RATION_COOK_CAP };
    if (countOwned(character, 'gather-field-herb') < recipe.herbs)
        return { ok: false, error: `${recipe.name} needs ${recipe.herbs} Field Herb${recipe.herbs === 1 ? '' : 's'}.`, dailyCooked, dailyCap: DAILY_RATION_COOK_CAP };
    // Fuel burns bark first, then Ember Ore, then Ember Scale (FUEL_IDS). No
    // fuel id is ever food or seasoning, so the rows cannot double-spend.
    const fuelPlan = recipe.fuel > 0
        ? planCraftIngredients([{ ids: FUEL_IDS, count: recipe.fuel, label: 'fuel' }], (id) => countOwned(character, id))
        : {};
    if (!fuelPlan)
        return { ok: false, error: `${recipe.name} needs ${recipe.fuel} Heartwood Bark for cooking fuel (Ember Ore, Ember Scale or Pine Timber also burn).`, dailyCooked, dailyCap: DAILY_RATION_COOK_CAP };
    let next = removeOwned({ ...character, ryo: ryo - recipe.ryo }, materialUsed, materialCount);
    next = removeOwned(next, 'gather-field-herb', recipe.herbs);
    for (const [id, amount] of Object.entries(fuelPlan)) next = removeOwned(next, id, amount);
    next = addOwned(next, RATION_ITEM_ID, recipe.rations, true);
    next = stampDailyCounter(next, COOK_DATE_FIELD, COOK_COUNT_FIELD, today, dailyCooked + recipe.rations);
    return { ok: true, character: next, cooked: recipe.rations, dailyCooked: dailyCooked + recipe.rations, dailyCap: DAILY_RATION_COOK_CAP, materialUsed };
}

export function cafeteriaMeal(id: unknown): CafeteriaMeal | null {
    return typeof id === 'string' && Object.hasOwn(CAFETERIA_MEALS, id) ? CAFETERIA_MEALS[id as CafeteriaMealId] : null;
}

export const OUTPOST_TEA_COST = 30;

export function teaPaymentBlock(ryo: unknown): string | undefined {
    if (num(ryo) < OUTPOST_TEA_COST) return `Tea and a short rest cost ${OUTPOST_TEA_COST} ryo.`;
}

export function kitchenMealRecovery(character: Record<string, unknown>) {
    const meal = applyCafeteriaMeal(character, {...CAFETERIA_MEALS['small-ramen'], cost: 0});
    const gain = (pool: string) => meal.ok ? Math.max(0, Number(meal.character[pool]) - (Number(character[pool]) || 0)) : 0;
    return { hp: gain('hp'), chakra: gain('chakra'), stamina: gain('stamina') };
}

export function applyCafeteriaMeal(
    character: Record<string, unknown>,
    meal: CafeteriaMeal,
): { ok: true; character: Record<string, unknown> } | { ok: false; error: string } {
    const ryo = num(character.ryo);
    if (ryo < meal.cost) return { ok: false, error: `Not enough ryo. ${meal.name} costs ${meal.cost}.` };

    const maxHp = num(character.maxHp);
    const maxChakra = num(character.maxChakra);
    const maxStamina = num(character.maxStamina);
    return {
        ok: true,
        character: {
            ...character,
            ryo: ryo - meal.cost,
            hp: Math.min(maxHp, num(character.hp) + mealRestoreAmount(meal.hp, meal.hpPct, maxHp)),
            chakra: Math.min(maxChakra, num(character.chakra) + mealRestoreAmount(meal.chakra, meal.chakraPct, maxChakra)),
            stamina: Math.min(maxStamina, num(character.stamina) + mealRestoreAmount(meal.stamina, meal.staminaPct, maxStamina)),
        },
    };
}
