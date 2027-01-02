import type { Character } from "../types/character";
import { COOK_RECIPES as SHARED_COOK_RECIPES, FUEL_IDS, type CookRecipeId, type CookRecipe } from '../../../shared/cooking-recipes';
import { RESOURCE_ITEMS } from '../../../shared/resource-items';
import { AMBIGUOUS_ACTION_MESSAGE } from './ambiguous-action';
import { confirmedEconomySave, pendingEconomyIntent, economyIntentSettled } from './economy-request-intent';

import { CAFETERIA_MEALS as MENU, mealRestoreAmount, type CafeteriaMealId, type CafeteriaMeal } from '../../../shared/cafeteria-meals';

export type { CafeteriaMealId, CafeteriaMeal };
export const CAFETERIA_MEALS = Object.values(MENU);

type Pools = Pick<Character, "hp" | "maxHp" | "chakra" | "maxChakra" | "stamina" | "maxStamina">;

/** The actual room remaining in each bar matters for small or nearly full pools. */
export function mealRecovery(player: Pools, meal: CafeteriaMeal) {
    const gain = (current: number, max: number, flat: number, pct?: number) =>
        Math.max(0, Math.min(max - current, mealRestoreAmount(flat, pct, max)));
    return {
        hp: gain(player.hp, player.maxHp, meal.hp, meal.hpPct),
        chakra: gain(player.chakra, player.maxChakra, meal.chakra, meal.chakraPct),
        stamina: gain(player.stamina, player.maxStamina, meal.stamina, meal.staminaPct),
    };
}

export type CafeteriaMealResult = {
    ok: boolean;
    error?: string;
    meal?: CafeteriaMeal;
    replayed?: boolean;
    character?: Character;
    _saveVersion?: number;
};

// ── Village Stores: COOK recipes (rations) ─────────────────────────────────
// Shared food, herb and fuel requirements produce ration packs for journeys
// and Village Stores. The server owns debits and the 40-ration daily cap.

export type { CookRecipeId, CookRecipe };
export const COOK_RECIPES = SHARED_COOK_RECIPES;
export const DAILY_RATION_COOK_CAP = 40;
export const RATION_ITEM_ID = "ration-pack";
export const COOK_MATERIAL_NAMES: Record<string, string> = {
    ...Object.fromEntries(RESOURCE_ITEMS.filter(item => item.activity === 'fishing').map(item => [item.id, item.name])),
    "gather-field-herb": "Field Herb",
    "gather-heartwood-bark": "Heartwood Bark (fuel)",
    "gather-ember-ore": "Ember Ore (fuel)",
    "hunt-ember-scale": "Ember Scale (fuel)",
    "gather-timber": "Pine Timber (fuel)",
    "hunt-beast-meat": "Beast Meat",
};
/** Every material any recipe can consume, in recipe order, de-duplicated. */
export const COOK_MATERIAL_IDS: string[] = Array.from(new Set(COOK_RECIPES.flatMap((r) => [...r.materials, 'gather-field-herb', ...FUEL_IDS])));
/** What burns as cooking fuel, bark first (mirror of applyCookRecipe's order). */
export { FUEL_IDS };

/** Fuel units held across every fuel material (bark, Ember Ore, Ember Scale). */
export function fuelOwned(character: OwnedShape): number {
    return FUEL_IDS.reduce((sum, id) => sum + countOwnedItem(character, id), 0);
}

/** The display name for a cook material — never the raw item id. */
export function cookMaterialName(itemId: string): string {
    return COOK_MATERIAL_NAMES[itemId] ?? itemId;
}

/** A recipe's edible inputs, in words. */
export function cookMaterialChoiceName(recipe: CookRecipe): string {
    return recipe.materials.map(cookMaterialName).join(" or ");
}

/** Rations read as days of food, so the recipe line is voice and not a
 *  formula. Beyond the two shipped recipes it falls back to the numeral. */
const RATION_DAYS_IN_WORDS: Record<number, string> = { 5: "five", 10: "ten", 15: "fifteen", 20: "twenty" };
const RECIPE_FOOD_NAME: Partial<Record<CookRecipeId, string>> = {
    "field-rations": "field rations",
    "campaign-rations": "siege rations",
};

/** Food, seasoning, cooking fuel and ryo, followed by the ration yield. */
export function cookRecipeLine(recipe: CookRecipe): string {
    const days = RATION_DAYS_IN_WORDS[recipe.rations] ?? String(recipe.rations);
    return `${recipe.materialCount ? `${recipe.materialCount} ` : ''}${cookMaterialChoiceName(recipe)}, ${recipe.herbs} Field Herb${recipe.herbs === 1 ? '' : 's'}, ${recipe.fuel} Heartwood Bark for fuel (or Ember Ore / Ember Scale / Pine Timber) and ${recipe.ryo} ryo for ${days} days of ${RECIPE_FOOD_NAME[recipe.id] ?? "rations"}.`;
}

type OwnedShape = { inventory?: string[]; itemStacks?: { itemId: string; count: number }[] };

/** Copies of `itemId` owned: loose inventory slots + itemStacks (api/craft/_forge.ts countOwned). */
export function countOwnedItem(character: OwnedShape, itemId: string): number {
    const loose = (character.inventory ?? []).filter((id) => id === itemId).length;
    const stacked = (character.itemStacks ?? []).filter((s) => String(s?.itemId ?? "") === itemId).reduce((sum, s) => sum + Math.max(0, Math.floor(Number(s.count) || 0)), 0);
    return loose + stacked;
}

/** Rations this player already cooked today (UTC), read off the server-mirrored
 *  save counters (`rationsCookedDate` / `rationsCookedToday`). */
export function rationsCookedToday(character: object, now: number = Date.now()): number {
    const c = character as Record<string, unknown>;
    const today = new Date(now).toISOString().slice(0, 10);
    if (String(c.rationsCookedDate ?? "") !== today) return 0;
    return Math.max(0, Math.floor(Number(c.rationsCookedToday) || 0));
}

/** "Cooked today: 5/40 rations." */
export function cookRationsCapLine(character: object, now: number = Date.now()): string {
    return `Cooked today: ${rationsCookedToday(character, now)}/${DAILY_RATION_COOK_CAP} rations.`;
}

/** True when the player holds at least one unit of ANY cook material. False
 *  means the kitchen has nothing to work with, and the screen owes them the
 *  empty state rather than two dead buttons. */
export function hasAnyCookMaterial(character: OwnedShape): boolean {
    return COOK_MATERIAL_IDS.some((id) => countOwnedItem(character, id) > 0);
}

export type CookGate = { ok: true; material: string } | { ok: false; reason: string };

/** Why a recipe button is disabled (mirrors applyCookRecipe's checks, in its order). */
export function cookRecipeGate(character: OwnedShape & { ryo?: number }, recipe: CookRecipe, now: number = Date.now()): CookGate {
    const cooked = rationsCookedToday(character, now);
    if (cooked + recipe.rations > DAILY_RATION_COOK_CAP) return { ok: false, reason: `Daily limit: ${cooked}/${DAILY_RATION_COOK_CAP} rations cooked today` };
    if (Math.floor(Number(character.ryo) || 0) < recipe.ryo) return { ok: false, reason: `Not enough ryo (${recipe.ryo} needed)` };
    const material = recipe.materials.find((m) => countOwnedItem(character, m) >= (recipe.materialCount ?? 1));
    if (!material) return { ok: false, reason: `Needs ${recipe.materialCount ?? 1} ${cookMaterialChoiceName(recipe)}` };
    if (countOwnedItem(character, 'gather-field-herb') < recipe.herbs) return { ok: false, reason: `Needs ${recipe.herbs} Field Herb${recipe.herbs === 1 ? '' : 's'} (have ${countOwnedItem(character, 'gather-field-herb')})` };
    if (fuelOwned(character) < recipe.fuel) return { ok: false, reason: `Needs ${recipe.fuel} Heartwood Bark for cooking fuel (Ember Ore, Ember Scale or Pine Timber also burn; have ${fuelOwned(character)})` };
    return { ok: true, material };
}

export type CookRationsResult = {
    ok: boolean;
    error?: string;
    recipe?: CookRecipeId;
    cooked?: number;
    dailyCooked?: number;
    dailyCap?: number;
    character?: Character;
    _saveVersion?: number;
};

export async function cookRations(playerName: string, recipeId: CookRecipeId): Promise<CookRationsResult> {
    const intent = pendingEconomyIntent('cook-rations', [playerName, recipeId]);
    try {
        const res = await fetch("/api/player/cafeteria", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, recipeId, requestId: intent.requestId }),
        });
        const data = (await res.json().catch(() => null) ?? {}) as CookRationsResult;
        if (res.ok && (data.ok !== true || data.recipe !== recipeId || !confirmedEconomySave(data, playerName))) {
            return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data.ok) return { ...data, ok: false, error: data.error || "The kitchen is too busy right now." };
        return { ...data, ok: true };
    } catch {
        return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
    }
}

export async function buyCafeteriaMeal(playerName: string, mealId: CafeteriaMealId): Promise<CafeteriaMealResult> {
    const intent = pendingEconomyIntent('cafeteria-meal', [playerName, mealId]);
    try {
        const res = await fetch("/api/player/cafeteria", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, mealId, requestId: intent.requestId }),
        });
        const data = (await res.json().catch(() => null) ?? {}) as CafeteriaMealResult;
        if (res.ok && (data.ok !== true || data.meal?.id !== mealId || !confirmedEconomySave(data, playerName))) {
            return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data.ok) return { ...data, ok: false, error: data.error || "The Noodle Den is too busy right now." };
        return { ...data, ok: true };
    } catch {
        return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
    }
}
