// Battle-only data. The Warfront worker has no inventory, expeditions or shop.
import type { Pet } from "../types/pet";

// ── PVP battle gear ──────────────────────────────────────────────────────
// Pet-battle-themed gear equipped in a pet's PVP slot, applied to BOTH
// combatants — from their own loadout — during a pet arena battle. Every effect
// is pure and loadout-driven, so both clients in a synced battle compute the
// identical result and deterministic ranked/PvP fights stay in sync.
//
// Two kinds of effect:
//   • Passive stat mods — atkPct/defPct/hpPct/spdPct (may be negative for
//     trade-off gear). Applied to the pet's stats at battle start via
//     applyPetPvpGear.
//   • Combat procs/conditionals — read live by the battle sim:
//       shieldStartPctOfHp   — start the fight with a shield = % of max HP
//       dotOnHitPctOfAtk(+Rounds) — basic-attack hits poison the foe for % of
//                              the attacker's ATK per round (default 2 rounds)
//       executeBelowPct/executeBonusPct — +% damage vs foes below an HP% line
//       lastStandBelowPct/lastStandReductionPct — % less damage taken while
//                              the wearer is below an HP% line
//       lifestealPctOfDamage — heal % of basic-attack damage dealt
// Sold in the Grand Marketplace (Aura / Accessory) for Fate Shards — rarity is
// legendary/mythic so it surfaces there. Unlock-style: buy once, equip on any
// pet. `desc` is shown in the shop and the loadout picker.
export type PetPvpGear = {
    id: string;
    name: string;
    rarity: "legendary" | "mythic";
    cost: number;
    desc: string;
    atkPct?: number;
    defPct?: number;
    hpPct?: number;
    spdPct?: number;
    shieldStartPctOfHp?: number;
    dotOnHitPctOfAtk?: number;
    dotOnHitRounds?: number;
    executeBelowPct?: number;
    executeBonusPct?: number;
    lastStandBelowPct?: number;
    lastStandReductionPct?: number;
    lifestealPctOfDamage?: number;
};

export const petPvpGear: PetPvpGear[] = [
    { id: "pvp-spiked-war-harness",     name: "Spiked War Harness",       rarity: "legendary", cost: 100, desc: "+15% Attack",                                  atkPct: 15 },
    { id: "pvp-ironhide-barding",       name: "Ironhide Barding",         rarity: "legendary", cost: 100, desc: "+15% Defense",                                 defPct: 15 },
    { id: "pvp-berserkers-muzzle",      name: "Berserker's Muzzle",       rarity: "legendary", cost: 110, desc: "+25% Attack, −12% Defense",                    atkPct: 25, defPct: -12 },
    { id: "pvp-tortoise-shell-plating", name: "Tortoise Shell Plating",   rarity: "legendary", cost: 110, desc: "+25% Defense, −12% Attack",                    defPct: 25, atkPct: -12 },
    { id: "pvp-aegis-pendant",          name: "Aegis Pendant",            rarity: "legendary", cost: 120, desc: "Start each battle with a shield (25% max HP)",  shieldStartPctOfHp: 25 },
    { id: "pvp-venomfang-bit",          name: "Venomfang Bit",            rarity: "mythic",    cost: 130, desc: "Basic attacks poison the foe for 2 rounds",     dotOnHitPctOfAtk: 30, dotOnHitRounds: 2 },
    { id: "pvp-executioners-talon",     name: "Executioner's Talon",      rarity: "mythic",    cost: 140, desc: "+30% damage to foes below 40% HP",             executeBelowPct: 40, executeBonusPct: 30 },
    { id: "pvp-final-bastion-charm",    name: "Final Bastion Charm",      rarity: "mythic",    cost: 140, desc: "−30% damage taken while below 30% HP",         lastStandBelowPct: 30, lastStandReductionPct: 30 },
    { id: "pvp-bloodthirster-fang",     name: "Bloodthirster Fang",       rarity: "mythic",    cost: 140, desc: "Heal 15% of basic-attack damage dealt",        lifestealPctOfDamage: 15 },
    { id: "pvp-arena-champion-regalia", name: "Arena Champion's Regalia", rarity: "mythic",    cost: 150, desc: "+10% to all stats",                            atkPct: 10, defPct: 10, hpPct: 10, spdPct: 10 },
];

export function petPvpGearById(gearId?: string): PetPvpGear | undefined {
    return gearId ? petPvpGear.find((g) => g.id === gearId) : undefined;
}

// Apply the pet's equipped PVP gear stat modifiers (passive atk/def/hp/spd).
// Pure + deterministic: a pet with no PVP gear (or an unknown id) is returned
// unchanged. Stats stay >= 1. Not re-capped — gear is a deliberate boost. The
// proc effects below are read live by the sim, not folded in here.
export function applyPetPvpGear(pet: Pet): Pet {
    const gear = petPvpGearById(pet.loadout?.pvp);
    if (!gear) return pet;
    const scale = (base: number, pct?: number) => pct ? Math.max(1, Math.round(base * (1 + pct / 100))) : base;
    return {
        ...pet,
        attack:  scale(pet.attack,  gear.atkPct),
        defense: scale(pet.defense, gear.defPct),
        hp:      scale(pet.hp,      gear.hpPct),
        speed:   scale(pet.speed,   gear.spdPct),
    };
}

// ── PVP gear combat procs (read live by the pet battle sim) ──────────────
// All pure and driven by the pet's own loadout, so synced battles stay
// deterministic. maxHp passed in is the pet's (gear-scaled) hp.

/** Flat shield HP granted at battle start (0 if none). */
export function petGearStartShield(pet: Pet): number {
    const g = petPvpGearById(pet.loadout?.pvp);
    return g?.shieldStartPctOfHp ? Math.max(1, Math.round(pet.hp * g.shieldStartPctOfHp / 100)) : 0;
}

/** Outgoing-damage multiplier from the attacker's execute gear vs a low-HP foe. */
export function petGearExecuteMult(attacker: Pet, targetHp: number, targetMaxHp: number): number {
    const g = petPvpGearById(attacker.loadout?.pvp);
    if (g?.executeBelowPct && g.executeBonusPct && targetMaxHp > 0 && (targetHp / targetMaxHp) * 100 < g.executeBelowPct) {
        return 1 + g.executeBonusPct / 100;
    }
    return 1;
}

/** Incoming-damage multiplier from the defender's last-stand gear while low. */
export function petGearLastStandMult(defender: Pet, selfHp: number, selfMaxHp: number): number {
    const g = petPvpGearById(defender.loadout?.pvp);
    if (g?.lastStandBelowPct && g.lastStandReductionPct && selfMaxHp > 0 && (selfHp / selfMaxHp) * 100 < g.lastStandBelowPct) {
        return Math.max(0.1, 1 - g.lastStandReductionPct / 100);
    }
    return 1;
}

/** DoT to stamp on the foe after a basic-attack hit (null if none). */
export function petGearDotOnHit(attacker: Pet): { damage: number; rounds: number } | null {
    const g = petPvpGearById(attacker.loadout?.pvp);
    if (!g?.dotOnHitPctOfAtk) return null;
    return { damage: Math.max(1, Math.round(attacker.attack * g.dotOnHitPctOfAtk / 100)), rounds: g.dotOnHitRounds ?? 2 };
}

/** HP to heal the attacker for, given basic-attack damage dealt (0 if none). */
export function petGearLifestealHeal(attacker: Pet, damageDealt: number): number {
    const g = petPvpGearById(attacker.loadout?.pvp);
    return g?.lifestealPctOfDamage ? Math.max(1, Math.floor(damageDealt * g.lifestealPctOfDamage / 100)) : 0;
}

// ── Battle consumables ───────────────────────────────────────────────────
// One-use items equipped in a pet's Consumable slot, spent the next time the
// pet fights. Unlike PVP/PVE gear (stat boosts), these are REACTIVE — a single
// charge that triggers on an event during a pet battle:
//   dodge    — negates the next `value` incoming attacks
//   endure   — survives one lethal blow (drops to 1 HP instead of 0)
//   thorns   — reflects `value`% of the next attack back at the attacker
//   lifeline — the first time it falls below 35% HP, heals `value`% max HP
//   cleanse  — once, purges all poisons/burns and freeze/confuse/stun
// Reactive effects fire in pet battles (where the pet takes hits and debuffs).
// When summoned into a PvE fight instead, the pet spends the item to shield
// you for PET_CONSUMABLE_PVE_HEAL_PCT% of your max HP. Single-use; stack in
// inventory; bought for ryo in the Shop.
export type PetConsumableEffect = "dodge" | "mitigate" | "endure" | "thorns" | "lifeline" | "cleanse";

export const PET_CONSUMABLE_PVE_HEAL_PCT = 25;
export const PET_CONSUMABLE_LIFELINE_THRESHOLD_PCT = 35;

export type PetConsumable = {
    id: string;
    name: string;
    rarity: "uncommon" | "rare";
    cost: number;       // ryo Shop price (expensive — single-use reactive items)
    /** @deprecated Retired craft-point price. The Crafter spends the exact recipe
     *  in shared/crafting-recipes.ts and nothing reads this field. */
    craftPts: number;
    desc: string;
    effect: PetConsumableEffect;
    value?: number;
};

export const petConsumables: PetConsumable[] = [
    { id: "consum-phantom-charm",     name: "Phantom Charm",     rarity: "uncommon", cost: 960,  craftPts: 170, desc: "Dodges the next attack",                              effect: "dodge",    value: 1 },
    // 600 (2026-10 item-use pass): the budget pick. At 960 it cost the same as
    // the Phantom Charm, which negates the hit it only halves.
    { id: "consum-smoke-pellet",      name: "Smoke Pellet",      rarity: "uncommon", cost: 600,  craftPts: 170, desc: "The next attack deals 50% less damage",                effect: "mitigate", value: 50 },
    { id: "consum-cleansing-incense", name: "Cleansing Incense", rarity: "uncommon", cost: 1120, craftPts: 200, desc: "Purges all poisons, burns, and control effects once", effect: "cleanse" },
    { id: "consum-thornmail-oil",     name: "Thornmail Oil",     rarity: "rare",     cost: 1280, craftPts: 220, desc: "Reflects 40% of the next attack back at the attacker", effect: "thorns",   value: 40 },
    { id: "consum-lifeline-elixir",   name: "Lifeline Elixir",   rarity: "rare",     cost: 1440, craftPts: 250, desc: "First time below 35% HP, heals 30% of max HP",        effect: "lifeline", value: 30 },
    { id: "consum-second-wind",       name: "Second Wind",       rarity: "rare",     cost: 1600, craftPts: 280, desc: "Survives one lethal blow (drops to 1 HP)",            effect: "endure" },
];

export function petConsumableById(consumableId?: string): PetConsumable | undefined {
    return consumableId ? petConsumables.find((c) => c.id === consumableId) : undefined;
}

// Reactive-charge values granted to a battle fighter by its equipped
// consumable. Read from loadout at fighter creation (symmetric → synced
// battles stay deterministic). All zero when nothing is equipped.
export function petConsumableCharges(pet: Pet): { dodge: number; mitigate: number; endure: number; thorns: number; lifeline: number; cleanse: number } {
    const c = petConsumableById(pet.loadout?.consumable);
    return {
        dodge:    c?.effect === "dodge"    ? (c.value ?? 1) : 0,
        mitigate: c?.effect === "mitigate" ? (c.value ?? 50) : 0,
        endure:   c?.effect === "endure"   ? 1 : 0,
        thorns:   c?.effect === "thorns"   ? (c.value ?? 50) : 0,
        lifeline: c?.effect === "lifeline" ? (c.value ?? 30) : 0,
        cleanse:  c?.effect === "cleanse"  ? 1 : 0,
    };
}
