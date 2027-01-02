import assert from "node:assert/strict";
import test from "node:test";
import type { DuelActorSnap, DuelResult } from "./pet-duel-sim";
import { sampleActor } from "./pet-warfront-rite-presentation";
import { warfrontCrossings, warfrontTurnWindow, warfrontBankWeight, createCrossingPose, warfrontStrideInto, warfrontStrideCell, warfrontRigPhase, warfrontRigTrack, warfrontGestureAt, warfrontGestureReach, warfrontLastStrike, warfrontTravelFacing, createWarfrontWeight, stepWarfrontWeight, warfrontReleaseTick, warfrontDeliveryAt } from "./pet-warfront-rig-motion";
import { advanceWarfrontStageTick, warfrontAttackCues, warfrontBodyOffset, warfrontHeldContact } from "./pet-warfront-attack-causality";

test("contact lasts in replay time across pause, dropped frames, trades and seeks", () => {
    const hit = { tick: 19, role: "attacker" };
    const trade = { tick: 19, role: "target" };
    const next = { tick: 31, role: "attacker" };
    const beats = [hit, trade, next];
    assert.equal(warfrontHeldContact([], 19), null);
    assert.equal(warfrontHeldContact(beats, 18.99), null);
    assert.equal(warfrontHeldContact(beats, 19), trade);
    for (let frame = 0; frame < 144; frame++) {
        assert.equal(warfrontHeldContact(beats, 19.83), trade);
    }
    assert.equal(warfrontHeldContact(beats, 20), null);
    assert.equal(warfrontHeldContact(beats, 31.35), next);
    assert.equal(warfrontHeldContact(beats, 58), null);
    assert.equal(warfrontHeldContact(beats, 19.5), trade);
});

const replay = (states: DuelActorSnap["state"][]): DuelResult => ({
    ticks: states.length - 1, result: "win", winner: "player", events: [],
    snapshots: states.map((state, t) => ({ t, projectiles: [], actors: [{
        id: "player-0", team: "player", slot: 0, state, x: t, y: 0,
        faceX: 1, faceY: 0, hp: 100, maxHp: 100, stamina: 100, statuses: [],
    }] })),
});

test("one tick of melee contact still gives talons, beaks and fists a complete return", () => {
    const pose = (state: string, progress: number) => warfrontGestureReach(state, progress, false);
    assert.equal(pose("windup", 0), 0);
    assert.ok(pose("windup", .61) > 0 && pose("windup", .61) < 1);
    assert.equal(pose("windup", 1), pose("strike", 0));
    assert.equal(pose("strike", 1), 1);
    assert.equal(pose("strike", 1), pose("recover", 0));
    assert.ok(pose("recover", .03) > .98);
    assert.equal(pose("recover", .33), .5);
    assert.equal(pose("recover", .66), 0);
    assert.equal(pose("stagger", .1), 0);
    assert.equal(warfrontGestureReach("strike", .23, true), 1);
    assert.equal(warfrontGestureReach("strike", 1, true), 0);
    assert.equal(warfrontGestureReach("recover", 0, true), 0);
});

test("ranged anticipation releases with the projectile and completes on authoritative contact", () => {
    const cues = warfrontAttackCues([
        { t: 10, type: "windup", side: "player", actorId: "player-0", targetId: "enemy-0" },
        { t: 25, type: "hit", side: "player", actorId: "player-0", targetId: "enemy-0", ranged: true },
    ]);
    const release = warfrontReleaseTick(10, 25);
    assert.ok(release > 10 && release < 25);
    assert.equal(warfrontDeliveryAt(cues, release - .01)?.motion, "windup");
    assert.deepEqual(warfrontDeliveryAt(cues, release), { motion: "strike", progress: 0 });
    assert.deepEqual(warfrontDeliveryAt(cues, 25), { motion: "strike", progress: 1 });
    assert.equal(warfrontDeliveryAt(cues, 26), null);
    assert.equal(warfrontDeliveryAt(cues, 0), null);
});

test("scrubbing into a follow-through preserves exactly the preceding technique", () => {
    const track = warfrontRigTrack(replay([
        "idle", "windup", "windup", "strike", "strike", "recover", "recover",
        "idle", "windup", "strike", "recover", "stagger", "recover", "idle",
    ]), "player-0");
    const first = { tellTick: 1, contactTick: 3 };
    const second = { tellTick: 8, contactTick: 9 };
    const cues = [first, second];
    assert.equal(warfrontGestureAt(cues, track, .8, "windup"), first);
    assert.equal(warfrontGestureAt(cues, track, 4.25, "strike"), first);
    assert.equal(warfrontGestureAt(cues, track, 10, "recover"), second);
    assert.equal(warfrontGestureAt(cues, track, 12, "recover"), undefined);
    assert.equal(warfrontGestureAt(cues, track, 5.8, "recover"), first);
    assert.equal(warfrontGestureAt(cues, track, 7, "idle"), undefined);
});

test("locomotion weight responds to starts, turns and braking while remaining bounded and pausable", () => {
    const weight = createWarfrontWeight();
    stepWarfrontWeight(weight, 6, 0, 1 / 60, true);
    assert.ok(weight.roll < 0);
    stepWarfrontWeight(weight, 0, 6, 1 / 60, true);
    assert.ok(weight.pitch > 0);
    const held = { ...weight };
    stepWarfrontWeight(weight, 9, -9, 0, true);
    assert.deepEqual(weight, held);
    for (let i = 0; i < 60; i++) {
        stepWarfrontWeight(weight, i % 2 ? 90 : -90, 50, 1 / 60, true);
        assert.ok(Math.hypot(weight.pitch, weight.roll) <= .085001);
    }
    for (let i = 0; i < 60; i++) stepWarfrontWeight(weight, 0, 0, 1 / 60, false);
    assert.ok(Math.hypot(weight.pitch, weight.roll) < .00001);
    stepWarfrontWeight(weight, 6, 0, 1 / 60, true, true);
    assert.equal(weight.pitch, 0);
    assert.equal(weight.roll, 0);
});

test("authored attack phases follow the sampled battle state at every fractional boundary", () => {
    const result = replay(["idle", "windup", "windup", "windup", "strike", "recover", "recover", "idle"]);
    const track = warfrontRigTrack(result, "player-0");
    for (let tick = 0; tick <= result.ticks; tick += .125) {
        const motion = sampleActor(result, "player", 0, tick).state;
        const phase = warfrontRigPhase(track, tick, motion);
        if (["windup", "strike", "recover"].includes(motion)) {
            assert.ok(phase !== undefined && phase >= 0 && phase <= 1, `${tick}: ${motion} lost its authored phase`);
        } else assert.equal(phase, undefined);
    }
    assert.equal(warfrontRigPhase(track, 2, "windup"), .5);
    assert.equal(warfrontRigPhase(track, 4, "strike"), .5);
    assert.equal(warfrontRigPhase(track, 5.5, "recover"), .5);
});

test("each flinch plays on its own recorded interval, including after a seek", () => {
    const result = replay(["idle", "strike", "stagger", "stagger", "idle", "stagger", "idle"]);
    const track = warfrontRigTrack(result, "player-0");
    for (const [tick, expected] of [[2.5, .5], [5, .5], [1.75, .125], [3.25, .875], [4.75, .25]]) {
        assert.equal(warfrontRigPhase(track, tick, "stagger"), expected);
        assert.equal(warfrontRigPhase(track, tick, "strike"), undefined);
    }
    assert.equal(warfrontRigPhase(track, 4, "stagger"), undefined);
});

test("short trained windups and long tells each use the full anticipation without clock drift", () => {
    for (const duration of [2, 6, 15]) {
        const result = replay(["idle", ...Array<DuelActorSnap["state"]>(duration).fill("windup"), "strike", "recover"]);
        const track = warfrontRigTrack(result, "player-0");
        for (const progress of [.1, .5, .9]) {
            const tick = .5 + duration * progress;
            assert.ok(Math.abs(warfrontRigPhase(track, tick, "windup")! - progress) < 1e-9);
        }
        assert.equal(warfrontRigPhase(track, 0, "idle"), undefined, "rewinding clears the last attack phase");
        assert.equal(warfrontRigPhase(track, 1, "stagger"), undefined, "a hit reaction must not inherit the attack phase");
    }
});

test("path-facing locomotion cannot turn a planted attack or KO", () => {
    assert.equal(warfrontTravelFacing(true, 6, "dash"), true);
    assert.equal(warfrontTravelFacing(true, 3, "idle"), true);
    assert.equal(warfrontTravelFacing(true, .01, "idle"), false);
    assert.equal(warfrontTravelFacing(false, 6, "dash"), false);
    for (const state of ["windup", "strike", "recover", "dodge", "stagger", "dead"]) {
        assert.equal(warfrontTravelFacing(true, 6, state), false);
    }
});

test("a running pet follows the recorded path through a hit, corner, pause and rewind", () => {
    const result = replay(["dash", "dash", "stagger", "idle", "dash", "dash", "dash", "idle", "idle"]);
    const points = [[0, 0], [1, 0], [1.5, 0], [3, 0], [3, 0], [3, -1], [3, -3], [3, -8], [3, -8]];
    points.forEach(([x, y], i) => Object.assign(result.snapshots[i].actors[0], { x, y }));
    const original = JSON.stringify(result);
    const track = warfrontCrossings(result, "player-0");
    const sample = createCrossingPose();
    const at = (t: number) => warfrontStrideInto(track, t, sampleActor(result, "player", 0, t), .75, sample);
    const straight = { heading: Math.PI / 2, angle: 0, distance: 2.25, steps: 1, retreat: false };
    assert.deepEqual(at(0), { ...straight, time: 0 });
    assert.deepEqual(at(2), { ...straight, time: .5 });
    assert.equal(warfrontStrideCell(at(2)!), 6);
    assert.equal(at(3.5), undefined);
    const flank = { ...at(5.5)! };
    assert.ok(flank.heading > straight.heading && flank.heading < Math.PI);
    assert.ok(Math.abs(flank.heading + flank.angle - Math.PI) < 1e-6);
    assert.deepEqual(flank, { heading: flank.heading, angle: flank.angle, distance: 6, time: .25, steps: 2, retreat: false });
    assert.deepEqual(at(5.5), flank);
    assert.equal(warfrontStrideCell(at(6.36)!), 4);
    assert.equal(at(7), undefined);
    assert.deepEqual(at(1.6), { ...straight, time: (1.3 * 3) / 9 });
    assert.equal(at(8), undefined);
    assert.equal(JSON.stringify(result), original);
});

test("a retreat keeps its eyes on the target and plays the four steps backwards", () => {
    const retreat = replay(["dash", "dash", "idle"]);
    for (const { actors, t } of retreat.snapshots) actors[0].x = -t;
    const track = warfrontCrossings(retreat, "player-0");
    const pose = createCrossingPose();
    const frames = [0, .14, .37, .63, .86, .99].map(f => {
        const p = warfrontStrideInto(track, 2 * f, { x: -2 * f, z: 0 }, 1, pose)!;
        assert.ok(Math.abs(p.heading - Math.PI / 2) < 1e-6);
        assert.ok(Math.abs(Math.cos(p.angle) + 1) < 1e-6);
        return warfrontStrideCell(p);
    });
    assert.deepEqual(frames, [0, 7, 6, 5, 4, 0]);
    assert.deepEqual([0, .14, .37, .63, .86, 1].map(time =>
        warfrontStrideCell({ ...pose, time, angle: 0, retreat: false })), [0, 4, 5, 6, 7, 0]);
});

test("a mid-air heading change cannot flip the order of the four running poses", () => {
    const battle = replay(["dash", "dash", "dash", "idle"]);
    Object.assign(battle.snapshots[3].actors[0], { faceX: -.75, faceY: .66 });
    const track = warfrontCrossings(battle, "player-0");
    const cells: number[] = [];
    const facing = new Set<boolean>();
    for (let i = 0; i < 100; i++) {
        const t = 3 * i / 100;
        const stride = warfrontStrideInto(track, t, { x: t, z: 0 }, 1, createCrossingPose())!;
        facing.add(Math.cos(stride.angle) < 0);
        const cell = warfrontStrideCell(stride);
        if (cells.at(-1) !== cell) cells.push(cell);
    }
    assert.equal(facing.size, 2);
    assert.deepEqual(cells, [0, 4, 5, 6, 7, 0]);
});

test("an interrupted step keeps its gaze instead of snapping out and back within a frame", () => {
    const battle = replay(["dash", "stagger"]);
    for (const { actors, t } of battle.snapshots) {
        Object.assign(actors[0], { x: t * .35, faceX: -.5, faceY: .866 });
    }
    const track = warfrontCrossings(battle, "player-0");
    const angle = (t: number) => warfrontStrideInto(track, t, { x: t * .35, z: 0 }, 1, createCrossingPose())!.heading;
    assert.ok(Math.abs(angle(.5) - angle(0)) < .04);
    assert.equal(angle(0), angle(.99));
});

test("a flank turns in flight and holds its bearing under the planted paws", () => {
    const battle = replay(["dash", "dash", "idle"]);
    Object.assign(battle.snapshots[2].actors[0], { faceX: 0, faceY: 1 });
    const track = warfrontCrossings(battle, "player-0");
    const at = (t: number) => warfrontStrideInto(track, t, { x: t, z: 0 }, 1, createCrossingPose())!;
    assert.equal(at(0).heading, at(.17).heading);
    assert.ok(at(1).heading < at(0).heading && at(1).heading > at(1.9).heading);
    assert.ok(Math.abs(at(1.86).heading) < 1e-6);
    assert.equal(at(1.86).heading, at(1.99).heading);
    assert.deepEqual(at(1), at(1));
});

test("short pauses reserve both pairs for launch and acceleration can't roll the landing", () => {
    const track = warfrontCrossings(replay(["idle", "dash"]), "player-0");
    const delayed = Array.from({ length: 9 }, (_, i) => i === 7 ? track[0] : undefined);
    assert.equal(warfrontTurnWindow(delayed, 0, 30), Infinity);
    assert.equal(warfrontTurnWindow(delayed, 6.75, 30), .25 / 30);
    assert.equal(warfrontTurnWindow(delayed, 7, 30), 0);
    assert.equal(warfrontTurnWindow(delayed, 8, 30), Infinity);
    assert.equal(warfrontBankWeight(), 0);
    const step = { ...createCrossingPose(), steps: 2 };
    for (const time of [0, .05, .45, .5, .55, .95, 1]) assert.equal(warfrontBankWeight({ ...step, time }), 0);
    for (const time of [.25, .75]) assert.ok(warfrontBankWeight({ ...step, time }) > .99);
});

test("a turn or missing fighter ends the previous push immediately", () => {
    const result = replay(["dash", "dash", "dash", "idle"]);
    Object.assign(result.snapshots[2].actors[0], { x: 1, y: 2 });
    result.snapshots[3].actors.length = 0;
    const track = warfrontCrossings(result, "player-0");
    assert.equal(track[0]?.length, 1);
    assert.equal(track[1]?.length, 2);
    assert.equal(track[2], undefined);
    assert.equal(warfrontCrossings(result, "absent")[0], undefined);
});

test("the contact probe measures rendered drift from the original mark, including on a knockout", () => {
    assert.equal(warfrontBodyOffset(-4.5, 2.1, -4.5, 2.1), 0);
    assert.equal(warfrontBodyOffset(1.8, 0, 0, 0), 1.8);
    assert.equal(warfrontBodyOffset(5, -2, 2, 2), 5);
});

test("the final flash expires with the falling pet while the authoritative pose stays put", () => {
    const battle = replay(["idle", "strike", "dead"]);
    const at = (tick: number) => sampleActor(battle, "player", 0, tick);
    const before = JSON.stringify(battle);
    assert.equal(advanceWarfrontStageTick(0, 1.6, 2, 1), 1.6);
    let tick = advanceWarfrontStageTick(1.6, 2, 2, .05);
    assert.equal(tick, 2);
    assert.equal(advanceWarfrontStageTick(tick, 2, 2, 0), tick);
    for (let i = 0; i < 25; i++) tick = advanceWarfrontStageTick(tick, 2, 2, .04);
    assert.ok(Math.abs(tick - 32) < 1e-8);
    assert.deepEqual(at(tick), at(2));
    assert.equal(advanceWarfrontStageTick(tick, 0, 2, .04), 0);
    assert.equal(advanceWarfrontStageTick(0, 0, 0, .04), 0);
    assert.equal(JSON.stringify(battle), before);
});

test("a finishing strike returns from the same cast before the victory pose, even on a seek", () => {
    const result = replay(["idle", "windup", "windup", "strike"]);
    const track = warfrontRigTrack(result, "player-0");
    const move = { tellTick: 1, contactTick: 3, ranged: true };
    for (const t of [2.9, 3, 3.8, 9, 4, 13, 21, 3.2]) {
        const phase = warfrontLastStrike("strike", t, 3);
        const motion = phase === undefined ? "strike" : "recover";
        assert.equal(warfrontGestureAt([move], track, Math.min(t, 3), motion), move);
        assert.equal(warfrontLastStrike("dead", t, 3), undefined);
        assert.equal(warfrontLastStrike("idle", t, 3), undefined);
        if (t < 4) assert.equal(phase, undefined);
        else assert.equal(phase, Math.min(1, (t - 4) / 9));
    }
});
