import { gearRoll } from './_gear-drops.js';
import { MEDALLION_CHANCE, MODEL_MEDALLIONS, MODEL_WEAPONS, type ModelWeapon } from '../shared/model-medallions.js';

/** Use an event the server already settles once. Separate the item roll from the chance roll. */
export function medallionDrop(source: keyof typeof MEDALLION_CHANCE, event: string) {
    const seed = `model-medallion:${source}:${event}`;
    if (gearRoll(seed) >= MEDALLION_CHANCE[source]) return;
    const weapon = MODEL_WEAPONS[Math.floor(gearRoll(seed + ':kind') * MODEL_WEAPONS.length)]!;
    return MODEL_MEDALLIONS[weapon].id;
}

/** Old and new backpacks can hold the same item as loose copies or a counted stack. */
export function spendMedallion(character: Record<string, unknown>, weapon: ModelWeapon) {
    const id = MODEL_MEDALLIONS[weapon].id;
    if (Array.isArray(character.itemStacks)) {
        const index = character.itemStacks.findIndex(row => row?.itemId === id && Number.isSafeInteger(row.count) && row.count > 0);
        if (index !== -1) {
            const itemStacks = [...character.itemStacks];
            const row = itemStacks[index];
            if (row.count === 1) itemStacks.splice(index, 1);
            else itemStacks[index] = { ...row, count: row.count - 1 };
            return { ...character, itemStacks };
        }
    }
    if (!Array.isArray(character.inventory)) return;
    const index = character.inventory.indexOf(id);
    if (index < 0) return;
    const inventory = [...character.inventory];
    inventory.splice(index, 1);
    return { ...character, inventory };
}
