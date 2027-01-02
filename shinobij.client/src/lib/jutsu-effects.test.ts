import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { describeJutsuEffects, jutsuDetailDescription, jutsuDisplayAtLevel, jutsuEffectInfo, jutsuTargetingLabel } from "./jutsu-effects";
import { allTags, pvpAffectsOpponent } from "./tags";
import { starterJutsus, starterSavedBloodlines } from "../data/jutsu";
import type { Jutsu, JutsuTag } from "../types/combat";
import type { JutsuType } from "../types/core";
import { stampLegacyJutsuType } from "../data/legacy-jutsu";

function jutsu(overrides: Partial<Jutsu> = {}): Jutsu {
    return {
        id: "timing-contract",
        name: "Timing Contract",
        type: "Ninjutsu",
        element: "Fire",
        ap: 60,
        range: 4,
        effectPower: 40,
        cooldown: 7,
        chakraCost: 100,
        staminaCost: 100,
        target: "OPPONENT",
        method: "SINGLE",
        tags: [],
        ...overrides,
    };
}

function info(name: string, overrides: Partial<Jutsu> = {}) {
    const tag: JutsuTag = { name, percent: 30 };
    return jutsuEffectInfo(jutsu({ tags: [tag], ...overrides }), tag);
}

describe("effect descriptions use combat scope instead of the player's display lens", () => {
    const disciplines: JutsuType[] = ["Ninjutsu", "Genjutsu", "Taijutsu", "Bukijutsu", "Any"];

    it("describes Undertow Fang's applying hit with a Genjutsu player lens", () => {
        const undertow = starterJutsus.find((entry) => entry.name === "Undertow Fang");
        assert.ok(undertow, "Undertow Fang must remain in the built-in catalog");
        const shown = jutsuDisplayAtLevel(undertow, 50);
        assert.equal(shown.type, "Ninjutsu");
        assert.equal(shown.element, "Water");
        assert.equal(shown.ap, 60);
        assert.equal(shown.tags[0]!.name, "Siphon");
        assert.equal(jutsuEffectInfo(shown, shown.tags[0]!, "Genjutsu").summary, `Heals the user for ${shown.tags[0]!.percent}% of the damage this hit deals.`);
        assert.equal(describeJutsuEffects(undertow, 50, "Genjutsu"), describeJutsuEffects(undertow, 50));
    });

    it("keeps all effect copy independent of every matching, mismatched, Any, and absent player lens", () => {
        for (const type of disciplines) {
            for (const name of [...allTags, "Increase Discipline", "Pierce", "Barrier"]) {
                const tag = { name, percent: 30 };
                const technique = jutsu({ type, tags: [tag] });
                for (const lens of [...disciplines, undefined]) {
                    assert.deepEqual(jutsuEffectInfo(technique, tag, lens), jutsuEffectInfo(technique, tag), `${type}: ${name} with ${lens} lens`);
                    for (const mastery of [0, 50]) {
                        assert.equal(describeJutsuEffects(technique, mastery, lens), describeJutsuEffects(technique, mastery), `${type}: ${name} at mastery ${mastery} with ${lens} lens`);
                    }
                }
            }
        }
    });

    it("distinguishes hit-based effects from Lifesteal's later attacks", () => {
        assert.match(info("Siphon").summary, /damage this hit deals/);
        assert.match(info("Wound").rule, /post-shield damage the applying hit dealt/);
        assert.match(info("Lifesteal").summary, /every damaging attack.*damage it deals, regardless of offense type/);
    });

    it("preserves the actual style for Increase Discipline, including Any's lack of a boost", () => {
        for (const type of disciplines) {
            const effect = jutsuEffectInfo(jutsu({ type }), { name: "Increase Discipline", percent: 30 }, "Genjutsu");
            if (type === "Any") {
                assert.match(effect.summary, /Any-style cast has no discipline to boost/);
                assert.equal(effect.value, "30% potency");
            } else {
                assert.match(effect.summary, new RegExp(`Raises your ${type} offense`));
                assert.match(effect.value, new RegExp(`\\+1874 ${type}$`));
            }
        }
    });

    it("preserves adaptive signature resolution without inventing a damage-type restriction", () => {
        const adaptive = jutsu({ type: "Any", tags: [{ name: "Siphon", percent: 30 }, { name: "Wound", percent: 30 }] });
        for (const specialty of disciplines.filter((type) => type !== "Any")) {
            const stamped = stampLegacyJutsuType(adaptive, specialty);
            assert.equal(stamped.type, specialty);
            assert.equal(adaptive.type, "Any");
            for (const lens of [...disciplines, undefined]) {
                assert.equal(describeJutsuEffects(stamped, 50, lens), describeJutsuEffects(adaptive, 50));
            }
        }
    });
});

describe("player-facing jutsu tag contract", () => {
    it("has an explicit description and activation timing for every live tag", () => {
        const liveTags = [...new Set([...allTags, "Pierce", "Barrier", "Increase Discipline"])];
        for (const name of liveTags) {
            const effect = info(name);
            assert.notEqual(effect.rule, "Custom effect tag.", `${name} needs an explicit rule`);
            assert.notEqual(effect.duration, "Varies", `${name} needs explicit timing`);
        }
    });

    it("separates cast-time effects from next-round statuses", () => {
        for (const name of ["Heal", "Shield", "Pierce", "Siphon", "Move", "Push", "Pull", "Bloodline Seal"]) {
            assert.match(info(name).duration, /Instant/i, `${name} should resolve on cast`);
        }
        for (const name of [
            "Absorb", "Reflect", "Lifesteal", "Wound", "Ignition", "Stun",
            "Elemental Seal", "Buff Prevent", "Debuff Prevent",
            "Cleanse Prevent", "Clear Prevent", "Stun Prevent", "Copy", "Mirror",
            "Lag", "Overclock", "Increase Heal", "Increase Generals", "Increase Discipline",
        ]) {
            assert.match(info(name).duration, /next round/i, `${name} should be labeled next-round`);
        }
    });

    it("describes the corrected heal, multi-hit, mirror, and prevention semantics", () => {
        assert.match(info("Heal").rule, /keeps its hit/i);
        assert.match(info("Lifesteal").summary, /every damaging attack/i);
        assert.match(info("Ignition").summary, /strengthens later hits/i);
        assert.match(info("Mirror").rule, /stay on the user/i);
        assert.match(info("Buff Prevent").rule, /direct Heal, Shield/i);
        // Push and Pull move 4 tiles whatever the jutsu's range (owner ruling 2026-10-05).
        assert.match(info("Push").value, /up to 4 tiles/i);
        assert.match(info("Pull").summary, /4 tiles toward/i);
        assert.match(info("Pull").rule, /stops early/i);
        // The tempo pair is a FLAT +/-10 AP per action, not a percentage, and the
        // copy must say so in AP — "20-30%, scaling with mastery" told players
        // nothing about what an action would actually cost.
        assert.equal(info("Lag").value, "+10 AP per action");
        assert.equal(info("Overclock").value, "−10 AP per action");
        assert.match(info("Lag").summary, /costs 10 more AP/i);
        assert.match(info("Overclock").summary, /costs 10 less AP/i);
        assert.match(info("Overclock").rule, /does not scale with mastery/i);
        for (const tempo of ["Lag", "Overclock"]) {
            assert.doesNotMatch(info(tempo).summary, /%/, `${tempo} copy must not quote a percentage`);
            assert.doesNotMatch(info(tempo).value, /%/, `${tempo} value must not quote a percentage`);
        }
        assert.match(info("Elemental Seal").summary, /Fire, Water, Earth, Wind, and Lightning/i);
        assert.match(info("Elemental Seal").rule, /special\/custom elements remain usable/i);
    });

    it("pins Copy and Mirror snapshot, exclusion, blocker, and fresh-duration rules", () => {
        const copy = info("Copy");
        assert.match(copy.summary, /all .* active positive statuses/i);
        assert.match(copy.summary, /except Absorb and Lifesteal/i);
        assert.match(copy.rule, /fresh 2 rounds starting next combat round/i);
        assert.match(copy.rule, /pending enemy buffs and a buff tile's buff are not included/i);
        assert.match(copy.rule, /active Buff Prevent on the user blocks Copy/i);

        const mirror = info("Mirror");
        assert.match(mirror.summary, /all .* active negative statuses/i);
        assert.match(mirror.rule, /every active debuff/i);
        assert.match(mirror.rule, /including Wound, Ignition, Poison, and Drain/i);
        assert.match(mirror.rule, /fresh 2 rounds starting next combat round/i);
        assert.match(mirror.rule, /originals stay on the user/i);
        assert.match(mirror.rule, /pending debuffs and a ground field's debuff are not included/i);
        assert.match(mirror.rule, /active Debuff Prevent on the enemy blocks Mirror/i);

        assert.equal(copy.duration, "Starts next round · fresh 2 rounds");
        assert.equal(mirror.duration, "Starts next round · fresh 2 rounds");
    });

    it("labels stat-tag percentages as potency and shows their flat lone-stack result", () => {
        const generals = info("Increase Generals");
        assert.match(generals.summary, /strength, speed, intelligence, and willpower/i);
        assert.match(generals.summary, /adds 937 to each/i);
        assert.match(generals.rule, /not a literal 30% multiplier/i);
        assert.equal(generals.value, "30% potency · +937 each");

        const discipline = info("Increase Discipline");
        assert.match(discipline.summary, /Ninjutsu offense/i);
        assert.match(discipline.summary, /adds 1874 offense/i);
        assert.match(discipline.rule, /flat offense bonus/i);
        assert.equal(discipline.value, "30% potency · +1874 Ninjutsu");
    });

    it("explains that zone-sourced Poison ends when the fighter leaves or the zone expires", () => {
        const poison = info("Poison", { target: "EMPTY_GROUND", method: "INSTANT_EFFECT" });
        assert.match(poison.rule, /removed when the target leaves or the zone expires/i);
    });

    it("distinguishes a circle impact from persistent ground-zone methods", () => {
        const circle = jutsuTargetingLabel(jutsu({ target: "EMPTY_GROUND", method: "AOE_CIRCLE", tags: [{ name: "Move", percent: 0 }] }));
        const instant = jutsuTargetingLabel(jutsu({ target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [{ name: "Poison", percent: 30 }] }));
        const spiral = jutsuTargetingLabel(jutsu({ target: "EMPTY_GROUND", method: "AOE_SPIRAL", tags: [{ name: "Move", percent: 0 }, { name: "Poison", percent: 30 }] }));
        assert.match(circle.detail, /does not create a persistent zone/i);
        assert.match(instant.detail, /persistent 2-round zone/i);
        assert.match(spiral.detail, /persistent 2-round/i);
    });

    it("names the opening hit on a damaging field only", () => {
        const tags = [{ name: "Recoil", percent: 30 }];
        const damaging = jutsuTargetingLabel(jutsu({ target: "EMPTY_GROUND", method: "INSTANT_EFFECT", ap: 60, effectPower: 40, tags }));
        const utility = jutsuTargetingLabel(jutsu({ target: "EMPTY_GROUND", method: "INSTANT_EFFECT", ap: 40, effectPower: 0, tags }));
        assert.match(damaging.detail, /direct hit once on cast/i);
        assert.doesNotMatch(utility.detail, /direct hit/i);
    });
});

// The card must show the Poison the server applies. A direct cast ramps with
// mastery (poisonPercentForTag); a recurring ground zone applies its tags at full
// strength on every pulse (applyGroundEffectToFighter), whatever the caster's mastery.
describe("poison card matches what combat applies", () => {
    const poisonAt = (mastery: number, overrides: Partial<Jutsu>) => {
        const shown = jutsuDisplayAtLevel(jutsu({ tags: [{ name: "Poison", percent: 30 }], bloodlineRank: "A Rank", ...overrides }), mastery);
        return jutsuEffectInfo(shown, shown.tags[0]!).summary;
    };

    it("a direct cast shows the mastery-ramped potency", () => {
        assert.match(poisonAt(0, {}), /base HP damage equal to 96% of the amount spent/);
        assert.match(poisonAt(50, {}), /base HP damage equal to 144% of the amount spent/);
    });

    it("a recurring ground zone shows its full-strength potency at any mastery", () => {
        for (const method of ["INSTANT_EFFECT", "AOE_SPIRAL"] as const) {
            const zone = { target: "EMPTY_GROUND" as const, method, effectPower: 0 };
            assert.match(poisonAt(0, zone), /base HP damage equal to 144% of the amount spent/, `${method} at mastery 0`);
            assert.match(poisonAt(50, zone), /base HP damage equal to 144% of the amount spent/, `${method} at mastery 50`);
        }
    });

    it("states the real HP share of spend (potency × 12)", () => {
        assert.match(poisonAt(50, {}), /base HP damage equal to 144% of the amount spent/);
        assert.match(poisonAt(50, {}), /free casts cause none/);
    });
});

describe("jutsuDetailDescription — details-panel prose never shows a battle token", () => {
    const FLAVOR_TOKEN = /%user|%target/;

    it("shows the authored mechanical description for starter bloodline kits", () => {
        const kit = starterSavedBloodlines.find((bloodline) => bloodline.name === "Ashen Eyes");
        const bloodGaze = kit?.jutsus.find((entry) => entry.id === "ashen-eyes-blood-gaze");
        assert.ok(bloodGaze, "expected the Ashen Eyes starter kit to carry Blood Gaze Rupture");
        assert.equal(jutsuDetailDescription(bloodGaze), "Reaches 5 tiles. Damages the target and heals you for part of the damage the hit deals.");
    });

    it("leaves no token and no blank line on any built-in technique the Training Hall can show", () => {
        const builtIns = [...starterJutsus, ...starterSavedBloodlines.flatMap((bloodline) => bloodline.jutsus)];
        for (const entry of builtIns) {
            const text = jutsuDetailDescription(entry);
            assert.ok(text.length > 0, `${entry.id} has an empty details line`);
            assert.doesNotMatch(text, FLAVOR_TOKEN, `${entry.id} shows a raw battle token`);
        }
    });

    it("capitalizes a token that opens a sentence", () => {
        assert.equal(
            jutsuDetailDescription({ battleDescription: "%target wanders a blood-red nightmare.", target: "OPPONENT" }),
            "The target wanders a blood-red nightmare.",
        );
        assert.equal(
            jutsuDetailDescription({ battleDescription: "Chains lash out. %target is bound fast.", target: "OPPONENT" }),
            "Chains lash out. The target is bound fast.",
        );
    });

    it("reads %user as the caster, and %target as the caster on a SELF cast", () => {
        // normalizeJutsu's default flavor for a SELF cast.
        assert.equal(
            jutsuDetailDescription({ battleDescription: "Overload surges through %user.", target: "SELF" }),
            "Overload surges through the user.",
        );
        // The admin editor's default line, left on a self-buff.
        assert.equal(
            jutsuDetailDescription({ battleDescription: "Overload hits %target", target: "SELF" }),
            "Overload hits the user",
        );
        assert.equal(
            jutsuDetailDescription({ battleDescription: "%user crushes %target with %user's fist.", target: "OPPONENT" }),
            "The user crushes the target with the user's fist.",
        );
    });

    it("prefers an authored description, and fills tokens in it too", () => {
        assert.equal(
            jutsuDetailDescription({ description: "A searing lance of chakra.", battleDescription: "The lance pierces %target.", target: "OPPONENT" }),
            "A searing lance of chakra.",
        );
        // The Bloodline Maker writes its battle line into `description` as well.
        assert.equal(
            jutsuDetailDescription({ description: "Iron dust hardens around %target.", battleDescription: "Iron dust hardens around %target.", target: "OPPONENT" }),
            "Iron dust hardens around the target.",
        );
    });

    it("falls back to the battle line when the description is blank", () => {
        assert.equal(
            jutsuDetailDescription({ description: "   ", battleDescription: "Molten stone entombs %target.", target: "OPPONENT" }),
            "Molten stone entombs the target.",
        );
    });

    it("leaves token-free prose exactly as written", () => {
        const text = "The user vanishes and reappears on a nearby open tile.";
        assert.equal(jutsuDetailDescription({ battleDescription: text, target: "EMPTY_GROUND" }), text);
    });
});

describe("buff tile effect copy", () => {
    it("keeps all five occupancy effects and the landing dash independent of a mismatched lens", () => {
        const styles: JutsuType[] = ["Ninjutsu", "Genjutsu", "Taijutsu", "Bukijutsu", "Any"];
        for (const name of ["Absorb", "Lifesteal", "Reflect", "Decrease Damage Taken", "Increase Heal"]) {
            const tag = { name, percent: 30 };
            const tile = jutsu({ type: "Any", ap: 40, target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [tag] });
            const expected = jutsuEffectInfo(tile, tag);
            assert.match(expected.summary, /^Buff tile: whoever stands on it /);
            assert.equal(expected.duration, "While standing on the tile");
            assert.match(expected.rule, /loses it on stepping off/);
            for (const lens of [...styles, undefined]) assert.deepEqual(jutsuEffectInfo(tile, tag, lens), expected);
        }
        const move = { name: "Move", percent: 0 };
        const dash = jutsu({ type: "Any", ap: 40, target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [move, { name: "Lifesteal", percent: 30 }] });
        for (const lens of [...styles, undefined]) assert.match(jutsuEffectInfo(dash, move, lens).summary, /Dash onto the hex you choose/);
    });

    it("describes a 40 AP buff tile as the hex's effect for whoever stands on it", () => {
        const tile = jutsu({ ap: 40, target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [{ name: "Decrease Damage Taken", percent: 30 }] });
        const info = jutsuEffectInfo(tile, { name: "Decrease Damage Taken", percent: 30 });
        assert.equal(info.summary, "Buff tile: whoever stands on it takes 30% less damage.");
        assert.equal(info.duration, "While standing on the tile");
    });

    it("keeps the normal self-buff copy on a 60 AP jutsu", () => {
        const direct = jutsu({ ap: 60, target: "SELF", method: "SINGLE", tags: [{ name: "Decrease Damage Taken", percent: 30 }] });
        assert.equal(jutsuEffectInfo(direct, { name: "Decrease Damage Taken", percent: 30 }).summary, "Reduces your damage taken from every offense type.");
    });
});

describe("buff tile targeting label", () => {
    it("names a buff tile and its dash variant instead of the range field", () => {
        const tile = jutsu({ ap: 40, target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [{ name: "Absorb", percent: 30 }] });
        assert.equal(jutsuTargetingLabel(tile).short, "Buff Tile");
        assert.match(jutsuTargetingLabel(tile).detail, /including the user's own/);
        const dash = jutsu({ ap: 40, target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [{ name: "Move", percent: 0 }, { name: "Absorb", percent: 30 }] });
        assert.match(jutsuTargetingLabel(dash).detail, /dashes onto/);
        const field = jutsu({ ap: 40, target: "EMPTY_GROUND", method: "INSTANT_EFFECT", tags: [{ name: "Poison", percent: 10 }] });
        assert.equal(jutsuTargetingLabel(field).short, "AOE Ground");
    });
});

describe("single technique card targets", () => {
    it("identifies self-casts even for a neutral target field and keeps offensive pairs armed", () => {
        for (const entry of starterJutsus) {
            if (entry.method !== "SINGLE" || entry.target === "EMPTY_GROUND") continue;
            const self = entry.target === "SELF" || !pvpAffectsOpponent(entry);
            assert.equal(jutsuTargetingLabel(entry).short, self ? "Self" : "Single Target", entry.id);
        }
        assert.equal(jutsuTargetingLabel(jutsu({ effectPower: 0, tags: [{ name: "Increase Generals", percent: 20 }] })).short, "Self");
        assert.equal(jutsuTargetingLabel(jutsu({ effectPower: 0, tags: [{ name: "Shield", percent: 0 }, { name: "Poison", percent: 5 }] })).short, "Single Target");
    });

    it("shows the open tile destination for Flicker", () => {
        const flicker = starterJutsus.find(entry => entry.id === "starter-universal-flicker")!;
        const label = jutsuTargetingLabel(flicker);
        assert.equal(label.short, "Ground");
        assert.match(label.detail, /open tile/i);
    });
});
