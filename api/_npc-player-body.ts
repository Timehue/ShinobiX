/*
 * NPC player bodies (owner ruling 2026-12-10): "the NPC should be reflecting an
 * actual player of that level: bloodline, armor, stats, weapon, everything."
 *
 * An NPC is built as a player save of its level and sealed through the same
 * path a real player takes into a fight (`hydrateCharacterFromSave`), so its
 * stats, gear bonuses, armor reduction, item passives, weapon and bloodline
 * multiplier are computed by exactly the code that computes a player's:
 *
 *   - stats .......... the level's earned stat points (`earnedForLevel`, the
 *                      weakest real player of that level), split by the NPC's
 *                      own authored stat proportions, under the level's cap;
 *   - vitals ......... a player's HP, chakra and stamina for the level;
 *   - gear ........... the best catalog gear the level allows: a weapon of the
 *                      NPC's school and five armor pieces;
 *   - bloodline ...... its Bloodline Maker kit (`_npc-bloodlines.ts`) as a saved
 *                      bloodline, so the multiplier comes from the same table;
 *   - jutsu .......... its authored signature moves, then the bloodline kit,
 *                      then catalog jutsu of its school and elements up to a
 *                      player's 14-slot loadout, all at the level's mastery cap;
 *   - pouch .......... thrown weapons and pills in a prepared player's numbers,
 *                      unlocked by level like a player's.
 *
 * Tiers are a level offset, as in Cinderhold: a weaker NPC is a player five
 * levels below the fight, an elite one four above. Bosses and the Kage are a
 * player of the fight's level with their forms and AI, plus extra HP.
 *
 * Server-only. The client bundle never imports this file.
 */

import { ITEM_CATALOG, type CatalogItem } from './pvp/_item-catalog.js';
import { JUTSU_CATALOG } from './pvp/_jutsu-catalog.js';
import { hydrateCharacterFromSave } from './pvp/session.js';
import type { AdminCombatContent } from './_admin-content.js';
import { earnedForLevel, maxHpForLevel, maxChakraForLevel, maxStaminaForLevel, CHAKRA_BASE_V2, STAMINA_BASE_V2, STAT_KEYS } from './_xp-engine.js';
import { COMBAT_RESOURCES_V2 } from './_combat-resources.js';
import { statCapForLevel, jutsuLevelCapForLevel, MAX_STAT } from './combat-core/formulas.js';
import { LOADOUT_CAP_BASE } from './_entitlements.js';
import { isStepItemId } from '../shared/gear-steps.js';
import { effectiveItemLevelReq } from '../shared/item-level-gate.js';
import { jutsuPoints } from './_jutsu-points.js';
import { NPC_KIT_COUNTS, NPC_KIT_LEVELS } from './_npc-kit.js';
import type { NpcBloodlineKit } from './_npc-bloodlines.js';

type Stats = Record<string, number>;
type Jutsu = Record<string, unknown> & { id: string };

const BASE_STAT = 10;
const SCHOOLS = ['Ninjutsu', 'Taijutsu', 'Genjutsu', 'Bukijutsu'] as const;
const BASE_ELEMENTS = ['Fire', 'Water', 'Wind', 'Earth', 'Lightning'] as const;
const ARMOR_SLOTS = ['head', 'body', 'waist', 'legs', 'feet'] as const;

/** Body level offset per tier (owner ruling 2026-12-10, after Cinderhold's rank offsets). */
export const NPC_TIER_LEVEL_OFFSET: Readonly<Record<string, number>> = Object.freeze({
    weaker: -10, standard: 0, dangerous: 2, elite: 4,
});

/**
 * Extra HP on top of a player's pool. A one-on-one boss must outlast a duel.
 * Tuned with level-matched Rill sims (2026-12-10): bosses are hard and not a
 * guaranteed win. The four final Kage are VERY hard (owner: "not everyone
 * should beat them the first time", since the win makes you that village's
 * Kage): at x2 a maxed level-100 Rill wins about half of them. Above x2 the
 * fight runs into the round limit instead of being lost, so HP is not the lever
 * past this point. Ordinary bosses sit at x1.5: with player-built kits they
 * mostly win or lose on burst in the first rounds, so more HP only added
 * round-limit timeouts. Authored mission-kit bosses already fight with a full
 * planner, so they carry a player's pool.
 */
export const NPC_BOSS_HP_MULTIPLIER: { boss: number; kage: number; mission: number } = { boss: 1.5, kage: 2, mission: 1 };

function stableHash(text: string): number {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function clampLevel(level: number): number {
    return Math.max(1, Math.min(100, Math.floor(Number(level) || 1)));
}

/** Bosses, named challenges and the Kage. */
export function isNpcBoss(profile: Record<string, unknown>): boolean {
    return profile.isBossAi === true || profile.boss === true || profile.pveNamedChallenge === true
        || profile.pveDifficulty === 'final-kage' || profile.kage === true;
}

/** The level of the player an NPC is built as. */
export function npcBodyLevel(fightLevel: number, profile: Record<string, unknown>): number {
    const offset = isNpcBoss(profile) ? 0 : NPC_TIER_LEVEL_OFFSET[String(profile.pveDifficulty)] ?? 0;
    return clampLevel(clampLevel(fightLevel) + offset);
}

/**
 * A weaker-tier NPC is a player who never trained its jutsu up: half the cap.
 * With its -10 level body this is what lets a player run it over (owner,
 * 2026-12-10: "ones weaker than you obviously get ran over").
 */
export const NPC_WEAKER_MASTERY_FRACTION = 0.5;

/**
 * Jutsu levels a player of the body level would have: the level's jutsu cap
 * (10 below 15, 20 from 15, 30 from 30, 50 from 50), the most a player can
 * have trained. A weaker-tier NPC has NPC_WEAKER_MASTERY_FRACTION of its cap.
 */
export function npcJutsuMastery(bodyLevel: number, profile: Record<string, unknown>): number {
    const cap = jutsuLevelCapForLevel(clampLevel(bodyLevel));
    return !isNpcBoss(profile) && profile.pveDifficulty === 'weaker' ? Math.floor(cap * NPC_WEAKER_MASTERY_FRACTION) : cap;
}

/** The HP multiplier on top of a player's pool: Kage, then bosses, then 1. */
export function npcBossHpMultiplier(profile: Record<string, unknown>): number {
    if (profile.pveDifficulty === 'final-kage' || profile.kage === true) return NPC_BOSS_HP_MULTIPLIER.kage;
    if (!isNpcBoss(profile)) return 1;
    // Authored mission kits already fight with a full planner and A-rank kit.
    return profile.missionTactics === true ? NPC_BOSS_HP_MULTIPLIER.mission : NPC_BOSS_HP_MULTIPLIER.boss;
}

const GENERALS: Record<string, readonly string[]> = {
    Ninjutsu: ['willpower', 'speed'], Taijutsu: ['strength', 'speed'],
    Genjutsu: ['intelligence', 'willpower'], Bukijutsu: ['intelligence', 'strength'],
};

/**
 * Stat proportions: the authored stats when there are any, else a school-focused
 * build. Every stat keeps a floor share, as a real build does, so no point of
 * the level budget is lost when the favoured stats reach the cap.
 */
export function npcStatWeights(authored: Stats, specialty: string): Stats {
    const top = Math.max(0, ...STAT_KEYS.map((key) => Number(authored[key]) || 0));
    if (top > 0) return Object.fromEntries(STAT_KEYS.map((key) => [key, 0.2 + 0.8 * Math.max(0, Number(authored[key]) || 0) / top]));
    const offense = `${specialty.toLowerCase()}Offense`;
    const generals = GENERALS[specialty] ?? GENERALS.Ninjutsu!;
    return Object.fromEntries(STAT_KEYS.map((key) => [key, key === offense ? 3 : generals.includes(key) ? 1.7 : 1]));
}

/**
 * A player's allocated stats at this level: exactly `earnedForLevel(level)`
 * points split by `weights`, water-filled under the level's per-stat cap, on
 * the base 10 per stat. The same algorithm as Cinderhold's `npcStatsForLevel`
 * (shared/npc-village-roster.ts); `_npc-player-body.test.ts` proves the parity.
 */
export function npcStatsForBudget(weights: Stats, level: number): Stats {
    const lvl = clampLevel(level);
    const room = Math.min(statCapForLevel(lvl), MAX_STAT) - BASE_STAT;
    const keys = Object.keys(weights);
    const extra: Stats = Object.fromEntries(keys.map((key) => [key, 0]));
    let budget = earnedForLevel(lvl);
    let open = keys.filter((key) => weights[key]! > 0);
    while (budget > 0 && open.length) {
        const weightSum = open.reduce((sum, key) => sum + weights[key]!, 0);
        let spent = 0;
        const stillOpen: string[] = [];
        for (const key of open) {
            const share = Math.floor(budget * weights[key]! / weightSum);
            const add = Math.min(share, room - extra[key]!);
            extra[key]! += add; spent += add;
            if (extra[key]! < room) stillOpen.push(key);
        }
        if (spent === 0) {
            for (const key of [...stillOpen].sort((a, b) => weights[b]! - weights[a]!)) {
                if (budget - spent <= 0) break;
                extra[key]! += 1; spent += 1;
            }
            if (spent === 0) break;
        }
        budget -= spent;
        open = stillOpen.filter((key) => extra[key]! < room);
    }
    const out: Stats = {};
    for (const key of STAT_KEYS) out[key] = BASE_STAT + (extra[key] ?? 0);
    return out;
}

const RARITY_RANK: Record<string, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5 };
const QUALITY_RANK: Record<string, number> = { Standard: 0, Reinforced: 1, Rare: 2, Elite: 3, Legendary: 4, Mythic: 5 };
/** The legendary armor sets a player can wear (the passives differ, the stats match). */
const LEGENDARY_SETS = ['legendary', 'ironwall', 'bulwark', 'crimson', 'mirror'] as const;

function wearable(item: CatalogItem, level: number): boolean {
    // The level a player must reach to equip it: mythic gear is gated higher
    // than its printed levelReq (shared/item-level-gate.ts).
    return typeof item.levelReq === 'number' && effectiveItemLevelReq(item) <= level
        && !isStepItemId(item.id) && !item.id.startsWith('ranked-format');
}

function statSum(item: CatalogItem): number {
    return Object.values(item.bonuses ?? {}).reduce<number>((sum, value) => sum + (Number(value) || 0), 0);
}

const gearCache = new Map<string, Record<string, string>>();

/**
 * The best catalog gear a player of this level can wear: the strongest weapon
 * of the NPC's school, then for each armor slot the highest armor quality,
 * the largest stat bonus, the highest level requirement. Legendary armor is the
 * NPC's own set (seeded by `seed`), the way a player picks a set for its passive.
 */
export function bestLegalGear(specialty: string, level: number, seed = ''): Record<string, string> {
    const lvl = clampLevel(level);
    const set = LEGENDARY_SETS[stableHash(`set:${seed}`) % LEGENDARY_SETS.length]!;
    const key = `${specialty}|${lvl}|${set}`;
    const cached = gearCache.get(key);
    if (cached) return { ...cached };
    const items = Object.values(ITEM_CATALOG) as CatalogItem[];
    const offense = `${SCHOOLS.includes(specialty as typeof SCHOOLS[number]) ? specialty.toLowerCase() : 'ninjutsu'}Offense`;
    const gear: Record<string, string> = {};
    const weapon = items
        .filter((item) => item.slot === 'hand' && wearable(item, lvl) && Number(item.bonuses?.[offense]) > 0)
        .sort((a, b) => Number(b.bonuses?.[offense]) - Number(a.bonuses?.[offense])
            || (RARITY_RANK[b.rarity] ?? 0) - (RARITY_RANK[a.rarity] ?? 0)
            || Number(b.levelReq) - Number(a.levelReq) || a.id.localeCompare(b.id))[0];
    if (weapon) gear.hand = weapon.id;
    for (const slot of ARMOR_SLOTS) {
        const piece = items
            .filter((item) => item.slot === slot && wearable(item, lvl) && item.armorQuality != null)
            .filter((item) => item.armorQuality !== 'Legendary' || item.id.startsWith(`${set}-`))
            .sort((a, b) => (QUALITY_RANK[String(b.armorQuality)] ?? 0) - (QUALITY_RANK[String(a.armorQuality)] ?? 0)
                || statSum(b) - statSum(a) || Number(b.levelReq) - Number(a.levelReq) || a.id.localeCompare(b.id))[0];
        if (piece) gear[slot] = piece.id;
    }
    gearCache.set(key, gear);
    return { ...gear };
}

/** Elements by the awakening rule (one at level 2, two at 20), led by the NPC's own kit. */
export function npcElementsForBody(signature: readonly Jutsu[], level: number, seed: string): string[] {
    const counts = new Map<string, number>();
    for (const jutsu of signature) {
        const element = String(jutsu.element ?? '');
        if ((BASE_ELEMENTS as readonly string[]).includes(element)) counts.set(element, (counts.get(element) ?? 0) + 1);
    }
    const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([element]) => element);
    const start = stableHash(`elements:${seed}`) % BASE_ELEMENTS.length;
    for (let index = 0; index < BASE_ELEMENTS.length; index++) {
        const element = BASE_ELEMENTS[(start + index) % BASE_ELEMENTS.length]!;
        if (!ordered.includes(element)) ordered.push(element);
    }
    const lvl = clampLevel(level);
    return ordered.slice(0, lvl >= 20 ? 2 : lvl >= 2 ? 1 : 0);
}

/** A damaging attack, as opposed to a setup (buff, debuff, shield, sustain). */
function isAttack(jutsu: Record<string, unknown>): boolean {
    return Number(jutsu.effectPower) > 0 && Number(jutsu.ap) >= 60;
}

function isMovement(jutsu: Record<string, unknown>): boolean {
    return Array.isArray(jutsu.tags) && (jutsu.tags as Array<{ name?: unknown }>).some((tag) => tag?.name === 'Move');
}

/** A setup's role, so a kit carries different setups (not three Shields). */
function setupRole(jutsu: Record<string, unknown>): string {
    const names = (Array.isArray(jutsu.tags) ? jutsu.tags as Array<{ name?: unknown }> : []).map((tag) => String(tag?.name ?? '')).sort();
    return names.join('+');
}

/** At most this many setups in a full kit: a player's build (owner sims, 2026-12-10). */
const MAX_KIT_SETUPS = 6;

/**
 * Catalog jutsu a player of this school and these elements would field, built
 * the way a player builds a kit (owner, 2026-12-10: NPCs "should be reflecting
 * an actual player"): about half the kit is setups (damage up, damage taken
 * down, shields, sustain), each a different role and the strongest by the game's
 * own jutsu value (jutsuPoints), and the rest are the strongest 60-AP attacks of
 * its school. `held` is what the NPC already carries (its signature), so the
 * fill completes that kit rather than duplicating its role. Deterministic.
 */
export function npcCatalogFill(specialty: string, elements: readonly string[], exclude: ReadonlySet<string>, count: number,
    held: ReadonlyArray<Record<string, unknown>> = [], options: { attacksOnly?: boolean } = {}): string[] {
    if (count <= 0) return [];
    const usable = (jutsu: Record<string, unknown>) => {
        const element = String(jutsu.element ?? 'None');
        return (element === 'None' || elements.includes(element)) && !exclude.has(String(jutsu.id))
            && !String(jutsu.id).startsWith('starter-universal') && !jutsu.bloodlineRank && !isMovement(jutsu);
    };
    const value = (jutsu: Record<string, unknown>) => jutsuPoints(jutsu as never, null);
    const byValue = (a: Record<string, unknown>, b: Record<string, unknown>) => value(b) - value(a) || String(a.id).localeCompare(String(b.id));
    const pool = Object.values(JUTSU_CATALOG as Record<string, Record<string, unknown>>).filter(usable);
    const heldReal = held.filter((jutsu) => !isMovement(jutsu));
    const heldSetups = heldReal.filter((jutsu) => !isAttack(jutsu));
    const wantSetups = options.attacksOnly ? 0 : Math.max(0, Math.min(MAX_KIT_SETUPS, Math.ceil((heldReal.length + count) / 2)) - heldSetups.length);
    const roles = new Set(heldSetups.map(setupRole));
    const picked: string[] = [];
    for (const jutsu of pool.filter((entry) => !isAttack(entry) && Number(entry.effectPower) <= 0).sort(byValue)) {
        if (picked.length >= Math.min(wantSetups, count)) break;
        const role = setupRole(jutsu);
        if (roles.has(role)) continue;
        roles.add(role);
        picked.push(String(jutsu.id));
    }
    const attackRank = (jutsu: Record<string, unknown>) => (jutsu.type === specialty ? 0 : jutsu.type === 'Any' ? 1 : 2);
    for (const jutsu of pool.filter(isAttack).sort((a, b) => attackRank(a) - attackRank(b) || byValue(a, b))) {
        if (picked.length >= count) break;
        picked.push(String(jutsu.id));
    }
    return picked;
}

/** The level-gated pouch slots a player fills (Cinderhold's kit levels and counts). */
const POUCH: ReadonlyArray<{ slot: 'thrown' | 'item1' | 'item2' | 'item3'; id: string }> = [
    { slot: 'thrown', id: 'thrown-shuriken' },
    { slot: 'item1', id: 'item-attack-pill' },
    { slot: 'item2', id: 'item-defense-pill' },
    { slot: 'item3', id: 'item-smoke-bomb' },
];

/**
 * A prepared player's pouch, as the NPC item stock the PvE engines read
 * (`character.inventory` holds one entry per charge).
 */
export function equipNpcPlayerPouch(character: Record<string, unknown>, level: number): void {
    const lvl = clampLevel(level);
    const equipment = { ...(character.equipment as Record<string, string> | undefined ?? {}) };
    const items = [...(Array.isArray(character.pvpItems) ? character.pvpItems as CatalogItem[] : [])];
    const inventory: string[] = [];
    for (const { slot, id } of POUCH) {
        if (lvl < NPC_KIT_LEVELS[slot]) continue;
        equipment[slot] = id;
        if (!items.some((item) => item.id === id)) items.push(structuredClone(ITEM_CATALOG[id]!));
        for (let count = 0; count < (NPC_KIT_COUNTS[id] ?? 1); count++) inventory.push(id);
    }
    character.equipment = equipment;
    character.pvpItems = items;
    character.inventory = inventory;
}

export type NpcPlayerBody = {
    /** The hydrated character: stats with gear folded in, multipliers, weapon, catalog fill. */
    character: Record<string, unknown>;
    level: number;
    maxHp: number;
    maxChakra: number;
    maxStamina: number;
    itemShield: number;
};

/**
 * Build and seal a player of `bodyLevel` for this NPC. Returns the hydrated
 * character (which never carries the NPC's signature kit, so the caller lays
 * the authored moves and its identity on top) and its vitals.
 */
export function npcPlayerBody(options: {
    seed: string;
    specialty: string;
    bodyLevel: number;
    authoredStats: Stats;
    signature: readonly Jutsu[];
    bloodline: NpcBloodlineKit | null;
    beast?: boolean;
    /** Jutsu level for the loadout; defaults to the body level's cap. */
    mastery?: number;
    admin?: AdminCombatContent | null;
}): NpcPlayerBody {
    const level = clampLevel(options.bodyLevel);
    const specialty = SCHOOLS.includes(options.specialty as typeof SCHOOLS[number]) ? options.specialty : 'Ninjutsu';
    const elements = npcElementsForBody(options.signature, level, options.seed);
    const taken = new Set(options.signature.map((jutsu) => jutsu.id));
    const room = LOADOUT_CAP_BASE - options.signature.length - (options.bloodline?.jutsu.length ?? 0);
    const fill = npcCatalogFill(specialty, elements, taken, room, options.signature);
    const mastery = options.mastery ?? jutsuLevelCapForLevel(level);
    const gear = bestLegalGear(specialty, level, options.seed);
    if (options.beast) delete gear.hand;
    const maxHp = maxHpForLevel(level);
    const maxChakra = COMBAT_RESOURCES_V2 ? CHAKRA_BASE_V2 : maxChakraForLevel(level);
    const maxStamina = COMBAT_RESOURCES_V2 ? STAMINA_BASE_V2 : maxStaminaForLevel(level);
    const bloodlineId = options.bloodline ? `npc-bloodline-${options.bloodline.key}` : undefined;
    const saveCharacter: Record<string, unknown> = {
        name: 'npc', level, specialty, elements,
        stats: npcStatsForBudget(npcStatWeights(options.authoredStats, specialty), level),
        hp: maxHp, maxHp, chakra: maxChakra, maxChakra, stamina: maxStamina, maxStamina,
        equipment: gear,
        equippedJutsuIds: fill,
        jutsuMastery: fill.map((jutsuId) => ({ jutsuId, level: mastery, xp: 0 })),
        ...(bloodlineId ? { equippedBloodlineId: bloodlineId } : {}),
    };
    const save: Record<string, unknown> = {
        character: saveCharacter,
        ...(bloodlineId ? { savedBloodlines: [{ id: bloodlineId, name: options.bloodline!.name, rank: options.bloodline!.rank, jutsus: [] }] } : {}),
    };
    // A beast swings no weapon; its hide counts as the armor set (the same
    // stats and damage reduction a geared player of its level carries).
    const character = hydrateCharacterFromSave(saveCharacter, {}, save, options.admin ?? null);
    return {
        character,
        level,
        maxHp: Number(character.maxHp) || maxHp,
        maxChakra: Number(character.maxChakra) || maxChakra,
        maxStamina: Number(character.maxStamina) || maxStamina,
        itemShield: Math.max(0, Number(character.itemShield) || 0),
    };
}
