/*
 * pet-gauntlet — the Pet Gauntlet roguelike run engine (state machine only).
 *
 * A run = a sequence of escalating fights. Between fights you DRAFT from a shop
 * into a small run-only roster, field up to 2 of them, and chase element/role
 * SYNERGIES (lib/pet-synergies.ts). The fight itself is the deterministic grid
 * board battle — this module never simulates combat; the UI hands the fielded
 * (synergy-buffed) squad to runPetGridBattle (lib/pet-board-sim.ts) and reports
 * back win/loss.
 *
 * LOCKED DESIGN (owner): FRESH-DRAFT, RUN-ONLY pets pulled from the EXISTING
 * roster (rawPetPool → balanceBuiltInPetTemplate) — no new pets, and drafted pets
 * vanish at run end (the gauntlet never touches the player's real collection).
 * V1 originally fielded up to 2 pets so it could reuse the legacy 2v2 duel (since
 * retired) with ZERO engine/renderer changes; the run now resolves on the grid
 * board battle.
 *
 * Pure + deterministic: every roll is a function of (seed, round, rerolls) via a
 * seeded PRNG, so a run is reproducible (and server-validatable later). No
 * Math.random / Date.
 */

import type { Pet, PetRarity } from "../types/pet";
import type { BoardMods } from "./pet-board-sim";
import { rawPetPool } from "../data/pet-pool";
import { GAUNTLET_POOL_VERSION, gauntletTemplate } from "../../../shared/pet-element-history";
import { balanceBuiltInPetTemplate } from "./pet-balance";
import { derivePetRole, type PetRole } from "./pet-roles";
import { petStripVariant } from "./pet-presentation-keys";

// ── Tunables ─────────────────────────────────────────────────────────────────
// The in-run shop currency is VALOR — a run-local resource you earn by winning
// rounds and spend in the shop. It is NOT Ryo (the global game currency); Ryo is
// only ever PAID OUT as the run reward, server-side. Keeping them distinct means
// the gauntlet can never touch (or be cheated for) the player's real Ryo balance.
export const GAUNTLET_START_HEARTS = 3;
export const GAUNTLET_START_VALOR = 10;
export const GAUNTLET_ROSTER_CAP = 5;   // how many run-pets you can hold
export const GAUNTLET_FIELD_CAP = 5;    // how many you field on the board (= BOARD_SQUAD_MAX)
export const GAUNTLET_SHOP_SIZE = 4;
export const GAUNTLET_MAX_ROUNDS = 10;
export const GAUNTLET_SPIKE_ROUND = 7;  // enemies sharply harden from this round on (the late-game wall)
export const GAUNTLET_REROLL_COST = 1;
// Consolation Valor paid when you LOSE a round (but still have a heart). You stay
// on the same round to retry — losing costs a heart, not progress.
export const GAUNTLET_LOSS_VALOR = 3;
// Auto-battler MERGE: recruiting a pet you already own levels up the existing one
// instead of adding a duplicate. Each merge multiplies its core stats by this and
// bumps its ★ rank. Works even at a full roster (it doesn't add a slot).
export const GAUNTLET_MERGE_BOOST = 1.5;
// Premium currency exchange — spend Valor to bank persistent Fate Shards / Bone
// Charms. Unlocks ONLY once you've cleared round 9 (a deep-run reward), and each
// is a single buy per run; the SERVER additionally caps it to once per UTC day
// (the grant is server-authoritative — Valor is free + client-side, so the client
// never mints premium currency on its own).
export const GAUNTLET_PREMIUM_ROUND = 9;   // roundsCleared required to unlock the buys
export const GAUNTLET_SHARD_COST = 15;     // Valor for a Fate Shard
export const GAUNTLET_CHARM_COST = 10;     // Valor for a Bone Charm

const RARITY_COST: Record<PetRarity, number> = { standard: 3, rare: 5, legendary: 7, mythic: 9 };

// Pets kept OUT of the Gauntlet pool (both recruit + enemy) — pose art that
// renders broken on the board. (Breeze Finch ships baked motion-streak art, like
// the old Red Fox, that shows as a solid blob on the standee.)
export const GAUNTLET_EXCLUDED_IDS = new Set<string>(["standard-35"]);

// Balanced pool, indexed by rarity. Built once from the canonical templates —
// the SAME transform App.tsx applies (rawPetPool.map(balanceBuiltInPetTemplate)) —
// minus the excluded ids above.
const POOL: Pet[] = rawPetPool.map(balanceBuiltInPetTemplate).filter((p) => !GAUNTLET_EXCLUDED_IDS.has(p.id));
const POOL_BY_RARITY: Record<PetRarity, Pet[]> = { standard: [], rare: [], legendary: [], mythic: [] };
for (const p of POOL) (POOL_BY_RARITY[p.rarity] ??= []).push(p);

// ── Seeded PRNG (mulberry32) ─────────────────────────────────────────────────
function hashSeed(...nums: number[]): number {
    let h = 2166136261 >>> 0;
    for (const n of nums) { h = Math.imul(h ^ (n >>> 0), 16777619) >>> 0; h = Math.imul(h ^ (n >> 16), 16777619) >>> 0; }
    return h >>> 0;
}
// ── Rolls ────────────────────────────────────────────────────────────────────
// Every random value a run uses is a named DRAW: the shop and relic shelf for a
// round and reroll count, the round"s enemy squad, and each fight attempt (keyed
// on the hearts left, so a retry after a loss rolls a new fight). A rewarded run
// carries `draws`, which the server reveals one step at a time, only after the
// choices before that step are locked in (api/pet/gauntlet.ts, action "draw").
// A local practice run, and a run sealed before 2026-12-17, carries one `seed`
// instead, and every draw is derived from it exactly as before.
export const gauntletDrawLabel = {
    shop: (round: number, rerolls: number) => `shop:${round}:${rerolls}`,
    relic: (round: number, rerolls: number) => `relic:${round}:${rerolls}`,
    enemy: (round: number) => `enemy:${round}`,
    fight: (round: number, hearts: number) => `fight:${round}:${hearts}`,
};
/** The pre-2026-12-17 single-seed derivation of a draw (bit-for-bit the old rolls). */
export function seededGauntletDraw(seed: number, label: string): number {
    const s = seed >>> 0;
    const [kind, a, b] = label.split(":");
    const round = Number(a) >>> 0;
    const n = Number(b) >>> 0;
    if (kind === "shop") return hashSeed(s, round, n, 0x5407);
    if (kind === "relic") return hashSeed(s, round, n, 0x9e3d);
    if (kind === "enemy") return hashSeed(s, round, 0x3a17);
    if (kind === "fight") return (s * 7919 + round * 104729) >>> 0;
    throw new Error(`Unknown Gauntlet draw ${label}.`);
}
/** Error thrown when a rewarded run needs a roll the server has not revealed yet. */
export class GauntletDrawPendingError extends Error {
    readonly label: string;
    constructor(label: string) { super(`Gauntlet roll ${label} has not been revealed yet.`); this.label = label; }
}
export function gauntletDraw(run: { seed?: number; draws?: Record<string, number> }, label: string): number {
    const value = run.draws?.[label];
    if (typeof value === "number" && Number.isFinite(value)) return value >>> 0;
    if (typeof run.seed === "number") return seededGauntletDraw(run.seed, label);
    throw new GauntletDrawPendingError(label);
}
/** The board-fight seed for the current round"s current attempt. */
export function gauntletFightSeed(run: { seed?: number; draws?: Record<string, number>; round: number; hearts: number }): number {
    return gauntletDraw(run, gauntletDrawLabel.fight(run.round, run.hearts));
}

function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function pickN<T>(arr: T[], n: number, rng: () => number): T[] {
    const pool = arr.slice();
    const out: T[] = [];
    for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    return out;
}

// ── Difficulty curves (deterministic functions of round) ─────────────────────
/** Rarity tiers a player can DRAFT this round (escalates so the shop stays fresh). */
function shopRaritiesForRound(round: number): PetRarity[] {
    if (round <= 2) return ["standard", "standard", "standard", "rare"];
    if (round <= 4) return ["standard", "rare", "rare", "legendary"];
    if (round <= 6) return ["rare", "rare", "legendary", "legendary"];
    if (round <= 8) return ["rare", "legendary", "legendary", "mythic"];
    return ["legendary", "legendary", "mythic", "mythic"];
}
/** The enemy squad's rarity + size + a small per-round stat bump on top of rarity. */
function enemyRarityForRound(round: number): PetRarity {
    if (round <= 2) return "standard";
    if (round <= 5) return "rare";
    if (round <= 8) return "legendary";
    return "mythic";
}
function enemySizeForRound(round: number): number {
    if (round <= 2) return 2;
    if (round <= 4) return 3;
    if (round <= 6) return 4;
    return 5;   // BOARD_SQUAD_MAX
}
/**
 * Enemy stat multiplier per round — a gentle early ramp, then a sharp DIFFICULTY
 * SPIKE from round 7 (the "gauntlet hardens" wall) that keeps climbing to ~2× by
 * round 10, so a cruising squad must actually optimise (merges, positioning,
 * relics) to finish. Tunable: the spike base/step below.
 * Rounds 1–6: 1.00 → 1.20.  Round 7: ~1.46.  Round 10: ~1.97.
 */
export function enemyStatMultForRound(round: number): number {
    const base = 1 + (round - 1) * 0.04;
    const spike = round >= GAUNTLET_SPIKE_ROUND ? 0.22 + (round - GAUNTLET_SPIKE_ROUND) * 0.13 : 0;
    return base + spike;
}
/** Valor paid for clearing a round (run-local shop currency — NOT Ryo). */
function valorRewardForRound(round: number): number {
    return 4 + round;   // round 1 win = 5 valor … round 10 = 14 valor
}

// ── Shop items (Valor consumables) ───────────────────────────────────────────
// A fixed shelf of non-pet buys, alongside the rolled pet offers. Stat items add
// a permanent run-wide multiplier applied to the fielded squad at fight time
// (exactly like a synergy — so the board engine never changes); Mend restores a
// heart. Costs scale with the number already bought this run so they can't be
// spammed into a runaway squad.
export type GauntletItemId = "mend" | "whetstone" | "bulwark" | "vigor";
export interface GauntletItemDef {
    id: GauntletItemId; name: string; icon: string; blurb: string;
    baseCost: number; step: number; max: number;
}
export const GAUNTLET_ITEMS: GauntletItemDef[] = [
    { id: "mend",      name: "Field Medic",  icon: "vitality", blurb: "Restore 1 heart.",                 baseCost: 6, step: 3, max: 3 },
    { id: "whetstone", name: "Whetstone",    icon: "attack", blurb: "+8% Attack to your whole squad.",  baseCost: 4, step: 2, max: 6 },
    { id: "bulwark",   name: "Bulwark",      icon: "guard", blurb: "+8% Defense to your whole squad.", baseCost: 4, step: 2, max: 6 },
    { id: "vigor",     name: "Vigor Charm",  icon: "vitality", blurb: "+8% HP to your whole squad.",      baseCost: 4, step: 2, max: 6 },
];
const GAUNTLET_ITEM_BY_ID: Record<GauntletItemId, GauntletItemDef> =
    Object.fromEntries(GAUNTLET_ITEMS.map((d) => [d.id, d])) as Record<GauntletItemId, GauntletItemDef>;
/** The Valor cost of the NEXT purchase of an item, given how many are already owned. */
export function itemCost(def: GauntletItemDef, owned: number): number {
    return def.baseCost + def.step * Math.max(0, owned);
}
/** Run-wide stat buffs accumulated from shop items + relics (fractional pct). */
export interface GauntletBuffs { atk: number; def: number; hp: number; spd: number; }
const EMPTY_BUFFS: GauntletBuffs = { atk: 0, def: 0, hp: 0, spd: 0 };

// ── Relics (bought with Valor in the shop) ───────────────────────────────────
// Permanent run-long boons, owned at most once. A small shelf rolls each round
// alongside the pet offers, so a relic competes with recruiting/items for Valor.
// v1 effects are engine-light (squad stat scales folded into the buffs, plus two
// economy boons), so the determinism-locked board sim never changes.
export type RelicId =
    | "titan_heart" | "razor_fang" | "aegis_plating" | "swift_wind"      // stat
    | "merchant_charm" | "lucky_coin" | "beast_bond"                     // economy
    | "stoneward" | "phoenix_plume" | "bramble_mail" | "chain_charm" | "vampiric_fang";  // combat
export type RelicTier = "stat" | "economy" | "combat";
export interface RelicDef {
    id: RelicId; name: string; icon: string; blurb: string; cost: number; tier: RelicTier;
    stat?: Partial<GauntletBuffs>;   // squad stat scale folded into run.buffs on purchase
    valorPerRound?: number;          // passive Valor income each new round
    freeReroll?: boolean;            // first reroll each round is free
    mergeDiscount?: number;          // Valor knocked off each MERGE buy (min 0)
    mods?: Partial<BoardMods>;       // combat-relic effects applied to the board sim
}
export const GAUNTLET_RELICS: RelicDef[] = [
    // ── Stat — flat squad multipliers (cheapest tier) ───────────────────────────
    { id: "titan_heart",    name: "Titan's Heart",    icon: "vitality", blurb: "+25% squad HP for the run.",                  cost: 8, tier: "stat", stat: { hp: 0.25 } },
    { id: "razor_fang",     name: "Razor Fang",       icon: "", blurb: "+18% squad Attack for the run.",              cost: 8, tier: "stat", stat: { atk: 0.18 } },
    { id: "aegis_plating",  name: "Aegis Plating",    icon: "guard", blurb: "+25% squad Defense for the run.",             cost: 6, tier: "stat", stat: { def: 0.25 } },
    { id: "swift_wind",     name: "Swift Wind",       icon: "elementWind", blurb: "+20% squad Speed, so your pets act first.",     cost: 6, tier: "stat", stat: { spd: 0.20 } },
    // ── Economy — snowball your Valor ───────────────────────────────────────────
    { id: "merchant_charm", name: "Merchant's Charm", icon: "ryo", blurb: "+3 Valor at the start of every round.",       cost: 7, tier: "economy", valorPerRound: 3 },
    { id: "lucky_coin",     name: "Lucky Coin",       icon: "", blurb: "Your first reroll each round is free.",       cost: 4, tier: "economy", freeReroll: true },
    { id: "beast_bond",     name: "Beast Bond",       icon: "petTamer", blurb: "Merging a pet you own costs 2 less Valor.",   cost: 6, tier: "economy", mergeDiscount: 2 },
    // ── Combat — change how the fight plays out (priciest tier) ─────────────────
    { id: "stoneward",      name: "Stoneward",        icon: "elementEarth", blurb: "Each pet starts the fight shielded (15% max HP).", cost: 7, tier: "combat", mods: { shieldStartFrac: 0.15 } },
    { id: "phoenix_plume",  name: "Phoenix Plume",    icon: "", blurb: "The first ally to fall revives once at 35% HP.",    cost: 9, tier: "combat", mods: { reviveCharges: 1, reviveHpFrac: 0.35 } },
    { id: "bramble_mail",   name: "Bramble Mail",     icon: "", blurb: "Front-line pets reflect 15% of damage taken.",      cost: 6, tier: "combat", mods: { reflectPct: 0.15 } },
    { id: "chain_charm",    name: "Chain Charm",      icon: "elementLightning", blurb: "Basic attacks arc to a 2nd foe for 40%.",           cost: 7, tier: "combat", mods: { chainPct: 0.40 } },
    { id: "vampiric_fang",  name: "Vampiric Fang",    icon: "", blurb: "Your attacks heal for 15% of the damage dealt.",    cost: 7, tier: "combat", mods: { lifestealPct: 0.15 } },
];
const RELIC_BY_ID: Record<RelicId, RelicDef> =
    Object.fromEntries(GAUNTLET_RELICS.map((d) => [d.id, d])) as Record<RelicId, RelicDef>;
const RELIC_SHOP_SIZE = 3;   // relics shown per round (rolled from the not-owned pool)
export function relicDef(id: RelicId): RelicDef { return RELIC_BY_ID[id]; }
/** Total passive Valor-per-round granted by the owned relics. */
export function relicValorPerRound(relics: RelicId[]): number {
    return relics.reduce((s, id) => s + (RELIC_BY_ID[id]?.valorPerRound ?? 0), 0);
}
/** Whether the owned relics make the first reroll of a round free. */
export function hasFreeReroll(relics: RelicId[]): boolean {
    return relics.some((id) => RELIC_BY_ID[id]?.freeReroll);
}
/** Total Valor discount the owned relics apply to a MERGE buy. */
export function mergeDiscountFromRelics(relics: RelicId[]): number {
    return relics.reduce((s, id) => s + (RELIC_BY_ID[id]?.mergeDiscount ?? 0), 0);
}
/** Effective Valor cost of recruiting this offer — discounted when it's a merge. */
export function offerCost(run: GauntletRun, offer: GauntletOffer): number {
    return wouldMerge(run, offer.pet) ? Math.max(0, offer.cost - mergeDiscountFromRelics(run.relics)) : offer.cost;
}
/** Combine the owned combat relics into the board-sim player modifiers. */
export function boardModsFromRelics(relics: RelicId[]): Partial<BoardMods> {
    const m: BoardMods = { shieldStartFrac: 0, reflectPct: 0, chainPct: 0, lifestealPct: 0, reviveCharges: 0, reviveHpFrac: 0 };
    for (const id of relics) {
        const mod = RELIC_BY_ID[id]?.mods;
        if (!mod) continue;
        m.shieldStartFrac += mod.shieldStartFrac ?? 0;
        m.reflectPct += mod.reflectPct ?? 0;
        m.chainPct += mod.chainPct ?? 0;
        m.lifestealPct += mod.lifestealPct ?? 0;
        m.reviveCharges += mod.reviveCharges ?? 0;
        m.reviveHpFrac = Math.max(m.reviveHpFrac, mod.reviveHpFrac ?? 0);
    }
    return m;
}

// ── Run-pet instantiation (run-only copies) ──────────────────────────────────
/** Clone a template into a run-only pet: a unique instance id (so duplicates and
 *  the UI keys never collide) + a PINNED role (derived from the ORIGINAL id, since
 *  the new id would otherwise re-roll derivePetRole's variant). */
function instantiate(template: Pet, instanceN: number, statMult = 1): Pet {
    const role: PetRole = (template.role as PetRole | undefined) ?? derivePetRole(template).role;
    const scale = (v: number, min: number) => Math.max(min, Math.round(v * statMult));
    return {
        ...template,
        // Unique id whose trailing 10-digit suffix petStripVariant() strips back to
        // the canonical `<rarity>-<index>` — so BOTH the 2.5D pose art (keyed by that
        // id) AND the published pet:/petbody: shared portrait resolve for the drafted
        // copy. We deliberately do NOT pin bodyImage here: pinning the idle pose made
        // petCardImage return the pose ahead of the clean shared portrait the Pet Yard
        // uses, so the gauntlet showed a (cached, boxed) pose while the yard was clean.
        // Leaving bodyImage as the template's lets the run-pet resolve exactly like a
        // real pet (shared portrait first, idle pose as the fallback).
        id: `${template.id}-${1000000000 + instanceN}`,
        role,
        hp: scale(template.hp, 1),
        attack: scale(template.attack, 1),
        defense: scale(template.defense, 0),
        speed: scale(template.speed, 1),
    };
}

// ── Run state ────────────────────────────────────────────────────────────────
export interface GauntletOffer { pet: Pet; cost: number; }
export type GauntletStatus = "drafting" | "fighting" | "won" | "lost";

/** Where a run's rolls come from: server-revealed `draws`, or one local `seed`. */
export type GauntletDrawSource = { poolVersion?: number; seed?: number; draws?: Record<string, number> };

export interface GauntletRun {
    poolVersion?: number;
    /** A practice run's (or a pre-2026-12-17 run's) single seed. */
    seed?: number;
    /** A rewarded run's server-revealed rolls, by gauntletDrawLabel. */
    draws?: Record<string, number>;
    round: number;            // 1-based current round
    maxRounds: number;
    hearts: number;
    valor: number;            // run-local shop currency (NOT Ryo)
    rerolls: number;          // shop rerolls this round (also salts the shop roll)
    instanceCounter: number;  // monotonic → unique run-pet ids
    roster: Pet[];            // drafted run-pets you hold
    stars: Record<string, number>;  // merge rank per roster pet id (absent/1 = base, 2 = one merge, …)
    fieldIds: string[];       // which roster pets are fielded (≤ FIELD_CAP), lead first
    shop: GauntletOffer[];
    itemsBought: Record<GauntletItemId, number>;  // how many of each shop item bought
    relics: RelicId[];        // owned relics (each at most once)
    relicShop: RelicId[];     // relic offers available this round
    buffs: GauntletBuffs;     // run-wide squad stat boosts from items + relics
    roundsCleared: number;    // rounds WON so far (drives the Ryo reward + leaderboard)
    boughtFateShard: boolean; // queued a Fate Shard buy this run (granted server-side at run end)
    boughtBoneCharm: boolean; // queued a Bone Charm buy this run
    status: GauntletStatus;
    log: string[];
}

function rollShop(run: GauntletDrawSource, round: number, rerolls: number): GauntletOffer[] {
    const rng = mulberry32(gauntletDraw(run, gauntletDrawLabel.shop(round, rerolls)));
    return shopRaritiesForRound(round).slice(0, GAUNTLET_SHOP_SIZE).map((rarity) => {
        const tier = POOL_BY_RARITY[rarity] ?? [];
        const pet = tier.length ? tier[Math.floor(rng() * tier.length)] : POOL[0];
        return { pet: gauntletTemplate(pet, run.poolVersion), cost: RARITY_COST[pet.rarity] };
    });
}

/** Roll the relic shelf for a round — up to RELIC_SHOP_SIZE relics not yet owned. */
function rollRelicShop(run: GauntletDrawSource, round: number, rerolls: number, owned: RelicId[]): RelicId[] {
    const rng = mulberry32(gauntletDraw(run, gauntletDrawLabel.relic(round, rerolls)));
    const pool = GAUNTLET_RELICS.map((d) => d.id).filter((id) => !owned.includes(id));
    return pickN(pool, RELIC_SHOP_SIZE, rng);
}

/** Start a fresh run. Deterministic from the seed, or from the server's revealed draws. */
export function startGauntletRun(source: number | Record<string, number>, poolVersion = GAUNTLET_POOL_VERSION): GauntletRun {
    const rolls: GauntletDrawSource = typeof source === "number" ? { seed: source >>> 0 } : { draws: { ...source } };
    rolls.poolVersion = poolVersion;
    return {
        ...rolls,
        round: 1,
        maxRounds: GAUNTLET_MAX_ROUNDS,
        hearts: GAUNTLET_START_HEARTS,
        valor: GAUNTLET_START_VALOR,
        rerolls: 0,
        instanceCounter: 0,
        roster: [],
        stars: {},
        fieldIds: [],
        shop: rollShop(rolls, 1, 0),
        itemsBought: { mend: 0, whetstone: 0, bulwark: 0, vigor: 0 },
        relics: [],
        relicShop: rollRelicShop(rolls, 1, 0, []),
        buffs: { ...EMPTY_BUFFS },
        roundsCleared: 0,
        boughtFateShard: false,
        boughtBoneCharm: false,
        status: "drafting",
        log: ["The Gauntlet begins. Draft your squad."],
    };
}

/** Buy shop offer #i into the roster (if affordable + room). */
export function buyOffer(run: GauntletRun, offerIndex: number): GauntletRun {
    if (run.status !== "drafting") return run;
    const offer = run.shop[offerIndex];
    if (!offer) return run;
    // MERGE: if you already hold this pet, level the existing copy up instead of
    // adding a duplicate (so it works even at a full roster — it adds no slot).
    // A Beast Bond relic discounts the merge cost.
    const dupIdx = run.roster.findIndex((p) => petStripVariant(p.id) === offer.pet.id);
    if (dupIdx >= 0) {
        const cost = Math.max(0, offer.cost - mergeDiscountFromRelics(run.relics));
        if (run.valor < cost) return run;
        const existing = run.roster[dupIdx];
        const merged: Pet = {
            ...existing,
            hp: Math.max(1, Math.round(existing.hp * GAUNTLET_MERGE_BOOST)),
            attack: Math.max(1, Math.round(existing.attack * GAUNTLET_MERGE_BOOST)),
            defense: Math.max(0, Math.round(existing.defense * GAUNTLET_MERGE_BOOST)),
            speed: Math.max(1, Math.round(existing.speed * GAUNTLET_MERGE_BOOST)),
        };
        return {
            ...run,
            valor: run.valor - cost,
            roster: run.roster.map((p, i) => (i === dupIdx ? merged : p)),
            stars: { ...run.stars, [existing.id]: (run.stars[existing.id] ?? 1) + 1 },
            shop: run.shop.filter((_, i) => i !== offerIndex),
            log: [...run.log, `${existing.name} merged to ${(run.stars[existing.id] ?? 1) + 1} stars.`],
        };
    }
    if (run.valor < offer.cost) return run;
    if (run.roster.length >= GAUNTLET_ROSTER_CAP) return run;
    const pet = instantiate(offer.pet, run.instanceCounter);
    const roster = [...run.roster, pet];
    // Auto-field newcomers while there's an open fielded slot.
    const fieldIds = run.fieldIds.length < GAUNTLET_FIELD_CAP ? [...run.fieldIds, pet.id] : run.fieldIds;
    return {
        ...run,
        valor: run.valor - offer.cost,
        instanceCounter: run.instanceCounter + 1,
        roster,
        fieldIds,
        shop: run.shop.filter((_, i) => i !== offerIndex),
    };
}

/** Merge rank of a roster pet (1 = base, 2 = one merge, …). For UI badges. */
export function petStar(run: GauntletRun, petId: string): number {
    return run.stars[petId] ?? 1;
}

/** Would buying this template merge into an owned pet (vs. add a new one)? */
export function wouldMerge(run: GauntletRun, template: Pet): boolean {
    return run.roster.some((p) => petStripVariant(p.id) === template.id);
}

/** Buy a Valor shop item (Mend heals a heart; the rest add a run-wide squad buff). */
export function buyItem(run: GauntletRun, itemId: GauntletItemId): GauntletRun {
    if (run.status !== "drafting") return run;
    const def = GAUNTLET_ITEM_BY_ID[itemId];
    if (!def) return run;
    const owned = run.itemsBought[itemId] ?? 0;
    if (owned >= def.max) return run;
    if (itemId === "mend" && run.hearts >= GAUNTLET_START_HEARTS) return run;   // already topped up
    const cost = itemCost(def, owned);
    if (run.valor < cost) return run;
    const next: GauntletRun = {
        ...run,
        valor: run.valor - cost,
        itemsBought: { ...run.itemsBought, [itemId]: owned + 1 },
    };
    if (itemId === "mend") next.hearts = Math.min(GAUNTLET_START_HEARTS, run.hearts + 1);
    else if (itemId === "whetstone") next.buffs = { ...run.buffs, atk: run.buffs.atk + 0.08 };
    else if (itemId === "bulwark") next.buffs = { ...run.buffs, def: run.buffs.def + 0.08 };
    else if (itemId === "vigor") next.buffs = { ...run.buffs, hp: run.buffs.hp + 0.08 };
    return next;
}

/** Buy a relic from the relic shelf (Valor; owned at most once). Stat relics fold
 *  into the run buffs immediately; economy relics take effect via their helpers. */
export function buyRelic(run: GauntletRun, relicId: RelicId): GauntletRun {
    if (run.status !== "drafting") return run;
    if (!run.relicShop.includes(relicId) || run.relics.includes(relicId)) return run;
    const def = RELIC_BY_ID[relicId];
    if (!def || run.valor < def.cost) return run;
    return {
        ...run,
        valor: run.valor - def.cost,
        relics: [...run.relics, relicId],
        relicShop: run.relicShop.filter((id) => id !== relicId),
        buffs: mergeRelicStat(run.buffs, def.stat),
    };
}

/** Whether the premium Fate Shard / Bone Charm buys are unlocked (cleared round 9). */
export function premiumUnlocked(run: GauntletRun): boolean {
    return run.roundsCleared >= GAUNTLET_PREMIUM_ROUND;
}

/** Queue a premium-currency buy with Valor (once per run; only after clearing round
 *  9). The persistent grant is applied SERVER-SIDE at run end (daily-capped) — this
 *  just spends the Valor + flags the intent so the client can't mint currency. */
export function buyPremium(run: GauntletRun, kind: "fateShard" | "boneCharm"): GauntletRun {
    if (run.status !== "drafting" || !premiumUnlocked(run)) return run;
    if (kind === "fateShard") {
        if (run.boughtFateShard || run.valor < GAUNTLET_SHARD_COST) return run;
        return { ...run, valor: run.valor - GAUNTLET_SHARD_COST, boughtFateShard: true };
    }
    if (run.boughtBoneCharm || run.valor < GAUNTLET_CHARM_COST) return run;
    return { ...run, valor: run.valor - GAUNTLET_CHARM_COST, boughtBoneCharm: true };
}

/** Reroll the shop — re-rolls both the pet offers and the relic shelf. The first
 *  reroll of a round is free with the Lucky Coin relic. */
export function rerollShop(run: GauntletRun): GauntletRun {
    if (run.status !== "drafting") return run;
    const cost = hasFreeReroll(run.relics) && run.rerolls === 0 ? 0 : GAUNTLET_REROLL_COST;
    if (run.valor < cost) return run;
    const rerolls = run.rerolls + 1;
    return {
        ...run,
        valor: run.valor - cost,
        rerolls,
        shop: rollShop(run, run.round, rerolls),
        relicShop: rollRelicShop(run, run.round, rerolls, run.relics),
    };
}

/** Apply the run-wide item + relic buffs to a fielded squad (run-only copies; min-1 stats). */
export function applyGauntletBuffs(pets: Pet[], buffs: GauntletBuffs): Pet[] {
    if (buffs.atk === 0 && buffs.def === 0 && buffs.hp === 0 && buffs.spd === 0) return pets;
    return pets.map((p) => ({
        ...p,
        hp: Math.max(1, Math.round(p.hp * (1 + buffs.hp))),
        attack: Math.max(1, Math.round(p.attack * (1 + buffs.atk))),
        defense: Math.max(0, Math.round(p.defense * (1 + buffs.def))),
        speed: Math.max(1, Math.round(p.speed * (1 + buffs.spd))),
    }));
}

/** Add a relic's stat scale into the accumulated run buffs. */
function mergeRelicStat(buffs: GauntletBuffs, stat?: Partial<GauntletBuffs>): GauntletBuffs {
    if (!stat) return buffs;
    return {
        atk: buffs.atk + (stat.atk ?? 0),
        def: buffs.def + (stat.def ?? 0),
        hp: buffs.hp + (stat.hp ?? 0),
        spd: buffs.spd + (stat.spd ?? 0),
    };
}

/** Release a run-pet from the roster (no refund — v1 keeps the economy simple). */
export function releasePet(run: GauntletRun, petId: string): GauntletRun {
    if (run.status !== "drafting") return run;
    const stars = { ...run.stars };
    delete stars[petId];
    return {
        ...run,
        roster: run.roster.filter((p) => p.id !== petId),
        stars,
        fieldIds: run.fieldIds.filter((id) => id !== petId),
    };
}

/** Set which roster pets are fielded (clamped to FIELD_CAP, order = lead first). */
export function setField(run: GauntletRun, fieldIds: string[]): GauntletRun {
    if (run.status !== "drafting") return run;
    const valid = fieldIds.filter((id) => run.roster.some((p) => p.id === id)).slice(0, GAUNTLET_FIELD_CAP);
    return { ...run, fieldIds: valid };
}

/** The fielded pets (lead first), in roster order of fieldIds. */
export function fieldedPets(run: GauntletRun): Pet[] {
    return run.fieldIds.map((id) => run.roster.find((p) => p.id === id)).filter((p): p is Pet => !!p);
}

/** The deterministic enemy squad for the current round. */
export function enemySquadForRound(run: GauntletRun): Pet[] {
    const rng = mulberry32(gauntletDraw(run, gauntletDrawLabel.enemy(run.round)));
    const rarity = enemyRarityForRound(run.round);
    const size = enemySizeForRound(run.round);
    const mult = enemyStatMultForRound(run.round);
    const tier = POOL_BY_RARITY[rarity] ?? POOL_BY_RARITY.standard;
    return pickN(tier, size, rng).map((tpl, i) => instantiate(gauntletTemplate(tpl, run.poolVersion), 100000 + run.round * 10 + i, mult));
}

/** Begin the current round's fight (requires at least one fielded pet). */
export function beginFight(run: GauntletRun): GauntletRun {
    if (run.status !== "drafting" || run.fieldIds.length === 0) return run;
    return { ...run, status: "fighting" };
}

/**
 * Apply the result of the current round's fight.
 * Win → gold reward + advance (clearing the final round = "won").
 * Loss → lose a heart (0 hearts = "lost"). If a heart remains you do NOT advance:
 *   you stay on the SAME round to retry, and get a little consolation Valor to
 *   adjust your squad/positions. (The final round is the exception — surviving it
 *   with a heart still counts as clearing the Gauntlet.)
 * On a WIN a fresh shop rolls for the next round; on a retry you keep your shop.
 */
export function applyRoundResult(run: GauntletRun, won: boolean): GauntletRun {
    if (run.status !== "fighting") return run;
    const nextRound = run.round + 1;
    const income = relicValorPerRound(run.relics);   // passive Valor when entering the next round
    if (won) {
        const reward = valorRewardForRound(run.round);
        const roundsCleared = run.roundsCleared + 1;
        if (run.round >= run.maxRounds) {
            return { ...run, status: "won", valor: run.valor + reward, roundsCleared, log: [...run.log, `Round ${run.round} won. THE GAUNTLET IS CLEARED!`] };
        }
        return {
            ...run, status: "drafting", round: nextRound, valor: run.valor + reward + income, roundsCleared, rerolls: 0,
            shop: rollShop(run, nextRound, 0),
            relicShop: rollRelicShop(run, nextRound, 0, run.relics),
            log: [...run.log, `Round ${run.round} won! +${reward}${income ? `+${income}` : ""} Valor. Draft for round ${nextRound}.`],
        };
    }
    const hearts = run.hearts - 1;
    if (hearts <= 0) {
        return { ...run, status: "lost", hearts: 0, log: [...run.log, `Round ${run.round} lost and you're out of hearts. Run over.`] };
    }
    if (run.round >= run.maxRounds) {
        return { ...run, status: "won", hearts, log: [...run.log, `Final round lost, but you survived the Gauntlet with ${hearts} ${hearts === 1 ? "heart" : "hearts"} left.`] };
    }
    // Stay on the SAME round — losing costs a heart, not progress. A little
    // consolation Valor lets you regroup (re-draft, merge, or re-position) and
    // retry. Keep the current shop so the player decides how to spend it.
    return {
        ...run, status: "drafting", hearts, valor: run.valor + GAUNTLET_LOSS_VALOR,
        log: [...run.log, `Round ${run.round} lost. ${hearts} ${hearts === 1 ? "heart" : "hearts"} left. +${GAUNTLET_LOSS_VALOR} Valor. Regroup and retry round ${run.round}.`],
    };
}
