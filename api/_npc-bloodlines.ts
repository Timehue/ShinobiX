/*
 * NPC bloodlines (owner ruling 2026-12-10).
 *
 * Every NPC fight carries a bloodline built under the Bloodline Maker's own
 * rules, so an NPC fights with the same kind of kit a player can forge:
 *
 *   - common NPCs ............ B rank  (4 jutsu,  7 points, 1.10x)
 *   - less common NPCs ....... A rank  (5 jutsu, 10 points, 1.15x)
 *   - the Kage ............... S rank  (5 jutsu, 11 points, 1.20x)
 *
 * Bloodlines start at level 10, and A rank at level 30 (an A-rank NPC below
 * level 30 carries a B-rank kit instead). The Kage are always S rank.
 *
 * The bloodline is ADDED to the NPC's existing kit: its jutsu, boss forms, AI
 * tier and scaling all stay as they were. It is sealed when the server builds
 * the fight, so nothing a client sends can choose or change it.
 *
 * Every kit below is authored as a maker draft and run through the real maker
 * normalizer (`normalizePlayerBloodlineJutsus`), the same path a forged player
 * bloodline takes. `_npc-bloodlines.test.ts` proves nothing is stripped and
 * every kit spends exactly its rank's budget. Server-only: the client bundle
 * never imports this file.
 */

import { normalizePlayerBloodlineJutsus, type NormalizedPlayerBloodlineJutsu } from './bloodlines/_jutsu-schema.js';
import { deriveBloodlineMultiplier } from './pvp/_multipliers.js';
import { COMBAT_RESOURCES_V2, v2JutsuCosts } from './_combat-resources.js';

export type NpcBloodlineRank = 'B Rank' | 'A Rank' | 'S Rank';

/** The level an NPC first carries a bloodline. */
export const NPC_BLOODLINE_MIN_LEVEL = 10;
/** The level an NPC may first carry an A-rank bloodline. */
export const NPC_A_RANK_BLOODLINE_MIN_LEVEL = 30;

type DraftTag = { name: string; percent?: number };
type DraftJutsu = {
    name: string;
    ap?: 40 | 60;
    range?: 4 | 5;
    nuke?: boolean;
    tags: DraftTag[];
    battleDescription: string;
};
type DraftKit = { key: string; name: string; element: string; jutsu: DraftJutsu[] };

export type NpcBloodlineKit = {
    key: string;
    name: string;
    rank: NpcBloodlineRank;
    element: string;
    jutsu: NormalizedPlayerBloodlineJutsu[];
};

const t = (name: string, percent?: number): DraftTag => (percent === undefined ? { name } : { name, percent });

// ── B rank: 4 jutsu, 7 points. Percent tags use the B options (25 / 30).
const B_KITS: DraftKit[] = [
    { key: 'cinderveil', name: 'Cinderveil', element: 'Ash', jutsu: [
        { name: 'Cinder Brand', tags: [t('Ignition', 30), t('Wound', 30)], battleDescription: 'Burning ash brands %target.' },
        { name: 'Ashfall Strike', nuke: true, tags: [t('Increase Damage Given', 30)], battleDescription: 'A heavy fall of ash crashes onto %target.' },
        { name: 'Smoulder Mark', tags: [t('Ignition', 30), t('Increase Damage Taken', 30)], battleDescription: 'A smouldering mark settles on %target.' },
        { name: 'Ember Mantle', ap: 40, tags: [t('Increase Damage Given', 30), t('Decrease Damage Taken', 30)], battleDescription: 'Embers wrap around %user.' },
    ] },
    { key: 'stoneblood', name: 'Stoneblood', element: 'Granite', jutsu: [
        { name: 'Granite Break', tags: [t('Pierce'), t('Wound', 30)], battleDescription: 'A granite fist breaks through %target.' },
        { name: 'Bedrock Guard', tags: [t('Decrease Damage Taken', 30), t('Shield')], battleDescription: 'Stone rises over %user as the blow lands on %target.' },
        { name: 'Quarry Crush', tags: [t('Increase Damage Given', 30), t('Wound', 30)], battleDescription: 'A quarry slab crushes %target.' },
        { name: 'Stone Skin', ap: 40, tags: [t('Increase Damage Given', 30), t('Decrease Damage Taken', 30)], battleDescription: 'Grey stone spreads over %user.' },
    ] },
    { key: 'mirefang', name: 'Mirefang', element: 'Mire', jutsu: [
        { name: 'Mire Bite', tags: [t('Drain'), t('Wound', 30)], battleDescription: 'Black mud bites into %target.' },
        { name: 'Leech Coil', tags: [t('Lifesteal', 30), t('Increase Damage Given', 30)], battleDescription: 'A coil of mud feeds on %target.' },
        { name: 'Bog Siphon', tags: [t('Siphon', 30), t('Increase Damage Taken', 30)], battleDescription: 'The bog pulls strength out of %target.' },
        { name: 'Marsh Hide', ap: 40, tags: [t('Decrease Damage Taken', 30), t('Absorb', 30)], battleDescription: 'Wet mud hardens over %user.' },
    ] },
    { key: 'hollow-gaze', name: 'Hollow Gaze', element: 'Dusk', jutsu: [
        { name: 'Hollow Stare', tags: [t('Stun')], battleDescription: 'Empty eyes lock onto %target.' },
        { name: 'Dread Cut', tags: [t('Increase Damage Taken', 30), t('Wound', 25)], battleDescription: 'A cut of pure dread opens on %target.' },
        { name: 'Fading Light', tags: [t('Decrease Damage Given', 30), t('Ignition', 30)], battleDescription: 'The light around %target fades.' },
        { name: 'Veil of Dusk', ap: 40, tags: [t('Increase Damage Taken', 30), t('Decrease Damage Given', 30)], battleDescription: 'A veil of dusk falls over %target.' },
    ] },
    { key: 'galeblade', name: 'Galeblade', element: 'Gale', jutsu: [
        { name: 'Long Gale Cut', range: 5, tags: [t('Increase Damage Given', 30), t('Wound', 30)], battleDescription: 'A long cut of wind reaches %target.' },
        { name: 'Undertow Gust', tags: [t('Pull'), t('Wound', 30)], battleDescription: 'A gust drags %target close.' },
        { name: 'Headwind', tags: [t('Lag'), t('Wound', 25)], battleDescription: 'A hard headwind slows %target.' },
        { name: 'Tailwind', ap: 40, tags: [t('Increase Damage Given', 30)], battleDescription: 'A tailwind rises behind %user.' },
    ] },
    { key: 'frostcoil', name: 'Frostcoil', element: 'Rime', jutsu: [
        { name: 'Rime Fang', tags: [t('Decrease Damage Given', 30), t('Wound', 25)], battleDescription: 'A fang of rime bites %target.' },
        { name: 'Frozen Seal', tags: [t('Elemental Seal'), t('Increase Damage Taken', 30)], battleDescription: 'Frost locks the chakra of %target.' },
        { name: 'Cold Recoil', tags: [t('Recoil', 30), t('Wound', 30)], battleDescription: 'Bitter cold clings to %target.' },
        { name: 'Ice Mirror Guard', ap: 40, tags: [t('Decrease Damage Taken', 30), t('Reflect', 30)], battleDescription: 'A mirror of ice forms around %user.' },
    ] },
];

// ── A rank: 5 jutsu, 10 points. Percent tags use the A options (25 / 30).
const A_KITS: DraftKit[] = [
    { key: 'ashfall-crown', name: 'Ashfall Crown', element: 'Ash', jutsu: [
        { name: 'Crown of Cinders', range: 5, tags: [t('Ignition', 30), t('Wound', 30)], battleDescription: 'A ring of cinders falls on %target.' },
        { name: 'Ashen Meteor', nuke: true, tags: [t('Increase Damage Given', 30)], battleDescription: 'A burning stone drops on %target.' },
        { name: 'Searing Lance', tags: [t('Pierce'), t('Increase Damage Taken', 30)], battleDescription: 'A white-hot lance pierces %target.' },
        { name: 'Pyre Feast', tags: [t('Ignition', 30), t('Lifesteal', 30)], battleDescription: 'The pyre feeds on %target.' },
        { name: 'Throne of Embers', ap: 40, tags: [t('Increase Damage Given', 30), t('Decrease Damage Taken', 30), t('Absorb', 30)], battleDescription: 'A throne of embers rises around %user.' },
    ] },
    { key: 'ironroot', name: 'Ironroot', element: 'Granite', jutsu: [
        { name: 'Root Spike', tags: [t('Pierce'), t('Wound', 30)], battleDescription: 'An iron root spears %target.' },
        { name: 'Living Rampart', tags: [t('Decrease Damage Taken', 30), t('Shield')], battleDescription: 'An iron rampart grows in front of %user.' },
        { name: 'Earthbind', tags: [t('Stun')], battleDescription: 'Iron roots bind %target.' },
        { name: 'Trunk Hammer', tags: [t('Increase Damage Given', 30), t('Increase Damage Taken', 30)], battleDescription: 'A trunk of iron hammers %target.' },
        { name: 'Heartwood Bark', ap: 40, tags: [t('Increase Damage Given', 30), t('Decrease Damage Taken', 30), t('Reflect', 30)], battleDescription: 'Iron bark closes over %user.' },
    ] },
    { key: 'bloodmire', name: 'Bloodmire', element: 'Mire', jutsu: [
        { name: 'Red Mire Grasp', range: 5, tags: [t('Drain'), t('Wound', 30)], battleDescription: 'Red mud grasps %target from afar.' },
        { name: 'Marrow Siphon', tags: [t('Siphon', 30), t('Increase Damage Taken', 30)], battleDescription: 'The mire draws the marrow of %target.' },
        { name: 'Gorging Tide', nuke: true, tags: [t('Lifesteal', 30)], battleDescription: 'A tide of red mud swallows %target.' },
        { name: 'Clotted Curse', tags: [t('Cleanse Prevent'), t('Ignition', 30)], battleDescription: 'A clotted curse sticks to %target.' },
        { name: 'Bloodbog Hide', ap: 40, tags: [t('Decrease Damage Taken', 30), t('Absorb', 30)], battleDescription: 'A hide of red mud covers %user.' },
    ] },
    { key: 'veilwright', name: 'Veilwright', element: 'Dusk', jutsu: [
        { name: 'Slow Dream', tags: [t('Lag'), t('Wound', 30)], battleDescription: 'A slow dream drags at %target.' },
        { name: 'Waking Dread', tags: [t('Increase Damage Taken', 30), t('Decrease Damage Given', 30)], battleDescription: 'Dread wakes inside %target.' },
        { name: 'Shut Mind', tags: [t('Buff Prevent')], battleDescription: 'The mind of %target closes.' },
        { name: 'Night Terror', nuke: true, tags: [t('Wound', 30)], battleDescription: 'A night terror tears at %target.' },
        { name: 'Grey Veil', ap: 40, tags: [t('Increase Damage Taken', 30), t('Decrease Damage Given', 30)], battleDescription: 'A grey veil settles over %target.' },
    ] },
    { key: 'stormlance', name: 'Stormlance', element: 'Gale', jutsu: [
        { name: 'Far Lance', range: 5, tags: [t('Pierce'), t('Wound', 30)], battleDescription: 'A lance of storm wind strikes %target.' },
        { name: 'Cyclone Hook', tags: [t('Pull'), t('Increase Damage Taken', 30)], battleDescription: 'A cyclone hooks %target.' },
        { name: 'Thunderhead', nuke: true, tags: [t('Increase Damage Given', 30)], battleDescription: 'A thunderhead breaks over %target.' },
        { name: 'Lashing Squall', range: 5, tags: [t('Ignition', 30), t('Wound', 30)], battleDescription: 'A lashing squall cuts %target.' },
        { name: 'Eye of the Storm', ap: 40, tags: [t('Overclock')], battleDescription: 'The storm goes still around %user.' },
    ] },
    { key: 'tidewarden', name: 'Tidewarden', element: 'Rime', jutsu: [
        { name: 'Undertow', tags: [t('Decrease Damage Given', 30), t('Ignition', 30)], battleDescription: 'A cold undertow drags at %target.' },
        { name: 'Drowned Seal', tags: [t('Elemental Seal'), t('Increase Damage Taken', 30)], battleDescription: 'Cold water seals the chakra of %target.' },
        { name: 'Riptide Feast', tags: [t('Lifesteal', 30), t('Increase Damage Given', 30)], battleDescription: 'The riptide feeds on %target.' },
        { name: 'Breaker Wave', tags: [t('Push'), t('Wound', 30)], battleDescription: 'A breaker wave throws %target back.' },
        { name: 'Glacier Shell', ap: 40, tags: [t('Decrease Damage Taken', 30), t('Reflect', 30), t('Absorb', 30)], battleDescription: 'A shell of glacier ice closes around %user.' },
    ] },
];

// ── S rank (the Kage): 5 jutsu, 11 points. Percent tags use the S options (30 / 35).
const S_KITS: DraftKit[] = [
    { key: 'kage-inferno', name: 'Sovereign Inferno', element: 'Ash', jutsu: [
        { name: 'Sovereign Flame', range: 5, tags: [t('Ignition', 35), t('Wound', 35)], battleDescription: 'The flame of a Kage engulfs %target.' },
        { name: 'Falling Sun', nuke: true, tags: [t('Increase Damage Given', 35)], battleDescription: 'A falling sun crashes onto %target.' },
        { name: 'Judgement Spear', tags: [t('Pierce'), t('Increase Damage Taken', 35)], battleDescription: 'A spear of judgement pierces %target.' },
        { name: 'Kneel', tags: [t('Stun')], battleDescription: 'The Kage commands %target to kneel.' },
        { name: 'Crown of Fire', ap: 40, tags: [t('Increase Damage Given', 35), t('Decrease Damage Taken', 35), t('Absorb', 35)], battleDescription: 'A crown of fire rises over %user.' },
    ] },
    { key: 'kage-bulwark', name: 'Sovereign Bulwark', element: 'Granite', jutsu: [
        { name: 'Mountain Spike', tags: [t('Pierce'), t('Wound', 35)], battleDescription: 'A spike of the mountain impales %target.' },
        { name: 'Citadel', tags: [t('Decrease Damage Taken', 35), t('Shield')], battleDescription: 'A citadel of stone rises around %user.' },
        { name: 'Bloodline Breaker', tags: [t('Bloodline Seal'), t('Wound', 30)], battleDescription: 'The Kage seals the bloodline of %target.' },
        { name: 'Avalanche Fist', tags: [t('Increase Damage Given', 35), t('Increase Damage Taken', 35)], battleDescription: 'An avalanche fist buries %target.' },
        { name: 'Unbroken Wall', ap: 40, tags: [t('Increase Damage Given', 35), t('Decrease Damage Taken', 35), t('Reflect', 35)], battleDescription: 'An unbroken wall forms around %user.' },
    ] },
    { key: 'kage-eclipse', name: 'Sovereign Eclipse', element: 'Dusk', jutsu: [
        { name: 'Endless Night', tags: [t('Lag'), t('Wound', 35)], battleDescription: 'An endless night closes over %target.' },
        { name: 'Black Sun', tags: [t('Increase Damage Taken', 35), t('Decrease Damage Given', 35)], battleDescription: 'A black sun burns above %target.' },
        { name: 'Devouring Dark', nuke: true, tags: [t('Lifesteal', 35)], battleDescription: 'The dark devours %target.' },
        { name: 'Silent Decree', tags: [t('Buff Prevent'), t('Ignition', 30)], battleDescription: 'A silent decree strips %target of every blessing.' },
        { name: 'Shroud of Night', ap: 40, tags: [t('Decrease Damage Taken', 35), t('Absorb', 35)], battleDescription: 'A shroud of night wraps %user.' },
    ] },
    { key: 'kage-tempest', name: 'Sovereign Tempest', element: 'Gale', jutsu: [
        { name: 'Heavenly Lance', range: 5, tags: [t('Pierce'), t('Wound', 35)], battleDescription: 'A lance from the sky strikes %target.' },
        { name: 'Maelstrom', tags: [t('Pull'), t('Increase Damage Taken', 35)], battleDescription: 'A maelstrom drags %target in.' },
        { name: 'Sky Breaker', nuke: true, tags: [t('Increase Damage Given', 35)], battleDescription: 'The sky breaks over %target.' },
        { name: 'Storm Seal', tags: [t('Elemental Seal'), t('Ignition', 35)], battleDescription: 'Lightning seals the chakra of %target.' },
        { name: 'Eye of Heaven', ap: 40, tags: [t('Overclock')], battleDescription: 'The heavens go still around %user.' },
    ] },
];

function sealKit(draft: DraftKit, rank: NpcBloodlineRank): NpcBloodlineKit {
    const raw = draft.jutsu.map((jutsu, index) => {
        const ap = jutsu.ap ?? 60;
        return {
            id: `npc-bl-${draft.key}-${index + 1}`,
            name: jutsu.name,
            type: 'Ninjutsu',
            element: draft.element,
            ap,
            range: jutsu.range ?? 4,
            effectPower: ap === 40 ? 0 : jutsu.nuke ? 50 : 40,
            method: 'SINGLE',
            tags: jutsu.tags.map((tag) => ({ name: tag.name, percent: tag.percent ?? 0 })),
            battleDescription: jutsu.battleDescription,
        };
    });
    return { key: draft.key, name: draft.name, rank, element: draft.element, jutsu: normalizePlayerBloodlineJutsus(raw, rank) };
}

/** The authored drafts, exposed so the test can prove the maker kept every tag. */
export const NPC_BLOODLINE_DRAFTS: Readonly<Record<NpcBloodlineRank, readonly DraftKit[]>> = {
    'B Rank': B_KITS,
    'A Rank': A_KITS,
    'S Rank': S_KITS,
};

export const NPC_BLOODLINE_KITS: Readonly<Record<NpcBloodlineRank, readonly NpcBloodlineKit[]>> = {
    'B Rank': B_KITS.map((kit) => sealKit(kit, 'B Rank')),
    'A Rank': A_KITS.map((kit) => sealKit(kit, 'A Rank')),
    'S Rank': S_KITS.map((kit) => sealKit(kit, 'S Rank')),
};

const RANKS: readonly NpcBloodlineRank[] = ['B Rank', 'A Rank', 'S Rank'];

/** Apply the level gate: none below 10, no A rank below 30. The Kage (S) are never gated. */
export function gateNpcBloodlineRank(rank: NpcBloodlineRank | null, level: number): NpcBloodlineRank | null {
    if (!rank) return null;
    if (rank === 'S Rank') return rank;
    if (!(level >= NPC_BLOODLINE_MIN_LEVEL)) return null;
    if (rank === 'A Rank' && level < NPC_A_RANK_BLOODLINE_MIN_LEVEL) return 'B Rank';
    return rank;
}

const A_RANK_DIFFICULTIES = new Set(['dangerous', 'elite']);

/**
 * The bloodline rank an NPC profile carries before the level gate.
 *
 * - `npcBloodline: 'none'` opts a fighter out (scripted lessons, copies of
 *   real players who bring their own bloodline).
 * - An explicit `npcBloodline: 'B Rank' | 'A Rank' | 'S Rank'` wins.
 * - The final story Kage (`pveDifficulty: 'final-kage'`) or `kage: true` is S.
 * - Bosses, master AIs, named challenges and dangerous/elite rolls are A.
 * - Everyone else is B.
 */
export function npcBloodlineRankForProfile(profile: Record<string, unknown>): NpcBloodlineRank | null {
    const explicit = profile.npcBloodline;
    if (explicit === 'none') return null;
    if (typeof explicit === 'string' && (RANKS as readonly string[]).includes(explicit)) return explicit as NpcBloodlineRank;
    if (profile.pveDifficulty === 'final-kage' || profile.kage === true) return 'S Rank';
    if (profile.isBossAi === true || profile.boss === true || profile.masterAi === true || profile.pveNamedChallenge === true
        || A_RANK_DIFFICULTIES.has(String(profile.pveDifficulty))) return 'A Rank';
    return 'B Rank';
}

function stableHash(text: string): number {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/** The same NPC always draws the same kit at a given rank. */
export function npcBloodlineKitFor(seed: string, rank: NpcBloodlineRank): NpcBloodlineKit {
    const pool = NPC_BLOODLINE_KITS[rank];
    return pool[stableHash(`${rank}:${seed}`) % pool.length]!;
}

const DAMAGE_TYPES = new Set(['Ninjutsu', 'Taijutsu', 'Bukijutsu', 'Genjutsu']);

/**
 * Seal a bloodline onto an NPC character: its rank multiplier (the same table
 * a forged player bloodline uses), its name, and its jutsu, stamped with the
 * rank so the tag, Wound and Poison caps read it. The damage jutsu fight in
 * the NPC's own discipline. Returns the jutsu to add to the NPC's kit.
 */
export function sealNpcBloodline(
    character: Record<string, unknown>,
    kit: NpcBloodlineKit,
    options: { specialty: string; level: number },
): Array<Record<string, unknown> & { id: string }> {
    character.bloodlineName = kit.name;
    character.bloodlineRank = kit.rank;
    character.bloodlineMult = deriveBloodlineMultiplier(`npc-bloodline-${kit.key}`, [{ id: `npc-bloodline-${kit.key}`, rank: kit.rank }]);
    const type = DAMAGE_TYPES.has(options.specialty) ? options.specialty : 'Ninjutsu';
    return kit.jutsu.map((entry) => {
        const jutsu: Record<string, unknown> & { id: string } = {
            ...structuredClone(entry),
            id: String(entry.id),
            type: entry.ap === 40 ? 'Any' : type,
            bloodlineRank: kit.rank,
        };
        if (COMBAT_RESOURCES_V2) Object.assign(jutsu, v2JutsuCosts(jutsu as { ap?: number; type?: string; chakraCost?: number; staminaCost?: number }, options.level, options.specialty));
        return jutsu;
    });
}
