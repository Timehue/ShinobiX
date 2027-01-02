// Only these built-in species changed affinity. Keep the original values
// for saved companions, learned techniques and the established role budgets.
// New affinities come from the current catalog. Starters retain their forms.
export type PetAffinity = 'Fire' | 'Water' | 'Wind' | 'Earth' | 'Lightning';
type ElementChanges = Readonly<Partial<Record<string, PetAffinity>>>;

// Look up complete built-in names. Custom labels, trained power and
// cooldowns stay on the same ability IDs.
type Utility = readonly [species: string, old: string, current: string];
const names: Readonly<Partial<Record<string, Utility>>> = {
    'standard-1': ['Snow Rabbit', 'Sand Veil', 'Powder Veil'],
    'standard-9': ['Wild Boar', 'Sand Veil', 'Gale Veil'],
    'standard-21': ['Frost Cub', 'Sand Veil', 'Snow Veil'],
    'standard-33': ['Reed Heron', 'Sand Veil', 'Mist Veil'],
    'rare-1': ['Frost Hare', 'Sand Veil', 'Whiteout Veil'],
    'rare-5': ['Ironback Turtle', 'Sand Veil', 'Static Veil'],
    'rare-9': ['Bristle Boar', 'Sand Veil', 'Cinder Veil'],
    'rare-13': ['Steel Beetle', 'Frost Shackle', 'Magnetic Shackle'],
    'rare-21': ['Frostbite Cub', 'Sand Veil', 'Blizzard Veil'],
    'rare-25': ['Magma Hyena', 'Frost Shackle', 'Lava Snare'],
    'rare-29': ['Blaze Caracal', 'Frost Shackle', 'Cinder Snare'],
    'rare-33': ['Brine Cormorant', 'Sand Veil', 'Sea Mist'],
    'rare-37': ['Gust Tern', 'Frost Shackle', 'Headwind'],
    'rare-41': ['Surge Stoat', 'Frost Shackle', 'Static Snare'],
    'legendary-1': ['Tempest Hawk', 'Frost Shackle', 'Lightning Snare'],
    'legendary-17': ['Magma Behemoth', 'Frost Shackle', 'Molten Chains'],
    'legendary-21': ['Storm Roc', 'Frost Shackle', 'Gale Shackle'],
    'legendary-25': ['Storm Wyvern', 'Frost Shackle', 'Vortex Snare'],
};

// Some legacy attacks described a bite even on pets with a bill, a
// tentacle or a stone fist. The renderer uses these names for contact.
const strikes: Readonly<Partial<Record<string, readonly [species: string, current: string]>>> = {
    'legendary-1': ['Tempest Hawk', 'Thunder Talons'],
    'legendary-3': ['Spirit Deer', 'Spirit Antler'],
    'legendary-5': ['Azure Kirin', 'Rime Horn'],
    'legendary-6': ['Ember Phoenix', 'Cinder Talons'],
    'legendary-10': ['Void Raven', 'Midnight Peck'],
    'legendary-14': ['Ancient Crane', 'Jade Peck'],
    'legendary-16': ['Ash Garuda', 'Scorching Talons'],
    'legendary-17': ['Magma Behemoth', 'Furnace Horn'],
    'legendary-20': ['Abyss Kraken', 'Undertow Grasp'],
    'legendary-21': ['Storm Roc', 'Sky Talons'],
    'legendary-22': ['Tempest Pegasus', 'Gale Wing'],
    'legendary-27': ['Titan Golem', 'Quarry Fist'],
    'legendary-28': ['Granite Gargoyle', 'Basalt Claw'],
    'legendary-29': ['Verdant Treant', 'Root Fist'],
};

export function petTechniqueName(id: string, name: string, previous = false): string {
    const strike = Object.hasOwn(strikes, id) && strikes[id];
    if (strike) {
        const old = strike[0] + ' Fang Art';
        if (name === (previous ? strike[1] : old)) return previous ? old : strike[1];
    }
    const row = Object.hasOwn(names, id) && names[id];
    if (!row || name !== row[0] + ' ' + row[previous ? 2 : 1]) return name;
    return row[0] + ' ' + row[previous ? 1 : 2];
}
const original: ElementChanges = {
    'legendary-1': 'Wind', // Tempest Hawk
    'legendary-7': 'Earth', // Moon Serpent
    'legendary-13': 'Fire', // Armored Polar Bear
    'legendary-14': 'Wind', // Ancient Crane
    'legendary-25': 'Lightning', // Storm Wyvern
    'rare-3': 'Wind', // Sky Falcon
    'rare-5': 'Earth', // Ironback Turtle
    'rare-6': 'Fire', // Dune Viper
    'rare-7': 'Fire', // Ashwing Raven
    'rare-8': 'Water', // Azure Toad
    'rare-9': 'Earth', // Bristle Boar
    'rare-10': 'Wind', // Silver Owl
    'rare-16': 'Lightning', // Thorn Stag
    'rare-17': 'Wind', // Stormfin Gull
    'rare-20': 'Wind', // Bamboo Ape
    'rare-24': 'Lightning', // Young Direwolf
    'rare-38': 'Wind', // Squall Plover
    'standard-9': 'Earth', // Wild Boar
    'standard-10': 'Wind', // Pine Owl
    'standard-11': 'Fire', // Sand Snake
    'standard-12': 'Water', // Mist Ferret
    'standard-13': 'Lightning', // Iron Beetle
    'standard-14': 'Wind', // White Crane
    'standard-17': 'Wind', // Storm Gull
    'standard-18': 'Lightning', // Shadow Bat
    'standard-34': 'Water', // Marsh Eel
    'standard-36': 'Wind', // Dust Swift
    'standard-37': 'Wind', // Cliff Swallow
    'standard-46': 'Earth', // Moss Hedgehog
};

// Only the entries that differ from today's catalog belong in each map.
// This also supports saves from the first elemental art preview.
const firstDraft: ElementChanges = {
    'legendary-7': 'Fire', 'legendary-13': 'Fire', 'legendary-16': 'Earth', 'legendary-28': 'Wind',
    'rare-1': 'Wind', 'rare-4': 'Wind', 'rare-31': 'Wind', 'rare-39': 'Water',
    'rare-41': 'Water', 'rare-49': 'Water', 'standard-45': 'Water',
};

export function previousPetElement(id: string, version = 0): PetAffinity | undefined {
    const key = /^(?:standard|rare|legendary)-\d+(?=[:\-]|$)/.exec(id)?.[0];
    return key ? (version === 1 ? firstDraft : original)[key] : undefined;
}

export function formerPetElements(id: string): PetAffinity[] {
    const values = [previousPetElement(id), previousPetElement(id, 1)];
    return [...new Set(values.filter((element): element is PetAffinity => element !== undefined))];
}

// Frozen at the previous release. Only two slots changed per species.
// The move names let us find them in older, reordered and extended saves.
type HistoricMove = readonly [name: string, kind: string, power: number, rounds?: number];
type HistoricPair = readonly [special: HistoricMove, signature: HistoricMove];
const formerArts: Readonly<Record<string, Partial<Record<PetAffinity, HistoricPair>>>> = {
    standard: {
        Earth: [['Heavy Stone', 'crush', 40], ["Gaia's Feast", 'lifesteal', 90]],
        Wind: [['Whirling Daze', 'confuse', 40, 1], ['Gale Render', 'crush', 90]],
        Fire: [['Searing Mark', 'burn', 40, 2], ['Cinder Devour', 'lifesteal', 90]],
        Water: [['Frost Bite', 'freeze', 40, 1], ['Frost Shatter', 'crush', 90]],
        Lightning: [['Static Snap', 'stun', 40, 1], ['Thunderclap Sunder', 'crush', 90]],
    },
    rare: {
        Water: [['Frozen Lash', 'freeze', 60, 2], ['Glacier Breaker', 'crush', 112]],
        Wind: [['Cyclone Veil', 'confuse', 60, 2], ['Cyclone Render', 'crush', 112]],
        Earth: [['Boulder Press', 'crush', 65], ['Verdant Feast', 'lifesteal', 112]],
        Fire: [['Ember Lash', 'burn', 60, 2], ['Ember Communion', 'lifesteal', 112]],
        Lightning: [['Shock Sigil', 'stun', 60, 1], ['Voltaic Sunder', 'crush', 112]],
    },
    legendary: {
        Wind: [['Tempest Mirage', 'confuse', 72, 2], ['Tempest Sundering', 'crush', 132]],
        Earth: [['Mountain Crush', 'crush', 82], ['World Tree Feast', 'lifesteal', 132]],
        Fire: [['Pyre Burst', 'burn', 75, 2], ['Inferno Communion', 'lifesteal', 132]],
        Lightning: [['Thunderbreak', 'stun', 75, 1], ["Heaven's Sundering", 'crush', 132]],
    },
};

type PetRecord = {
    id?: unknown;
    origin?: unknown;
    rarity?: unknown;
    element?: unknown;
    jutsus?: unknown;
};

function oldPair(template: PetRecord, element: PetAffinity | undefined) {
    const id = String(template.id);
    return element && element !== template.element ? formerArts[id.split('-')[0]]?.[element] : undefined;
}

/** The special and signature are the two final catalog slots on the
 * affected tiers. Never use position to identify a player's trained move. */
function elementalPair(template: PetRecord): Record<string, unknown>[] | undefined {
    const kit = template.jutsus;
    if (!Array.isArray(kit) || kit.length < 2 || !kit.at(-1)?.signature) return;
    return kit.slice(-2);
}

/** Restore the former catalog values for historical normalization only. */
export function previousElementTemplate(template: Record<string, unknown>, from?: unknown): Record<string, unknown> {
    const id = String(template.id);
    const element = from == null ? previousPetElement(id) : formerPetElements(id).find(item => item === from);
    return restoreArts(withTechniqueNames(template, id, true), elementalPair(template), element);
}

function withTechniqueNames<T extends PetRecord>(pet: T, id: string, previous: boolean): T {
    if (!Array.isArray(pet.jutsus) || (!Object.hasOwn(names, id) && !Object.hasOwn(strikes, id))) return pet;
    let changed = false;
    const jutsus = pet.jutsus.map(move => {
        if (typeof move?.name !== 'string') return move;
        const name = petTechniqueName(id, move.name, previous);
        if (name === move.name) return move;
        changed = true;
        return { ...move, name };
    });
    return changed ? { ...pet, jutsus } : pet;
}

// A run may already be partly played when the draft changes. Its server
// seal (and the local copy for offline recovery) dates every shop and enemy.
// An unversioned run predates these affinity changes.
export const GAUNTLET_POOL_VERSION = 2;
export function gauntletTemplate<T extends PetRecord>(template: T, poolVersion: number | undefined): T {
    if (poolVersion === GAUNTLET_POOL_VERSION || !Array.isArray(template.jutsus) || template.jutsus.length < 2) return template;
    // The board pool stores the same final slots and omits the signature flag.
    const id = String(template.id);
    return restoreArts(withTechniqueNames(template, id, true), template.jutsus.slice(-2), previousPetElement(id, poolVersion));
}

function restoreArts<T extends PetRecord>(template: T, kit: Record<string, unknown>[] | undefined, element: PetAffinity | undefined): T {
    const old = oldPair(template, element);
    if (!old || !kit) return template;
    const jutsus = (template.jutsus as unknown[]).slice(0, -2);
    old.forEach(([name, kind, power, rounds], i) => {
        const move: Record<string, unknown> = { ...kit[i], name, kind, power };
        if (rounds && kit[1].signature) move.rounds = rounds;
        else delete move.rounds;
        jutsus.push(move);
    });
    return { ...template, element, jutsus };
}

/** Update an owned built-in at roster boundaries only. The former element
 * is the migration marker. Keep training above baseline, IDs, cooldowns,
 * player-only moves, growth and equipment. No writes to battle snapshots. */
export function alignOwnedPetElement<T extends PetRecord>(pet: T, template: PetRecord, ceiling: number): T {
    if (pet.origin === 'admin' || pet.rarity !== template.rarity || !template.element) return pet;
    const id = String(template.id);
    pet = withTechniqueNames(pet, id, false);
    if (pet.element === template.element) return pet;
    const prior = pet.element == null ? previousPetElement(id) : formerPetElements(id).find(item => item === pet.element);
    const old = oldPair(template, prior);
    if (!old) return pet;
    const pair = elementalPair(template);
    if (!pair) return pet;
    const result = { ...pet, element: template.element };
    if (Array.isArray(pet.jutsus)) {
        result.jutsus = pet.jutsus.map(raw => {
            const i = old.findIndex(([name, kind]) => raw?.name === name && (raw.kind == null || raw.kind === kind));
            if (i < 0 || !Number.isFinite(Number(raw.power))) return raw;
            const power = Math.min(ceiling, Number(pair[i].power) + Math.max(0, Number(raw.power) - old[i][2]));
            const next = { ...raw, ...pair[i], power, currentCooldown: raw.currentCooldown ?? 0 };
            if (pair[i].rounds === undefined) delete next.rounds;
            return next;
        });
    }
    return result;
}
