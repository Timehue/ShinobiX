/*
 * Combat-AI profiles — loadout classification, rule building, the built-in
 * arena AI roster (builtinAis) and per-village story bosses (storyBossAis),
 * plus normalizeAiProfile (the canonical AI shape-fixer). Extracted verbatim
 * from App.tsx (warning paydown; the cluster became contiguous once the
 * mission helpers moved to data/missions).
 */
import type { Jutsu, Stats } from "../types/combat";
import type { AiLoadoutId, AiRule, CreatorAi } from "../types/creator-ai";
import { MAX_LEVEL } from "../constants/game";
import { starterJutsus } from "../data/jutsu";
import { storyBossMeta, type StoryBossMeta } from "../data/story-boss-meta";
import { makeId } from "./utils";
import { isControlJutsu, isPressureJutsu, isSelfSupportJutsu, normalizeJutsu } from "./jutsu";
import { STAT_KEYS, addToAllStats, maxChakraForLevel, maxStaminaForLevel, normalizeStats } from "./stats";
import { aiArmorFactorFromRaw, aiHpForLevel, aiRawDamageReductionForLevel, aiStatsForLevel } from "./ai-stats";
import { STORY_ROAD_FIGHTS } from "../../../shared/story-road-fights";
import { narrativeEnemyIdentity } from '../../../shared/narrative-enemy-identity';

export function blankAiRule(): AiRule {
    return { id: makeId(), condition: "always", value: 1, action: "use_highest_power_jutsu" };
}

export const aiLoadoutLabels: Record<AiLoadoutId, string> = {
    balanced: "Balanced Duelist",
    control: "Control Sealer",
    burst: "Burst Striker",
    bruiser: "Bruiser Brawler",
    defender: "Defensive Counter",
    hunter: "Hunt Beast",
    boss: "Boss Pressure",
};

function jutsusByIds(allJutsus: Jutsu[], ids: string[]) {
    return ids.map((id) => allJutsus.find((jutsu) => jutsu.id === id)).filter((jutsu): jutsu is Jutsu => Boolean(jutsu));
}

export function aiJutsuLoadout(loadoutId: AiLoadoutId, allJutsus: Jutsu[] = starterJutsus): Jutsu[] {
    // Loadouts are tuned to the POST-rebalanceNonBloodlineJutsu catalog (see
    // data/jutsu.ts), where every starter jutsu is either a 60-AP single-tag
    // DAMAGE move (effectPower 36) or a 40-AP two-tag zero-damage UTILITY, and
    // all carry a 7-turn cooldown. Because each move is on a long cooldown, an
    // AI taking a full multi-action 100-AP turn needs SEVERAL 60-AP damage moves
    // to keep attacking turn-over-turn, plus a 40-AP utility (one defensive) so a
    // turn can read as "damage (60) + buff/debuff (40)". Each loadout therefore
    // carries 3–4 damage moves + 1–2 utilities + Flicker (20 AP reposition), and
    // includes at least one self-support / control / pressure tag so
    // buildBasicCombatAiRules can author a full rule set. (Comments below give
    // each id's real post-rebalance tag, not its literal definition.)
    const idsByLoadout: Record<AiLoadoutId, string[]> = {
        balanced: [
            "starter-gen-lightning-2", // DDG    — 60 dmg, control
            "starter-nin-fire-2",      // Poison — 60 dmg, pressure
            "starter-buki-lightning-2",// Siphon — 60 dmg, pressure/sustain
            "starter-tai-lightning-2", // Reflect— 60 dmg, self-support
            "starter-nin-earth-1",     // Shield+IDT — 40 util, defensive + control
            "starter-universal-flicker",
        ],
        control: [
            "starter-gen-lightning-2", // DDG    — 60 dmg, control
            "starter-gen-water-2",     // Poison — 60 dmg, pressure
            "starter-gen-earth-2",     // Siphon — 60 dmg, pressure/sustain
            "starter-nin-water-1",     // Lifesteal+IDT — 40 util, control
            "starter-gen-fire-1",      // IncreaseHeal+DDT — 40 util, defensive
            "starter-universal-flicker",
        ],
        burst: [
            "starter-tai-water-2",     // IDG    — 60 dmg, self-amp
            "starter-nin-lightning-2", // Wound  — 60 dmg, pressure
            "starter-buki-fire-2",     // Wound  — 60 dmg, pressure
            "starter-tai-fire-2",      // Drain  — 60 dmg, pressure
            "starter-tai-earth-1",     // IDT+Ignition — 40 util, amp target
            "starter-universal-flicker",
        ],
        bruiser: [
            "starter-tai-earth-2",     // Poison  — 60 dmg, pressure (melee)
            "starter-tai-fire-2",      // Drain   — 60 dmg, pressure (melee)
            "starter-tai-wind-2",      // Lifesteal — 60 dmg, sustain (melee)
            "starter-tai-lightning-2", // Reflect — 60 dmg, self-support (melee)
            "starter-tai-earth-1",     // IDT+Ignition — 40 util, control/pressure
            "starter-tai-water-3",     // Reflect+Absorb — 40 util, defensive
            "starter-universal-flicker",
        ],
        defender: [
            "starter-buki-water-1",    // Shield+DDT — 40 util, defensive
            "starter-tai-water-3",     // Reflect+Absorb — 40 util, defensive
            "starter-gen-fire-1",      // IncreaseHeal+DDT — 40 util, defensive
            "starter-gen-lightning-2", // DDG    — 60 dmg, control (weaken attacker)
            "starter-gen-water-2",     // Poison — 60 dmg, pressure (poke)
            "starter-universal-flicker",
        ],
        hunter: [
            "starter-buki-wind-2",     // Wound  — 60 dmg, pressure
            "starter-nin-lightning-2", // Wound  — 60 dmg, pressure
            "starter-tai-fire-2",      // Drain  — 60 dmg, pressure
            "starter-nin-earth-2",     // Ignition — 60 dmg, pressure
            "starter-buki-water-1",    // Shield+DDT — 40 util, beast hide
            "starter-universal-flicker",
        ],
        boss: [
            "starter-gen-lightning-2", // DDG    — 60 dmg, control
            "starter-nin-fire-2",      // Poison — 60 dmg, pressure
            "starter-buki-water-2",    // Siphon — 60 dmg, pressure/sustain
            "starter-tai-lightning-2", // Reflect— 60 dmg, self-support
            "starter-nin-earth-1",     // Shield+IDT — 40 util, defensive + control
            "starter-gen-fire-1",      // IncreaseHeal+DDT — 40 util, defensive
            "starter-universal-flicker",
        ],
    };
    const selected = jutsusByIds(allJutsus, idsByLoadout[loadoutId]);
    return selected.length ? selected : allJutsus.slice(0, 4);
}

export function aiLoadoutFromJutsus(jutsus: Jutsu[]): AiLoadoutId {
    if (jutsus.some((jutsu) => jutsu.tags.some((tag) => tag.name === "Bloodline Seal" || tag.name === "Elemental Seal" || tag.name === "Stun"))) return "control";
    if (jutsus.filter(isSelfSupportJutsu).length >= 2) return "defender";
    if (jutsus.some(isPressureJutsu)) return "burst";
    if (jutsus.some((jutsu) => jutsu.type === "Taijutsu")) return "bruiser";
    return "balanced";
}

function aiLoadoutForProfile(ai: Partial<CreatorAi>, jutsus: Jutsu[]): AiLoadoutId {
    if (ai.loadoutId) return ai.loadoutId;
    const label = `${ai.id ?? ""} ${ai.name ?? ""} ${ai.village ?? ""}`.toLowerCase();
    if (label.includes("champion") || label.includes("dragon") || label.includes("ancient") || label.includes("boss") || label.includes("kage")) return "boss";
    if (label.includes("sealer") || label.includes("shadow") || label.includes("serpent") || label.includes("illusion")) return "control";
    if (label.includes("sentinel") || label.includes("bear") || label.includes("warden") || label.includes("guard")) return "defender";
    if (label.includes("ember") || label.includes("hawk") || label.includes("lizard") || label.includes("drake")) return "burst";
    if (label.includes("rogue") || label.includes("boar") || label.includes("wolf") || label.includes("brawler")) return "bruiser";
    if (label.includes("hunt") || label.includes("beast") || label.includes("panther")) return "hunter";
    return aiLoadoutFromJutsus(jutsus);
}

function balanceExistingAiProfile(ai: Partial<CreatorAi>, allJutsus: Jutsu[] = starterJutsus): CreatorAi {
    const currentJutsus = allJutsus.filter((jutsu) => ai.jutsuIds?.includes(jutsu.id));
    const loadoutId = aiLoadoutForProfile(ai, currentJutsus);
    const selectedJutsus = aiJutsuLoadout(loadoutId, allJutsus);
    return normalizeAiProfile({
        ...ai,
        loadoutId,
        jutsuIds: selectedJutsus.map((jutsu) => jutsu.id),
        rules: buildBasicCombatAiRules(selectedJutsus, loadoutId),
    }, allJutsus);
}

export function balanceExistingAiProfiles(ais: Partial<CreatorAi>[], allJutsus: Jutsu[] = starterJutsus): CreatorAi[] {
    return ais.map((ai) => balanceExistingAiProfile(ai, allJutsus));
}

export function starterAiProfile(jutsus: Jutsu[] = starterJutsus): CreatorAi {
    const level = 10;
    const loadoutId: AiLoadoutId = "balanced";
    const selectedJutsus = aiJutsuLoadout(loadoutId, jutsus);
    const armorRawDR = aiRawDamageReductionForLevel(level);
    return {
        id: `ai-${makeId()}`,
        name: "Custom Arena AI",
        icon: "",
        level,
        village: "Admin Arena",
        hp: aiHpForLevel(level),
        chakra: maxChakraForLevel(level),
        stamina: maxStaminaForLevel(level),
        stats: aiStatsForLevel(level, selectedJutsus),
        armorRawDR,
        armorFactor: aiArmorFactorFromRaw(armorRawDR),
        loadoutId,
        jutsuIds: selectedJutsus.map((jutsu) => jutsu.id),
        rules: buildBasicCombatAiRules(selectedJutsus, loadoutId),
    };
}

export function buildBasicCombatAiRules(selectedJutsus: Jutsu[], loadoutId: AiLoadoutId = aiLoadoutFromJutsus(selectedJutsus)): AiRule[] {
    const usableJutsus = selectedJutsus.length ? selectedJutsus : starterJutsus.slice(0, 4);
    const selfJutsu = usableJutsus.find(isSelfSupportJutsu);
    const controlJutsu = usableJutsus.find(isControlJutsu);
    const pressureJutsu = usableJutsus.find(isPressureJutsu);
    const offensiveJutsus = [...usableJutsus]
        .filter((jutsu) => jutsu.target !== "SELF")
        .sort((a, b) => b.effectPower - a.effectPower || b.ap - a.ap);
    const damageJutsu = offensiveJutsus[0];
    const secondaryJutsu = offensiveJutsus[1];
    const longestRange = Math.max(1, ...usableJutsus.filter((jutsu) => jutsu.target !== "SELF").map((jutsu) => jutsu.range || 1));
    const isBoss = loadoutId === "boss";
    const isControl = loadoutId === "control";
    const isDefender = loadoutId === "defender";
    const isBurst = loadoutId === "burst";
    const rules: AiRule[] = [];

    // Self-sustain — defenders and bosses are more proactive about healing
    if (selfJutsu) {
        const healThreshold = isDefender || isBoss ? 70 : isBurst ? 35 : 48;
        rules.push({ id: makeId(), condition: "hp_lower_than", value: healThreshold, action: "use_specific_jutsu", jutsuId: selfJutsu.id });
        if (isDefender) {
            // Defenders shield on round 1 and again at low HP
            rules.push({ id: makeId(), condition: "specific_round", value: 1, action: "use_specific_jutsu", jutsuId: selfJutsu.id });
            rules.push({ id: makeId(), condition: "hp_lower_than", value: 40, action: "use_specific_jutsu", jutsuId: selfJutsu.id });
        }
        if (isBoss) {
            // Boss heals reactively twice — at 70% and again at 35%
            rules.push({ id: makeId(), condition: "hp_lower_than", value: 35, action: "use_specific_jutsu", jutsuId: selfJutsu.id });
        }
    }

    // Control — open with disruption and re-apply on odd rounds or at critical moments
    if (controlJutsu) {
        rules.push({ id: makeId(), condition: "specific_round", value: 1, action: "use_specific_jutsu", jutsuId: controlJutsu.id });
        if (isControl || isBoss) {
            rules.push({ id: makeId(), condition: "specific_round", value: 3, action: "use_specific_jutsu", jutsuId: controlJutsu.id });
            rules.push({ id: makeId(), condition: "specific_round", value: 5, action: "use_specific_jutsu", jutsuId: controlJutsu.id });
            rules.push({ id: makeId(), condition: "hp_lower_than", value: 50, action: "use_specific_jutsu", jutsuId: controlJutsu.id });
        }
    }

    // Pressure — burst AI front-loads, boss AI cycles between rounds
    if (pressureJutsu && !isDefender) {
        const startRound = controlJutsu ? 2 : 1;
        rules.push({ id: makeId(), condition: "specific_round", value: startRound, action: "use_specific_jutsu", jutsuId: pressureJutsu.id });
        if (isBurst) {
            // Burst AI re-applies pressure every 3 rounds
            rules.push({ id: makeId(), condition: "specific_round", value: startRound + 3, action: "use_specific_jutsu", jutsuId: pressureJutsu.id });
            rules.push({ id: makeId(), condition: "specific_round", value: startRound + 6, action: "use_specific_jutsu", jutsuId: pressureJutsu.id });
        }
        if (isBoss) {
            // Boss alternates between primary and secondary damage tool
            rules.push({ id: makeId(), condition: "specific_round", value: 4, action: "use_specific_jutsu", jutsuId: pressureJutsu.id });
            rules.push({ id: makeId(), condition: "specific_round", value: 7, action: "use_specific_jutsu", jutsuId: pressureJutsu.id });
        }
    }

    // Alternate between strongest and second-strongest damage jutsu for boss/bruiser variety
    if (isBoss && secondaryJutsu && secondaryJutsu.id !== damageJutsu?.id) {
        rules.push({ id: makeId(), condition: "specific_round", value: 3, action: "use_specific_jutsu", jutsuId: secondaryJutsu.id });
        rules.push({ id: makeId(), condition: "specific_round", value: 6, action: "use_specific_jutsu", jutsuId: secondaryJutsu.id });
    }

    // Primary offense — always use best damage jutsu when in range
    if (damageJutsu) {
        rules.push({ id: makeId(), condition: "distance_lower_than", value: longestRange + 1, action: "use_specific_jutsu", jutsuId: damageJutsu.id });
        rules.push({ id: makeId(), condition: "distance_lower_than", value: longestRange + 1, action: "use_highest_power_jutsu" });
    }

    // Movement — close the gap
    rules.push({ id: makeId(), condition: "distance_higher_than", value: longestRange, action: "move_towards_opponent" });

    // Fallback
    rules.push({ id: makeId(), condition: "always", value: 0, action: damageJutsu ? "use_highest_power_jutsu" : "use_basic_attack" });
    rules.push({ id: makeId(), condition: "always", value: 0, action: "use_basic_attack" });

    return rules;
}

export function makeBuiltinAi(
    id: string,
    name: string,
    icon: string,
    level: number,
    village: string,
    jutsus: Jutsu[],
    statBonus: number,
    hpOverride?: number,
    loadoutId: AiLoadoutId = aiLoadoutFromJutsus(jutsus),
    hpFloorExempt = false
): CreatorAi {
    const selectedJutsus = (jutsus.length ? jutsus : aiJutsuLoadout(loadoutId, starterJutsus)).map(normalizeJutsu);
    // The Worldstorm Dragon (peer-band L92) is opt-in apex content, but 0.35
    // toughness floored its HP near ~18k, making it a kage-style unwinnable grind.
    // Drop it to 0.18 so its lowered hpOverride (16k) actually lands. Other hunt
    // bosses keep 0.35; their HP is set by hpOverride above that floor anyway.
    const toughness = id === "hunt-ai-worldstorm-dragon"
        ? 0.18
        : id.startsWith("hunt-ai-")
            ? level >= 70 ? 0.35 : 0.18
            : 0;
    const armorRawDR = aiRawDamageReductionForLevel(level, toughness);
    return normalizeAiProfile({
        id,
        name,
        icon,
        level,
        village,
        // hpFloorExempt bosses use their authored hp verbatim (can sit below the
        // level curve); everyone else floors at aiHpForLevel so a low/blank hp
        // can't leave a level-appropriate mob trivially squishy.
        hp: hpFloorExempt ? Math.max(1, hpOverride ?? 0) : Math.max(hpOverride ?? 0, aiHpForLevel(level, toughness)),
        hpFloorExempt: hpFloorExempt || undefined,
        chakra: maxChakraForLevel(level),
        stamina: maxStaminaForLevel(level),
        stats: addToAllStats(aiStatsForLevel(level, selectedJutsus), statBonus),
        armorRawDR,
        armorFactor: aiArmorFactorFromRaw(armorRawDR),
        loadoutId,
        jutsuIds: selectedJutsus.map((jutsu) => jutsu.id),
        rules: buildBasicCombatAiRules(selectedJutsus, loadoutId),
    }, starterJutsus);
}

// Rebuild a builtin AI at a new level / stat bonus while preserving its identity
// (id, name, icon, village, loadout, jutsus, image, masterAi). Used to align a
// combat-mission foe to the PLAYER's level instead of a fixed boosted one — so a
// D-Rank Errand isn't a level-8 +30 enemy versus a level-3 player. The shared
// catalog builtin is never mutated; this returns a fresh clone with stats / HP /
// armor recomputed for `targetLevel`.
export function relevelBuiltinAi(base: CreatorAi, targetLevel: number, statBonus: number, hpOverride = 0, allJutsus: Jutsu[] = starterJutsus): CreatorAi {
    const level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(targetLevel || 1)));
    const jutsus = base.jutsuIds
        .map((id) => allJutsus.find((j) => j.id === id))
        .filter((j): j is Jutsu => Boolean(j));
    const loadoutId: AiLoadoutId = base.loadoutId ?? aiLoadoutFromJutsus(jutsus);
    // makeBuiltinAi floors HP at max(hpOverride, aiHpForLevel(level)), so an
    // hpOverride below the natural curve is a no-op — the floor only lifts low
    // levels where the natural HP is below it.
    const rebuilt = makeBuiltinAi(
        base.id, base.name, base.icon, level, base.village,
        jutsus.length ? jutsus : aiJutsuLoadout(loadoutId, allJutsus),
        Math.max(0, Math.floor(statBonus || 0)), Math.max(0, Math.floor(hpOverride || 0)), loadoutId,
    );
    // Preserve identity fields makeBuiltinAi doesn't carry over.
    return { ...rebuilt, image: base.image, masterAi: base.masterAi };
}

// Story bosses build from data/story-boss-meta — the compact chapter facts —
// NOT from data/storylines, so the entry chunk never carries the story prose.
// The meta module is parity-tested against storylines (same names/icons/levels/
// scale in the same order), so the roster below is byte-identical to the old
// Object.entries(storylines) derivation.
function makeStoryBossAi(meta: StoryBossMeta): CreatorAi {
    const village = meta.village;
    const villageJutsus = starterJutsus.filter((jutsu) => {
        if (village === "Stormveil Village") return ["Wind", "Lightning", "Water"].includes(jutsu.element);
        if (village === "Ashen Leaf Village") return ["Fire", "Earth"].includes(jutsu.element);
        if (village === "Frostfang Village") return ["Water", "Lightning", "Wind"].includes(jutsu.element);
        if (village === "Moonshadow Village") return jutsu.type === "Genjutsu" || ["Lightning", "Wind"].includes(jutsu.element);
        return true;
    });
    const jutsuCount = meta.levelReq >= 85 ? 6 : meta.levelReq >= 50 ? 5 : 4;
    const selectedJutsus = (villageJutsus.length ? villageJutsus : starterJutsus).slice(0, jutsuCount);
    const statBonus = Math.max(25, Math.floor(meta.bossDamage * 0.9));
    // ALL story bosses use their authored bossHp verbatim (hpFloorExempt) so the
    // bossScaleByLevel table is the single source of truth and forms one clean
    // ascending level→HP curve. Without this the aiHpForLevel peer-band floor
    // silently inflated every boss (e.g. the L50 table 6500 → ~9.4k, overtaking
    // the L65 boss). Bosses stay hard via the peer band + damage, not a bigger HP pool.
    const bossHp = Math.max(1, Math.floor(meta.bossHp));
    return makeBuiltinAi(
        meta.aiProfileId,
        meta.bossName,
        meta.bossIcon,
        meta.levelReq,
        village,
        selectedJutsus,
        statBonus,
        bossHp,
        undefined,
        true
    );
}
export const storyBossAis = storyBossMeta.map((meta) => makeStoryBossAi(meta));

// -- Weekly world-boss roster --------------------------------------------
// The five rotating apex bosses the client schedule advertises
// (lib/weekly-boss.ts weeklyBossPool) and the admin panel spawns. `isBossAi`
// flags them for the weekly-boss override selector (AdminPanel allAdminAis);
// `masterAi` forces top-tier tactics. Ids match weeklyBossPool AND the published
// portraits (asset id `ai:<id>`) so schedule ↔ fight ↔ art all resolve on one id;
// initials show until a portrait is published. The weekly-boss fight
// overrides HP to an unkillable sentinel (App.launchWeeklyBossFight), so the
// authored level/statBonus here drive the boss's OFFENSE and the arena challenge
// — not a kill threshold. Stats mirror the hunt-boss tier (Ember Drake →
// Worldstorm Dragon) and are tuning knobs. Uses the shared "boss" loadout like
// every other boss (Ember Drake is a fire dragon on the same mixed kit).
const WEEKLY_BOSS_DEFS: Array<{ id: string; name: string; icon: string; level: number; village: string; statBonus: number; hp: number }> = [
    { id: "ashen-dragon", name: "Ashen Dragon", icon: "", level: 72, village: "Emberpeak Caldera", statBonus: 165, hp: 9000 },
    { id: "moonshadow-oni", name: "Moonshadow Oni", icon: "", level: 76, village: "Bloodmoon Rise", statBonus: 175, hp: 9500 },
    { id: "frostfang-warlord", name: "Frostfang Warlord", icon: "", level: 80, village: "Glacier Wastes", statBonus: 185, hp: 10000 },
    { id: "stormveil-beast", name: "Stormveil Beast", icon: "", level: 84, village: "Thunderhead Reach", statBonus: 195, hp: 11000 },
    { id: "deathsgate-revenant", name: "Deathsgate Revenant", icon: "", level: 90, village: "Death's Gate", statBonus: 210, hp: 12500 },
];

export const weeklyBossAis: CreatorAi[] = WEEKLY_BOSS_DEFS.map((b) => ({
    ...makeBuiltinAi(b.id, b.name, b.icon, b.level, b.village, aiJutsuLoadout("boss"), b.statBonus, b.hp, "boss", true),
    isBossAi: true,
    masterAi: true,
}));

export const builtinAis: CreatorAi[] = [
    // E-Rank Drill foe — the onboarding "guaranteed win" for level 1-5 players.
    // A deliberately gentle, NO-SUSTAIN kit (two plain damage-over-time moves +
    // reposition; no heal / shield / stun) so it can't out-last a learning
    // player. In a mission it re-levels to the player (floored at the E-Rank min
    // of 1) with statBonus 0 and a low HP floor (see data/combat-missions.ts),
    // and the easy-band onboarding guards (api/_pve-difficulty.ts pveGuardedEnemyHit:
    // per-hit/turn caps + a low-level mercy floor) keep the fight unloseable.
    makeBuiltinAi("builtin-ai-academy-sparring", "Academy Sparring Partner", "", 3, "Academy Training Grounds", starterJutsus.filter((jutsu) => ["starter-nin-lightning-2", "starter-nin-fire-2", "starter-universal-flicker"].includes(jutsu.id)), 0, undefined, "balanced"),
    makeBuiltinAi("builtin-ai-mist-sentinel", "Mist Sentinel", "", 8, "Stormveil Patrol", aiJutsuLoadout("defender"), 30, undefined, "defender"),
    makeBuiltinAi("builtin-ai-ember-duelist", "Ember Duelist", "", 18, "Ashen Leaf Duelist", aiJutsuLoadout("burst"), 50, undefined, "burst"),
    makeBuiltinAi("builtin-ai-exam-proctor", "Exam Proctor", "", 25, "Central Exam Hall", aiJutsuLoadout("balanced"), 62, undefined, "balanced"),
    makeBuiltinAi("builtin-ai-frost-sealer", "Frost Sealer", "", 32, "Frostfang Hunter", aiJutsuLoadout("control"), 75, undefined, "control"),
    makeBuiltinAi("builtin-ai-rogue-ninja", "Rogue Ninja", "", 47, "Rogue Territory", aiJutsuLoadout("bruiser"), 100, undefined, "bruiser"),
    makeBuiltinAi("builtin-ai-shadow-weaver", "Shadow Weaver", "", 48, "Moonshadow Operative", aiJutsuLoadout("control"), 102, undefined, "control"),
    makeBuiltinAi("builtin-ai-central-champion", "Central Champion", "", 70, "Central Arena", aiJutsuLoadout("boss"), 160, undefined, "boss"),
    ...storyBossAis,
    ...weeklyBossAis,
    // -- Hunt beast AIs ------------------------------------------------------
    makeBuiltinAi("hunt-ai-wild-boar", "Wild Boar", "", 5, "Forest Territory", aiJutsuLoadout("hunter"), 18, 720, "hunter"),
    makeBuiltinAi("hunt-ai-forest-hawk", "Forest Hawk", "", 8, "Forest Territory", aiJutsuLoadout("burst"), 25, 1100, "burst"),
    makeBuiltinAi("hunt-ai-frost-wolf", "Frost Wolf", "", 18, "Snow Territory", aiJutsuLoadout("hunter"), 42, 2500, "hunter"),
    makeBuiltinAi("hunt-ai-ash-lizard", "Ash Lizard", "", 22, "Volcano Territory", aiJutsuLoadout("burst"), 50, 3200, "burst"),
    makeBuiltinAi("hunt-ai-shadow-panther", "Shadow Panther", "", 38, "Shadow Territory", aiJutsuLoadout("control"), 78, 5800, "control"),
    makeBuiltinAi("hunt-ai-ironback-bear", "Ironback Bear", "", 42, "Forest Territory", aiJutsuLoadout("defender"), 85, 6500, "defender"),
    // Apex hunt bosses are hpFloorExempt (final arg) so these authored HP pools land
    // exactly — the late-game curve would otherwise floor them ~11k–18k. Damage/armor
    // (toughness) are unchanged; only the HP pool is tuned down for winnability.
    makeBuiltinAi("hunt-ai-ember-drake", "Ember Drake", "", 65, "Volcano Territory", aiJutsuLoadout("boss"), 150, 8500, "boss", true),
    makeBuiltinAi("hunt-ai-moon-serpent", "Moon Serpent", "", 68, "Shadow Territory", aiJutsuLoadout("control"), 158, 9000, "control", true),
    makeBuiltinAi("hunt-ai-ancient-chakra-beast", "Ancient Chakra Beast", "", 88, "Central Wilderness", aiJutsuLoadout("boss"), 205, 12000, "boss", true),
    makeBuiltinAi("hunt-ai-worldstorm-dragon", "Worldstorm Dragon", "", 92, "Central Wilderness", aiJutsuLoadout("boss"), 220, 12500, "boss", true),
    // -- Apex Contract beasts (Hunter Rank 5 weekly capstone) -----------------
    // Registered as real builtins so the Arena resolves them by id with no
    // runtime registration — which also keeps the Apex entry point out of
    // App.tsx, whose line budget is at its ratchet.
    // hpFloorExempt (final arg) is MANDATORY: these HP pools sit below the L85+
    // curve, and without it makeBuiltinAi/normalizeAiProfile silently raise them
    // into the ~11k-18k grind band. Numbers are parity-tested against
    // APEX_ROSTER in lib/apex-contract.ts — change both or the test fails.
    makeBuiltinAi("apex-ai-ember-drake", "Ember Drake, Ash-Crowned", "", 85, "Volcano Territory", aiJutsuLoadout("boss"), 165, 11200, "boss", true),
    makeBuiltinAi("apex-ai-moon-serpent", "Moon Serpent, Tide-Eater", "", 88, "Shadow Territory", aiJutsuLoadout("boss"), 173, 11600, "boss", true),
    makeBuiltinAi("apex-ai-ancient-chakra-beast", "The Ancient, Unbound", "", 100, "Central Wilderness", aiJutsuLoadout("boss"), 220, 12000, "boss", true),
    makeBuiltinAi("apex-ai-worldstorm-dragon", "Worldstorm, Sky-Breaker", "", 100, "Central Wilderness", aiJutsuLoadout("boss"), 235, 12500, "boss", true),
    // -- Hollow Gate Shrine legacy boss profile -------------------------------
    // The serialized id is retained for authored event compatibility. Standard
    // Hollow Gate runs build the Hollow Hound Alpha through hollow-gate-pve.
    ((): CreatorAi => {
        // Base HP is multiplied by the run's floor (up to 1.4× on Floor 5). 9k base
        // tops out ~12.6k on Floor 5 — keeps the floor-scaling feel while staying
        // winnable (was 13k → ~18.2k, an unwinnable peer-band grind for most). 9k
        // sits above the L60 curve floor (~8.5k) so it lands without an exempt flag.
        const base = makeBuiltinAi("boss-hollow-gate-warden", "Hollow Hound Alpha", "", 60, "Hollow Gate Shrine", aiJutsuLoadout("boss"), 180, 9000, "boss");
        return { ...base, isBossAi: true };
    })(),
    // -- Hollow Gate Rift bosses (wandering-quest scaled event gates) ---------
    // A rift is a SHORT 1-3 floor event gate reached from a wandering-AI quest
    // (data/hollow-rifts.ts). The server fight takes the kit and rules from here
    // and sets the level, HP and stats by the player's level (RIFT_BOSS_BY_LEVEL in
    // api/hollow-gate/_encounter.ts). These are authored DELIBERATELY LIGHT (a
    // fraction of the 9000-HP Warden) — a single winnable mini-boss, not a
    // 9-floor grind. hpFloorExempt so the modest HP lands; isBossAi so
    // pickShrineEncounter selects them by variant.bossAiId. Stats owner-tunable.
    // The L12 legacy-intro boss is the SQUISHIEST of the set (lowest HP + bonus,
    // gentle "balanced" loadout), meant as a very easy,
    // forgiving first taste of a rift for a brand-new player.
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-legacy-echo", "The Unremembered", "", 20, "Hollow Gate Rift", aiJutsuLoadout("balanced"), 8, 900, "balanced", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-legacy-echo.webp" }; })(),
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-hollow-stalker", "Hollow Stalker", "", 48, "Hollow Gate Rift", aiJutsuLoadout("bruiser"), 60, 3600, "bruiser", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-hollow-stalker.webp" }; })(),
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-warren-alpha", "Warren Alpha", "", 45, "Hollow Gate Rift", aiJutsuLoadout("hunter"), 70, 4000, "hunter", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-warren-alpha.webp" }; })(),
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-engine-echo", "Engine-Echo", "", 55, "Hollow Gate Rift", aiJutsuLoadout("control"), 85, 4500, "control", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-engine-echo.webp" }; })(),
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-hollow-legacy", "The Hollowed Name", "", 65, "Hollow Gate Rift", aiJutsuLoadout("boss"), 95, 5000, "boss", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-hollow-legacy.webp" }; })(),
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-mirror-shard", "Mirror-Shard Warden", "", 75, "Hollow Gate Rift", aiJutsuLoadout("control"), 100, 5200, "control", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-mirror-shard.webp" }; })(),
    ((): CreatorAi => { const b = makeBuiltinAi("rift-boss-gate-heir", "Hollow Gate Heir", "", 88, "Hollow Gate Rift", aiJutsuLoadout("boss"), 120, 6000, "boss", true); return { ...b, isBossAi: true, image: "/portraits/rift-boss-gate-heir.webp" }; })(),
];

// Resolve road duels from a published catalog on both sides of the fight.
// The prose never supplies stats, rewards, or an arbitrary runtime opponent.
for (const road of STORY_ROAD_FIGHTS) {
    const base = builtinAis.find(profile => profile.id === road.baseProfileId);
    if (!base) throw new Error(`Missing road-story base profile: ${road.baseProfileId}`);
    builtinAis.push({ ...base, id: road.id, name: road.name });
}
for (const profile of builtinAis) {
    const identity = narrativeEnemyIdentity(profile.id);
    if (!identity) continue;
    profile.image = identity.portrait;
    profile.jutsuIds = [...identity.jutsuIds];
    profile.rules = buildBasicCombatAiRules(jutsusByIds(starterJutsus, profile.jutsuIds));
}

export function normalizeAiProfile(ai: Partial<CreatorAi>, allJutsus: Jutsu[] = starterJutsus): CreatorAi {
    const fallback = starterAiProfile(allJutsus);
    const level = Math.max(1, Math.min(MAX_LEVEL, Number(ai.level ?? fallback.level)));
    const jutsuIds = ai.jutsuIds ?? fallback.jutsuIds;
    const selectedJutsus = allJutsus.filter((jutsu) => jutsuIds.includes(jutsu.id));
    const loadoutId = ai.loadoutId ?? fallback.loadoutId ?? aiLoadoutFromJutsus(selectedJutsus);
    const recommendedStats = aiStatsForLevel(level, selectedJutsus.length ? selectedJutsus : allJutsus.slice(0, 4));
    const mergedStats = normalizeStats({ ...recommendedStats, ...(ai.stats ?? fallback.stats) });
    const sturdyStats = STAT_KEYS.reduce((next, key) => {
        next[key] = Math.max(recommendedStats[key], mergedStats[key]);
        return next;
    }, { ...mergedStats } as Stats);
    const armorRawDR = Math.max(
        aiRawDamageReductionForLevel(level),
        Number(ai.armorRawDR ?? fallback.armorRawDR ?? 0)
    );
    return {
        ...fallback,
        ...ai,
        id: ai.id ?? fallback.id,
        name: ai.name ?? fallback.name,
        icon: ai.icon ?? fallback.icon,
        image: ai.image ?? fallback.image,
        level,
        hp: ai.hpFloorExempt
            ? Math.max(1, Number(ai.hp ?? fallback.hp))
            : Math.max(aiHpForLevel(level), Number(ai.hp ?? fallback.hp)),
        chakra: Math.max(maxChakraForLevel(level), Number(ai.chakra ?? fallback.chakra)),
        stamina: Math.max(maxStaminaForLevel(level), Number(ai.stamina ?? fallback.stamina)),
        stats: sturdyStats,
        armorRawDR,
        armorFactor: aiArmorFactorFromRaw(armorRawDR),
        loadoutId,
        jutsuIds,
        rules: (ai.rules?.length ? ai.rules : fallback.rules).map((rule) => ({
            id: rule.id ?? makeId(),
            condition: rule.condition ?? "always",
            value: Number(rule.value ?? 0),
            action: rule.action ?? "use_highest_power_jutsu",
            jutsuId: rule.jutsuId,
            // The editor authors these and the server program validator
            // (api/combat-core/ai-authoring.ts) REQUIRES them for status,
            // resource, recent-action and objective rules; dropping them here
            // made the whole published program invalid.
            ...(rule.target !== undefined ? { target: rule.target } : {}),
            ...(rule.resource !== undefined ? { resource: rule.resource } : {}),
            ...(rule.status !== undefined ? { status: rule.status } : {}),
            ...(rule.pattern !== undefined ? { pattern: rule.pattern } : {}),
            ...(rule.state !== undefined ? { state: rule.state } : {}),
        })),
    };
}
