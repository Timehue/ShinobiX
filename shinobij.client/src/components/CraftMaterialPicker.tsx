import { useRef, useState } from 'react';
import { craftMaterialName, planSelectedCraftIngredients, type CraftIngredient, type CraftMaterialSelection } from '../../../shared/crafting-recipes';
import type { SupplyOrder } from '../lib/craft-api';
import { Modal } from './ui/Modal';
import { CraftingSequence } from './CraftingSequence';
import { primeGameAudio } from '../lib/game-audio';
import './craft-material-picker.css';

export type CraftPickerRecipe = {
    kind: 'supply' | 'weapon' | 'armor'; recipeId: string; name: string; retry?: SupplyOrder;
    quantity: number; output: number; ryo: number; ingredients: readonly CraftIngredient[]; image?: string; materialImages?: Record<string, string>;
};
type Props = {
    recipe: CraftPickerRecipe; owned: (id: string) => number; ryo: number;
    opener: HTMLElement;
    onCancel: () => void; onConfirm: (materials: CraftMaterialSelection) => Promise<string | undefined>;
    hasPendingRetry: (materials: CraftMaterialSelection) => boolean;
};

/**
 * The starting amount for one option of a material group. A single-material
 * group is fixed. A group with alternatives starts empty so the player chooses,
 * unless only ONE of its materials is in stock and it covers the whole group:
 * then there is no choice to make, and the substitutes the 2026-10 item-use pass
 * added (fuel, Shadow Pelt, the trophy row) cost a hunter no extra input.
 */
function preselectedAmount(ingredient: CraftIngredient, id: string, quantity: number, owned: (id: string) => number): number {
    const required = ingredient.count * quantity;
    if (ingredient.ids.length === 1) return required;
    const stocked = ingredient.ids.filter(option => owned(option) > 0);
    return stocked.length === 1 && stocked[0] === id && owned(id) >= required ? required : 0;
}

export function CraftMaterialPicker({ recipe, owned, ryo, opener, onCancel, onConfirm, hasPendingRetry }: Props) {
    const returnFocusRef = useRef(opener);
    const [materials, setMaterials] = useState<Record<string, number>[]>(() => recipe.retry?.materials.map(row => ({ ...row })) ?? recipe.ingredients.map(ingredient =>
        Object.fromEntries(ingredient.ids.map(id => [id, preselectedAmount(ingredient, id, recipe.quantity, owned)]))));
    const [busy, setBusy] = useState(false);
    const [confirmed, setConfirmed] = useState(false);
    const [error, setError] = useState('');
    const submitting = useRef(false);
    const retrying = hasPendingRetry(materials);
    const ready = retrying || (!recipe.retry && ryo >= recipe.ryo
        && planSelectedCraftIngredients(recipe.ingredients, owned, recipe.quantity, materials) !== null);
    return <Modal open bare size="lg" ariaLabel="Choose crafting materials" className={`craft-material-picker${busy ? ' craft-material-picker--working' : ''}`}
        returnFocusRef={returnFocusRef} onClose={onCancel}>
        {/* A refreshed balance may be below the original selection. Only the
            exact pending receipt can bypass the current stock limits. */}
        <form noValidate={retrying} onSubmit={async event => {
            event.preventDefault();
            if (!ready || busy || submitting.current) return;
            submitting.current = true; setBusy(true); setError('');
            primeGameAudio(['guard', 'card-place', 'paper', 'reveal']);
            try {
                const failure = await onConfirm(materials);
                if (failure) { setError(failure); setBusy(false); }
                else setConfirmed(true);
            } catch { setError('The forge response was lost. Try again to check this craft.'); setBusy(false); }
            finally { submitting.current = false; }
        }}>
            <header>
                <div><small>CRAFTER · {busy ? 'WORKSHOP' : 'MATERIALS'}</small><h2>{recipe.name}</h2></div>
                <button type="button" onClick={onCancel} aria-label="Close material selection">×</button>
            </header>
            {busy ? <CraftingSequence recipe={recipe} materials={materials} confirmed={confirmed} onClose={onCancel} /> : <>
            <p className="craft-picker-intro">{recipe.retry
                ? 'This is your original order. Retry to finish it or recover its receipt. The forge charges for it only once.'
                : 'Choose exactly what to spend. You can mix eligible materials within each group.'}</p>
            <div className="craft-picker-groups">
                {recipe.ingredients.map((ingredient, index) => {
                    const required = ingredient.count * recipe.quantity;
                    const selected = Object.values(materials[index]).reduce((total, amount) => total + amount, 0);
                    return <fieldset key={index}>
                        <legend>{ingredient.label.replace(' or better', ' minimum')} <span>{selected} / {required}</span></legend>
                        <div className="craft-picker-options">
                            {ingredient.ids.filter(id => !recipe.retry || materials[index][id] > 0).map(id => <label key={id} className="craft-picker-option">
                                <span><strong>{craftMaterialName(id)}</strong><small>{owned(id)} owned
                                    {!retrying && !recipe.retry && ingredient.ids.length > 1 && materials[index][id] > owned(id)
                                        && (owned(id) === 0 ? ' · Clear this amount' : ' · Reduce this amount')}
                                </small></span>
                                {recipe.retry || ingredient.ids.length === 1 ? <b>×{materials[index][id]}</b> : <input type="number" min={0} max={Math.min(required, owned(id))} step={1}
                                    aria-label={`${craftMaterialName(id)} quantity`} value={materials[index][id]}
                                    aria-invalid={!retrying && materials[index][id] > owned(id)}
                                    disabled={busy || (owned(id) === 0 && !materials[index][id])} onChange={event => {
                                        const amount = event.currentTarget.valueAsNumber || 0;
                                        setMaterials(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, [id]: amount } : row));
                                        setError('');
                                    }} />}
                            </label>)}
                        </div>
                    </fieldset>;
                })}
            </div>
            <footer>
                <p className="craft-picker-summary">Batch ×{recipe.quantity} · Output ×{recipe.output} · {recipe.ryo ? `${recipe.ryo.toLocaleString()} ryo` : 'No ryo cost'}</p>
                {error && <p role="alert" className="craft-picker-error">{error}</p>}
                {!ready && <p className="craft-picker-hint" role="status">{recipe.retry ? 'This order is no longer pending. Check your inventory.' : ryo < recipe.ryo ? 'Not enough ryo for this batch.' : 'Fill each material group to its required quantity using stock you own.'}</p>}
                <div className="craft-picker-actions">
                    <button type="button" onClick={onCancel}>{busy ? 'Close' : 'Cancel'}</button>
                    <button type="submit" className="craft-picker-confirm" disabled={!ready || busy}>{busy ? 'Crafting…' : recipe.retry ? 'Retry original order' : 'Confirm craft'}</button>
                </div>
            </footer>
            </>}
        </form>
    </Modal>;
}
