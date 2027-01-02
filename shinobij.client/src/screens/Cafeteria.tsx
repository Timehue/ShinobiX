import { useState } from "react";
import { useLiveVitals } from "../lib/idle-vitals-store";
import { readPendingEconomyIntent } from '../lib/economy-request-intent';
import "../styles/index/19-town-hall.css";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { gameToast } from "../components/GameToast";
import { useCapabilityViewAvailability } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import { normalizeOnboardingStep } from "../lib/onboarding-step";
import {
    buyCafeteriaMeal,
    mealRecovery,
    CAFETERIA_MEALS,
    COOK_MATERIAL_IDS,
    COOK_RECIPES,
    DAILY_RATION_COOK_CAP,
    cookMaterialName,
    cookRationsCapLine,
    cookRecipeGate,
    cookRecipeLine,
    cookRations,
    countOwnedItem,
    hasAnyCookMaterial,
    rationsCookedToday,
    RATION_ITEM_ID,
    type CafeteriaMealId,
    type CookRecipeId,
} from "../lib/cafeteria";
import { FacilityHero } from "../components/FacilityHero";
import { GameIcon, ShinobiCurrencyIcon } from "../components/icons/GameIcon";
import mealSmallRamen from "../assets/facilities/meal-small-ramen.webp";
import mealShinobiMeal from "../assets/facilities/meal-shinobi-meal.webp";
import mealFeast from "../assets/facilities/meal-feast.webp";
import { artBackdropStyle } from "../lib/card-art-backdrop";
import "../styles/art-backdrop.css";

/* Painted meal art (gen-asset pipeline) replaces the old CSS line-art bowls. */
const MEAL_ART: Record<CafeteriaMealId, string> = {
    "small-ramen": mealSmallRamen,
    "shinobi-meal": mealShinobiMeal,
    "feast": mealFeast,
};

const MEAL_COPY: Record<CafeteriaMealId, { label: string; description: string; tag: string }> = {
    "small-ramen": { label: "Quick bowl", description: "A light broth for patching up after training or a short patrol.", tag: "Light recovery" },
    "shinobi-meal": { label: "Field plate", description: "A balanced village meal built to restore a working shinobi.", tag: "Best value" },
    feast: { label: "Victory feast", description: "The full spread. Restores every vital resource to maximum.", tag: "Full restore" },
};

function poolPercent(current: number, max: number) {
    return Math.max(0, Math.min(100, max > 0 ? (current / max) * 100 : 0));
}

export function Cafeteria({
    character: committedCharacter,
    onVersionedCharacter,
    onBack, settlement, tip,
}: {
    character: Character;
    onVersionedCharacter: VersionedCharacterCommit;
    onBack: () => void; settlement?: string; tip?: React.ReactNode;
}) {
    const character = useLiveVitals(committedCharacter); // idle regen ticks arrive here, not through an App render
    const [busyMeal, setBusyMeal] = useState<CafeteriaMealId | null>(null);
    const [busyRecipe, setBusyRecipe] = useState<CookRecipeId | null>(null);
    // Hunting recipes require Village Stores; fish recipes remain available.
    // only an explicit "available" shows it, so a cold boot hides it rather
    // than offering a button that cannot work.
    const storesOpen = capabilityAdmissionAllowed(useCapabilityViewAvailability("villageWar"));
    // The stores also have a server-only kill switch (DISABLE_VILLAGE_STORES)
    // that no capability reports, and it answers the cook route with a bare
    // 'Not found.'. If that ever lands, say so in the section once instead of
    // throwing the same modal at every press.
    const [kitchenClosed, setKitchenClosed] = useState(false);
    const hpPercent = poolPercent(character.hp, character.maxHp);
    const chakraPercent = poolPercent(character.chakra, character.maxChakra);
    const staminaPercent = poolPercent(character.stamina, character.maxStamina);
    const academyCafeteriaStep = normalizeOnboardingStep(character.onboardingStep) === "cafeteria";
    const academyRecoveryMealId = academyCafeteriaStep
        ? (CAFETERIA_MEALS.find((meal) => character.ryo >= meal.cost && character.hp + mealRecovery(character, meal).hp >= character.maxHp)
            ?? CAFETERIA_MEALS.find((meal) => character.ryo >= meal.cost))?.id
        : undefined;

    async function eat(mealId: CafeteriaMealId) {
        if (busyMeal || busyRecipe) return;
        const meal = CAFETERIA_MEALS.find((m) => m.id === mealId);
        if (!meal) return;
        if (character.ryo < meal.cost && !readPendingEconomyIntent('cafeteria-meal', [character.name, mealId])) {
            alert("Not enough ryo.");
            return;
        }

        setBusyMeal(mealId);
        const res = await buyCafeteriaMeal(character.name, mealId);
        setBusyMeal(null);
        if (!res.ok || !res.character) {
            alert(res.error ?? "The Noodle Den is too busy right now.");
            return;
        }
        // Paid even if a newer save was adopted first and this commit is refused
        // as stale (the coordinator then reads the stored save back); confirm it.
        onVersionedCharacter(res.character, res._saveVersion);
        gameToast(res.replayed ? `Confirmed your earlier order of ${meal.name}.` : `${res.meal?.name ?? meal.name} restored your resources.`, { kind: "success" });
    }

    // Village Stores — cook rations (anyone, any time). The server debits the
    // material + ryo and mints the ration-pack stack; the screen adopts the
    // returned character through the same versioned-commit path as meals.
    async function cook(recipeId: CookRecipeId) {
        if (busyRecipe || busyMeal) return;
        const recipe = COOK_RECIPES.find((r) => r.id === recipeId);
        if (!recipe) return;
        const gate = cookRecipeGate(character, recipe);
        if (gate.ok !== true && !readPendingEconomyIntent('cook-rations', [character.name, recipeId])) { alert(gate.reason); return; }
        setBusyRecipe(recipeId);
        const res = await cookRations(character.name, recipeId);
        setBusyRecipe(null);
        if (!res.ok || !res.character) {
            if (/not found/i.test(res.error ?? "")) { setKitchenClosed(true); return; }
            alert(res.error ?? "The kitchen is too busy right now.");
            return;
        }
        // Cooked even if refused as stale (see eat).
        onVersionedCharacter(res.character, res._saveVersion);
        // Every figure falls back to something we already know — the recipe's
        // own yield, the counter the server just wrote onto the returned save,
        // and the mirrored cap. A server response that omits the daily fields
        // must never put a question mark where a number belongs.
        const cooked = res.cooked ?? recipe.rations;
        const cookedToday = res.dailyCooked ?? rationsCookedToday(res.character);
        const cap = res.dailyCap ?? DAILY_RATION_COOK_CAP;
        gameToast(
            `Cooked ${cooked} rations (${cookedToday}/${cap} today). Donate them at the Town Hall.`,
            { kind: "success" },
        );
    }

    const rationsOwned = countOwnedItem(character, RATION_ITEM_ID);
    const hasSpoils = hasAnyCookMaterial(character) || COOK_RECIPES.some(recipe =>
        readPendingEconomyIntent('cook-rations', [character.name, recipe.id]));

    return (
        <div className="card civic-facility-screen cafeteria-screen">
            <FacilityHero
                tip={tip}
                facility="cafeteria"
                eyebrow={settlement ?? `${character.village} · Commons`} backLabel={settlement}
                title="Noodle Den"
                description="Buy a meal to recover between missions."
                onBack={onBack}
                metrics={[
                    { label: "Wallet", value: `${character.ryo.toLocaleString()} ryo` },
                    { label: "Lowest vital", value: `${Math.round(Math.min(hpPercent, chakraPercent, staminaPercent))}%`, tone: Math.min(hpPercent, chakraPercent, staminaPercent) < 50 ? "warning" : "good" },
                    { label: "Service", value: "Open", tone: "good" },
                ]}
            />

            <section className="cafeteria-vitals" aria-label="Current vital resources">
                <div>
                    <span><GameIcon name="hp" size={17} /> HP</span>
                    <div className="facility-resource-track facility-resource-track--hp"><span style={{ width: `${hpPercent}%` }} /></div>
                    <strong>{character.hp.toLocaleString()} / {character.maxHp.toLocaleString()}</strong>
                </div>
                <div>
                    <span><GameIcon name="chakra" size={17} /> Chakra</span>
                    <div className="facility-resource-track facility-resource-track--chakra"><span style={{ width: `${chakraPercent}%` }} /></div>
                    <strong>{character.chakra.toLocaleString()} / {character.maxChakra.toLocaleString()}</strong>
                </div>
                <div>
                    <span><GameIcon name="bolt" size={17} /> Stamina</span>
                    <div className="facility-resource-track facility-resource-track--stamina"><span style={{ width: `${staminaPercent}%` }} /></div>
                    <strong>{character.stamina.toLocaleString()} / {character.maxStamina.toLocaleString()}</strong>
                </div>
            </section>

            <div className="facility-section-heading">
                <div>
                    <p className="facility-eyebrow">Tonight's service</p>
                    <h3>Choose a meal</h3>
                </div>
                <p>Meals restore immediately. Recovery never exceeds your maximum vitals.</p>
            </div>
            <div className="cafeteria-menu-grid">
                {CAFETERIA_MEALS.map((meal) => {
                    const fullRestore = meal.id === "feast";
                    const copy = MEAL_COPY[meal.id];
                    const recovery = mealRecovery(character, meal);
                    const pending = !!readPendingEconomyIntent('cafeteria-meal', [character.name, meal.id]);
                    const affordable = pending || character.ryo >= meal.cost;
                    return (
                        <article key={meal.id} className={`cafeteria-meal-card cafeteria-meal-card--${meal.id}`} data-affordable={affordable}>
                            <div className="cafeteria-meal-art art-backdrop" aria-hidden="true" style={artBackdropStyle(MEAL_ART[meal.id])}>
                                <img className="art-backdrop-feather" src={MEAL_ART[meal.id]} alt="" loading="lazy" />
                            </div>
                            <span className="cafeteria-meal-tag">{copy.tag}</span>
                            <p className="facility-eyebrow">{copy.label}</p>
                            <h3>{meal.name}</h3>
                            <p>{copy.description}</p>
                            <div className="cafeteria-recovery-list">
                                {fullRestore ? (
                                    <span className="cafeteria-full-restore"><GameIcon name="sparkle" size={18} /> All vitals to 100%</span>
                                ) : (
                                    <>
                                        <span><GameIcon name="hp" size={16} /> +{recovery.hp.toLocaleString()} HP</span>
                                        <span><GameIcon name="chakra" size={16} /> +{recovery.chakra.toLocaleString()} Chakra</span>
                                        <span><GameIcon name="bolt" size={16} /> +{recovery.stamina.toLocaleString()} Stamina</span>
                                    </>
                                )}
                            </div>
                            <button
                                className={`${meal.id === "shinobi-meal" ? "facility-primary-action" : "facility-secondary-action"}${academyRecoveryMealId === meal.id ? " academy-click-target" : ""}`}
                                data-academy-hint={academyRecoveryMealId === meal.id ? "Next · recover HP" : undefined}
                                data-academy-autoscroll={academyRecoveryMealId === meal.id ? "true" : undefined}
                                disabled={Boolean(busyMeal) || Boolean(busyRecipe) || !affordable}
                                onClick={() => void eat(meal.id)}
                            >
                                <span>{busyMeal === meal.id ? "Preparing…" : pending ? "Retry order" : affordable ? `Order ${meal.name}` : "Not enough ryo"}</span>
                                <strong><ShinobiCurrencyIcon name="ryo" size={19} /> {meal.cost}</strong>
                            </button>
                        </article>
                    );
                })}
            </div>

            {!settlement && <section className="summary-box cafe-kitchen">
                <h3>Cook for the village</h3>
                <p className="hint">Cook fish and gathered Field Herbs into ration packs. Higher-grade fish yields more food. Village stores also accept hunt spoils while open.</p>
                <>
                <p className="hint cafe-cap-line">{cookRationsCapLine(character)} Resets at midnight UTC.</p>
                <ul className="cafe-stock-grid">
                    {COOK_MATERIAL_IDS.map((id) => (
                        <li key={id} className="cafe-stock-chip">
                            <span>{cookMaterialName(id)}</span>
                            <strong>{countOwnedItem(character, id)}</strong>
                        </li>
                    ))}
                    <li className="cafe-stock-chip cafe-stock-packs">
                        <span>Ration packs</span>
                        <strong>{rationsOwned}</strong>
                    </li>
                </ul>
                {hasSpoils ? (
                    <div className="cafe-recipe-grid">
                        {COOK_RECIPES.filter(recipe => recipe.id.startsWith('fish-rations-') || (storesOpen && !kitchenClosed)).map((recipe) => {
                            const gate = cookRecipeGate(character, recipe);
                            const busy = busyRecipe === recipe.id;
                            const pending = !!readPendingEconomyIntent('cook-rations', [character.name, recipe.id]);
                            const reasonId = `cook-reason-${recipe.id}`;
                            return (
                                <article key={recipe.id} className="cafe-recipe">
                                    <button
                                        type="button"
                                        className="location-button"
                                        disabled={Boolean(busyRecipe) || Boolean(busyMeal) || (!gate.ok && !pending)}
                                        aria-describedby={gate.ok || pending ? undefined : reasonId}
                                        onClick={() => void cook(recipe.id)}
                                    >
                                        {recipe.name}
                                        <br />
                                        <small>{busy ? "Cooking…" : pending ? "Retry this batch" : cookRecipeLine(recipe)}</small>
                                    </button>
                                    {gate.ok !== true && !pending && <p className="cafe-recipe-reason" id={reasonId}>{gate.reason}</p>}
                                </article>
                            );
                        })}
                    </div>
                ) : (
                    <p className="hint cafe-kitchen-empty">Bring back fish from water nodes or spoils from hunting to cook ration packs.</p>
                )}
                </>
            </section>}
        </div>
    );
}
