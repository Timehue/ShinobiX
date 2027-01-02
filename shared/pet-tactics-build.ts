import type { TacticsBuild, TacticsSpecies } from './pet-tactics-contract.js';
import { TACTICS_ITEMS, TACTICS_MOVES, ownedTacticsSpeciesId, tacticsPoolForElement, tacticsPreset, tacticsSpecies } from './pet-tactics-roster.js';
import { formerPetElements, type PetAffinity } from './pet-element-history.js';

/** Shared admission rules for the editor, saved loadouts and sealed battles. */
export function validateTacticsBuild(value: unknown): TacticsBuild {
    const raw = value as Partial<TacticsBuild> | null;
    const species = typeof raw?.speciesId === 'string' ? tacticsSpecies(raw.speciesId) : undefined;
    if (!species || !raw) throw new Error('Unknown competitive species.');
    return validateForSpecies(raw, species);
}

function validateForSpecies(raw: Partial<TacticsBuild>, species: TacticsSpecies): TacticsBuild {
    const ids = raw.moveIds;
    if (!Array.isArray(ids) || ids.length !== 4 || new Set(ids).size !== 4 || ids.some(id => typeof id !== 'string' || !species.pool.includes(id))) {
        throw new Error('Equip four distinct moves from this pet’s pool.');
    }
    const moves = ids.map(id => TACTICS_MOVES[id]);
    if (!moves.some(m => m.power > 0 && m.cooldown === 0 && m.hold === 0)) throw new Error('Each pet needs repeatable offense.');
    if (moves.filter(m => m.kind === 'stun').length > 1 || moves.filter(m => m.power > 0 && m.element !== 'None' && m.element !== species.element).length > 1) {
        throw new Error('At most one control and one off-element attack per pet.');
    }
    const allocation = {} as TacticsBuild['allocation'];
    for (const key of ['vitality', 'power', 'guard', 'agility'] as const) {
        const n = raw.allocation?.[key];
        if (!Number.isSafeInteger(n) || n == null || n < 0 || n > 25) throw new Error('Allocation values must be whole numbers from 0 to 25.');
        allocation[key] = n;
    }
    if (Object.values(allocation).reduce((a, b) => a + b, 0) !== 49) throw new Error('Allocate exactly 49 competitive points.');
    if (!TACTICS_ITEMS.some(i => i.id === raw.item)) throw new Error('Choose a competitive item.');
    const ownedPetId = typeof raw.ownedPetId === 'string' && raw.ownedPetId.trim() ? raw.ownedPetId : undefined;
    return { speciesId: species.id, ...(ownedPetId ? { ownedPetId } : {}), moveIds: [...ids], allocation, item: raw.item! };
}

export function tacticsBuildIssue(value: unknown): string | null {
    try { validateTacticsBuild(value); return null; }
    catch (error) { return error instanceof Error ? error.message : 'Choose a valid ranked loadout.'; }
}

export function sameTacticsBuild(a: unknown, b: unknown): boolean {
    try { return JSON.stringify(validateTacticsBuild(a)) === JSON.stringify(validateTacticsBuild(b)); }
    catch { return false; }
}

// A coverage move can still be legal after a change of affinity. Leave
// legal choices alone. Otherwise carry the original slots, item and
// allocation into the current pool. New submissions use strict validation.
function previousBuild(value: unknown, speciesId: string, old: PetAffinity): TacticsBuild | null {
    const raw = value as Partial<TacticsBuild> | undefined;
    const species = tacticsSpecies(speciesId);
    if (!old || !species || raw?.speciesId !== speciesId) return null;
    const former = tacticsPoolForElement(species, old);
    let saved: TacticsBuild;
    try { saved = validateForSpecies(raw, { ...species, pool: former, element: old }); }
    catch { return null; }

    // Keep every available move in its original slot, including attacks
    // still offered as coverage. Reassign only the retired slots.
    const previous = saved.moveIds;
    const pool = species.pool;
    const mapped = previous.map(id => pool[former.indexOf(id)]);
    const chosen = previous.map((id, i) => pool.includes(id) ? id : mapped[i]);
    const legal = (moveIds: string[]) => {
        try { return validateForSpecies({ ...saved, moveIds }, species); }
        catch { return null; }
    };
    const exact = legal(chosen);
    if (exact) return exact;

    // A new affinity can retire the sole repeatable attack, duplicate
    // coverage or turn two moves into off-element attacks. Repair one
    // slot, preferring a retired move over a retained one, then a base
    // elemental move over a role tool. Never reset the item or points.
    const priority = (i: number) => {
        if (pool.includes(previous[i])) return former.indexOf(previous[i]) < 4 ? 1 : 2;
        // Preserve a heavy hit if its partner lost repeatable damage.
        return TACTICS_MOVES[previous[i]].power && !TACTICS_MOVES[chosen[i]].power ? -1 : 0;
    };
    for (const i of [0, 1, 2, 3].sort((a, b) => priority(a) - priority(b))) {
        for (const id of [mapped[i], pool[1], ...pool]) {
            if (chosen.includes(id)) continue;
            const moves = [...chosen];
            moves[i] = id;
            const resolved = legal(moves);
            if (resolved) return resolved;
        }
    }
    return null;
}

/** Old saves and evolved forms safely start with their current species preset. */
export function rankedBuildForPet(pet: { id: string; templateId?: unknown; evolutionStage?: unknown; rarity?: unknown; rankedBuild?: unknown }): TacticsBuild | null {
    const speciesId = ownedTacticsSpeciesId(pet);
    if (!speciesId) return null;
    try {
        const saved = validateTacticsBuild(pet.rankedBuild);
        if (saved.speciesId === speciesId) return { ...saved, ownedPetId: pet.id };
    } catch {
        for (const element of formerPetElements(speciesId)) {
            const migrated = previousBuild(pet.rankedBuild, speciesId, element);
            if (migrated) return { ...migrated, ownedPetId: pet.id };
        }
    }
    return { ...tacticsPreset(speciesId), ownedPetId: pet.id };
}
