/*
 * The five Elemental Relic Dungeon bosses (owner, 2026-12-03: "they have to
 * use all three combat types card, pet and combat vs a boss with mechanics").
 *
 * Each boss replaces the single Dungeon Warden for its dungeon. It keeps the
 * Warden's body (the same stats, health, armor and level tiers 50/75/100, so
 * the dungeon is as hard as it was and pays exactly what it paid) and gets two
 * new things:
 *
 *   - a kit of its own nature, one damaging technique per school plus two
 *     utilities, with an AI program that ends in the `always` fallbacks the
 *     server validator requires (without them the program is silently dropped);
 *   - three forms, entered as its health falls to 80%, 50% and 20%. Phase 4
 *     raises the card and beast Holds at 66% and 33%, between the forms.
 *
 * BALANCE. Every form is a TRADE, never plain extra power, in the three
 * shapes the coast quest bosses proved (api/quests/_coast-boss-forms.ts):
 *
 *   1. a STANCE takes less from most attacks and more from two named kinds:
 *      the element that beats the boss on the advantage wheel, and one school,
 *      so a build without that element still has a way in;
 *   2. a CHARGE gathers a strike every few rounds that hitting hard or a stun
 *      breaks; a broken charge staggers the boss and it takes more. It takes
 *      no extra damage otherwise: with 10% more, the audit showed this form
 *      making fights up to 15 points of the boss's health easier;
 *   3. a BURN hits harder and costs the boss its own health every turn. It
 *      swaps one utility for a heavier signature of its nature.
 *
 * None of them heals. The gate is scripts/dungeon-boss-balance.test.ts: each
 * boss must end near where the Warden it replaces ends, at every tier, and
 * each form, played from just above it, must change the result by no more
 * than the coast band allows. Re-run it after changing a number here.
 *
 * The words never state a number themselves: they carry tokens ({less},
 * {weak}, {charge}, {break}, {stagger}, {hard}, {burn}) that the builder fills
 * from ELEMENTAL_BOSS_FORM_TUNING, so the player is always told what the engine
 * does. Plans are sealed into the solo-PvE session when the fight is built.
 */
import type { BossFormAura, BossPhaseDef, BossTransformationPlan } from '../../shared/boss-transformations.js';
import { ELEMENTAL_DUNGEONS, type DungeonElement } from '../../shared/elemental-dungeons.js';

export const ELEMENTAL_BOSS_FORM_TUNING = {
    /** Form 1. Takes less, except from the counter element and one school. */
    stance: { atHpPct: 80, taken: 0.85, weak: 1.3 },
    /** Form 2. Gathers a strike every third round; breaking it staggers the boss, which then takes more. */
    charge: { atHpPct: 50, damagePct: 7, breakPct: 4, everyRounds: 3, stagger: 1.2 },
    /** Form 3. Hits harder, and loses a share of its own health at the end of each of its turns. */
    burn: { atHpPct: 20, dealt: 1.15, burnPct: 2 },
} as const;

type School = 'Ninjutsu' | 'Taijutsu' | 'Bukijutsu' | 'Genjutsu';

export type ElementalBossKit = {
    /** One damaging technique per school, then two utilities, then Flicker. */
    nin: string; tai: string; buki: string; gen: string;
    utilities: readonly [string, string];
    /** Form 3 drops the first utility for this heavier signature. */
    signature: string;
    /** The school the stance opens to, besides the counter element. */
    stanceSchool: School;
};

const FLICKER = 'starter-universal-flicker';

/**
 * Kits never heal the boss (no Siphon or Lifesteal): a boss that heals itself
 * skews its home biome (owner, 2026-11-07), and a heal pushes back the health
 * a player must take off to break its charge.
 */
export const ELEMENTAL_BOSS_KITS: Readonly<Record<DungeonElement, ElementalBossKit>> = {
    Fire: {
        nin: 'starter-nin-fire-2', tai: 'starter-tai-fire-2', buki: 'starter-buki-fire-2', gen: 'starter-gen-fire-5',
        utilities: ['starter-buki-fire-1', 'starter-gen-fire-1'], signature: 'starter-tai-fire-6', stanceSchool: 'Genjutsu',
    },
    Water: {
        nin: 'starter-nin-water-2', tai: 'starter-tai-water-2', buki: 'starter-buki-water-5', gen: 'starter-gen-water-2',
        utilities: ['starter-gen-water-3', 'starter-buki-water-1'], signature: 'starter-nin-water-6', stanceSchool: 'Taijutsu',
    },
    Wind: {
        nin: 'starter-nin-wind-5', tai: 'starter-tai-wind-5', buki: 'starter-buki-wind-2', gen: 'starter-gen-wind-5',
        utilities: ['starter-tai-wind-1', 'starter-gen-wind-1'], signature: 'starter-nin-wind-6', stanceSchool: 'Bukijutsu',
    },
    Earth: {
        nin: 'starter-nin-earth-2', tai: 'starter-tai-earth-2', buki: 'starter-buki-earth-2', gen: 'starter-gen-earth-5',
        utilities: ['starter-buki-earth-3', 'starter-nin-earth-1'], signature: 'starter-nin-earth-6', stanceSchool: 'Ninjutsu',
    },
    Lightning: {
        nin: 'starter-nin-lightning-2', tai: 'starter-tai-lightning-2', buki: 'starter-buki-lightning-5', gen: 'starter-gen-lightning-2',
        utilities: ['starter-nin-lightning-3', 'starter-tai-lightning-1'], signature: 'starter-nin-lightning-6', stanceSchool: 'Taijutsu',
    },
};

export function elementalBossJutsuIds(element: DungeonElement): string[] {
    const kit = ELEMENTAL_BOSS_KITS[element];
    return [kit.gen, kit.nin, kit.buki, kit.tai, ...kit.utilities, FLICKER];
}

/**
 * The same opening rhythm the Warden had (an illusion, then ninjutsu, then the
 * heavy strike once hurt), written against this boss's own kit. The last two
 * rules are the fallbacks the validator requires.
 */
export function elementalBossRules(element: DungeonElement): Record<string, unknown>[] {
    const kit = ELEMENTAL_BOSS_KITS[element];
    const use = (condition: string, value: number, jutsuId: string) => ({ condition, value, action: 'use_specific_jutsu', jutsuId });
    return [
        use('hp_lower_than', 35, kit.tai),
        use('hp_lower_than', 70, kit.tai),
        use('specific_round', 1, kit.gen),
        use('specific_round', 2, kit.nin),
        use('specific_round', 3, kit.utilities[0]),
        use('specific_round', 4, kit.buki),
        use('specific_round', 5, kit.gen),
        use('specific_round', 6, kit.utilities[1]),
        use('specific_round', 7, kit.nin),
        use('distance_lower_than', 6, kit.gen),
        { condition: 'distance_lower_than', value: 6, action: 'use_highest_power_jutsu' },
        { condition: 'distance_higher_than', value: 5, action: 'move_towards_opponent' },
        { condition: 'always', value: 0, action: 'use_highest_power_jutsu' },
        { condition: 'always', value: 0, action: 'use_basic_attack' },
    ];
}

type Words = { formName: string; aura: BossFormAura; lines: readonly string[]; summary: string; mechanic: string; tell: string };
type BossWords = { stance: Words; charge: Words; burn: Words };

const share = (multiplier: number) => `${Math.round(Math.abs(multiplier - 1) * 100)}%`;
/** Fill the number tokens. An unknown token is left in place, where the test finds it. */
const filled = (text: string, numbers: Readonly<Record<string, string>>) => text.replace(/\{(\w+)\}/g, (token, key: string) => numbers[key] ?? token);

/** Each boss speaks in its own cut-scenes. Lines are whole sentences an actor can say aloud. */
const WORDS: Readonly<Record<DungeonElement, BossWords>> = {
    Fire: {
        stance: {
            formName: 'Basalt Mantle', aura: 'obsidian',
            lines: ['This vault was sealed in fire and cooled into stone.', 'Strike the stone all you like. It has outlasted every thief before you.'],
            summary: 'Cooled basalt closes over the Warden. It takes {less} less from most attacks, but {weakElement} and {weakSchool} crack the mantle for {weak} more.',
            mechanic: 'Basalt Mantle', tell: 'Most attacks deal {less} less. {weakElement} techniques and {weakSchool} hit the mantle {weak} harder.',
        },
        charge: {
            formName: 'Kindled Core', aura: 'flame',
            lines: ['The mantle breaks, and the furnace beneath it wakes.', 'Feel the heat gather. When it is released, nothing in this hall will stand.'],
            summary: 'The Warden opens its furnace. Every third round it gathers a Furnace Breath that strikes for {charge} of your health.',
            mechanic: 'Furnace Breath', tell: 'Deal {break} of its health or stun it before its next turn to break the breath and stagger it. A staggered Warden takes {stagger} more until its next turn ends.',
        },
        burn: {
            formName: 'Cinder Unbound', aura: 'flame',
            lines: ['Then let the relic burn with me.', 'I will spend every ember I have left to keep it from your hands.'],
            summary: 'The Warden burns without restraint. Its strikes land {hard} harder, and the blaze costs it {burn} of its health every turn.',
            mechanic: 'Self-Immolation', tell: 'It loses {burn} of its health at the end of each of its turns. Survive the blaze while it burns itself down.',
        },
    },
    Water: {
        stance: {
            formName: 'Still Depths', aura: 'moon',
            lines: ['The flood remembers every shape it has ever swallowed.', 'Your blows sink into the water and are gone.'],
            summary: 'Deep water settles around the Warden. It takes {less} less from most attacks, but {weakElement} and {weakSchool} break the stillness for {weak} more.',
            mechanic: 'Still Depths', tell: 'Most attacks deal {less} less. {weakElement} techniques and {weakSchool} hit the depths {weak} harder.',
        },
        charge: {
            formName: 'Rising Tide', aura: 'steam',
            lines: ['The water is rising, and it will not stop at your knees.', 'Hold your breath, shinobi. The tide is coming in.'],
            summary: 'The Warden pulls the flood into itself. Every third round it gathers a Breaking Wave that strikes for {charge} of your health.',
            mechanic: 'Breaking Wave', tell: 'Deal {break} of its health or stun it before its next turn to break the wave and stagger it. A staggered Warden takes {stagger} more until its next turn ends.',
        },
        burn: {
            formName: 'Maelstrom Heart', aura: 'tempest',
            lines: ['I will turn the whole crypt into a whirlpool.', 'If I drown in it, then so will you.'],
            summary: 'The Warden becomes the whirlpool. Its strikes land {hard} harder, and the current tears {burn} of its health away every turn.',
            mechanic: 'Undertow', tell: 'It loses {burn} of its health at the end of each of its turns. Stay afloat while the current wears it down.',
        },
    },
    Wind: {
        stance: {
            formName: 'Veil of Gales', aura: 'tempest',
            lines: ['You cannot cut the wind.', 'Swing at me, and watch your blade pass through empty air.'],
            summary: 'A wall of wind turns aside the strikes. The Warden takes {less} less from most attacks, but {weakElement} and {weakSchool} tear the veil for {weak} more.',
            mechanic: 'Veil of Gales', tell: 'Most attacks deal {less} less. {weakElement} techniques and {weakSchool} hit the veil {weak} harder.',
        },
        charge: {
            formName: 'Eye of the Storm', aura: 'storm',
            lines: ['Listen. The wind has gone quiet.', 'That silence is the storm drawing breath.'],
            summary: 'The Warden draws every gust inward. Every third round it gathers a Howling Gale that strikes for {charge} of your health.',
            mechanic: 'Howling Gale', tell: 'Deal {break} of its health or stun it before its next turn to break the gale and stagger it. A staggered Warden takes {stagger} more until its next turn ends.',
        },
        burn: {
            formName: 'Shrieking Cyclone', aura: 'tempest',
            lines: ['I will tear this vault apart before I give it up.', 'Let the storm take both of us.'],
            summary: 'The Warden spins into a cyclone. Its strikes land {hard} harder, and the storm shreds {burn} of its own health every turn.',
            mechanic: 'Self-Shredding Winds', tell: 'It loses {burn} of its health at the end of each of its turns. Weather the storm while it tears itself apart.',
        },
    },
    Earth: {
        stance: {
            formName: 'Bedrock Bastion', aura: 'obsidian',
            lines: ['The mountain does not bend, and neither do I.', 'You are striking a cliff, and the cliff is patient.'],
            summary: 'Stone plates lock across the Warden. It takes {less} less from most attacks, but {weakElement} and {weakSchool} split the bastion for {weak} more.',
            mechanic: 'Bedrock Bastion', tell: 'Most attacks deal {less} less. {weakElement} techniques and {weakSchool} hit the bastion {weak} harder.',
        },
        charge: {
            formName: 'Tectonic Wrath', aura: 'eclipse',
            lines: ['The plates are shifting under your feet.', 'When the ground breaks open, there is nowhere left to stand.'],
            summary: 'The Warden sheds its plates. Every third round it gathers a Quake that strikes for {charge} of your health.',
            mechanic: 'Rending Quake', tell: 'Deal {break} of its health or stun it before its next turn to break the quake and stagger it. A staggered Warden takes {stagger} more until its next turn ends.',
        },
        burn: {
            formName: 'Avalanche Body', aura: 'obsidian',
            lines: ['I will bring the whole mountain down on this room.', 'I will be buried with the relic before you take it.'],
            summary: 'The Warden throws its own body into the avalanche. Its strikes land {hard} harder, and the collapse costs it {burn} of its health every turn.',
            mechanic: 'Crumbling Body', tell: 'It loses {burn} of its health at the end of each of its turns. Hold your ground while it breaks apart.',
        },
    },
    Lightning: {
        stance: {
            formName: 'Grounded Coil', aura: 'storm',
            lines: ['Every strike you throw is drawn into the coil.', 'It drinks your force and leaves you nothing.'],
            summary: 'A coil of charged copper wraps the Warden. It takes {less} less from most attacks, but {weakElement} and {weakSchool} scatter the charge for {weak} more.',
            mechanic: 'Grounded Coil', tell: 'Most attacks deal {less} less. {weakElement} techniques and {weakSchool} hit the coil {weak} harder.',
        },
        charge: {
            formName: 'Gathering Thunderhead', aura: 'storm',
            lines: ['Do you smell the air burning? That is the storm choosing you.', 'Run if you like. Lightning is faster.'],
            summary: 'The Warden releases the coil. Every third round it gathers a Thunderfall that strikes for {charge} of your health.',
            mechanic: 'Thunderfall', tell: 'Deal {break} of its health or stun it before its next turn to break the thunderfall and stagger it. A staggered Warden takes {stagger} more until its next turn ends.',
        },
        burn: {
            formName: 'Overloaded Storm Heart', aura: 'eclipse',
            lines: ['I am carrying more lightning than any body can hold.', 'Let it burn through me, and through you with it.'],
            summary: 'The Warden overloads its own heart. Its strikes land {hard} harder, and the surge burns {burn} of its health every turn.',
            mechanic: 'Overload', tell: 'It loses {burn} of its health at the end of each of its turns. Survive the surge while it burns itself out.',
        },
    },
};

function cutscene(element: DungeonElement, words: Words) {
    return { speaker: ELEMENTAL_DUNGEONS[element].bossName, lines: words.lines };
}

/** The three-form plan for one element's boss. */
export function elementalBossPlan(element: DungeonElement): BossTransformationPlan {
    const words = WORDS[element];
    const kit = ELEMENTAL_BOSS_KITS[element];
    const weakElement = ELEMENTAL_DUNGEONS[element].weakTo;
    const { stance, charge, burn } = ELEMENTAL_BOSS_FORM_TUNING;
    const slug = element.toLowerCase();

    const stanceNumbers = { less: share(stance.taken), weak: share(stance.weak), weakElement, weakSchool: kit.stanceSchool };
    const chargeNumbers = { stagger: share(charge.stagger), charge: `${charge.damagePct}%`, break: `${charge.breakPct}%` };
    const burnNumbers = { hard: share(burn.dealt), burn: `${burn.burnPct}%` };

    // Painted form art (scripts/gen-elemental-dungeon-art.mjs --bosses).
    const art = (form: string) => ({ portrait: `/portraits/cinematic/relic/${slug}-${form}.webp`, sprite: `/combat-actors/relic/${slug}-${form}-idle.webp` });
    const phases: BossPhaseDef[] = [
        {
            id: `${slug}-stance`, atHpPct: stance.atHpPct, formName: words.stance.formName, aura: words.stance.aura, ...art('stance'),
            cutscene: cutscene(element, words.stance), summary: filled(words.stance.summary, stanceNumbers),
            damageTakenMult: stance.taken,
            mechanic: {
                kind: 'guard-stance', name: words.stance.mechanic, weakness: [weakElement, kit.stanceSchool],
                weaknessMult: stance.weak, tell: filled(words.stance.tell, stanceNumbers),
            },
        },
        {
            id: `${slug}-charge`, atHpPct: charge.atHpPct, formName: words.charge.formName, aura: words.charge.aura, ...art('charge'),
            cutscene: cutscene(element, words.charge), summary: filled(words.charge.summary, chargeNumbers),
            mechanic: {
                kind: 'charged-strike', name: words.charge.mechanic, damagePct: charge.damagePct, breakPct: charge.breakPct,
                everyRounds: charge.everyRounds, staggerDamageTakenMult: charge.stagger, tell: filled(words.charge.tell, chargeNumbers),
            },
        },
        {
            id: `${slug}-burn`, atHpPct: burn.atHpPct, formName: words.burn.formName, aura: words.burn.aura, ...art('burn'),
            cutscene: cutscene(element, words.burn), summary: filled(words.burn.summary, burnNumbers),
            damageMult: burn.dealt,
            moveset: { remove: [kit.utilities[0]], add: [kit.signature], favor: [kit.signature] },
            mechanic: { kind: 'limit-burn', name: words.burn.mechanic, burnPct: burn.burnPct, tell: filled(words.burn.tell, burnNumbers) },
        },
    ];
    return { id: `relic-dungeon-${slug}-boss`, phases };
}

export const ELEMENTAL_BOSS_PLANS: Readonly<Record<DungeonElement, BossTransformationPlan>> = Object.fromEntries(
    (Object.keys(ELEMENTAL_BOSS_KITS) as DungeonElement[]).map(element => [element, elementalBossPlan(element)]),
) as Record<DungeonElement, BossTransformationPlan>;

/** Tier names, as the Warden had them. */
export function elementalBossName(element: DungeonElement, level: 50 | 75 | 100): string {
    const name = ELEMENTAL_DUNGEONS[element].bossName;
    return level === 100 ? `Abyssal ${name}` : level === 75 ? `Sealed ${name}` : name;
}

/**
 * One element's boss built on the Warden's body. `forms: false` is for the
 * balance audit's before-and-after only; a real fight always has its forms.
 */
export function elementalBossProfile(
    base: Record<string, unknown>,
    element: DungeonElement,
    level: 50 | 75 | 100,
    forms = true,
): Record<string, unknown> & { id: string } {
    return {
        ...structuredClone(base),
        id: `dungeon-${element.toLowerCase()}-boss-${level}`,
        name: elementalBossName(element, level),
        // The standee is named after the boss (cinder-warden.webp, ...), as the VN actor map requires.
        avatarImage: `/portraits/cinematic/relic/${ELEMENTAL_DUNGEONS[element].bossName.toLowerCase().replace(/ /g, '-')}.webp`,
        jutsuIds: elementalBossJutsuIds(element),
        rules: elementalBossRules(element),
        ...(forms ? { bossTransformation: ELEMENTAL_BOSS_PLANS[element] } : {}),
    };
}
