import assert from "node:assert/strict";
import test from "node:test";
import { showdownBeatProgress, showdownImpactClock, showdownPresentationQueue } from "./showdown-playback";
import type { ShowdownEvent } from "../../../shared/pet-showdown-contract";
import { showdownAttackRhythm, showdownCinematicImpulse, showdownMeleeDrive } from "./pet-showdown-choreography";

test("a beat starts at home, reaches scheduled contact, and ends at home at either playback speed", () => {
    for (const speed of [1, 2]) for (const weight of ["light", "normal", "heavy"] as const) for (const superMove of [false, true]) {
        const rhythm = showdownAttackRhythm({ weight, superMove, delivery: "melee" });
        const durationMs = (superMove ? 6400 : weight === "heavy" ? 4100 : 2700) / speed;
        const startedAt = 10000;
        const at = startedAt + durationMs * rhythm.contact;
        const cinematic = showdownCinematicImpulse({ damageFraction: 0.5, superMove, killingBlow: true, lightning: true });
        const beat = { startedAt, durationMs, impact: showdownImpactClock({ startedAt, durationMs }, at, rhythm.contact, cinematic) };
        assert.equal(showdownBeatProgress(beat, startedAt - 1), 0);
        assert.ok(Math.abs(showdownBeatProgress(beat, at) - rhythm.contact) < 1e-10);
        assert.equal(showdownMeleeDrive(showdownBeatProgress(beat, at), rhythm), 1);
        assert.equal(showdownMeleeDrive(showdownBeatProgress(beat, beat.impact.hitStopUntil), rhythm), 1);
        let previous = 0;
        for (let ms = 0; ms <= durationMs; ms += 5) {
            const progress = showdownBeatProgress(beat, startedAt + ms);
            assert.ok(progress >= previous && progress <= 1, `clock must advance monotonically: ${weight}/${speed}`);
            previous = progress;
        }
        assert.equal(showdownBeatProgress(beat, startedAt + durationMs), 1);
        assert.equal(showdownMeleeDrive(showdownBeatProgress(beat, startedAt + durationMs - 1), rhythm), 0);
    }
});

test("forced swaps and pivots wait for the strike and any item response on the original field mark", () => {
    const hit: Extract<ShowdownEvent, { t: "action" }> = {
        t: "action", actorId: "hawk", actorSide: "enemy", moveName: "Force Pulse", moveKind: "push",
        element: "Wind", delivery: "melee", weight: "heavy", super: false, targetId: "wolf",
        targets: [{ id: "wolf", damage: 0, heal: 0, effectiveness: "neutral", guarded: false, ko: false }],
        staminaAfter: 55, meterAfter: 40, overexerted: false,
    };
    const swap: Extract<ShowdownEvent, { t: "switch" }> = {
        t: "switch", side: "player", outId: "wolf", inId: "pup", reinforcement: false,
    };
    const response: ShowdownEvent = {
        t: "consumable", petId: "wolf", side: "player", effect: "thorns", itemName: "Bramble",
        targetId: "hawk", damage: 2, heal: 0, ko: false, spent: false,
    };
    const end: ShowdownEvent = { t: "roundEnd", round: 2 };
    for (const moveKind of ["push", "pull", "pivot"]) {
        const move = { ...hit, moveKind };
        const entry = moveKind === "pivot" ? { ...swap, outId: "hawk", inId: "rook", side: "enemy" as const } : swap;
        const wire = Object.freeze([entry, move, response, end]);
        const queue = showdownPresentationQueue(wire);
        assert.deepEqual(queue, [move, response, entry, end]);
        assert.deepEqual(wire, [entry, move, response, end]);
        assert.deepEqual(showdownPresentationQueue(queue), queue);
    }
    const playerSwap = { ...swap, outId: "pup", inId: "wolf" };
    const reinforce = { ...swap, reinforcement: true };
    const pull = { ...hit, moveKind: "pull", targets: [{ ...hit.targets[0], id: "pup" }] };
    const pivot = { ...hit, moveKind: "pivot" };
    const other = { ...hit, moveKind: "damage" };
    const keep = [playerSwap, hit, reinforce, hit, swap, pull, swap, pivot, swap, other, end];
    assert.deepEqual(showdownPresentationQueue(keep), keep);
    assert.deepEqual(showdownPresentationQueue([playerSwap, swap, hit, end]), [playerSwap, hit, swap, end]);
    assert.deepEqual(showdownPresentationQueue([swap, hit, playerSwap, pull]), [hit, swap, pull, playerSwap]);
});

test("misses and subsequent actions have no inherited hit-stop or frame-rate drift", () => {
    const beat = { startedAt: 1000, durationMs: 2700 };
    assert.equal(showdownBeatProgress(beat, 2350), 0.5);
    assert.equal(showdownBeatProgress(beat, 3700), 1);
    // Sampling out of order models independently mounted body and VFX consumers.
    assert.equal(showdownBeatProgress(beat, 2350), 0.5);
});
