import assert from "node:assert/strict";
import { it } from "node:test";
import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import { companionTrail, travellingPet } from "./companion-trail";
import { petDirection } from "./field-pet-motion";

it("reads only the equipped instance and follows its saved evolution without assigning one", () => {
    const pet = Object.freeze({ id: "starter-lightning:home", rarity: "rare", evolutionStage: 1,
        nickname: "Storm", breedingSessionId: "old-hatch" } as Pet);
    const character = { pets: [{ id: "rare-26" } as Pet, pet], activePetId: pet.id };
    const before = structuredClone(character);
    assert.equal(travellingPet(character), "starter-lightning-r");
    assert.equal(travellingPet({ ...character, activePetId: "missing" }), undefined);
    assert.equal(travellingPet({ pets: character.pets }), undefined);
    assert.equal(travellingPet({ activePetId: pet.id }), undefined);
    assert.equal(travellingPet(), undefined);
    assert.deepEqual(character, before);
});

it("keeps companions assigned elsewhere off the road until they are available", () => {
    const pet = { id: "instance", templateId: "rare-26", rarity: "rare" } as Pet;
    const party = { activePetId: pet.id, pets: [pet] };
    for (const key of ["training", "expedition"]) {
        assert.equal(travellingPet({ ...party, pets: [{ ...pet, [key]: { endsAt: 5 } }] }, 10), undefined);
    }
    const petBreeding = { state: "breeding", parentIds: [pet.id, "other"], readyAt: 100 } as Character["petBreeding"];
    assert.equal(travellingPet({ ...party, petBreeding }, 99), undefined);
    assert.equal(travellingPet({ ...party, petBreeding }, 100), "rare-26");
    assert.equal(travellingPet(party), "rare-26");
});

const at = (x: number, y: number, running = false) => ({ x, y, running, tilePx: 64 });

it("retains world coordinates on zoom and eases to rest with the last heading", () => {
    const follow = companionTrail();
    const idle = follow(at(0, 0), 0);
    assert.equal(follow({ ...at(0, 0), tilePx: 35 }, 80), idle);
    let pose = idle;
    for (let i = 1; i <= 80; i++) pose = follow(at(.04 * i, 0), 80 + i * 16);
    assert.equal(pose.motion, "walk");
    assert.equal(petDirection(pose.heading), 2);
    const walking = pose.start;
    for (let i = 1; i <= 40; i++) pose = follow(at(3.2, -.09 * i, true), 1360 + i * 16);
    assert.equal(pose.motion, "run");
    assert.ok(pose.start > walking);
    assert.equal(petDirection(pose.heading), 4);
    for (let i = 1; i <= 45; i++) pose = follow(at(3.2, -3.6), 2000 + i * 16);
    assert.equal(pose.motion, "idle");
    assert.equal(petDirection(pose.heading), 4);
    assert.ok(Math.abs(pose.y + 2.86) < .01);
    assert.equal(follow(at(3.2, -3.6), 6000), pose);
});

it("keeps a visible gap through a reversal in every direction, even on a short stop", () => {
    for (let i = 0; i < 8; i++) {
        const follow = companionTrail();
        const dx = Math.cos(i * Math.PI / 4), dy = Math.sin(i * Math.PI / 4);
        const route = (s: number) => at(s * dx, s * dy);
        for (let n = 0; n <= 60; n++) follow(route(.04 * n), n * 16);
        for (let n = 1; n <= 90; n++) {
            const at = route(2.4 - .04 * Math.min(n, 10));
            const pose = follow(at, (n + 60) * 16);
            assert.ok(Math.hypot(pose.x - at.x, pose.y - at.y) > .42, "overlap on step " + n + " facing " + i);
            if (n === 90) assert.equal(pose.motion, "idle");
        }
    }
});

it("drops stale positions after teleport or reduced motion", () => {
    const follow = companionTrail();
    follow(at(2, 4), 100);
    follow(at(3, 5, true), 200);
    const warp = follow(at(11, 7), 300);
    assert.deepEqual(warp, companionTrail()(at(11, 7), 300));
    const still = follow(at(11, 6, true), 400, true);
    assert.deepEqual(still, companionTrail()(at(11, 6), 400));
    assert.equal(follow(at(11, 6), 500), still);
});

it("runs through a full reversal at low and high frame rates without hiding under the player", () => {
    for (const fps of [5, 8, 10, 15, 30, 60, 120]) {
        const follow = companionTrail();
        for (let i = 0; i < 3 * fps; i++) {
            const x = (1.5 - Math.abs(i / fps - 1.5)) * 5.7;
            const pose = follow(at(x, 0, true), i * 1000 / fps);
            const gap = Math.hypot(pose.x - x, pose.y);
            assert.ok(gap > .45 && gap < 1.1, JSON.stringify({ fps, i, gap }));
        }
    }
});

it("keeps a steady walk through dropped frames but runs to catch up after a sudden step", () => {
    const follow = companionTrail();
    follow(at(0, 0), 0);
    let t = 0;
    for (const dt of [80, 17, 120, 16, 340, 16, 64, 480, 17, 95, 840, 16, 144, 16, 520]) {
        t += dt;
        const x = (279 / 135) * t / 1000;
        const pose = follow(at(x, 0), t);
        assert.equal(pose.motion, "walk", String(t));
        assert.ok(x - pose.x > .62 && x - pose.x < 1, String(t));
    }
    assert.equal(follow(at((279 / 135) * t / 1000 + 1, 0), t + 16).motion, "run");
});
