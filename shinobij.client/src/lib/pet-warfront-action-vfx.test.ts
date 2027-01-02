import assert from "node:assert/strict";
import test from "node:test";
import { rawPetPool } from "../data/pet-pool";
import { balanceBuiltInPetTemplate } from "./pet-balance";
import { runWarfrontRite } from "./pet-warfront-rite";
import { warfrontDeliveryAt, warfrontReleaseTick } from "./pet-warfront-rig-motion";
import { buildWarfrontActionTimeline, warfrontActionProgress, warfrontContactStyle, warfrontPerformances } from "./pet-warfront-action-vfx";

test("a named projectile and support share their launch tick and directing gesture with the combat model", () => {
    const actor = { actorId: "ally", side: "player" as const, targetId: "foe" };
    const cues = warfrontPerformances([
        { ...actor, t: 3, type: "windup" },
        { ...actor, t: 22, type: "hit", ranged: true, move: "Tempest Roar" },
        { ...actor, t: 22, type: "hit", targetId: "foe-2", ranged: true, move: "Tempest Roar" },
        { ...actor, t: 54, type: "shield", targetId: "friend", move: "Shell Barrier" },
        { ...actor, t: 79, type: "hit", move: "Quarry Fist" },
    ]);
    assert.deepEqual(cues.map(c => [c.technique.moveName, c.technique.delivery, c.effect]), [
        ["Tempest Roar", "ranged", "strike"], ["Shell Barrier", "ranged", "ward"], ["Quarry Fist", "melee", "strike"],
    ]);
    for (const cue of cues) {
        const release = warfrontReleaseTick(cue.tellTick, cue.contactTick);
        assert.equal(warfrontDeliveryAt(cues, release - .01)?.motion, "windup");
        assert.deepEqual(warfrontDeliveryAt(cues, release), { motion: "strike", progress: 0 });
    }
});

test("empty healing keeps the windup and release but cannot signal a restoration", () => {
    const actor = { actorId: "ally", side: "player" as const, targetId: "friend", move: "Spring Tide", kind: "heal" as const };
    const [empty, healed, legacy] = warfrontPerformances([
        { ...actor, t: 8, type: "cast" },
        { ...actor, t: 17, type: "heal", dmg: 0 },
        { ...actor, t: 43, type: "heal", dmg: 80 },
        { ...actor, t: 68, type: "heal" },
    ]);
    assert.equal(empty.tellTick, 8);
    assert.equal(empty.contactTick, 17);
    assert.equal(empty.technique.delivery, "ranged");
    assert.equal(empty.effect, "fizzle");
    assert.equal(warfrontContactStyle(empty.effect), null);
    assert.equal(healed.effect, "restore");
    assert.equal(legacy.effect, "restore");
});

test("support follows its caster's windup across a retarget, then releases that tell", () => {
    const actor = { actorId: "ally", side: "player" as const, targetId: "friend" };
    const cues = warfrontPerformances([
        { ...actor, t: 4, type: "cast", move: "Spring Tide", kind: "heal" },
        { ...actor, t: 9, type: "windup", actorId: "other" },
        { ...actor, t: 21, type: "heal", targetId: "hurt" },
        { ...actor, t: 35, type: "buff" },
        { ...actor, t: 57, type: "ultimate", move: "Shell Barrier" },
        { ...actor, t: 72, type: "shield", move: "Shell Barrier" },
        { ...actor, t: 95, type: "windup", move: "Quarry Fist" },
        { ...actor, t: 102, type: "whiff" },
    ]);
    assert.deepEqual(cues.map(c => [c.tellTick, c.contactTick, c.technique.moveName, c.targetId]), [
        [4, 21, "Spring Tide", "hurt"], [27, 35, "", "friend"],
        [57, 72, "Shell Barrier", "friend"], [95, 102, "Quarry Fist", "friend"],
    ]);
    assert.equal(warfrontDeliveryAt(cues, 6)?.motion, "windup");
    assert.deepEqual(warfrontDeliveryAt(cues, 11), { motion: "strike", progress: 0 });
});

test("Turtle Duck, melee and ranged pets retain a visible action for every contact", () => {
    const band = ["Turtle Duck", "Stone Turtle", "Blue Frog", "Ashen Crow"].map((name, i) => ({
        ...balanceBuiltInPetTemplate(rawPetPool.find((pet) => pet.name === name)!), id: `blue-${i}`,
    }));
    const result = runWarfrontRite(band, band.map((pet, i) => ({ ...pet, id: `red-${i}` })), 23);
    for (const clash of result.clashes) {
        const elements = new Map([...clash.blue.map((entry) => [`player-${entry.lane}`, band[entry.slot].element] as const),
            ...clash.red.map((entry) => [`enemy-${entry.lane}`, band[entry.slot].element] as const)]);
        const before = JSON.stringify(clash.result);
        const timeline = buildWarfrontActionTimeline(clash.result, elements);
        for (const event of clash.result.events) {
            if (!["hit", "whiff", "heal", "shield"].includes(event.type) || !event.targetId) continue;
            const action = timeline[event.t].find((entry) => entry.actorId === event.actorId);
            assert.ok(action, `${event.actorId} ${event.type} at ${event.t} must be visible`);
            assert.equal(action.contact, event.t);
            if (event.type === "heal" || event.type === "shield") {
                assert.equal(action.targetId, event.targetId);
                assert.equal(action.effect, event.type === "heal" ? "restore" : "ward");
                assert.ok(warfrontContactStyle(action.effect));
                assert.equal(action.actorId.split("-")[0], action.targetId.split("-")[0]);
            }
            if (event.type === "whiff") assert.equal(action.effect, "miss");
            assert.equal(action.element, event.element ?? elements.get(event.actorId));
            assert.ok(timeline[Math.max(0, event.t - 1)].some((entry) => entry.actorId === event.actorId));
            assert.equal(warfrontActionProgress(action, event.t), 1);
        }
        for (const frame of timeline) {
            assert.ok(frame.length <= 8, "AOE must not consume another pet's visual slot");
            assert.equal(new Set(frame.map((entry) => entry.actorId)).size, frame.length);
        }
        assert.equal(JSON.stringify(clash.result), before, "VFX never change simulation or settlement evidence");
    }
});
