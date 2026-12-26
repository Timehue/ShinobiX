import type { RelicBonuses } from '../../../shared/relics';
/*
 * Combat-related pure types: stats, jutsu, equipment, items, bloodlines,
 * training state. All data shapes — no runtime emit, no helpers. The
 * helper functions that operate on these (normalizeEquipmentSlot,
 * armorReductionForQuality, etc.) stay in App.tsx for now and will move
 * in Pass 3.
 *
 * Extracted from App.tsx.
 */

import type { JutsuType, JutsuElement, JutsuTarget, JutsuMethod, Rank } from "./core";

export type Stats = {
    strength: number;
    speed: number;
    intelligence: number;
    willpower: number;
    bukijutsuOffense: number;
    bukijutsuDefense: number;
    taijutsuOffense: number;
    taijutsuDefense: number;
    genjutsuOffense: number;
    genjutsuDefense: number;
    ninjutsuOffense: number;
    ninjutsuDefense: number;
};

export type JutsuMastery = { jutsuId: string; level: number; xp: number };

export type JutsuTag = { name: string; percent: number };

/** Optional player-selected combat plate for an offensive 60 AP bloodline jutsu.
 * Omitted means the resolver chooses from the jutsu's element/tags as before. */
export type JutsuVisualEffect =
    | "fire60" | "wind60" | "water60" | "lightning60" | "earth60"
    | "fire" | "water" | "wind" | "lightning" | "earth"
    | "blood" | "shadow" | "poison" | "magma" | "metal"
    | "slash" | "impact" | "pierce" | "throwable" | "weapon" | "namedWeapon" | "heavy"
    | "heal" | "shield" | "reflect" | "absorb" | "spark" | "seal" | "cleanse" | "buff" | "debuff" | "drain"
    | "wound" | "burn" | "poisonCloud" | "ko";

export type Jutsu = {
    id: string;
    name: string;
    type: JutsuType;
    element: JutsuElement;
    ap: number;
    range: number;
    /** Marks player-authored ground zones for save/load compatibility. */
    groundRangeVersion?: 2;
    effectPower: number;
    cooldown: number;
    currentCooldown: number;
    chakraCost: number;
    staminaCost: number;
    healthCost: number;
    target: JutsuTarget;
    method: JutsuMethod;
    battleDescription: string;
    healthCostReducePerLvl: number;
    chakraCostReducePerLvl: number;
    staminaCostReducePerLvl: number;
    tags: JutsuTag[];
    description?: string;
    image?: string;
    // Epoch-ms recency stamp, set when an admin creates/edits a jutsu in the
    // editor. Used by the shared-admin-content merge to keep the NEWER copy when
    // the same jutsu id exists in more than one admin save — without it the
    // last-pulled (often stale) copy clobbers a fresh edit. Absent on content
    // never touched by the new editor path (treated as oldest).
    updatedAt?: number;
    bloodlineRank?: Rank; // set on bloodline jutsus; absent = global/starter
    // Explicit "utility = deals no damage" flag. When absent, the legacy 40-AP
    // convention applies (see isZeroDamageFortyApJutsu). Decouples AP cost from
    // whether a jutsu deals damage.
    isUtility?: boolean;
    // Mechanical element for the WEATHER system, decoupled from the cosmetic
    // `element` (which carries a bloodline's flavor name, e.g. "Crystal"). One
    // of the five base elements → gains/loses damage with matching weather;
    // "None" → no weather buff or debuff. Set on bloodline jutsu by the Bloodline
    // Maker; absent on starters/items, which fall back to `element`.
    weatherElement?: JutsuElement;
    visualEffect?: JutsuVisualEffect;
};

export type EquipmentSlot =
    // "aura" is RESERVED for the Aura Sphere — the one forever-improving keystone,
    // whose power lives in its accumulated progression (getActiveAuraSphereBonuses),
    // not in `bonuses`. "relic" is the slot for story keepsakes and trinkets, which
    // used to sit on "aura" and silently evicted the sphere when equipped.
    | "aura" | "relic" | "hand" | "gloves" | "body" | "waist" | "legs" | "feet" | "head"
    // "item" is the canonical slot a combat item (Attack/Defense Pill, Smoke Bomb)
    // is AUTHORED on; item1/item2/item3 are the three dedicated equipment KEYS it
    // equips into so all three can be carried at once (legacy bare "item" is kept
    // for back-compat with saves that stored a single combat item there).
    | "item" | "item1" | "item2" | "item3" | "thrown" | "potion" | "weapon" | "armor" | "accessory"
    | "fishingPole" | "pickaxe" | "kama" | "axe"
    // The clan scroll (a scroll id, not an item). Only the server writes it.
    | "scroll";

export type ArmorQuality = "Standard" | "Reinforced" | "Rare" | "Elite" | "Legendary" | "Mythic";

export type GameItem = {
    id: string;
    name: string;
    slot: EquipmentSlot;
    rarity: "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";
    cost: number;
    /** Pre-scale cost of an item whose shelf price was raised (shared/shop-pricing.ts).
     *  NPC buy-back is priced from this, so a higher price never raises a sale. */
    saleBasis?: number;
    /** Schematic-built gear: the built-in whose name and art this piece wears. */
    lookId?: string;
    description: string;
    /** Priced utility item, not gear; keeps its authored level gate despite rarity. */
    serviceItem?: boolean;
    armorQuality?: ArmorQuality;
    /** Exact damage reduction (a fraction) for gear step drops; otherwise the quality table decides. */
    armorReduction?: number;
    levelReq?: number;
    image?: string;
    weaponElement?: JutsuElement;
    weaponRange?: number;
    weaponCooldown?: number;
    weaponEp?: number;
    weaponEffect?: "Absorb" | "Lifesteal" | "Reflect" | "Increase Damage Given" | "Decrease Damage Given" | "Decrease Damage Taken" | "Increase Damage Taken" | "Shield" | "Wound" | "Poison";
    weaponEffectValue?: number;
    weaponEffectTarget?: "enemy" | "both"; // "both" = applies effect to both player and enemy (e.g. Smoke Bomb)
    apCost?: number; // override the default AP cost for this item in combat
    // Flat in-battle restore (potions). Applied directly to the current
    // chakra/stamina pool (clamped to max) when the item is USED — NOT a
    // passive stat bonus, so equipping the item never inflates maxChakra/
    // maxStamina. Distinct from bonuses.maxChakra (which the old 0.35×max
    // consumable formula keyed off and which DOES raise the cap when worn).
    restoreChakra?: number;
    restoreStamina?: number;
    weaponTags?: Array<{ name: string; percent: number }>; // Named Weapon multi-tag support
    flavorText?: string; // Player-written flavor text on Named Weapons
    bonuses: Partial<Stats> & RelicBonuses & {
        maxHp?: number;
        maxChakra?: number;
        maxStamina?: number;
        damagePercent?: number;
        absorbPercent?: number;
        lifeStealPercent?: number;
        shield?: number;
        reflectPercent?: number;
        /*
         * PvE-ONLY power (relics). Unlike the stat bonuses above, these are NOT
         * clamped by the per-rank stat cap, so they keep working for a fully
         * maxed fighter — which is exactly why they are restricted to PvE. They
         * are read only by the server PvE engines (api/solo-pve/_engine.ts,
         * api/towers/_engine.ts); api/pvp/move.ts never touches them, so PvP is
         * unaffected by construction. See api/pvp/_multipliers.ts derivePveBonuses.
         */
        pveDamagePercent?: number;
        pveDamageTakenPercent?: number;
    };
};

export type EquipmentSlots = Partial<Record<EquipmentSlot, string>>;

export type SavedBloodline = {
    id: string;
    name: string;
    rank: Rank;
    image?: string;
    specialElement?: string;
    // Bloodline-wide weather affinity: which base element (or "None") the
    // special element behaves as for the weather system. Stamped onto every
    // jutsu's weatherElement on save.
    weatherElement?: JutsuElement;
    lore?: string;
    jutsus: Jutsu[];
    totalPoints: number;
};

export type ReviewBloodline = SavedBloodline & {
    ownerName?: string;
    ownerKey?: string;
    /** Exact image stored on this owner's save before any shared presentation fallback. */
    ownerImage?: string;
};

export type ActiveTraining = {
    label: string;
    stat: keyof Stats;
    xp: number;
    statGain: number;
    staminaCost: number;
    startedAt?: number;
    endsAt: number;
    expiresAt?: number;
    // Total run length in ms, recorded at start so a cancel can prorate the
    // reward by elapsed time. Optional: saves created before this field shipped
    // fall back to a label-based duration lookup.
    durationMs?: number;
    // Single-use token minted by /api/training/start (server-auth). The chosen
    // stat's gain is sealed server-side; /complete redeems it. Absent when the
    // server is unavailable — the client then applies the local gain (bounded by
    // the save sanitizer) so a hiccup never strands a player mid-session.
    token?: string;
};

// A 2nd jutsu training lined up behind the active one. Ryo is paid up-front at
// queue time and the duration is locked then (training bonuses baked in), so when
// the active training completes the queue auto-promotes with no further cost.
export type QueuedJutsuTraining = {
    serverToken?: string;
    jutsuId: string;
    label: string;
    fromLevel: number;
    toLevel: number;
    ryoCost: number;
    /** "honorSeals" for a Lv 30→40 Seal lesson (sealCost Seals); absent = a ryo lesson. */
    currency?: "ryo" | "honorSeals";
    sealCost?: number;
    durationMs: number;
};

export type ActiveJutsuTraining = {
    serverToken?: string;
    jutsuId: string;
    label: string;
    fromLevel: number;
    toLevel: number;
    ryoCost: number;
    /** "honorSeals" for a Lv 30→40 Seal lesson (sealCost Seals); absent = a ryo lesson. */
    currency?: "ryo" | "honorSeals";
    sealCost?: number;
    startedAt: number;
    endsAt: number;
    // Optional queued 2nd training; auto-promotes to active on completion.
    // See lib/jutsu-training-queue.ts (global runner) + screens/Training.tsx (UI).
    next?: QueuedJutsuTraining | null;
    // Set when this training was auto-promoted from a queued `.next`. Tells the
    // global runner to also auto-GRANT this training the instant its (back-dated)
    // timer is up — so a player who queued two trainings collects both levels on
    // their next login with zero clicks, instead of logging in just to claim.
    autoClaim?: boolean;
};
