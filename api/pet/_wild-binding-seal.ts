import { heldUnits, spendStoredItems } from '../../shared/stacked-materials.js';
import { wildBindingSuccess } from '../../shared/wild-binding.js';

type Character = Record<string, unknown>;

export function sealCount(character: Character, id: string): number {
    return Math.min(9999, heldUnits(character, id));
}

/** One eligible attempt spends one seal, whether the capture roll succeeds or fails. */
export function resolveSealAttempt(character: Character, id: string, chance: number, roll: () => number):
    { character: Character; success: boolean } | null {
    const removed = spendStoredItems(character, id);
    if (!removed) return null;
    return {
        character: { ...character, ...removed },
        success: wildBindingSuccess(chance, roll()),
    };
}
