/**
 * Gear Schematics: every number a schematic build rolls, in one place
 * (docs/plans/gear-schematics-plan.md, Part B). The build endpoint rolls from
 * these tables and the shop's odds display reads the same tables, so the odds a
 * player is shown are the odds the server uses.
 *
 * All ranges are inclusive and every draw is uniform over whole steps. Keep it
 * that way: legendary and mythic schematics are sold for Fate Shards, so the
 * odds are disclosed before purchase and must be exact.
 *
 * The numbers are the owner-review proposals from the plan (C4). Change them
 * here and nowhere else.
 */

export const SCHEMATIC_TIERS = ['rare', 'epic', 'legendary', 'mythic'] as const;
export type SchematicTier = typeof SCHEMATIC_TIERS[number];
export type SchematicKind = 'weapon' | 'armor';

/** Level needed to build, and to use what was built. Matches RARITY_LEVEL_FLOOR. */
export const SCHEMATIC_LEVEL: Readonly<Record<SchematicTier, number>> = { rare: 30, epic: 50, legendary: 65, mythic: 80 };

/** There is no mythic armor in the game, so no mythic armor schematic. */
export const SCHEMATIC_KINDS: Readonly<Record<SchematicTier, readonly SchematicKind[]>> = {
    rare: ['weapon', 'armor'], epic: ['weapon', 'armor'], legendary: ['weapon', 'armor'], mythic: ['weapon'],
};

type Range = { readonly min: number; readonly max: number };

// ── Weapons ────────────────────────────────────────────────────────────────

export const SCHEMATIC_WEAPON_STATS = ['ninjutsuOffense', 'taijutsuOffense', 'bukijutsuOffense', 'genjutsuOffense'] as const;
export type SchematicWeaponStat = typeof SCHEMATIC_WEAPON_STATS[number];
export const SCHEMATIC_WEAPON_RANGES = [3, 4, 5] as const;

/**
 * One effect a tier can roll, and the built-in weapons whose art and name the
 * rolled piece takes (owner ruling: "if it rolls absorb it'll look like the
 * absorb weapon"). `effect` is spelled exactly as the catalog's `weaponEffect`.
 */
export type SchematicWeaponEffect = { readonly effect: string; readonly looks: readonly string[] };

export type SchematicWeaponTable = {
    /** Fixed, so the gear step ladder keeps its meaning and a rolled rare never beats an epic. */
    readonly ep: number;
    readonly percent: Range;
    /** Flat Shield amount; only tiers that can roll Shield have one. */
    readonly shield: Range | null;
    readonly offense: Range;
    readonly effects: readonly SchematicWeaponEffect[];
};

export const SCHEMATIC_WEAPONS: Readonly<Record<SchematicTier, SchematicWeaponTable>> = {
    rare: {
        ep: 17, percent: { min: 12, max: 18 }, shield: null, offense: { min: 80, max: 92 },
        effects: [
            { effect: 'Increase Damage Given', looks: ['mistfang-tanto'] },
            { effect: 'Decrease Damage Taken', looks: ['ashen-leaf-saber'] },
            { effect: 'Decrease Damage Given', looks: ['riverbone-spear'] },
            { effect: 'Increase Damage Taken', looks: ['iron-fang-knuckles'] },
            { effect: 'Wound', looks: ['blue-thread-dagger'] },
        ],
    },
    epic: {
        ep: 19, percent: { min: 17, max: 23 }, shield: null, offense: { min: 110, max: 124 },
        effects: [
            { effect: 'Increase Damage Given', looks: ['ashglass-katana'] },
            { effect: 'Decrease Damage Taken', looks: ['stormcoil-kusarigama'] },
            { effect: 'Decrease Damage Given', looks: ['frostbite-cleaver'] },
            { effect: 'Increase Damage Taken', looks: ['moonshadow-needleblade'] },
            { effect: 'Wound', looks: ['spirit-leech-wakizashi'] },
        ],
    },
    legendary: {
        ep: 22, percent: { min: 26, max: 34 }, shield: { min: 250, max: 350 }, offense: { min: 124, max: 138 },
        effects: [
            { effect: 'Absorb', looks: ['elderbranch-katana'] },
            { effect: 'Reflect', looks: ['tempest-fang-blade'] },
            { effect: 'Shield', looks: ['frostfang-oathblade'] },
            { effect: 'Lifesteal', looks: ['black-lotus-dagger', 'embercoil-scythe'] },
        ],
    },
    mythic: {
        ep: 25, percent: { min: 30, max: 35 }, shield: { min: 350, max: 400 }, offense: { min: 154, max: 170 },
        effects: [
            { effect: 'Absorb', looks: ['ashen-dragon-katana'] },
            { effect: 'Reflect', looks: ['worldsplitter-katana'] },
            { effect: 'Shield', looks: ['glacier-king-cleaver'] },
            { effect: 'Lifesteal', looks: ['eclipse-fang-dagger', 'void-leech-nodachi'] },
        ],
    },
};

// ── Armor ──────────────────────────────────────────────────────────────────

export type SchematicArmorTier = Exclude<SchematicTier, 'mythic'>;
/** Equipment slots as the catalog spells them. Gloves are worn in `hand`. */
export const SCHEMATIC_ARMOR_SLOTS = ['head', 'body', 'waist', 'legs', 'feet', 'hand'] as const;
export type SchematicArmorSlot = typeof SCHEMATIC_ARMOR_SLOTS[number];
type SlotLooks = Readonly<Partial<Record<SchematicArmorSlot, string>>>;

/**
 * A special legendary armor can roll. The special picks the set and the slot
 * picks the piece. `step` is the size of one roll step, so a percent special
 * rolls whole hundredths and the odds stay exact.
 */
export type SchematicArmorSpecial = {
    readonly kind: string;
    readonly bonusKey: 'damagePercent' | 'absorbPercent' | 'lifeStealPercent' | 'shield' | 'reflectPercent' | 'pveDamagePercent';
    readonly range: Range;
    readonly step: number;
    /** Never rolled at random; only an Inscribed schematic gives it. */
    readonly inscribedOnly?: boolean;
    readonly looks: SlotLooks;
};

export type SchematicArmorTable = {
    /** Percent of damage reduced, stored as `armorReduction`. One in three each. Gloves never carry it. */
    readonly protection: readonly number[];
    /** Every offense and defense stat gets the same roll. */
    readonly stats: Range;
    /** Gloves roll their offense here and their defense on `stats`. */
    readonly gloveOffense: Range | null;
    readonly armorQuality: 'Rare' | 'Elite' | 'Legendary';
    /** Tiers without a special have one set of art: the slot alone picks the piece. */
    readonly looks: SlotLooks;
    readonly specials: readonly SchematicArmorSpecial[];
};

const set = (prefix: string, head: string, hand: string | null): SlotLooks => ({
    head: `${prefix}-${head}`, body: `${prefix}-chest`, waist: `${prefix}-waist`, legs: `${prefix}-legs`, feet: `${prefix}-feet`,
    ...(hand ? { hand: `${prefix}-${hand}` } : {}),
});
const PERCENT_SPECIAL = { range: { min: 0.08, max: 1.2 }, step: 0.01 } as const;

export const SCHEMATIC_ARMOR: Readonly<Record<SchematicArmorTier, SchematicArmorTable>> = {
    // Glove offense sits in the same proportion to the tier's stats as the
    // legendary gloves' 75 does to 30.
    rare: {
        protection: [4.5, 5, 5.5], stats: { min: 17, max: 23 }, gloveOffense: { min: 45, max: 55 }, armorQuality: 'Rare', specials: [],
        looks: { head: 'iron-kabuto', body: 'rare-chest-plate', waist: 'chain-obi', legs: 'rare-greaves', feet: 'rare-tabi', hand: 'rare-gloves' },
    },
    epic: {
        protection: [5.5, 6, 6.5], stats: { min: 22, max: 28 }, gloveOffense: { min: 56, max: 68 }, armorQuality: 'Elite', specials: [],
        looks: { head: 'epic-war-helm', body: 'epic-war-cuirass', waist: 'epic-war-obi', legs: 'epic-war-greaves', feet: 'epic-war-sabatons', hand: 'epic-war-gauntlets' },
    },
    legendary: {
        protection: [6.5, 7, 7.5], stats: { min: 27, max: 33 }, gloveOffense: { min: 68, max: 82 }, armorQuality: 'Legendary', looks: {},
        specials: [
            { kind: 'Increase Damage', bonusKey: 'damagePercent', range: { min: 0.6, max: 1.1 }, step: 0.01, looks: set('legendary', 'crown', 'gloves') },
            { kind: 'Absorb', bonusKey: 'absorbPercent', ...PERCENT_SPECIAL, looks: set('bulwark', 'crown', 'gloves') },
            { kind: 'Life Steal', bonusKey: 'lifeStealPercent', ...PERCENT_SPECIAL, looks: set('crimson', 'crown', 'gloves') },
            { kind: 'Shield', bonusKey: 'shield', range: { min: 70, max: 120 }, step: 1, looks: set('ironwall', 'crown', 'gloves') },
            { kind: 'Reflect', bonusKey: 'reflectPercent', ...PERCENT_SPECIAL, looks: set('mirror', 'crown', 'gloves') },
            { kind: 'PvE Damage', bonusKey: 'pveDamagePercent', range: { min: 1.2, max: 1.8 }, step: 0.01, inscribedOnly: true, looks: set('sennin', 'crown', null) },
        ],
    },
};

// ── Lookups ────────────────────────────────────────────────────────────────

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Number of whole steps in a range, counting both ends. */
export function schematicRangeSteps(range: Range, step = 1): number {
    return Math.round((range.max - range.min) / step) + 1;
}

/** The effects a kind can carry at a tier, as an Inscribed schematic names them. */
export function schematicEffects(tier: SchematicTier, kind: SchematicKind): string[] {
    if (kind === 'weapon') return SCHEMATIC_WEAPONS[tier].effects.map(entry => entry.effect);
    return tier === 'mythic' ? [] : SCHEMATIC_ARMOR[tier].specials.map(entry => entry.kind);
}

function armorSpecialPool(table: SchematicArmorTable, effect?: string | null) {
    return table.specials.filter(special => effect ? special.kind === effect : !special.inscribedOnly);
}

/** Slots an armor schematic of this tier can build; `effect` narrows it to that set's pieces. */
export function schematicArmorSlots(tier: SchematicTier, effect?: string | null): SchematicArmorSlot[] {
    if (tier === 'mythic') return [];
    const table = SCHEMATIC_ARMOR[tier];
    if (!table.specials.length) return SCHEMATIC_ARMOR_SLOTS.filter(slot => table.looks[slot]);
    const pool = armorSpecialPool(table, effect);
    return SCHEMATIC_ARMOR_SLOTS.filter(slot => pool.length > 0 && pool.every(special => special.looks[slot]));
}

const ARMOR_LOOK_IDS: ReadonlySet<string> = new Set(Object.values(SCHEMATIC_ARMOR).flatMap(table =>
    [table.looks, ...table.specials.map(special => special.looks)].flatMap(looks => Object.values(looks) as string[])));
const ARMOR_PIECE_SLOTS = ['head', 'body', 'armor', 'waist', 'legs', 'feet'];

/**
 * Finished gear that is no longer sold or forged by recipe: every rare, epic,
 * legendary and mythic weapon, and every rare, epic and legendary armor piece,
 * gloves included. A schematic is now the way to get one. The items stay in the
 * catalog with their cost, so owned copies, gear steps, NPC loadouts and the
 * ranked kit keep working. The shop, the purchase paths and the Crafter all
 * read this one rule.
 */
export function isSchematicOnlyGear(item: { id: string; slot: string; rarity: string; weaponEp?: unknown; armorQuality?: unknown }): boolean {
    if (ARMOR_LOOK_IDS.has(item.id)) return true;
    const tier = (SCHEMATIC_TIERS as readonly string[]).includes(item.rarity);
    if (!tier) return false;
    if ((item.slot === 'hand' || item.slot === 'weapon') && item.weaponEp != null) return true;
    return item.rarity !== 'mythic' && item.armorQuality != null && ARMOR_PIECE_SLOTS.includes(item.slot);
}

// ── Item ids ───────────────────────────────────────────────────────────────

export type SchematicItem = { tier: SchematicTier; kind: SchematicKind; effect: string | null };
export const STAT_SEAL_ID = 'schematic-stat-seal';

/**
 * `schematic-<tier>-<kind>` is a basic schematic; an Inscribed one adds the
 * effect (`schematic-legendary-armor-reflect`). The guarantee is part of the id,
 * so the server reads it from what the player owns, never from the request.
 */
export function schematicItemId(tier: SchematicTier, kind: SchematicKind, effect?: string | null): string {
    return `schematic-${tier}-${kind}${effect ? '-' + slug(effect) : ''}`;
}

export function parseSchematicItemId(id: unknown): SchematicItem | null {
    const match = /^schematic-(rare|epic|legendary|mythic)-(weapon|armor)(?:-([a-z0-9-]+))?$/.exec(String(id ?? ''));
    if (!match) return null;
    const tier = match[1] as SchematicTier, kind = match[2] as SchematicKind;
    if (!SCHEMATIC_KINDS[tier].includes(kind)) return null;
    if (!match[3]) return { tier, kind, effect: null };
    const effect = schematicEffects(tier, kind).find(name => slug(name) === match[3]);
    return effect ? { tier, kind, effect } : null;
}

/** True for a schematic or the Stat Seal: counted stacks a player may hold many of. */
export function isSchematicSupplyId(id: unknown): boolean {
    return id === STAT_SEAL_ID || parseSchematicItemId(id) !== null;
}
/** The most of one schematic a player may buy into a stack. */
export const SCHEMATIC_HOLD_CAP = 99;

/** Every schematic item id the catalog carries: seven basic, then the Inscribed ones. */
export function allSchematicItems(): SchematicItem[] {
    const out: SchematicItem[] = [];
    for (const tier of SCHEMATIC_TIERS) for (const kind of SCHEMATIC_KINDS[tier]) {
        out.push({ tier, kind, effect: null });
        for (const effect of schematicEffects(tier, kind)) out.push({ tier, kind, effect });
    }
    return out;
}

/**
 * A built piece's server-minted id. The tier in the id sets its level floor and
 * stat budget, so a tampered save cannot change either. It is not a `named-`
 * id: that prefix carries the level 90 gate and the larger named budgets.
 */
export const MINTED_GEAR_ID = /^forged-(rare|epic|legendary|mythic)-(weapon|armor)-[0-9a-f]{32}$/;

export function parseMintedGearId(id: unknown): { tier: SchematicTier; kind: SchematicKind } | null {
    const match = MINTED_GEAR_ID.exec(String(id ?? ''));
    return match ? { tier: match[1] as SchematicTier, kind: match[2] as SchematicKind } : null;
}

/**
 * The damage reduction a schematic-built armor piece gives in a fight, as a
 * fraction. The stored roll counts only inside its tier's range, so a rewritten
 * save cannot raise it. Null for anything that is not a built armor piece.
 */
export function mintedArmorReduction(id: unknown, stored: unknown): number | null {
    const minted = parseMintedGearId(id);
    if (minted?.kind !== 'armor' || minted.tier === 'mythic') return null;
    const { protection } = SCHEMATIC_ARMOR[minted.tier];
    const min = Math.min(...protection) / 100, max = Math.max(...protection) / 100;
    return typeof stored === 'number' && Number.isFinite(stored) ? Math.max(min, Math.min(max, stored)) : min;
}

/** Flat Shield for a schematic weapon, using the same tier bounds on cards and in battle. */
export function mintedWeaponShield(id: unknown, effect: unknown, stored: unknown): number | undefined {
    if (effect !== 'Shield') return undefined;
    const minted = parseMintedGearId(id);
    const range = minted?.kind === 'weapon' ? SCHEMATIC_WEAPONS[minted.tier].shield : null;
    const rolled = Number(stored);
    if (!range || !(rolled > 0)) return undefined;
    return Math.min(range.max, Math.max(range.min, Math.floor(rolled)));
}

/**
 * The highest effect value an item may store. Every effect is a percent (100)
 * except the Shield on a schematic-built weapon, which is a flat amount bounded
 * by the best roll of the tier in its server-minted id.
 */
export function weaponEffectValueCap(id: unknown, effect: unknown): number {
    const minted = parseMintedGearId(id);
    const shield = minted?.kind === 'weapon' && effect === 'Shield' ? SCHEMATIC_WEAPONS[minted.tier].shield : null;
    return shield?.max ?? 100;
}

// ── Rolling ────────────────────────────────────────────────────────────────

/** A uniform whole number in [0, n). The server passes `crypto.randomInt`. */
export type SchematicRandom = (n: number) => number;

export type SchematicWeaponRoll = {
    kind: 'weapon'; tier: SchematicTier; look: string; effect: string; effectValue: number;
    ep: number; range: number; stat: SchematicWeaponStat; offense: number;
};
export type SchematicArmorRoll = {
    kind: 'armor'; tier: SchematicArmorTier; look: string; slot: SchematicArmorSlot; armorQuality: string;
    /** Null on gloves. */
    protection: number | null; offense: number; defense: number;
    special: { kind: string; bonusKey: string; value: number } | null;
};
export type SchematicRoll = SchematicWeaponRoll | SchematicArmorRoll;

const pick = <T>(values: readonly T[], random: SchematicRandom): T => values[random(values.length)];
const within = (range: Range, random: SchematicRandom, step = 1): number =>
    Number((range.min + random(schematicRangeSteps(range, step)) * step).toFixed(2));

/**
 * Roll a weapon. `effect` is an Inscribed schematic's guarantee and `stat` is a
 * Stat Seal's choice; both must already be validated against the tier.
 */
export function rollSchematicWeapon(tier: SchematicTier, random: SchematicRandom, options: { effect?: string | null; stat?: SchematicWeaponStat | null } = {}): SchematicWeaponRoll {
    const table = SCHEMATIC_WEAPONS[tier];
    const entry = (options.effect && table.effects.find(candidate => candidate.effect === options.effect)) || pick(table.effects, random);
    const isShield = entry.effect === 'Shield' && table.shield;
    return {
        kind: 'weapon', tier, effect: entry.effect, look: pick(entry.looks, random),
        effectValue: isShield ? within(table.shield!, random) : within(table.percent, random),
        ep: table.ep, range: pick(SCHEMATIC_WEAPON_RANGES, random),
        stat: options.stat ?? pick(SCHEMATIC_WEAPON_STATS, random), offense: within(table.offense, random),
    };
}

/** Roll an armor piece for `slot`. Null when the tier cannot build that slot (with that effect). */
export function rollSchematicArmor(tier: SchematicTier, slot: SchematicArmorSlot, random: SchematicRandom, options: { effect?: string | null } = {}): SchematicArmorRoll | null {
    if (tier === 'mythic' || !schematicArmorSlots(tier, options.effect).includes(slot)) return null;
    const table = SCHEMATIC_ARMOR[tier];
    const pool = armorSpecialPool(table, options.effect);
    const special = pool.length ? pick(pool, random) : null;
    const gloves = slot === 'hand';
    const defense = within(table.stats, random);
    return {
        kind: 'armor', tier, slot, armorQuality: table.armorQuality,
        look: (special ? special.looks : table.looks)[slot]!,
        protection: gloves ? null : pick(table.protection, random),
        defense, offense: gloves && table.gloveOffense ? within(table.gloveOffense, random) : defense,
        special: special ? { kind: special.kind, bonusKey: special.bonusKey, value: within(special.range, random, special.step) } : null,
    };
}

// ── Odds, as shown before a purchase ───────────────────────────────────────

/** `effect` lines are alternatives: one is rolled. Every `number` line is rolled. */
export type SchematicOddsLine = { group: 'effect' | 'number'; label: string; detail: string; percent: number };
const span = (range: Range, unit = '') => `${range.min}${unit} to ${range.max}${unit}`;
const each = (count: number) => 100 / count;

export type SchematicSelection = {
    effect?: string | null;
    stat?: SchematicWeaponStat | null;
    slot?: SchematicArmorSlot | null;
};

export const schematicStatLabel = (stat: SchematicWeaponStat) =>
    stat[0].toUpperCase() + stat.slice(1).replace(/Offense$/, '');

/** The shop lists the basic roll. The forge narrows the same odds to the player's choices. */
export function schematicOdds(tier: SchematicTier, kind: SchematicKind, { effect, stat, slot }: SchematicSelection = {}): SchematicOddsLine[] {
    if (kind === 'weapon') {
        const table = SCHEMATIC_WEAPONS[tier];
        const effects = effect ? table.effects.filter(entry => entry.effect === effect) : table.effects;
        return [
            ...effects.map(entry => ({
                group: 'effect' as const,
                label: entry.effect === 'Lifesteal' ? 'Life Steal' : entry.effect,
                detail: entry.effect === 'Shield' && table.shield ? `${span(table.shield)} shield` : span(table.percent, '%'),
                percent: each(effects.length),
            })),
            { group: 'number', label: 'Offense', detail: span(table.offense), percent: each(schematicRangeSteps(table.offense)) },
            { group: 'number', label: 'Stat', detail: stat ? schematicStatLabel(stat) : SCHEMATIC_WEAPON_STATS.map(schematicStatLabel).join(', '), percent: stat ? 100 : each(SCHEMATIC_WEAPON_STATS.length) },
            { group: 'number', label: 'Range', detail: SCHEMATIC_WEAPON_RANGES.join(', '), percent: each(SCHEMATIC_WEAPON_RANGES.length) },
        ];
    }
    if (tier === 'mythic') return [];
    const table = SCHEMATIC_ARMOR[tier];
    const pool = armorSpecialPool(table, effect);
    const slots = schematicArmorSlots(tier, effect);
    if (slot && !slots.includes(slot)) return [];
    const rows: SchematicOddsLine[] = pool.map(special => ({
        group: 'effect', label: special.kind, detail: span(special.range, special.bonusKey === 'shield' ? '' : '%'), percent: each(pool.length),
    }));
    const gloves = slot === 'hand';
    const canChooseGloves = !slot && slots.includes('hand');
    if (!gloves) {
        const protection = table.protection.map(value => value + '%').join(', ');
        rows.push({ group: 'number', label: 'Protection', detail: protection + (canChooseGloves ? ' (gloves have none)' : ''), percent: each(table.protection.length) });
    }
    rows.push({ group: 'number', label: gloves && table.gloveOffense ? 'All defense' : 'All stats', detail: span(table.stats), percent: each(schematicRangeSteps(table.stats)) });
    if ((gloves || canChooseGloves) && table.gloveOffense) {
        const detail = span(table.gloveOffense) + (canChooseGloves ? ', in place of the offense above' : '');
        rows.push({ group: 'number', label: 'Glove offense', detail, percent: each(schematicRangeSteps(table.gloveOffense)) });
    }
    return rows;
}

// ── Drops ──────────────────────────────────────────────────────────────────

/** The schematic tier a character of this level finds; null below level 30. */
export function schematicTierForLevel(level: unknown): SchematicTier | null {
    const value = Math.floor(Number(level) || 0);
    let found: SchematicTier | null = null;
    for (const tier of SCHEMATIC_TIERS) if (value >= SCHEMATIC_LEVEL[tier]) found = tier;
    return found;
}

/**
 * The tier a drop gives. Content with its own level (a dungeon, a tower floor)
 * caps it, so a high-level character cannot farm starter content for legendary
 * schematics. Armor stops at legendary.
 */
export function schematicDropTier(characterLevel: unknown, kind: SchematicKind, contentLevel?: unknown): SchematicTier | null {
    const own = schematicTierForLevel(characterLevel);
    if (!own) return null;
    let tier = own;
    if (contentLevel !== undefined && contentLevel !== null) {
        const content = schematicTierForLevel(contentLevel);
        if (!content) return null;
        if (SCHEMATIC_TIERS.indexOf(content) < SCHEMATIC_TIERS.indexOf(tier)) tier = content;
    }
    return kind === 'armor' && tier === 'mythic' ? 'legendary' : tier;
}
