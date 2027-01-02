import assert from "node:assert/strict";
import test from "node:test";
import type { Pet } from "../types/pet";
import { gainPetXp, petXpNeeded } from "./pet-balance";
import { petLevelGains, petLevelProgress, spreadPetGrowth } from "./pet-level-progress";
import { petProgressionPresentation } from "./pet-progression-presentation";
import { petMotionLabels, petPreviewAction } from "./pet-preview-motion";
import { petCareReaction } from "./pet-yard-interactions";

function petAt(level: number, xp: number, templateId = "starter-water") {
    return {
        id: templateId + ":rill", templateId, level, xp, rarity: "standard", maxLevel: 100,
        hp: 180, attack: 32, defense: 32, speed: 24, jutsus: [],
    } as unknown as Pet;
}

test("readout counts from saved remainder to the actual level and earned move", () => {
    const pet = petAt(2, 77);
    const before = structuredClone(pet);
    const view = petLevelProgress(pet);
    assert.equal(view.current, 77);
    assert.equal(view.remaining, petXpNeeded(2) - 77);
    assert.equal(view.target, petXpNeeded(2));
    assert.equal(view.points, 3);
    const next = gainPetXp(pet, view.remaining);
    assert.equal(next.level, 3);
    assert.equal(next.xp, 0);
    assert.equal(view.milestone?.level, 5);
    const milestone = view.milestone!;
    assert.equal(milestone.xp, view.remaining + petXpNeeded(3) + petXpNeeded(4));
    assert.equal(gainPetXp(pet, milestone.xp - 1).level, 4);
    const learned = gainPetXp(pet, milestone.xp);
    assert.equal(learned.level, 5);
    for (const name of milestone.names) assert.ok(petProgressionPresentation(learned).active.some(m => m.name === name));
    assert.deepEqual(pet, before);
});

test("the last mastery, normal stat gains and the level cap are separate milestones", () => {
    const late = petLevelProgress(petAt(74, 7399));
    assert.equal(late.milestone?.xp, 1);
    assert.deepEqual(late.milestone?.names, ["Signature mastery"]);
    const earned = petLevelProgress(petAt(75, 0));
    assert.equal(earned.milestone, null);
    assert.equal(earned.points, 3);
    const final = petLevelProgress(petAt(100, 0));
    assert.equal(final.current, final.target);
    assert.equal(final.remaining, 0);
    assert.equal(final.points, 0);
    assert.equal(final.capped, true);
    const earlyCap = petLevelProgress({ ...petAt(8, -1), maxLevel: 9 });
    assert.equal(earlyCap.milestone, null);
    assert.equal(earlyCap.current, 0);
});

test("settled training names newly available techniques and counts all earned points exactly once", () => {
    const before = petAt(2, 77);
    const next = petLevelProgress(before).milestone!;
    const learned = gainPetXp(before, next.xp);
    const message = petLevelGains(before, learned);
    assert.equal(message, ` Now Level 5 (+9 Growth Points). Unlocked ${next.names.join(", ")}.`);
    assert.equal(petLevelGains(before, petAt(3, 0)), " Now Level 3 (+3 Growth Points).");
    assert.equal(petLevelGains(petAt(74, 0), petAt(76, 0)), " Now Level 76 (+6 Growth Points). Unlocked Signature mastery.");
    assert.equal(petLevelGains(learned, learned), "");
    assert.equal(petLevelGains(before, { ...learned, id: "different" }), "");
    assert.equal(petLevelGains(before), "");
});

test("motion labels use the template, even when an owned companion has been renamed", () => {
    for (const [template, label] of [["rare-6", "Slither"], ["standard-18", "Glide"], ["standard-32", "Swim"],
        ["legendary-20", "Swim"], ["starter-wind", "Walk"], ["mythic-6", "Walk"], ["standard-8", "Hop"],
        ["starter-water", "Paddle"], ["standard-31", "Scuttle"]]) {
        const list = petMotionLabels({ ...petAt(12, 0, template), name: "RILL" });
        assert.equal(list[1][1], label);
        assert.deepEqual(list.map(([id]) => id), ["idle", "walk", "gallop", "greeting"]);
    }
});

test("active moves hand off to contact and back to the exact selected cycle", () => {
    const dash = { name: "Bristle", kind: "wound" };
    const preview = (age: number) => petPreviewAction("walk", 1, age, dash, null);
    assert.equal(preview(0).motion, "windup");
    assert.equal(preview(.42).contactPose, true);
    assert.equal(preview(.42).moveKind, "wound");
    assert.equal(preview(.42).casting, false);
    assert.equal(preview(.8).motion, "recover");
    assert.equal(preview(1.4).previewGait, "walk");
    assert.equal(preview(1.4).moveName, undefined);
    assert.equal(petPreviewAction("gallop", 0, .5, dash, null).previewGait, "gallop");
    assert.equal(petPreviewAction("greeting", 0, .5, dash, null).motion, "greeting");
    assert.equal(petPreviewAction("idle", 1, .42, { ...dash, kind: "barrier" }, null).motion, "guard");
    assert.equal(petPreviewAction("idle", 1, .42, { ...dash, kind: "heal" }, null).motion, "rest");
    const cue = petPreviewAction("gallop", 1, .42, dash, petCareReaction("training", .1));
    assert.equal(cue.previewGait, undefined);
    assert.equal(cue.moving, false);
    assert.equal(cue.victorious, true);
    assert.equal(cue.moveKind, undefined);
});

test("the Yard preview opens a beak or extends talons at the strike, then releases both on care or recovery", () => {
    const fire = { name: "Phoenix Ashfall", kind: "burn", signature: true };
    const claw = { name: "Zephyr Osprey Rending Maul", kind: "wound" };
    const call = (age: number) => petPreviewAction("walk", 1, age, fire, null, "mythic-10");
    assert.equal(call(0).billOpen, 0);
    assert.equal(call(.19).billOpen, .5);
    assert.equal(call(.4).billOpen, 1);
    assert.equal(call(.4).talonReach, 0);
    assert.ok(call(1).billOpen < 1 && call(1).billOpen > 0);
    assert.equal(call(1.4).billOpen, 0);
    const strike = petPreviewAction("walk", 1, .42, claw, null, "rare-36");
    assert.equal(strike.talonReach, 1);
    assert.equal(strike.billOpen, 0);
    assert.equal(strike.casting, false);
    // The Yard has no run-up. A melee preview reaches contact in place.
    assert.equal(petPreviewAction("idle", 1, .32, claw, null, "rare-36").plantedStrike, true);
    assert.equal(strike.plantedStrike, true);
    assert.equal(call(.32).plantedStrike, false);
    assert.equal(petPreviewAction("idle", 1, 1.5, claw, null, "rare-36").plantedStrike, false);
    assert.equal(petPreviewAction("idle", 1, .42, { ...claw, signature: true }, null, "rare-36").talonReach, .87);
    assert.equal(petPreviewAction("idle", 1, .42, fire, petCareReaction("training", .1), "mythic-10").billOpen, 0);
    assert.equal(petPreviewAction("idle", 1, .42, claw, null, "rare-6").talonReach, 0);
    const pulse = { name: "Leaf Monkey Strike", kind: "damage", cls: "special", element: "Wind" };
    const casting = petPreviewAction("idle", 1, .4, pulse, null, "standard-20");
    assert.equal(casting.fistReach, 1);
    assert.equal(casting.casting, true);
    assert.equal(casting.billOpen, 0);
    const maul = { name: "Bamboo Ape Rending Maul", kind: "wound" };
    const fist = (age: number) => petPreviewAction("idle", 1, age, maul, null, "rare-20").fistReach;
    assert.equal(fist(.19), .5);
    assert.equal(fist(.45), 1);
    assert.ok(fist(.85) > 0 && fist(.85) < 1);
    assert.equal(fist(1.4), 0);
    assert.equal(petPreviewAction("idle", 1, .42, maul, petCareReaction("training", .1), "rare-20").fistReach, 0);
});

test("spreading unspent points previews the even build at each level and never mutates a save", () => {
    const empty = Object.freeze({ vitality: 0, power: 0, guard: 0, agility: 0 });
    for (let level = 1; level <= 100; level++) {
        const spread = spreadPetGrowth(empty, level);
        const values = Object.values(spread);
        assert.equal(values.reduce((n, v) => n + v, 0), (level - 1) * 3);
        assert.ok(Math.max(...values) - Math.min(...values) <= 1);
        assert.deepEqual(spreadPetGrowth(spread, level), spread);
    }
    assert.deepEqual(spreadPetGrowth(empty, 50), { vitality: 37, power: 37, guard: 37, agility: 36 });
    assert.deepEqual(spreadPetGrowth(empty, 100), { vitality: 75, power: 74, guard: 74, agility: 74 });
});

test("a partial build catches up without taking points from an existing specialization", () => {
    const draft = Object.freeze({ vitality: 2, power: 16, guard: 0, agility: 0 });
    assert.deepEqual(spreadPetGrowth(draft, 7), draft);
    assert.deepEqual(spreadPetGrowth(draft, 8), { vitality: 2, power: 16, guard: 2, agility: 1 });
    assert.deepEqual(spreadPetGrowth(draft, 10), { vitality: 4, power: 16, guard: 4, agility: 3 });
    assert.deepEqual(spreadPetGrowth(draft, 25), { vitality: 18, power: 18, guard: 18, agility: 18 });
});
