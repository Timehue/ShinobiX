// A wild animal's level belongs to the ground it feeds on, never to the companion
// that finds it. The server draws all five with the day's visit; the field guide,
// the hint over an animal and the fight itself read the same number.
import { FRONTIER_AREAS } from './first-pact-frontier.js';
import { journeyArea } from './first-pact-journey-world.js';
import { slotGroup, WILD_SLOTS } from './first-pact-meadows.js';
import { ELDER_LEVELS } from './first-pact-sky.js';

type Band = readonly [low: number, high: number];
/**
 * Levels above the district's first trainer. A road lists its three clearings, and
 * the one nearest its entrance is the gentlest.
 */
export const WILD_BANDS: Record<string, Band | readonly [Band, Band, Band]> = {
    'floodbell-road': [[0, 1], [1, 3], [2, 5]],
    'the-backwater': [1, 4],
    'bellfoot-sump': [4, 6],
    'bellfoot-pit': [6, 8],
    'tideline': [6, 9],
    'drowned-stores': [8, 11],

    'lanternwood-road': [[1, 3], [2, 5], [0, 2]],
    'charcoal-track': [0, 3],
    'root-stair': [2, 5],
    'lampblack-den': [4, 6],
    'owl-cellars': [5, 7],
    'root-stair-high': [6, 9],
    'owl-vaults': [8, 10],
    'lampblack-deep': [8, 11],
    'owl-roost': [10, 13],

    'reedglass-road': [[1, 3], [0, 2], [2, 5]],
    'lock-ladder': [0, 3],
    'reed-maze': [3, 6],
    'wheel-pit': [5, 7],
    'wheel-pit-gallery': [7, 9],
    'glasswater-grotto': [7, 9],
    'wheel-pit-sump': [10, 12],
    'glasswater-deep': [11, 13],

    'embervault-road': [[0, 2], [1, 3], [2, 5]],
    'spoil-road': [0, 3],
    'kiln-line': [3, 6],
    'deep-rail-head': [5, 7],
    'deep-wet-cut': [7, 9],
    'knockers-gallery': [8, 10],
    'deep-keeping': [9, 12],
    'knockers-rest': [11, 13],

    'saltwake-road': [[1, 3], [0, 2], [2, 5]],
    'breakwater': [0, 4],
    'wrack-flats': [2, 6],
    'chainlocker': [7, 9],
    'under-light': [9, 11],
    'chain-hold': [9, 12],
    'stormwell': [11, 13],

    'skyweir-road': [[0, 2], [1, 3], [2, 5]],
    'cornice-walk': [0, 4],
    'fold-track': [1, 5],
    'ice-stair-foot': [3, 5],
    'ice-stair-flight': [5, 7],
    'weir-vault': [6, 8],
    'ice-stair-head': [8, 11],
    'weir-vault-deep': [11, 13],

    'the-long-stair': [0, 3],
    'undercourt-stores': [2, 4],
    'undercourt-rows': [3, 5],
    'undercourt-count': [5, 7],
    'the-unfenced': [5, 8],
};

export type WildLevelVisit = {
    templates?: readonly string[]; rareSlots?: readonly number[];
    elders?: readonly number[]; levels?: readonly number[]; night?: boolean;
};

/** Level 100 is kept for the mythics. */
const HIGHEST = 99, MYTHIC_LEVEL = 100;
/** Levels a legendary stands above the ground it rests on. */
const LEGENDARY_LEVELS = 4;
/** After the tournament, an old veteran takes the calm last clearing of each earlier district. */
const VETERAN: Band = [92, 97], VETERAN_SLOT = WILD_SLOTS - 1, LAST_DISTRICT = 6;

const capped = (level: number) => Math.min(HIGHEST, level);
type Tier = 'standard' | 'rare' | 'legendary' | 'mythic';
function tierOf(slot: number, visit?: WildLevelVisit): Tier {
    const named = visit?.templates?.[slot]?.split('-')[0];
    if (named === 'mythic' || named === 'legendary' || named === 'rare' || named === 'standard') return named;
    return visit?.rareSlots?.includes(slot) ? 'rare' : 'standard';
}

/** Final low and high for one clearing, with the night bonus and without elders. */
export function wildBand(area: string, slot: number, night?: boolean): Band | undefined {
    const row = WILD_BANDS[area], place = journeyArea(area);
    if (!row || !place || !Number.isInteger(slot) || slot < 0 || slot >= WILD_SLOTS) return;
    const [low, high] = (typeof row[0] === 'number' ? row : row[slotGroup(slot)]) as Band;
    const look = FRONTIER_AREAS.get(area)?.look;
    const underground = look === 'cave' || look === 'ruin' || look === 'mine';
    // The first road stays gentle after dark.
    const base = 1 + 15 * place.district + (night && !underground ? place.district ? 2 : 1 : 0);
    return [capped(base + low), capped(base + high)];
}

/** Low and high across the whole area, for the guide heading. */
export function wildAreaBand(area: string, night?: boolean): Band | undefined {
    const bands = Array.from({ length: WILD_SLOTS }, (_, slot) => wildBand(area, slot, night)).filter(band => !!band);
    if (!bands.length) return;
    return [Math.min(...bands.map(band => band[0])), Math.max(...bands.map(band => band[1]))];
}

/** A great visitor has one level. It is drawn once a day, and the hour does not change it. */
function greatLevel(area: string, slot: number, tier: Tier) {
    if (tier === 'mythic') return MYTHIC_LEVEL;
    if (tier === 'legendary') return capped(wildBand(area, slot)![1] + LEGENDARY_LEVELS);
}

/** Draw all five. Called once per new day or night set. */
export function rollWildLevels(area: string, visit: WildLevelVisit,
    pick: (upperExclusive: number) => number, champion: boolean): number[] {
    const between = ([low, high]: Band) => low + pick(high - low + 1);
    const veteran = champion && (journeyArea(area)?.district ?? LAST_DISTRICT) < LAST_DISTRICT;
    return Array.from({ length: WILD_SLOTS }, (_, slot) => {
        const band = wildBand(area, slot, visit.night);
        if (!band) throw new Error(area + ' has no wild levels');
        const tier = tierOf(slot, visit), great = greatLevel(area, slot, tier);
        if (great) return great;
        if (veteran && slot === VETERAN_SLOT) return between(VETERAN);
        const level = between(tier === 'rare' ? [Math.max(band[0], band[1] - 1), band[1]] : band);
        return capped(level + (visit.elders?.includes(slot) ? ELDER_LEVELS : 0));
    });
}

/**
 * The level on show. Sets drawn before levels were stored use the middle of the
 * band, so the server and the map agree on those too.
 */
export function wildSlotLevel(area: string, slot: number, visit?: WildLevelVisit): number | undefined {
    const band = wildBand(area, slot, visit?.night);
    if (!band) return;
    const stored = visit?.levels?.[slot];
    if (Number.isInteger(stored) && stored! >= 1 && stored! <= MYTHIC_LEVEL) return stored;
    const tier = tierOf(slot, visit);
    return greatLevel(area, slot, tier)
        ?? capped((tier === 'rare' ? band[1] : Math.floor((band[0] + band[1]) / 2)) + (visit?.elders?.includes(slot) ? ELDER_LEVELS : 0));
}

const groveLevels: Record<Tier, number> = { standard: 96, rare: 97, legendary: HIGHEST, mythic: MYTHIC_LEVEL };
/** The Cedar House clearing, from the species' rarity. */
export function groveWildLevel(template: string): number {
    return groveLevels[tierOf(0, { templates: [template] })];
}
