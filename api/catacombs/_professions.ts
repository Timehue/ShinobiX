/**
 * The three professions inside the Catacombs (owner ruling 2026-12-06):
 *
 *   Healer     Basic Heal may be cast on a teammate as well as on themselves, and
 *              costs 1 chakra for every 5 HP it restores (api/towers/_engine.ts).
 *   Vanguard   deals 10% more damage to the Catacombs' opponents.
 *   Pet Tamer  the only profession that may summon a pet in a boss or combat-mob
 *              fight. Each Pet Tamer brings their own active pet.
 *
 * All three are sealed here from the save when a fight starts. The fields are
 * written (or removed) on every fighter, so nothing a save happens to carry
 * under these names reaches the engine.
 */
import { isProfession } from '../../shared/profession-change.js';
import { CATACOMBS_VANGUARD_DAMAGE_PCT } from '../../shared/catacombs-professions.js';
import { sealCompanionFromSave } from '../combat-core/companion.js';

export function sealCatacombsProfession(sealed: Record<string, unknown>, saveCharacter: Record<string, unknown>, now: number = Date.now()): void {
    delete sealed.catacombsHealer;
    delete sealed.catacombsCompanion;
    const profession = isProfession(saveCharacter.profession) ? saveCharacter.profession : null;
    if (profession === 'vanguard') {
        // The engine applies this to hits on AI opponents only, and never in PvP.
        sealed.pveDamagePct = Math.min(100, Math.max(0, Number(sealed.pveDamagePct) || 0) + CATACOMBS_VANGUARD_DAMAGE_PCT);
    }
    if (profession === 'healer') sealed.catacombsHealer = true;
    if (profession === 'petTamer') {
        const seal = sealCompanionFromSave(saveCharacter, now);
        if (seal) {
            // A Catacombs fight settles nothing to a save, so a pet's battle consumable is neither
            // spent nor used here.
            const { consumableId: _consumable, ...companion } = seal;
            sealed.catacombsCompanion = companion;
        }
    }
}
