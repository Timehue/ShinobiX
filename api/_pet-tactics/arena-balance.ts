import { petBattleChannels } from '../../shared/pet-battle-stats.js';
import { KIND_FX, type ShowdownMove, type ShowdownPet } from '../_pet-showdown/engine.js';
import { petJutsuPowerCeil, petStatCeil } from '../_pet-stat-ceil.js';
import { resolvePetTemplateId } from '../pet/_owned-pet.js';

// Percentage points applied once at team selection in ranked and sparring.
// The underlying ruleset already gives higher tiers a damage advantage on
// both sides of a hit. Narrow that gap without replacing the owner's levels,
// training or kit. Reproduce the comparison with showdown-balance --arena.
type Points = Readonly<Record<string, number>>;
// These offsets also act on the higher base stats of rarer wild pets.
// Keep a small edge at each step, below the effect of a favorable element.
const rarity: Points = { standard: 16, rare: 1, legendary: -7.5, mythic: -16 };
const role: Points = { assassin: 4, tracker: 2, sage: -3, defender: -3 };
const element: Points = { Wind: -2, Fire: -2, Water: 2, Lightning: 2 };
const species: Points = {
    'legendary-1': -3, 'legendary-4': 5, 'legendary-14': 3, 'legendary-16': 4,
    'legendary-18': -4, 'legendary-27': 1, 'mythic-1': -2,
    'mythic-3': 4, 'mythic-4': -2, 'mythic-5': 3, 'mythic-7': -2,
    'mythic-8': -2, 'mythic-9': 4, 'mythic-10': 3, 'mythic-14': 3,
    'rare-4': -4, 'rare-6': 3, 'rare-7': 2, 'rare-9': 2,
    'rare-10': 1, 'rare-14': 1, 'rare-15': 1, 'rare-16': 3, 'rare-20': 1,
    'rare-21': 2, 'rare-22': 3, 'rare-23': 1, 'rare-24': 3,
    'rare-26': 3, 'rare-43': 2, 'rare-45': 2, 'rare-46': -5,
    'rare-47': 1, 'standard-0': -2, 'standard-1': 1, 'standard-5': 3,
    'standard-6': 3, 'standard-7': 1, 'standard-8': -2, 'standard-10': 2,
    'standard-11': 6, 'standard-12': -2, 'standard-14': 2,
    'standard-19': 4, 'standard-21': 1, 'standard-23': 8, 'standard-26': 2, 'standard-32': -2,
    'standard-33': 1, 'standard-35': -1, 'standard-39': -1, 'standard-42': 2, 'standard-45': 1,
    'standard-47': 5,
};

// Starter stages have individual base stats. A flat change at a rarity
// boundary can take points away when the pet evolves. Use totals for the
// three stages, checked across the same earned training allocations.
type Adjustment = readonly [hp: number, attack: number, defense: number, power: number, speed?: number];
const starters: Readonly<Record<string, Adjustment>> = {
    'starter-earth': [-2, 4, -8, -4, 18],
    'starter-earth-r': [-8, -11, -14, -7, -3],
    'starter-earth-l': [-11, -17, -15, -10, -7],
    'starter-water': [-4, 3, -3, -3, 11],
    'starter-water-r': [-10, -11, -12, -6],
    'starter-water-l': [-13, -16, -14, -9, -5],
    'starter-fire': [10, 4, 9, 4, 8],
    'starter-fire-r': [-1, -3, -7, 1],
    'starter-fire-l': [-7, -5, -11, -2, -1],
    'starter-lightning': [16, 6, 21, 10, 12],
    'starter-lightning-r': [4, 0, 2, 7, 4],
    'starter-lightning-l': [-3, -1, -4, 3],
    'starter-wind': [4, 5, 8, 7, 3],
    'starter-wind-r': [-5, -5, -6, 4],
    'starter-wind-l': [-10, -9, -9, 1, -1],
};

// Damage divides the attacker's tier by the defender's. Keep each
// evolution a gain without adding a second full rarity jump. Before
// the level 10 attacks unlock, the early HP bonus carries more weight.
function starterTier(id: string, level: number): number | undefined {
    if (!Object.hasOwn(starters, id)) return undefined;
    if (id.endsWith('-l')) return 1.06;
    if (id.endsWith('-r')) return 1.05;
    return level < 10 ? 1.02 : 1.04;
}

// While a novice has few attacks, compensate in HP. One point here
// represents one HP every five levels below 50. Fade at most one HP
// per level, with no change to earned growth or stored stats.
const earlyHp: Points = {
    assassin: 4, sage: -3, tracker: 1, defender: -1,
    Earth: 2, Water: -1, standard: -1, mythic: 1,
    rare: 1, 'starter-wind': 4, 'starter-water': 8, 'starter-earth': 4, 'legendary-28': 4,
    'legendary-21': -3, 'standard-4': -2, 'rare-47': 2, 'legendary-8': 3,
    'legendary-16': -3, 'rare-48': 2, 'standard-15': -1,
    // The four veil trackers unlock elemental attacks at 10 and signatures at 20.
    // Support their opening HP while those attacks come online.
    'standard-1': 1, 'standard-21': 1, 'standard-33': 1, 'standard-45': 1,
    'mythic-0': -1, 'mythic-3': -2,
    // Before signatures, Night Panther can combine Mark with Crush
    // while Mossback Toad relies on Mend. The role and element bonuses
    // already put the panther two points above the five-point limit.
    'rare-2': -4, 'rare-19': 2,
};

// Cross-trained damaging moves use common base values. Their scaling
// differs from the pet's own named abilities and its signature.
const lessons: Points = {
    mythic: 11, sage: 3, defender: -2, Earth: 6, Water: -1,
    Lightning: 1, assassin: 2, tracker: 2,
    'mythic-1': 4, 'mythic-3': 3, 'mythic-7': 3, 'mythic-8': 8,
    // Preserve Worldroot's existing strength when training Earth moves.
    'mythic-9': -5, 'mythic-5': -5, 'mythic-10': -3,
    // The lion and gargoyle lose Crush on both presets. Keep their
    // personal attacks at their original power.
    'legendary-8': 13, 'legendary-28': 8,
    'legendary-16': -5,
    'rare-19': 2, 'rare-38': 6, 'standard-2': 4, 'standard-11': -3, 'standard-39': -2,
    // Let the first water stage close the gap. The same lesson must
    // still gain or retain its power at the next evolution.
    'starter-water': 5, 'starter-water-r': 4, 'starter-water-l': 4,
    // Breaker rounds twice. These totals retain its power at both evolutions.
    'starter-lightning': -10, 'starter-lightning-r': -10, 'starter-lightning-l': -10,
};

function points(table: Points, key: string): number {
    return Object.hasOwn(table, key) ? table[key] : 0;
}

function adjustment(pet: ShowdownPet, id: string): Adjustment {
    if (Object.hasOwn(starters, id)) return starters[id];
    const value = points(rarity, pet.rarity) + points(role, pet.role)
        + points(element, pet.element) + points(species, id);
    return [value, value, value, value];
}

function scale(value: number, percent: number, cap: number, add = 0) {
    return Math.min(cap, Math.max(1, Math.round(value * (100 + percent) / 100 + add)));
}

/** Called once for a new ranked or sparring team.
 * Retained rooms replay their saved numbers without calling this again. */
export function balanceArenaPet(pet: ShowdownPet): ShowdownPet {
    // Resolve older timestamped and cloned ids before adding the seat prefix.
    const id = resolvePetTemplateId({ templateId: pet.templateId, id: pet.id }) ?? '';
    const [hp, offense, guard, power, agility = 0] = adjustment(pet, id);
    const total = (table: Points) => points(table, pet.role) + points(table, pet.rarity) + points(table, pet.element);
    const slope = Math.min(5, Math.max(-5, total(earlyHp) + points(earlyHp, id)));
    const bonus = Math.round(slope * Math.max(0, 50 - pet.level) / 5);
    const maxHp = scale(pet.maxHp, hp, petStatCeil(pet.rarity, 'hp'), bonus);
    const attack = scale(pet.attack, offense, petStatCeil(pet.rarity, 'attack'));
    const defense = scale(pet.defense, guard, petStatCeil(pet.rarity, 'defense'));
    const speed = scale(pet.speed, agility, petStatCeil(pet.rarity, 'speed'));
    const cap = petJutsuPowerCeil(pet.rarity);
    // A damaging lesson can also inflict a condition. Leave its cost,
    // priority, cooldown and condition intact, along with pure support.
    // Earth trackers fall behind with either preset. This applies to their
    // learned attacks without raising the power of their personal moves.
    const trackerLesson = pet.role === 'tracker' && pet.element === 'Earth' ? 8 : 0;
    const learnedPower = total(lessons) + points(lessons, id) + trackerLesson;
    const move = (m: ShowdownMove): ShowdownMove => {
        if (!KIND_FX[m.kind]?.mult || m.power <= 0) return m;
        // A shared lesson's id starts with technique:tier. A native move
        // starts with species:technique:tier. Tackle has its own stable id.
        const learned = /^[^:]+:(?:basic|utility|advanced)(?::|$)/.test(m.abilityId ?? '');
        // Breaker and Pulse cost the same in Arena. Narrow Breaker's
        // physical power advantage across all five elements. Personal
        // moves with similar names keep their own scaling.
        const breaker = /^[^:]+-breaker:advanced(?::|$)/.test(m.abilityId ?? '');
        // Start Crush lower at level 10, then restore full power by the
        // signature unlock at 20. Sages already average close to 50% wins
        // with this attack before signatures.
        const crush = m.kind === 'crush' && m.unlockLevel === 10 && pet.role !== 'sage'
            && pet.level >= 10 && pet.level < 20 ? 12 * ((20 - pet.level) / 10) : 0;
        // Apply the final percentage to the scaled, rounded value so
        // retaining the same lesson through evolution cannot weaken it.
        const adjusted = scale(m.power, power + (learned ? learnedPower : 0) - crush, cap);
        return { ...m, power: breaker ? scale(adjusted, -12, cap) : adjusted };
    };
    const arenaTierStat = starterTier(id, pet.level);
    return {
        ...pet, hp: maxHp, maxHp, attack, defense, speed,
        ...(arenaTierStat === undefined ? {} : { arenaTierStat }),
        ...petBattleChannels({ attack, defense, role: pet.role }),
        moves: pet.moves.map(move), signatureMove: move(pet.signatureMove),
    };
}
