import assert from "node:assert/strict";
import test from "node:test";
import { PET_CONTACT_DEPTH } from "../generated/pet-windup-bounds";
import { showdownPairMark } from "./showdown-camera";
import { petArenaStyle } from "./pet-arena-style";
import {
    showdownBodyRadius,
    showdownAttackRhythm,
    showdownAttackPhase,
    showdownDodgePhase,
    showdownDodgeOffset,
    showdownDodgeLanding,
    showdownDodgeStep,
    showdownCastRelease,
    showdownCastExtension,
    showdownCastGather,
    showdownFistExtension,
    showdownTalonCastReach,
    showdownStrikeExtension,
    showdownChargeEnvelope,
    showdownRecoveryLift,
    showdownCinematicImpulse,
    showdownContactGap,
    showdownContactDepth,
    showdownStrikeReach,
    showdownMeleeContact,
    showdownMeleeDrive,
    showdownPerformanceVariant,
    showdownReactionRecoil,
    showdownMeleeRoute,
    showdownRoutePoint,
    showdownSegmentClearance,
    showdownReactionPosition,
    showdownReserveRoute,
    showdownTravelProgress,
    SHOWDOWN_SWITCH_TIMING,
} from "./pet-showdown-choreography";

test("a charge stops at the defender's surface in either direction for every painted pairing", () => {
    const ids = Object.keys(PET_CONTACT_DEPTH);
    assert.equal(ids.length, 161);
    for (const actor of ids) for (const target of ids) for (const limb of [false, true]) {
        const depth = showdownContactDepth(actor, target, limb)!;
        assert.ok(depth.attack > 0 && depth.guard > 0);
        const contact = showdownMeleeContact(0, 4.1, 0, -4.1, 1, .82, 1, depth);
        assert.ok(contact.travel > 0, actor + " cannot reach " + target);
        assert.ok(Math.abs(contact.z - depth.attack - contact.impactZ) < 1e-6);
        assert.ok(Math.abs(contact.impactZ - depth.guard + 4.1) < 1e-6);
    }
    assert.equal(showdownContactDepth("unknown", "mythic-15", false), undefined);
    assert.equal(showdownContactDepth("mythic-15", "constructor", false), undefined);
});

test("a melee approach uses the close skin and the surface of the active take", () => {
    const target = "legendary-17";
    const move = (moveName: string) => ({ moveName, moveKind: "damage" });
    const charge = showdownContactDepth("rare-13", target, false, move("Tackle"))!;
    // The horn is just over two units from the beetle's origin.
    // Counting the flare's transparent edge used to put it at 2.72.
    assert.ok(charge.attack > 1.98 && charge.attack < 2.08);
    assert.equal(charge.guard, PET_CONTACT_DEPTH[target][0]);
    assert.ok(showdownContactDepth(target, "rare-13", false, move("Tackle"))!.guard < 1.9);
    const pincers = showdownContactDepth("standard-31", target, false, move("Tackle"))!;
    assert.ok(pincers.attack > 1.72 && pincers.attack < 1.81);
    for (const id of Object.keys(PET_CONTACT_DEPTH)) {
        const depths = PET_CONTACT_DEPTH[id];
        for (const [name, slot] of [["Jab", 3], ["Tackle", 4], ["Claw", 5], ["Maul", 6]] as const) {
            assert.equal(showdownContactDepth(id, target, false, move(name))!.attack, depths[slot]);
            assert.equal(showdownContactDepth(id, target, true, move(name))!.attack, depths[slot + 4] ?? depths[slot]);
        }
    }
});

test("Celestial Lion and Inferno Chimera meet at the muzzle on the long diagonal", () => {
    const from = { x: -2.556, z: 5.12 }, to = { x: 2.556, z: -5.12 };
    for (const [id, opponent] of [["mythic-15", "legendary-15"], ["legendary-15", "mythic-15"]]) {
        const depth = showdownContactDepth(id, opponent, false)!;
        const route = showdownMeleeRoute(from, to, 1.22, 1.16, [], 1, depth);
        const at = showdownRoutePoint(route, 1);
        const gap = Math.hypot(at.x - to.x, at.z - to.z);
        assert.ok(gap > 4.4 && gap < 4.7);
        assert.ok(Math.abs(Math.hypot(route.impactX - at.x, route.impactZ - at.z) - depth.attack) < 1e-6);
    }
});

test("the last stride runs from the end of anticipation to contact at every pace", () => {
    for (const weight of ["light", "normal", "heavy"] as const) for (const superMove of [false, true]) {
        const rhythm = showdownAttackRhythm({ weight, superMove, delivery: "melee" });
        const { dashStart, contact } = rhythm;
        const phase = (t: number) => showdownAttackPhase(t, rhythm, true);
        assert.ok(phase(dashStart - .00001) > .99);
        for (const p of [0, .17, .46, .74, .999]) {
            assert.ok(Math.abs(phase(dashStart + (contact - dashStart) * p) - p) < 1e-6);
        }
        assert.equal(phase(contact), 0);
    }
});

test("signature poses accelerate out of the brace without slipping past the release or recovery", () => {
    const rhythm = showdownAttackRhythm({ weight: "heavy", delivery: "ranged", superMove: true });
    const start = showdownCastGather(rhythm), release = showdownCastRelease(rhythm);
    const midway = new Set<number>();
    for (const element of ["Fire", "Earth", "Wind", "Water", "Lightning"]) {
        const sample = (time: number) => showdownAttackPhase(time, rhythm, false, element);
        const ordinary = (time: number) => showdownAttackPhase(time, rhythm, false);
        const late = start + .8 * (release - start);
        assert.ok(sample(late) < ordinary(late), "reserve the push for the release");
        midway.add(sample(late));
        for (const [from, until] of [[start, release], [release, rhythm.contactEnd], [rhythm.contactEnd, rhythm.recoverEnd]]) {
            assert.equal(sample(from), 0);
            let previous = -1;
            for (let frame = 0; frame < 240; frame++) {
                const time = from + frame / 240 * (until - from);
                const pose = sample(time);
                assert.ok(pose > previous && pose <= 1, `${element} frame ${frame} reversed or stalled`);
                if (from === rhythm.contactEnd) assert.equal(pose, ordinary(time));
                previous = pose;
            }
            assert.ok(sample(until - 1e-6) > .999);
        }
        assert.equal(sample(rhythm.recoverEnd), 1);
    }
    assert.equal(midway.size, 5);
});

test("cast release, pose extension and channel collapse share every weight's clock", () => {
    for (const weight of ["light", "normal", "heavy"] as const) for (const superMove of [false, true]) {
        const rhythm = showdownAttackRhythm({ weight, superMove, delivery: "ranged" });
        const release = showdownCastRelease(rhythm);
        assert.ok(release > rhythm.windupStart && release < rhythm.contact);
        const early = showdownCastGather(rhythm);
        assert.ok(early > 0 && early < rhythm.windupStart);
        assert.equal(showdownAttackPhase(early, rhythm, false), 0);
        assert.ok(showdownAttackPhase(rhythm.windupStart, rhythm, false) > 0);
        assert.equal(showdownFistExtension(early, rhythm), 0);
        assert.ok(showdownFistExtension(release - .03, rhythm) < 1);
        assert.equal(showdownFistExtension(release, rhythm), 1);
        assert.ok(showdownFistExtension(rhythm.contact, rhythm) < .65);
        assert.equal(showdownFistExtension(rhythm.contactEnd, rhythm), 0);
        assert.equal(showdownCastExtension(rhythm.windupStart, rhythm), 0);
        assert.equal(showdownCastExtension(release, rhythm), 1);
        assert.equal(showdownCastExtension(rhythm.contactEnd, rhythm), 1);
        assert.equal(showdownCastExtension(rhythm.recoverEnd, rhythm), 0);
        assert.equal(showdownAttackPhase(release, rhythm, false), 0);
        assert.ok(showdownAttackPhase(release - 1e-5, rhythm, false) > 0.99);
        assert.equal(showdownChargeEnvelope(release, rhythm), 1);
        assert.equal(showdownTalonCastReach(rhythm.windupStart, rhythm), 0);
        assert.ok(showdownTalonCastReach((rhythm.windupStart + release) / 2, rhythm) > .4);
        assert.equal(showdownTalonCastReach(release, rhythm), .87);
        assert.equal(showdownTalonCastReach(rhythm.contact, rhythm), .87);
        assert.equal(showdownTalonCastReach(rhythm.recoverEnd, rhythm), 0);
        assert.equal(showdownChargeEnvelope(rhythm.contact, rhythm), 0, 'channel must finish before the shot hits');
        assert.equal(showdownAttackPhase(rhythm.recoverEnd, rhythm, false), 1);
    }
});

test("backward recovery leaves contact planted and lands at home for every body type", () => {
    for (const profile of ["quadruped", "heavy", "biped", "avian", "serpentine"] as const) {
        assert.equal(showdownRecoveryLift(0, profile, 6), 0);
        assert.ok(showdownRecoveryLift(1, profile, 6) < 1e-8);
        assert.ok(showdownRecoveryLift(0.5, profile, 6) > 0);
        assert.equal(showdownRecoveryLift(0.5, profile, 0), 0);
    }
    assert.ok(showdownRecoveryLift(0.5, 'heavy', 6) < showdownRecoveryLift(0.5, 'avian', 6));
});

test("uncoiling necks and extended talons reserve reach only when attacking", () => {
    const from = { x: 0, z: 4 }, to = { x: 0, z: -4 };
    const route = (extra: number) => showdownMeleeRoute(from, to, 1.3, 1.2, [], 1, extra);
    const ordinary = route(0);
    for (const reach of [showdownStrikeExtension("rare-6", 1.3, false), showdownStrikeExtension("rare-36", 1.3, true)]) {
        const attack = route(reach);
        assert.ok(reach > .2);
        assert.ok(Math.abs(attack.length + reach - ordinary.length) < 1e-6);
        assert.equal(attack.impactZ, ordinary.impactZ);
    }
    assert.equal(showdownStrikeExtension("starter-water", 1.3, false), 0);
    assert.equal(showdownStrikeExtension("rare-36", 1.3, false), 0);
});

test("clear melee lanes retain their original contact point and return path", () => {
    const from = { x: -1.8, z: 4.1 }, to = { x: 1.8, z: -4.1 };
    const contact = showdownMeleeContact(from.x, from.z, to.x, to.z, 0.82, 0.82);
    const route = showdownMeleeRoute(from, to, 0.82, 0.82, []);
    assert.equal(route.detoured, false);
    assert.deepEqual(route.points[1], { x: contact.x, z: contact.z });
    assert.equal(route.impactX, contact.impactX);
    assert.equal(route.impactZ, contact.impactZ);
    assert.equal(showdownRoutePoint(route, showdownMeleeDrive(1)).x, from.x);
    assert.equal(showdownRoutePoint(route, showdownMeleeDrive(1)).z, from.z);
});

test("detours round their corners and finish facing the target", () => {
    const from = { x: -3.6, z: 4.1 }, to = { x: 3.6, z: -4.1 };
    const obstacles = [{ x: 0, z: 4.1, radius: 1.58 }, { x: 3.6, z: 4.1, radius: 1.58 }, { x: -3.6, z: -4.1, radius: 1.58 }, { x: 0, z: -4.1, radius: 1.58 }];
    const route = showdownMeleeRoute(from, to, 1.58, 1.58, obstacles, 1.48);
    assert.ok(route.detoured && route.points.length > 10);
    let previous: { x: number; z: number } | null = null;
    for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1], b = route.points[i];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 1e-8) continue;
        const tangent = { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
        if (previous) assert.ok(Math.acos(Math.min(1, previous.x * tangent.x + previous.z * tangent.z)) < 0.2, "rounded turns must not snap by 90 degrees");
        previous = tangent;
    }
    const end = showdownRoutePoint(route, 1);
    assert.ok(Math.abs(end.dx) < 1e-8 && end.dz < -0.99);
});

test("reserve entry and exit clear every occupied slot on both sides", () => {
    for (const side of ["player", "enemy"] as const) for (const slot of [-3.6, 0, 3.6]) for (const benchIndex of [0, 1, 2]) for (const radius of [0.62, 1.1, 1.58]) {
        const sign = side === "player" ? 1 : -1;
        const field = { x: slot, z: 4.1 * sign }, bench = { x: -sign * (10.4 + benchIndex * 1.2), z: 6.2 * sign };
        const obstacles = [-3.6, 0, 3.6].filter(x => x !== slot).map(x => ({ x, z: field.z, radius: 1.58 }));
        for (const [from, to] of [[field, bench], [bench, field]]) {
            const route = showdownReserveRoute(from, to, radius, obstacles, side);
            assert.ok(route.length > 0);
            assert.deepEqual(route.points[0], from);
            assert.deepEqual(route.points[route.points.length - 1], to);
            for (let i = 1; i < route.points.length; i++) for (const obstacle of obstacles) {
                assert.ok(showdownSegmentClearance(route.points[i - 1], route.points[i], obstacle) >= radius + obstacle.radius + 0.079);
            }
            for (const duration of [2200, 4400]) for (const speed of [1, 2]) {
                const beatEnd = duration / speed;
                const start = SHOWDOWN_SWITCH_TIMING.entryStart, end = SHOWDOWN_SWITCH_TIMING.entryEnd;
                const progress = showdownTravelProgress(((beatEnd - 1) / beatEnd - start) / (end - start));
                const landing = showdownRoutePoint(route, progress);
                assert.ok(Math.hypot(landing.x - to.x, landing.z - to.z) < 1e-8, "reserve must land before the next beat");
            }
        }
    }
    assert.ok(SHOWDOWN_SWITCH_TIMING.exitEnd < SHOWDOWN_SWITCH_TIMING.entryStart, "two reserves cannot occupy a shared corridor simultaneously");
});

test("large pets can dodge or recoil without crossing a neighbouring lane", () => {
    const from = { x: 0, z: 4.1 };
    for (const direction of [-1, 1]) {
        const neighbour = { x: 3.6 * direction, z: 4.1, radius: 1.58 };
        const clipped = showdownReactionPosition(from, { x: 1.5 * direction, z: 4.1 }, 1.58, [neighbour]);
        assert.ok(Math.abs(Math.abs(clipped.x) - 0.36) < 1e-8);
        assert.ok(showdownSegmentClearance(from, clipped, neighbour) >= 3.239999);
        const away = { x: -1.5 * direction, z: 4.1 };
        assert.deepEqual(showdownReactionPosition(from, away, 1.58, [neighbour]), away);
        assert.deepEqual(showdownReactionPosition(from, from, 1.58, [neighbour]), from);
    }
});

test("every 3v3 lane clears bystanders for all body profiles, including the largest silhouettes", () => {
    const profiles = ["quadruped", "biped", "avian", "serpentine", "heavy"] as const;
    let detours = 0;
    for (const profile of profiles) for (const direction of [-1, 1]) for (const fromX of [-3.6, 0, 3.6]) for (const toX of [-3.6, 0, 3.6]) {
        const radius = showdownBodyRadius({ targetHeight: 2.65, rarity: "mythic", presentationScale: 1.2, profile });
        const from = { x: fromX, z: 4.1 * direction }, to = { x: toX, z: -4.1 * direction };
        const obstacles = [-3.6, 0, 3.6].flatMap(x => [
            ...(x === fromX ? [] : [{ x, z: from.z, radius: 1.58 }]),
            ...(x === toX ? [] : [{ x, z: to.z, radius: 1.58 }]),
        ]);
        const route = showdownMeleeRoute(from, to, radius, 1.58, obstacles, 1.48);
        assert.ok(route.length > 0, `formation must leave a usable route: ${profile}/${fromX}/${toX}`);
        if (route.detoured) detours++;
        for (let i = 1; i < route.points.length; i++) for (const obstacle of obstacles) {
            assert.ok(showdownSegmentClearance(route.points[i - 1], route.points[i], obstacle) >= radius + obstacle.radius + 0.079);
        }
        const end = showdownRoutePoint(route, 1);
        assert.ok(Math.abs(Math.hypot(end.x - to.x, end.z - to.z) - showdownContactGap(radius, 1.58, 1.48)) < 1e-8);
        for (let frame = 0; frame <= 120; frame++) {
            const point = showdownRoutePoint(route, showdownMeleeDrive(frame / 120));
            for (const obstacle of obstacles) assert.ok(Math.hypot(point.x - obstacle.x, point.z - obstacle.z) >= radius + obstacle.radius);
        }
    }
    assert.ok(detours > 0, "large diagonal attacks must exercise obstacle avoidance");
});

test("a long reach clears staggered teammates and arrives facing the hit", () => {
    const attacker = "starter-fire-l";
    const radius = 1.58;
    // Keep the crowded formation as an obstacle test. In the wider arena
    // many of those diagonals are now clear. Exercise Fenrir's real outside
    // approach as well as a direct charge through that extra space.
    const row = (size: number, sign: number, close: boolean) => size === 3
        ? [-3.6, 0, 3.6].map(x => ({ x, z: (x ? 4.1 : 5) * sign, radius }))
        : [-1.8, 1.8].map(slot => {
            const [x, z] = showdownPairMark(slot, 4.1 * sign);
            return { x, z: close ? 4.1 * sign - Math.sign(slot) * 1.02 : z, radius };
        });
    for (const [ours, theirs, close] of [
        [3, 3, true], [3, 2, true], [2, 3, true],
        [3, 2, false], [2, 3, false], [2, 2, false],
    ] as const) {
        let bends = 0;
        for (const side of [-1, 1]) {
            const friends = row(ours, side, close), foes = row(theirs, -side, close);
            for (const from of friends) for (const to of foes) {
                const bystanders = [...friends, ...foes].filter(p => p !== from && p !== to);
                for (const target of ["starter-water", "legendary-22", "standard-48", "rare-5"]) {
                    const depth = showdownContactDepth(attacker, target, false)!;
                    if (!close) {
                        const direct = showdownMeleeRoute(from, to, radius, radius, bystanders, 1, depth);
                        assert.ok(direct.length > 0);
                        for (let i = 1; i < direct.points.length; ++i) for (const p of bystanders) {
                            assert.ok(showdownSegmentClearance(direct.points[i - 1], direct.points[i], p) >= 2 * radius + .079);
                        }
                    }
                    const approach = close ? 0 : petArenaStyle(attacker)!.approach;
                    const route = showdownMeleeRoute(from, to, radius, radius, bystanders, 1, depth, approach);
                    if (!route.detoured) continue;
                    bends++;
                    assert.ok(route.length > 0 && route.points.length > 3, "the attack needs room to turn and advance");
                    let heading = null;
                    for (let i = 1; i < route.points.length; i++) {
                        const a = route.points[i - 1], b = route.points[i];
                        for (const p of bystanders) assert.ok(showdownSegmentClearance(a, b, p) >= 2 * radius + .079);
                        const d = Math.hypot(b.x - a.x, b.z - a.z);
                        const next = { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
                        if (heading) assert.ok(heading.x * next.x + heading.z * next.z > .998, "the corner snaps");
                        heading = next;
                    }
                    const end = showdownRoutePoint(route, 1);
                    const gap = depth.attack + depth.guard;
                    assert.ok(Math.hypot(end.x + end.dx * gap - to.x, end.z + end.dz * gap - to.z) < 1e-7,
                        "the final step must lead toward the target");
                    assert.ok(Math.hypot(end.x + end.dx * depth.attack - route.impactX,
                        end.z + end.dz * depth.attack - route.impactZ) < 1e-7, "the spark follows the final approach");
                }
            }
        }
        assert.ok(bends > 0);
    }
});

test("a fully blocked custom formation cannot send a root through a bystander", () => {
    const from = { x: 0, z: 4.1 };
    const route = showdownMeleeRoute(from, { x: 0, z: -4.1 }, 1, 1, [{ x: 0, z: 3, radius: 1.58 }]);
    assert.equal(route.length, 0);
    for (const progress of [-1, 0, 0.5, 1, 2]) {
        assert.equal(showdownRoutePoint(route, progress).x, from.x);
        assert.equal(showdownRoutePoint(route, progress).z, from.z);
    }
});

test("Pet Showdown keeps a visible impact core between Red Fox and Blue Frog", () => {
        const fox = showdownBodyRadius({ targetHeight: 2.35, profile: "quadruped" });
        const frog = showdownBodyRadius({ targetHeight: 2.1, profile: "biped" });
        const contact = showdownMeleeContact(0, 4.1, 0, -4.1, fox, frog);
        const remaining = Math.abs(contact.z - -4.1);
        assert.ok(Math.abs(remaining - showdownContactGap(fox, frog)) < 0.00001);
        const surfaceSeam = remaining - fox - showdownStrikeReach(fox) - frog;
        assert.ok(surfaceSeam > 0 && surfaceSeam < 0.08, 'the strike must meet the surface without overlapping or leaving an air gap');
        assert.ok(contact.impactZ < contact.z - fox);
        assert.ok(contact.impactZ > -4.1 + frog);
});

test("contact never clips the largest strike envelopes or sends a close-start spark behind the target", () => {
    const radius = 1.58;
    const contact = showdownMeleeContact(0, 5, 0, -5, radius, radius, 1.48);
    assert.ok(contact.gap > radius * 2 + showdownStrikeReach(radius, 1.48));
    for (const distance of [0, 0.1, 1, 2, 3]) {
        const close = showdownMeleeContact(0, 0, 0, distance, radius, radius);
        assert.equal(close.travel, 0);
        assert.ok(close.impactZ >= 0 && close.impactZ <= distance);
        assert.ok(Number.isFinite(close.impactX));
    }
});

test("Pet Showdown melee never overshoots contact and returns home after recovery", () => {
        assert.equal(showdownMeleeDrive(0.31), 0);
        assert.equal(showdownMeleeDrive(0.55), 1);
        assert.equal(showdownMeleeDrive(1), 0);
});

test("a sidestep picks an open landing and pushes back from that same mark", () => {
    const p = { x: 0, z: 0 };
    const left = { x: -2, z: 0, radius: .89 };
    const right = { x: 2.27, z: 0, radius: .89 };
    const room = showdownDodgeLanding(p, 0, 1, .9, [left], "quadruped", 0, 1.1);
    assert.ok(room.x > .9);
    assert.ok(room.angle > 0);
    const tight = showdownDodgeLanding(p, 0, 1, .9, [left, right], "heavy", 0, 1);
    assert.ok(tight.x > 0 && tight.x < .5);
    assert.ok(Math.abs(tight.x - tight.distance) < 1e-6);
    const out = showdownDodgeStep(.25, tight.angle);
    const back = showdownDodgeStep(.75, tight.angle);
    assert.equal(out.amount, back.amount);
    assert.equal(out.angle, -back.angle);
    for (let k = 0; k <= 100; k++) {
        const { time, amount, angle } = showdownDodgeStep(k / 100, tight.angle);
        const start = k < 50 ? 0 : tight.x;
        assert.ok(Math.abs(start + time * Math.sin(angle) * tight.distance - amount * tight.x) < .00001);
        assert.ok(right.x - amount * tight.x >= .89 + .9 + .079);
    }
    assert.equal(showdownDodgeStep(0, room.angle).amount, 0);
    assert.equal(showdownDodgeStep(.5, room.angle).amount, 1);
    assert.equal(showdownDodgeStep(1, room.angle).amount, 0);
});

test("each dodge lands on the frame its sideways motion finishes", () => {
    for (const [profile, duration] of [["heavy", 520], ["avian", 400], ["quadruped", 450]] as const) {
        assert.equal(showdownDodgePhase(-1, profile), 0);
        assert.equal(showdownDodgePhase(duration / 2, profile), .5);
        assert.equal(showdownDodgePhase(duration, profile), 1);
        const peak = showdownDodgeOffset(duration / 2, profile);
        assert.ok(peak > .6);
        for (let t = 0; t < 560; t += 8) {
            const lift = Math.sin(Math.PI * showdownDodgePhase(t, profile));
            assert.ok(Math.abs(showdownDodgeOffset(t, profile, 1) + peak * lift) < 1e-6);
        }
    }
});

test("a charge spends time on the push and landing without delaying contact", () => {
    const rhythm = showdownAttackRhythm({ weight: "light", superMove: false, delivery: "melee" });
    assert.ok(Math.abs(rhythm.contact - .5156) < 1e-6);
    assert.ok(rhythm.contact - rhythm.dashStart >= .24);
    assert.ok(rhythm.dashStart - rhythm.windupStart > .13);
    const home = rhythm.contactEnd + .94 * (rhythm.recoverEnd - rhythm.contactEnd);
    assert.equal(showdownMeleeDrive(home, rhythm), 0);
    assert.equal(showdownMeleeDrive(rhythm.dashStart, rhythm), 0);
    assert.equal(showdownMeleeDrive(rhythm.contactEnd, rhythm), 1);
});

test("Pet Showdown shares a weight-aware anticipation, contact, and recovery clock", () => {
    const quick = showdownAttackRhythm({ weight: "light", superMove: false, delivery: "melee" });
    const heavy = showdownAttackRhythm({ weight: "heavy", superMove: false, delivery: "melee", moveKind: "crush" });
    const ranged = showdownAttackRhythm({ weight: "normal", superMove: false, delivery: "ranged" });
    assert.ok(heavy.windupStart < heavy.dashStart);
    assert.ok(heavy.dashStart < heavy.contact);
    assert.ok(heavy.contact < heavy.contactEnd);
    assert.ok(heavy.contactEnd < heavy.recoverEnd);
    assert.ok(heavy.contact > quick.contact);
    assert.equal(ranged.dashStart, ranged.contact);
    assert.equal(showdownMeleeDrive(heavy.contact, heavy), 1);
    assert.equal(showdownMeleeDrive(heavy.recoverEnd, heavy), 0);
});

test("strongly committed signature poses reserve extra limb reach", () => {
        const attacker = showdownBodyRadius({ targetHeight: 2.65, profile: "heavy", rarity: "mythic" });
        const defender = showdownBodyRadius({ targetHeight: 2.35, profile: "quadruped" });
        const neutral = showdownMeleeContact(0, 5, 0, -5, attacker, defender, 1);
        const committed = showdownMeleeContact(0, 5, 0, -5, attacker, defender, 1.48);
        assert.ok(committed.travel < neutral.travel);
        assert.ok(committed.gap > neutral.gap);
        assert.ok(committed.impactZ < committed.z - attacker);
        assert.ok(committed.impactZ > -5 + defender);
});

test("Pet Showdown gives heavy pets less root recoil than airborne pets", () => {
        assert.ok(showdownReactionRecoil(1.1, "heavy", 170) < showdownReactionRecoil(1.1, "avian", 170));
});

test("Pet Showdown selects stable per-pet takes", () => {
        assert.equal(showdownPerformanceVariant("red-fox"), showdownPerformanceVariant("red-fox"));
        assert.ok([0, 1, 2].includes(showdownPerformanceVariant("moon-serpent")));
});

test("Pet Showdown reserves the strongest lens and timing response for a finisher", () => {
        const normal = showdownCinematicImpulse({ damageFraction: 0.12, superMove: false, killingBlow: false, lightning: false });
        const finisher = showdownCinematicImpulse({ damageFraction: 0.5, superMove: true, killingBlow: true, lightning: false });
        assert.ok(finisher.lensDegrees > normal.lensDegrees);
        assert.ok(finisher.hitStopMs > normal.hitStopMs);
        assert.ok(finisher.slowScale < normal.slowScale);
});
