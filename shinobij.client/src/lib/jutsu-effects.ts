/*
 * Jutsu effect descriptions + level-aware display helpers.
 *
 *   • jutsuEffectInfo      — per-tag summary/rule/duration/value copy used by
 *                            the jutsu cards, tag picker and combat inspect UI
 *   • jutsuDisplayAtLevel  — a jutsu scaled (EP + tag percents) to a mastery lvl
 *   • describeJutsuEffects — one-line plain summary of a jutsu's tags
 *   • jutsuDetailDescription — the details-panel prose, battle tokens filled
 *
 * Pure functions depending only on lib/tags, lib/combat-math, lib/jutsu-scaling,
 * constants/game and the type modules. Extracted from App.tsx (jutsu cluster).
 */

import { isBuffTileJutsu, poisonCapForRank, SELF_GROUND_EFFECT_AP, tagMatchesName } from "./tags";
import { loneDisciplineBonusFromPotency, loneGeneralBonusFromPotency } from "./stat-effect-potency";
import { isRecurringGroundZone, POISON_SPEND_FACTOR, scaleJutsuByLevel, scaleJutsuTagsForDisplay } from "./jutsu-scaling";
import { interpolateJutsuPercentages } from "../../../shared/jutsu-description";
import { JUTSU_MAX_LEVEL, PUSH_PULL_TILES, STUN_AP_PENALTY, COMBAT_RESOURCES_V2 } from "../constants/game";
import { battlePowerKind } from "./battle-jutsu-display";
import { combatJutsuTarget, TEMPO_AP_SWING } from "./combat-action-display";
import type { Jutsu, JutsuTag } from "../types/combat";
import type { JutsuType } from "../types/core";

// What a buff tile gives whoever stands on it, at the tag's percent.
const BUFF_TILE_EFFECTS: Readonly<Record<string, (pct: string) => string>> = {
    "Absorb": (pct) => `converts ${pct} of incoming post-shield damage into healing`,
    "Lifesteal": (pct) => `heals for ${pct} of the damage they deal`,
    "Reflect": (pct) => `reflects ${pct} of post-shield damage back at attackers`,
    "Decrease Damage Taken": (pct) => `takes ${pct} less damage`,
    "Increase Heal": (pct) => `gets ${pct} more jutsu healing`,
};

export function jutsuEffectInfo(jutsu: Jutsu, tag: JutsuTag, _lensDiscipline?: JutsuType) {
    const pct = tag.percent > 0 ? tag.percent : 30;
    const effectPower = jutsu.effectPower;
    const percentLabel = tag.percent > 0 ? `${tag.percent}%` : "Static";
    const recurringGroundZone = isRecurringGroundZone(jutsu);
    const nextRound = (rounds: number) => `Starts next round · ${rounds} round${rounds === 1 ? "" : "s"}`;
    const zoneOrNextRound = (rounds: number) => recurringGroundZone
        ? "While inside the zone"
        : nextRound(rounds);
    // Keep the optional display lens for existing callers, but describe combat
    // effects from the jutsu itself. A player's selected discipline does not
    // change the applying hit or restrict effects that work across attack types.

    // A 40-AP buff tile: the effect lives on the chosen hex, for whoever stands on it.
    const tileEffect = BUFF_TILE_EFFECTS[tag.name];
    if (tileEffect && Number(jutsu.ap) === SELF_GROUND_EFFECT_AP && isBuffTileJutsu({ method: jutsu.method, tags: [tag] })) {
        return {
            summary: `Buff tile: whoever stands on it ${tileEffect(`${pct}%`)}.`,
            rule: "Lasts 2 rounds. Anyone standing on the tile gains it at once and loses it on stepping off. Buff Prevent blocks it.",
            duration: "While standing on the tile",
            value: `${pct}%`,
        };
    }
    if (tag.name === "Move" && Number(jutsu.ap) === SELF_GROUND_EFFECT_AP && isBuffTileJutsu(jutsu)) {
        return { summary: "Dash onto the hex you choose; that hex becomes the buff tile.", rule: "The selected tile must be open and in range. You land on it and gain its buff at once.", duration: "Instant", value: "Dash" };
    }

    if (tag.name === "Damage") {
        const mode = battlePowerKind(jutsu);
        if (mode === "pierce") return { summary: "The hit uses Pierce.", rule: "Pierce replaces the usual damage calculation.", duration: "Instant", value: "True damage" };
        if (mode === "utility") return { summary: "No direct damage.", rule: "The effects below follow their own rules.", duration: "Instant", value: "Utility" };
        return { summary: `Hits with ${effectPower} effect power.`, rule: "Uses the jutsu offense type against the target's matching defense, then applies weather, terrain, bloodline, armor, and status modifiers.", duration: "Instant", value: `${effectPower} EP` };
    }
    if (tag.name === "Heal") return { summary: "Immediately restores up to 750 HP to the user, scaling with mastery.", rule: "Resolves on cast. A damaging jutsu keeps its hit and heals on top; a 40 AP utility still deals no direct damage. Existing Increase Heal can raise the result above 750. Buff Prevent does not block direct healing.", duration: "Instant", value: "Up to 750 HP" };
    if (tag.name === "Shield") return { summary: "Immediately adds up to 750 shield to the user, scaling with mastery.", rule: "Shield absorbs incoming damage before HP and lasts through this round and the next, unless broken first. Gaining more shield refreshes its duration. The total pool is capped at one max-HP bar or 5,000, whichever is lower. Pierce bypasses it without consuming it. Buff Prevent does not block direct shielding.", duration: "Instant · this round and next", value: "Up to 750" };
    if (tag.name === "Barrier") return { summary: "Places an impassable wall tile near the user, toward the enemy.", rule: "Blocks movement for both sides. In Solo/PvP it starts next round and lasts 2 complete rounds. In Towers it starts immediately and lasts through this round and the next.", duration: "2 rounds · next round in Solo/PvP; now in Towers", value: "Wall tile" };
    if (tag.name === "Increase Damage Given") return { summary: "Strengthens your attacks with every offense type for 2 rounds, starting next round.", rule: "Queues one positive stack on the caster. Repeated copies trigger independently and feed the shared damage-amplifier pool with diminishing returns; it cannot strengthen the cast that applies it.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Decrease Damage Given") return { summary: "Reduces the target's damage dealt with every offense type.", rule: recurringGroundZone ? "A caught target is affected for its current/upcoming turn, and the zone refreshes the effect at the start of each target turn spent inside it." : "Queues a negative status for the next combat round that lowers all outgoing damage, regardless of offense type.", duration: zoneOrNextRound(2), value: `${pct}%` };
    if (tag.name === "Increase Damage Taken") return { summary: "Makes the target take more damage from your attacks.", rule: "Queues a negative status for the next combat round. It raises damage from all offense types but cannot amplify the cast that applies it.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Decrease Damage Taken") return { summary: "Reduces your damage taken from every offense type.", rule: "Queues a positive status for the next combat round that lowers incoming damage from every offense type.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Absorb") return { summary: `Converts ${pct}% of incoming post-shield damage into healing.`, rule: "Queues a positive status for the next combat round. Buff Prevent can block it; Pierce bypasses it. Stacked Absorb is capped at 60% of the final hit.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Siphon") return { summary: `Heals the user for ${pct}% of the damage this hit deals.`, rule: "Triggers after damage. Instant heal based on final damage.", duration: "Instant after hit", value: `${pct}%` };
    if (tag.name === "Lifesteal") return { summary: `During the next 2 rounds, every damaging attack heals you for ${pct}% of the damage it deals, regardless of offense type.`, rule: "Queues a positive status on the caster. It can trigger on multiple attacks per round; stacked Lifesteal is capped at 60% of final damage.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Reflect") return { summary: `Reflects ${pct}% of post-shield damage back at attackers.`, rule: "Queues a positive status for the next combat round. Buff Prevent can block it; Pierce bypasses it. Stacked Reflect is capped at 60% of the final hit.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Recoil") return { summary: `Makes the target take self-damage equal to ${pct}% of the damage their attacks deal, subject to the recoil cap.`, rule: recurringGroundZone ? "A caught target suffers recoil on attacks made during that turn; the zone refreshes it at each target-turn start spent inside." : "Queues a negative status for the next combat round. The target then suffers capped self-damage whenever their attack deals damage.", duration: zoneOrNextRound(2), value: `${pct}%` };
    if (tag.name === "Wound") return { summary: `Causes bleeding equal to ${pct}% of the damage this hit caused, once per round for 2 rounds starting next round.`, rule: "Ticks at the end of the target's turn in Solo/PvP, or at round end in Towers. Each tick is the capped share of the post-shield damage the applying hit dealt; armor does not reduce it again. Cleanse removes Wound before it ticks. At most 2 stacks can be active.", duration: nextRound(2), value: `${pct}%` };
    if (tagMatchesName(tag.name, "Ignition")) return { summary: "Applies Ignition, which strengthens later hits against the target for 2 rounds.", rule: "Queues a stackable negative status. It joins Increase Damage Given and Increase Damage Taken in the shared diminishing-returns amplification pool; it cannot amplify the cast that applies it.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Stun") return { summary: `Removes ${STUN_AP_PENALTY} AP from the target's turn in the next combat round.`, rule: "Queues the penalty unless Stun Prevent or Debuff Prevent blocks it. It does not skip the turn, and it cannot reduce AP during the cast round.", duration: "Target turn next round", value: `-${STUN_AP_PENALTY} AP` };
    if (tag.name === "Bloodline Seal" || tag.name === "Seal") return { summary: "Seals the target's bloodline and suppresses its combat bonuses.", rule: "Applies immediately unless Debuff Prevent blocks it. While active, the bloodline multiplier is 1.0 and Increase Generals/Discipline bonuses are suppressed; it does not prevent jutsu use.", duration: "Instant · 2 rounds", value: "No bloodline bonus" };
    if (tag.name === "Elemental Seal") return { summary: "Prevents Fire, Water, Earth, Wind, and Lightning jutsu use during the next combat round.", rule: "Queues a 1-round debuff unless Debuff Prevent blocks it. None and special/custom elements remain usable.", duration: nextRound(1), value: "Five basic elements" };
    if (tag.name === "Move") return { summary: "Moves the user on the battlefield.", rule: "Always lets the user choose an open tile within the jutsu range.", duration: "Instant", value: "Always" };
    if (tag.name === "Push") return { summary: `Immediately pushes the target ${PUSH_PULL_TILES} tiles away from the user.`, rule: "Moves one tile at a time and stops early at the board edge, an occupied tile, or a Barrier. Debuff Prevent blocks it.", duration: "Instant", value: `Up to ${PUSH_PULL_TILES} tiles` };
    if (tag.name === "Pull") return { summary: `Immediately pulls the target ${PUSH_PULL_TILES} tiles toward the user.`, rule: "Moves one tile at a time and stops early at the user, an occupied tile, or a Barrier. Debuff Prevent blocks it.", duration: "Instant", value: `Up to ${PUSH_PULL_TILES} tiles` };
    if (tag.name === "Buff Prevent") return { summary: "Blocks new positive status effects on the target.", rule: "Queues a debuff unless Debuff Prevent blocks it. It stops statuses such as Reflect, Absorb, Lifesteal, damage/stat buffs, Copy, and Overclock; direct Heal, Shield, Barrier, Debuff Prevent, and Stun Prevent still resolve.", duration: nextRound(2), value: "Always" };
    if (tag.name === "Debuff Prevent") return { summary: "Protects the caster from new debuffs.", rule: "Queues an unconditional positive ward. Once active it blocks Stun, seals, damage debuffs, DoTs, displacement, Mirror, and other new negative statuses; it does not remove existing debuffs.", duration: nextRound(2), value: "Always" };
    if (tag.name === "Cleanse Prevent") return { summary: "Prevents the target from cleansing debuffs.", rule: "Queues a negative status unless Debuff Prevent blocks it. Cleanse attempts are blocked once it becomes active.", duration: nextRound(2), value: "Always" };
    if (tag.name === "Clear Prevent") return { summary: "Prevents the caster's positive statuses from being cleared.", rule: "Queues a positive status for the next combat round. Buff Prevent can stop it; once active it blocks the opponent's Clear action.", duration: nextRound(2), value: "Always" };
    if (tag.name === "Stun Prevent") return { summary: "Prevents incoming Stun.", rule: "Queues an unconditional positive ward for the next combat round; it does not remove a Stun that already resolved.", duration: nextRound(2), value: "Always" };
    // Poison's combat fallback is 6% (see api/combat-core/formulas.ts), NOT tagPower's
    // generic 30. Under combatResourcesV2 poison feeds on EXERTION (on-spend), not a
    // per-round chakra-pool tick, so the copy branches on the flag. The percent is a
    // POTENCY: each cast costs spend × potency × POISON_SPEND_FACTOR HP. The card leads
    // with the potency — the same number item cards, the forge and combat status chips
    // show — then states what it costs in HP (the card once printed "30% of spend"
    // when the real share was 360%). It is re-capped to the rank ceiling because the
    // tag picker passes the authored creator value unscaled; scaled callers are under it.
    if (tag.name === "Poison") {
        const poisonPct = Math.min(tag.percent > 0 ? tag.percent : 6, poisonCapForRank(jutsu.bloodlineRank));
        const spendShare = poisonPct * POISON_SPEND_FACTOR;
        return COMBAT_RESOURCES_V2
            ? { summary: `Poisons the target for 2 rounds. A jutsu that spends chakra or stamina causes base HP damage equal to ${spendShare}% of the amount spent; free casts cause none.`, rule: recurringGroundZone ? "Poison applies while the target stands inside the zone and is removed when the target leaves or the zone expires. Each target-turn start inside refreshes it. Armor and Decrease Damage Taken reduce it like other damage over time; basic attacks and free jutsu casts do not trigger it." : "Queues a 2-round debuff for the next combat round. Bigger chakra/stamina spends cause bigger HP damage. Armor and Decrease Damage Taken reduce it like other damage over time; basic attacks and free jutsu casts do not trigger it.", duration: zoneOrNextRound(2), value: `${poisonPct}% · ${spendShare}% of spend` }
            : { summary: `Poisons the target, dealing ${poisonPct}% of their max chakra as damage each round.`, rule: "Applies a 2-round negative status that deals damage based on the target's chakra pool.", duration: "2 rounds", value: `${poisonPct}% chakra` };
    }
    if (tag.name === "Drain") return { summary: "Removes 50–300 HP and up to that much chakra each round, scaling with mastery.", rule: "Starts next round and lasts 2 rounds. Ticks at the end of the target's turn in Solo/PvP, or at round end in Towers. Armor and damage reduction do not lower it. Cleanse removes Drain before it ticks. Does not drain stamina.", duration: nextRound(2), value: "50–300/round" };
    if (tag.name === "Pierce") return { summary: "Deals 100 to 900 true damage before encounter limits.", rule: "Uses rank-capped offense, base AP and mastery. Ignores armor, shields, temporary stat boosts and damage modifiers. Equip at most one Pierce jutsu.", duration: "Instant", value: "100–900" };
    if (tag.name === "Copy") return { summary: "Copies all of the enemy's currently active positive statuses except Absorb and Lifesteal.", rule: "Snapshots active enemy buffs when cast, then gives each eligible buff to the user for a fresh 2 rounds starting next combat round. Pending enemy buffs and a buff tile's buff are not included, and an active Buff Prevent on the user blocks Copy.", duration: "Starts next round · fresh 2 rounds", value: "Always" };
    if (tag.name === "Mirror") return { summary: "Copies all of the user's currently active negative statuses onto the enemy.", rule: "Snapshots every active debuff on the user when cast, including Wound, Ignition, Poison, and Drain, then gives each one to the enemy for a fresh 2 rounds starting next combat round. The originals stay on the user, pending debuffs and a ground field's debuff are not included, and an active Debuff Prevent on the enemy blocks Mirror.", duration: "Starts next round · fresh 2 rounds", value: "Always" };
    if (tagMatchesName(tag.name, "Lag")) return { summary: `Every action the target takes next round costs ${TEMPO_AP_SWING} more AP.`, rule: "Queues a 1-round negative status unless Debuff Prevent blocks it. The amount is flat and does not scale with mastery. It raises each action's AP cost, not the target's base AP pool, and a second Lag does not stack.", duration: nextRound(1), value: `+${TEMPO_AP_SWING} AP per action` };
    if (tagMatchesName(tag.name, "Overclock")) return { summary: `Every action the user takes next round costs ${TEMPO_AP_SWING} less AP.`, rule: "Queues a 1-round positive status. The amount is flat and does not scale with mastery. Buff Prevent can block it, it cannot discount another action during the cast round, no action drops below 1 AP, and a second Overclock does not stack.", duration: nextRound(1), value: `−${TEMPO_AP_SWING} AP per action` };
    if (tag.name === "Increase Heal") return { summary: `Increases future healing by ${pct}%.`, rule: "Queues a positive status that boosts later Heal, Lifesteal, and Siphon results. It cannot boost healing from the cast that applies it.", duration: nextRound(2), value: `${pct}%` };
    if (tag.name === "Increase Generals") {
        const flatBonus = loneGeneralBonusFromPotency(pct);
        return {
            summary: `Raises strength, speed, intelligence, and willpower. On its own, this effect adds ${flatBonus} to each stat.`,
            rule: `Queues a stackable positive status. Potency feeds a diminishing-returns pool and becomes a flat general-stat bonus; it is not a literal ${pct}% multiplier. Because generals feed offense and defense, it raises damage dealt and lowers damage taken. Buff Prevent blocks it, Clear removes it, and Bloodline Seal suppresses it.`,
            duration: nextRound(2),
            value: `${pct}% potency · +${flatBonus} each`,
        };
    }
    if (tag.name === "Increase Discipline") {
        const discipline = ["Taijutsu", "Bukijutsu", "Genjutsu", "Ninjutsu"].includes(jutsu.type) ? jutsu.type : null;
        const flatBonus = discipline ? loneDisciplineBonusFromPotency(pct) : 0;
        return {
            summary: discipline
                ? `Raises your ${discipline} offense. On its own, this effect adds ${flatBonus} offense.`
                : "Raises offense for the jutsu's discipline. An Any-style cast has no discipline to boost.",
            rule: `Queues a stackable positive status locked to Taijutsu, Bukijutsu, Genjutsu, or Ninjutsu. Potency feeds a diminishing-returns pool and becomes a flat offense bonus; it is not a literal ${pct}% multiplier. Only that style's offense rises. Buff Prevent blocks it, Clear removes it, and Bloodline Seal suppresses it.`,
            duration: nextRound(2),
            value: discipline ? `${pct}% potency · +${flatBonus} ${discipline}` : `${pct}% potency`,
        };
    }
    return { summary: tag.name || "Unnamed effect", rule: "Custom effect tag.", duration: "Varies", value: percentLabel };
}

export function jutsuDisplayAtLevel(jutsu: Jutsu, masteryLevel = JUTSU_MAX_LEVEL): Jutsu {
    const scaled = scaleJutsuByLevel(jutsu, masteryLevel);
    return scaleJutsuTagsForDisplay({ ...jutsu, effectPower: scaled.scaledEffectPower }, masteryLevel);
}

export function describeJutsuEffects(jutsu: Jutsu, masteryLevel = JUTSU_MAX_LEVEL, lensDiscipline?: JutsuType) {
    const displayJutsu = jutsuDisplayAtLevel(jutsu, masteryLevel);
    const grouped = displayJutsu.tags
        .filter((tag) => tag.name)
        .reduce<Array<{ summary: string; count: number }>>((result, tag) => {
            const summary = jutsuEffectInfo(displayJutsu, tag, lensDiscipline).summary;
            const existing = result.find((entry) => entry.summary === summary);
            if (existing) existing.count += 1;
            else result.push({ summary, count: 1 });
            return result;
        }, []);
    const descriptions = grouped.map(({ summary, count }) => count > 1 ? `${summary} Triggers ${count} times per cast.` : summary);

    return descriptions.length ? descriptions.join(" ") : "No special effects.";
}

/**
 * Short + long targeting copy for a jutsu's delivery method / target. Every jutsu
 * returns a label (never null) so the targeting line always shows and players can
 * tell single-target, self, all-enemy and the various AOE jutsu apart at a glance —
 * AOE_BURST in particular looks identical to a normal single-target nuke on a card
 * (same OPPONENT target, no ground tile). Descriptions mirror api/towers/_engine.ts
 * (jutsuAreaRadius) and the ground-zone resolution in api/pvp/move.ts.
 */
export function jutsuTargetingLabel(jutsu: Jutsu): { short: string; detail: string } {
    // Mirrors groundFieldOpeningHit (api/combat-core/resolve-jutsu-action.ts).
    const utility = jutsu.isUtility ?? Number(jutsu.ap ?? 40) === 40;
    const openingHit = Number(jutsu.effectPower ?? 0) > 0 && !utility
        ? " Enemies inside take the jutsu's direct hit once on cast."
        : "";
    switch (jutsu.method) {
        case "AOE_BURST":
            return {
                short: "AOE Burst",
                detail: "Hits the target and every enemy in the ring of tiles touching it for full damage. The splash only matters against multiple foes (e.g. Battle Towers); one-on-one it lands as a normal single-target hit.",
            };
        case "AOE_SPIRAL":
            return {
                short: "AOE Spiral",
                detail: `The user dashes onto a chosen tile and creates a persistent 2-round radius-2 ground zone on landing.${openingHit}`,
            };
        case "AOE_CIRCLE":
            return {
                short: "AOE Circle",
                detail: "The user moves to a chosen tile, then the surrounding ring takes the jutsu's direct hit. It does not create a persistent zone.",
            };
        case "INSTANT_EFFECT":
            if (isBuffTileJutsu(jutsu)) {
                const dashes = (jutsu.tags ?? []).some((tag) => tagMatchesName(tag.name, "Move"));
                return {
                    short: "Buff Tile",
                    detail: dashes
                        ? "The user dashes onto a chosen open tile, which becomes a 2-round buff tile. Anyone standing on it gains its effects."
                        : "Turns one chosen tile, including the user's own, into a 2-round buff tile. Anyone standing on it gains its effects.",
                };
            }
            return {
                short: "AOE Ground",
                detail: `Creates a persistent 2-round zone across every tile in the user's jutsu range. Choose a highlighted ground tile to cast it.${openingHit}`,
            };
        case "ALL":
            return {
                short: "All Enemies",
                detail: "Reaches every enemy at once.",
            };
        case "SINGLE":
        default:
            // Some pure buffs retain a neutral target field. Follow the cast
            // decision used by the action bar, including Move on an open tile.
            switch (combatJutsuTarget(jutsu)) {
                case "EMPTY_GROUND": return { short: "Ground", detail: "Choose an open tile within range." };
                case "SELF": return { short: "Self", detail: "Affects the user." };
                default: return { short: "Single Target", detail: "Affects a single target with no area splash." };
            }
    }
}

// The two battle-flavor tokens, matched exactly as combat substitutes them.
const FLAVOR_TOKEN = /%(user|target)/g;
const SENTENCE_START = /(^|[.!?]\s+)$/;

/**
 * The prose line in a jutsu's details panel: the Jutsu Training Hall, Profile,
 * and the PvP / Solo / Tower combat inspect dialogs.
 *
 * Prefers the card `description`, falling back to the battle-log line when none
 * was written. The Bloodline Maker can copy its battle line into `description`.
 * Both fields
 * can hold `%tag1` / `%tag2` for current effect percentages, and the
 * `%user` / `%target` tokens that combat fills with fighter names
 * (interpolateFlavor in lib/battle-log-format, api/combat-core/cast-flavor.ts).
 * A details panel describes the jutsu, not one cast of it, so it has no fighter
 * names to fill in, even mid-fight. Each token reads as "the user" or "the
 * target" — the wording the built-in starter prose already uses — and a SELF
 * cast's `%target` is its caster, exactly as cast-flavor resolves it.
 *
 * Every field is optional and `target` is a plain string, so the loosely typed
 * jutsu a combat session hands over (the Tower's) passes as it is.
 */
export function jutsuDetailDescription(jutsu: { description?: string; battleDescription?: string; target?: string; method?: string; bloodlineRank?: string; tags?: Array<{ name?: string; percent?: number }> }, masteryLevel = JUTSU_MAX_LEVEL): string {
    const authored = jutsu.description?.trim() || jutsu.battleDescription?.trim() || "";
    const text = /%tag[1-9]\d*\b/.test(authored)
        ? interpolateJutsuPercentages(authored, scaleJutsuTagsForDisplay({ ...jutsu, tags: jutsu.tags ?? [] } as Jutsu, masteryLevel).tags.map(tag => tag.name ? tag.percent : undefined))
        : authored;
    return text.replace(FLAVOR_TOKEN, (_token, role: string, offset: number) => {
        const word = role === "user" || jutsu.target === "SELF" ? "the user" : "the target";
        return SENTENCE_START.test(text.slice(0, offset)) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    });
}
