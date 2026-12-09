/** A level-100 player who has finished preparing, for the PvE balance sims.
 *
 * `storySquad` (tower-story-balance-sim.ts) is a lighter progression fixture: a
 * starter bloodline, six jutsu, one weapon tag, no relic and no items. Its sealed
 * results are pinned by other tests, so it stays as it is. This fixture is the
 * endgame player the owner asked the Coast expedition numbers to use (2026-12-08):
 *
 *  - a forged A-rank bloodline, the stronger of the school's two archetypes;
 *  - 15 equipped jutsu (the supporter loadout), a mix of 60-AP hits and 40-AP
 *    utilities, picked by one rule for every school (see `loadoutFillers`), in
 *    two builds: `best` (mastery 50) and `typical` (mastery 40, where lessons stop);
 *  - a named weapon with two average tags, and Legendary named armour;
 *  - the school's relic;
 *  - a full pouch: shuriken, attack and defence pills, smoke bombs, potions.
 *
 * Every fighter is a real save sealed through `sealTowerFighter` and
 * `sealTowerItemCharges`, the same path an expedition fight uses, so the
 * server's own ownership and cap rules decide what reaches the fight.
 */
import { maxHpForLevel, maxChakraForLevel, maxStaminaForLevel, earnedForLevel, rankFromLevel, STAT_KEYS, type Stats } from '../api/_xp-engine.js';
import { statCapForLevel } from '../api/combat-core/formulas.js';
import type { SquadMemberInput } from '../api/towers/_encounter.js';
import { sealTowerFighter, sealTowerItemCharges } from '../api/towers/_seal.js';
import { JUTSU_CATALOG } from '../api/pvp/_jutsu-catalog.js';
import { ITEM_CATALOG } from '../api/pvp/_item-catalog.js';
import { effectiveItemLevelReq } from '../shared/item-level-gate.js';
import { buildNamedItem } from '../api/craft/_named.js';
import { NPC_KIT_COUNTS } from '../api/_npc-kit.js';
import { createCharacter } from '../shinobij.client/src/lib/create-character.js';
import { ARCHETYPES, sealPlayerBloodlineKit, type Archetype } from './pvp-level-balance-sim.js';
import { v2JutsuCosts } from '../api/_combat-resources.js';

export type EndgameSchool = 'Ninjutsu' | 'Taijutsu' | 'Genjutsu' | 'Bukijutsu';
export type EndgameJutsuBuild = 'best' | 'typical';
export const ENDGAME_SCHOOLS: readonly EndgameSchool[] = ['Ninjutsu', 'Taijutsu', 'Genjutsu', 'Bukijutsu'];
export const ENDGAME_LEVEL = 100;
export const ENDGAME_LOADOUT = 15;

/** The two A-rank archetypes the PvP balance sim forges for each school. Any
 * archetype may be passed to `endgameSave`; it is forged as the given school. */
export const ENDGAME_ARCHETYPES: Record<EndgameSchool, readonly [Archetype, Archetype]> = {
    Ninjutsu: ['Burst', 'Ground'],
    Genjutsu: ['Sustain', 'Control'],
    Taijutsu: ['Prevention', 'Tempo'],
    Bukijutsu: ['Disruption', 'Counter'],
};

/** The strongest A-rank kit in PvE for every school, measured 2026-12-08 by
 * forging all eight kit designs as each school (solo Coast expeditions,
 * Infamy 4): Sustain won for all four, the only kit that heals itself. */
export const ENDGAME_STRONGEST_ARCHETYPE: Archetype = 'Sustain';

export const ENDGAME_RELICS: Record<EndgameSchool, string> = {
    Ninjutsu: 'relic-fivefold-chakra-seal',
    Taijutsu: 'relic-conquerors-war-seal',
    Bukijutsu: 'relic-duelists-red-cord',
    Genjutsu: 'relic-mirror-mask-shard',
};

/** The pouch slots and the counts the prepared NPC kit carries. */
export const ENDGAME_POUCH = {
    thrown: 'thrown-shuriken',
    item1: 'item-attack-pill',
    item2: 'item-defense-pill',
    item3: 'item-smoke-bomb',
    potion: 'potion-rejuvenation',
} as const;

const PREFIX: Record<EndgameSchool, string> = { Ninjutsu: 'nin', Genjutsu: 'gen', Taijutsu: 'tai', Bukijutsu: 'buki' };

type CatalogJutsu = { id: string; ap: number; effectPower: number; type?: string; method?: string; target?: string; tags?: Array<{ name: string; percent?: number }> };

/** PvE value of a tag on a damaging hit. Party damage amps and damage over time
 * rank first; sustain next; tags that only matter against a player rank last. */
const HIT_TAG_VALUE: Record<string, number> = {
    'Increase Damage Taken': 6, 'Increase Damage Given': 5, Ignition: 5, Wound: 4, Poison: 4,
    Siphon: 3, Lifesteal: 3, Drain: 2, 'Decrease Damage Given': 2, Recoil: 1, Reflect: 1,
};
/** PvE value of a 40-AP utility's tags. */
const UTILITY_TAG_VALUE: Record<string, number> = {
    'Increase Damage Given': 6, 'Increase Generals': 5, 'Decrease Damage Taken': 5, Shield: 4,
    'Increase Damage Taken': 4, Lifesteal: 3, 'Increase Heal': 2, Absorb: 3, Reflect: 2,
    'Decrease Damage Given': 3, Ignition: 2, Poison: 2, Drain: 1, Recoil: 1,
};

function tagScore(jutsu: CatalogJutsu, values: Record<string, number>): number {
    return (jutsu.tags ?? []).reduce((sum, tag) => sum + (values[tag.name] ?? 0) * Math.max(10, Number(tag.percent ?? 30)) / 30, 0);
}

const SUSTAIN = ['Lifesteal', 'Drain', 'Siphon'];
const has = (jutsu: CatalogJutsu, names: readonly string[]) => (jutsu.tags ?? []).some((tag) => names.includes(tag.name));

/** One rule for every school, so no school is helped by which slot numbers
 * happen to carry which tags. The 60-AP hits: two that heal the caster
 * (Lifesteal, Drain or Siphon), the rest by PvE value. The 40-AP utilities, in
 * this order: two that heal the caster, one damage boost (Increase Damage Given
 * or Increase Generals), one guard (Decrease Damage Taken, Shield or Absorb),
 * then the best of the rest. Utilities come from the school and the shared
 * "any" set, as a player may equip. Roughly nine hits in the 15 slots. */
function loadoutFillers(school: EndgameSchool, count: number, bloodlineHits: number): string[] {
    const p = PREFIX[school];
    const all = Object.values(JUTSU_CATALOG) as CatalogJutsu[];
    const byScore = (values: Record<string, number>, aoe = 0) => (a: CatalogJutsu, b: CatalogJutsu) =>
        tagScore(b, values) + (b.method === 'AOE_BURST' ? aoe : 0) - tagScore(a, values) - (a.method === 'AOE_BURST' ? aoe : 0)
        || a.id.localeCompare(b.id);
    const hits = all.filter((j) => j.id.startsWith(`starter-${p}-`) && j.ap === 60 && j.effectPower > 0).sort(byScore(HIT_TAG_VALUE, 2));
    const utilities = all.filter((j) => (j.id.startsWith(`starter-${p}-`) || j.id.startsWith('starter-any-')) && j.ap === 40)
        .sort(byScore(UTILITY_TAG_VALUE));
    const hitCount = Math.max(0, Math.min(count, 9 - bloodlineHits));
    const take = (pool: CatalogJutsu[], picked: string[], n: number, filter: (j: CatalogJutsu) => boolean) => {
        for (const jutsu of pool) {
            if (picked.length >= n) break;
            if (!picked.includes(jutsu.id) && filter(jutsu)) picked.push(jutsu.id);
        }
    };
    const pickedHits: string[] = [];
    take(hits, pickedHits, Math.min(2, hitCount), (j) => has(j, SUSTAIN));
    take(hits, pickedHits, hitCount, () => true);
    const utilityCount = count - pickedHits.length;
    const pickedUtilities: string[] = [];
    const lifestealFirst = [...utilities].sort((a, b) => Number(has(b, ['Lifesteal'])) - Number(has(a, ['Lifesteal'])));
    take(lifestealFirst, pickedUtilities, Math.min(2, utilityCount), (j) => has(j, SUSTAIN));
    take(utilities, pickedUtilities, Math.min(pickedUtilities.length + 1, utilityCount), (j) => has(j, ['Increase Damage Given', 'Increase Generals']));
    take(utilities, pickedUtilities, Math.min(pickedUtilities.length + 1, utilityCount), (j) => has(j, ['Decrease Damage Taken', 'Shield', 'Absorb']));
    take(utilities, pickedUtilities, utilityCount, () => true);
    return [...pickedHits, ...pickedUtilities];
}

export type EndgameFighterOptions = {
    school: EndgameSchool;
    archetype?: Archetype;
    build?: EndgameJutsuBuild;
    index?: number;
};

/** Spend the level's earned points the way a finished player does: the school's
 * offence and defence first, then the four generals, then the other schools'
 * defences and offences. Every stat starts at 10 and stops at the rank cap; the
 * shortfall (29,000 points cannot cap all 12 stats) lands on an off-school offence,
 * which the named gear's offence bonus tops up anyway. */
export function endgameStats(school: EndgameSchool, level = ENDGAME_LEVEL): Stats {
    const stats = Object.fromEntries(STAT_KEYS.map((key) => [key, 10])) as Stats;
    const cap = statCapForLevel(level);
    const own = school.toLowerCase();
    const others = ENDGAME_SCHOOLS.filter((other) => other !== school).map((other) => other.toLowerCase());
    const order = [`${own}Offense`, `${own}Defense`, 'strength', 'speed', 'intelligence', 'willpower',
        ...others.map((other) => `${other}Defense`), ...others.map((other) => `${other}Offense`)] as Array<keyof Stats>;
    if (order.length !== STAT_KEYS.length || new Set(order).size !== STAT_KEYS.length) throw new Error('Endgame stat order must cover every stat once');
    let remaining = earnedForLevel(level);
    for (const key of order) {
        const points = Math.min(remaining, cap - stats[key]);
        stats[key] += points; remaining -= points;
    }
    return stats;
}

/** The unsealed save, for tests that check what the fixture claims. */
export function endgameSave(options: EndgameFighterOptions): { character: Record<string, unknown>; save: Record<string, unknown> } {
    const { school, build = 'best', index = 0 } = options;
    const archetype = options.archetype ?? ENDGAME_STRONGEST_ARCHETYPE;
    if (!ARCHETYPES.includes(archetype)) throw new Error(`Unknown archetype ${archetype}`);
    const level = ENDGAME_LEVEL;
    // A forged jutsu's school is the player's choice, so any of the eight kit
    // designs can be forged as this school's: retype its damage techniques and
    // reprice them for the school's resource, as the forge would.
    const kit = sealPlayerBloodlineKit(archetype, 'A Rank', level).map((jutsu) => {
        if (jutsu.type === 'Any' || jutsu.type === school) return jutsu;
        const retyped = { ...jutsu, type: school };
        return { ...retyped, ...v2JutsuCosts(retyped, level, school) };
    });
    const bloodline = { id: `forged-${archetype.toLowerCase()}`, name: `Forged ${archetype}`, rank: 'A Rank', jutsus: kit };
    const fillerCount = ENDGAME_LOADOUT - kit.length;
    // Both builds hold the same picks; the typical player has not finished mastering them.
    const fillers = loadoutFillers(school, fillerCount, kit.filter((j) => Number(j.effectPower) > 0).length);
    for (const id of fillers) if (!JUTSU_CATALOG[id]) throw new Error(`Missing catalog jutsu ${id}`);
    const equipped = [...kit.map((j) => String(j.id)), ...fillers];

    const weapon = buildNamedItem({ kind: 'weapon', ep: 25.5, range: 4, offenseVal: 174,
        tags: [{ name: 'Increase Damage Given', percent: 17 }, { name: 'Decrease Damage Taken', percent: 17 }] }, 'Endgame Blade', '');
    weapon.id = `named-weapon-0000000000004000800000000000${String(10 + index).padStart(4, '0')}`;
    const creatorItems: Array<Record<string, unknown>> = [weapon];
    const equipment: Record<string, string> = { hand: weapon.id, relic: ENDGAME_RELICS[school], ...ENDGAME_POUCH };
    for (const [slotIndex, slot] of (['head', 'body', 'waist', 'legs', 'feet', 'hand'] as const).entries()) {
        const armor = buildNamedItem({ kind: 'armor', slot, armorQuality: 'Legendary', offenseVal: slot === 'hand' ? 75 : 30,
            defenseVal: 30, special: { kind: 'Increase Damage', bonusKey: 'damagePercent', value: 1.13 } }, `Endgame ${slot}`, '');
        armor.id = `named-armor-000000000000400080000000${String(10 + index).padStart(4, '0')}000${slotIndex + 1}`;
        creatorItems.push(armor);
        equipment[slot === 'hand' ? 'gloves' : slot] = armor.id;
    }
    for (const id of Object.values(equipment)) {
        const item = ITEM_CATALOG[id] ?? creatorItems.find((candidate) => candidate.id === id);
        if (!item || effectiveItemLevelReq(item) > level) throw new Error(`Illegal endgame gear ${id}`);
    }

    const name = `Endgame ${school} ${index}`;
    const raw = createCharacter(name, 'Ashen Leaf', school, 'none') as unknown as Record<string, unknown>;
    const pouch = [
        { itemId: ENDGAME_POUCH.thrown, count: NPC_KIT_COUNTS['thrown-shuriken'] ?? 5 },
        { itemId: ENDGAME_POUCH.item1, count: NPC_KIT_COUNTS['item-attack-pill'] ?? 3 },
        { itemId: ENDGAME_POUCH.item2, count: NPC_KIT_COUNTS['item-defense-pill'] ?? 3 },
        { itemId: ENDGAME_POUCH.item3, count: NPC_KIT_COUNTS['item-smoke-bomb'] ?? 2 },
        { itemId: ENDGAME_POUCH.potion, count: NPC_KIT_COUNTS['potion-rejuvenation'] ?? 2 },
    ];
    Object.assign(raw, {
        level, rankTitle: rankFromLevel(level), stats: endgameStats(school, level),
        earnedStatPoints: earnedForLevel(level), unspentStats: 0, examsPassed: ['genin', 'chunin', 'jonin'],
        maxHp: maxHpForLevel(level), maxChakra: maxChakraForLevel(level), maxStamina: maxStaminaForLevel(level),
        patreon: { active: true, tier: 'Shinobi Supporter' },
        equippedBloodlineId: bloodline.id,
        equippedJutsuIds: equipped,
        jutsuMastery: equipped.map((jutsuId) => ({ jutsuId, level: build === 'best' ? 50 : 40, xp: 0 })),
        elements: ['Fire', 'Water', 'Wind', 'Earth', 'Lightning'],
        equipment,
        inventory: [...(raw.inventory as string[] ?? []), ...Object.values(equipment).filter((id) => !Object.values(ENDGAME_POUCH).includes(id as never))],
        itemStacks: pouch,
    });
    return { character: raw, save: { character: raw, savedBloodlines: [bloodline], creatorItems } };
}

/** One sealed squad member, exactly as an expedition fight would receive it. */
export function endgameFighter(options: EndgameFighterOptions): SquadMemberInput {
    const index = options.index ?? 0;
    const { character, save } = endgameSave(options);
    return {
        id: `sq-${index}`, name: String(character.name), ownerSlug: `endgame-${index}`, ai: false,
        character: sealTowerFighter(character, save, {}, null),
        itemCharges: sealTowerItemCharges(character),
    };
}

/** A party: one school for everyone, or `mixed` (Taijutsu, Ninjutsu, Bukijutsu, Genjutsu in turn). */
export function endgameSquad(size: number, composition: EndgameSchool | 'mixed', build: EndgameJutsuBuild = 'best',
    archetypes: Partial<Record<EndgameSchool, Archetype>> = {}): SquadMemberInput[] {
    const order: EndgameSchool[] = ['Taijutsu', 'Ninjutsu', 'Bukijutsu', 'Genjutsu'];
    return Array.from({ length: size }, (_, index) => {
        const school = composition === 'mixed' ? order[index % order.length]! : composition;
        return endgameFighter({ school, archetype: archetypes[school], build, index });
    });
}
