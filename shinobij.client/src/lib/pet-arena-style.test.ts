import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Bone, Group, InstancedMesh, PerspectiveCamera, Texture, Vector3 } from "three";
import { PET_CATALOG } from "../../../api/pet/_catalog";
import { createShowdownSession, SELF_KINDS, showdownStateView } from "../../../api/_pet-showdown/engine";
import { showdownContactEffectKind } from "./showdown-contact-vfx";
import type { ShowdownEvent } from "../../../shared/pet-showdown-contract";
import { PET_CAST_SOCKETS } from "../generated/pet-cast-sockets";
import { petCastVertex, usesPetForepaw } from "./pet-cast-sockets";
import { createArenaExpression } from "./pet-arena-expression";
import { arenaActionDuration, petArenaStyle } from "./pet-arena-style";
import { directArenaMove } from "./arena-direction";
import { fitDistance, framedExtent, showdownCoverCamera, showdownPairFieldFov, showdownPairMark, showdownRushFrame } from "./showdown-camera";
import { createArenaStrokes } from "./arena-strokes";
import { createArenaAccent, type KindAccentSpawn } from "./arena-move-accents";
import { createArenaBrush } from "./showdown-signature-trails";
import { moveContactPaint, SHOWDOWN_MOVE_VFX_KINDS } from "./showdown-vfx-map";
import { describeShowdownBeat } from "./showdown-event-text";
import {
    showdownAttackRhythm, showdownCoverPhase, showdownCoverReach, showdownMeleeRoute,
    showdownRoutePoint, showdownSegmentClearance,
} from "./pet-showdown-choreography";

type Action = Extract<ShowdownEvent, { t: "action" }>;
const action = (name: string, overrides?: Partial<Action>): Action => ({
    t: "action", actorId: "a", actorSide: "player", moveName: name, moveKind: "damage",
    element: "Water", delivery: "ranged", weight: "normal", super: false, targetId: "b",
    targets: [{ id: "b", damage: 64, heal: 0, effectiveness: "neutral", guarded: false, ko: false }],
    staminaAfter: 25, meterAfter: 40, overexerted: false, ...overrides,
});
const ally = (id: string) => id + "2";

test("every playable form has an individual approach, attack take and release", () => {
    const known = Object.keys(PET_CATALOG);
    const times = new Set<number>(), strokes = new Set<string>();
    for (const id of known) {
        const style = petArenaStyle(id);
        assert.ok(style, id);
        assert.equal(petArenaStyle(id), style);
        const time = arenaActionDuration(style, 2700, "melee", "light", false);
        times.add(time);
        strokes.add(style.stroke);
        assert.ok(time >= 2000 && time <= 3400, id);
        assert.equal(arenaActionDuration(style, 6400, "ranged", "heavy", true), 6400);
        assert.equal(arenaActionDuration(style, 1200, "self", "light", false), 1200);
        assert.equal(petArenaStyle("constructor"), undefined);
        assert.equal(directArenaMove(id, "Fire", action("Cast", { super: true }), ally)?.paint, undefined);
        assert.equal(directArenaMove(id, "Fire", action("Cast"), ally, true)?.paint, undefined);
    }
    assert.ok(times.size > 55 && strokes.size >= 11);
    for (const element of ["fire", "water", "earth", "wind", "lightning"]) {
        const line = ["", "-r", "-l"].map(rank => petArenaStyle("starter-" + element + rank)!);
        assert.deepEqual(line.map(style => style.presence), [0, 1, 2]);
        assert.equal(new Set(line.map(style => style.durationMs)).size, 3);
    }
    assert.equal(petArenaStyle("mythic-15")?.take, "sweep");
    assert.equal(petArenaStyle("legendary-13")?.take, "heavy");
    assert.equal(petArenaStyle("starter-lightning-l")?.take, "lunge");
});

test("a side approach clears the full neighbour on the charge and the return", () => {
    const start = { x: 0, z: 0 }, end = { x: 0, z: 7 }, blocker = { x: -1.9, z: 2.3, radius: .94 };
    const route = showdownMeleeRoute(start, end, .93, 1, [blocker], 1, 0, .61);
    assert.equal(route.detoured, true);
    assert.ok(showdownRoutePoint(route, .5).x > 0);
    for (let i = 1; i < route.points.length; i++) {
        assert.ok(showdownSegmentClearance(route.points[i - 1], route.points[i], blocker) >= 1.95 - 1e-7);
    }
    const point = showdownRoutePoint(route, 1);
    assert.ok(Math.abs(point.dx * (7 - point.z) + point.dz * point.x) < .0001);
});

test("both model levels release the same named attacks from the same body parts", () => {
    for (const [id, name, socket, paint] of [
        ["rare-4", "Tide Otter Strike", 4, "wave"], ["rare-12", "Mist Lynx Strike", 2, "claws"],
        ["starter-lightning-l", "Jolt Bite", 1, "fangs"], ["mythic-10", "Crownfire Talon", 2, "feathers"],
    ] as const) {
        const cast = action(name);
        for (const skin of PET_CAST_SOCKETS[id]) {
            assert.ok(skin[socket] >= 0);
            assert.equal(petCastVertex(skin, cast), skin[socket]);
            if (paint === "feathers") {
                assert.ok(skin[3] >= 0);
                assert.equal(petCastVertex(skin, { ...cast, feather: true }), skin[3]);
            }
        }
        assert.equal(directArenaMove(id, cast.element, cast, ally)?.paint, paint);
    }
    for (const id of ["mythic-10", "mythic-15", "legendary-20"]) {
        const tackle = action("Tackle", { delivery: "melee", element: "None" });
        for (const skin of PET_CAST_SOCKETS[id]) assert.equal(petCastVertex(skin, tackle), skin[2]);
        assert.equal(directArenaMove(id, "Water", tackle, ally)?.paint, id === "legendary-20" ? "tentacle" : undefined);
    }
});

test("forepaw casts follow the selected socket, leaving mouth casts planted", () => {
    assert.ok(usesPetForepaw("mythic-15", action("Galeclaw Pounce")));
    assert.ok(usesPetForepaw("rare-12", action("Frost Claws")));
    assert.ok(usesPetForepaw("legendary-13", action("Glacial Claw")));
    assert.ok(usesPetForepaw("mythic-1", action("Thunderhead Rake")));
    assert.ok(usesPetForepaw("mythic-14", action("Basalt Fist")));
    assert.equal(usesPetForepaw("legendary-13", action("Frost Breath")), false);
    assert.equal(usesPetForepaw("standard-31", action("Pebble Crab Strike")), false);
    assert.equal(usesPetForepaw("mythic-15", action("Tempest Roar")), false);
    assert.equal(usesPetForepaw("mythic-10", action("Crownfire Talon")), false);
    assert.equal(usesPetForepaw("rare-12", action("Frost Claws", { delivery: "self" })), false);
});

test("only confirmed interventions, heal targets, partner bonuses and falls animate the teammate", () => {
    const attack = action("Strike");
    assert.equal(directArenaMove("rare-4", "Water", attack, ally)?.protector, undefined);
    attack.targets[0].coveredBy = "b2";
    attack.targets[0].prevented = 64;
    assert.equal(directArenaMove("rare-4", "Water", attack, ally)?.protector, "b2");
    assert.match(describeShowdownBeat(attack, id => id), /b2 blocks 64 damage/);
    delete attack.targets[0].coveredBy;
    attack.targets[0].procs = ["Partner: Bulwark"];
    attack.targets[0].synergy = true;
    attack.targets[0].ko = true;
    const scored = directArenaMove("rare-12", "Water", attack, ally)!;
    assert.equal(scored.helper, "a2");
    assert.equal(scored.protector, "b2");
    assert.equal(scored.partnerLost, "b2");
    const heal = action("Mend", { moveKind: "heal", targetId: "a2" });
    Object.assign(heal.targets[0], { id: "a2", applied: "heal", damage: 0, heal: 40 });
    const support = directArenaMove("rare-4", "Water", heal, ally)!;
    assert.equal(support.assisted, "a2");
    assert.equal(support.mending, true);
    assert.equal(support.paint, undefined);
    const cover = action("Cover", { moveKind: "cover", delivery: "self", targetId: "a2" });
    assert.match(describeShowdownBeat(cover, id => id), /a covers a2/);
});

test("Earth throws and ground waves use separate paths and leave no fragments behind", () => {
    const pigment = new Texture();
    const origin = new Vector3(0, 1.6, 3);
    const flight = { origin, caster: [0, 0, 3], aim: [0, 0, -3], eye: new Vector3(4, 3, 6),
        gather: 1, travel: .58, after: -.6, landed: true };
    const style = (id: string, element: Action["element"] = "Earth") =>
        directArenaMove(id, element, action("Strike", { element }), ally)!;
    for (const layers of [1, 2, 3]) {
        const brush = createArenaStrokes(layers, pigment);
        const stones = brush.mesh.children.find(child => child instanceof InstancedMesh);
        assert.ok(stones instanceof InstancedMesh);
        const released = new Set<string>();
        stones.addEventListener("dispose", () => released.add("instances"));
        stones.geometry.addEventListener("dispose", () => released.add("fragment"));
        assert.ok(!Array.isArray(stones.material));
        stones.material.addEventListener("dispose", () => released.add("paint"));
        for (const id of ["legendary-27", "starter-earth-l", "mythic-14"]) {
            const frame = { ...flight, direction: style(id), element: "Earth" };
            brush.draw(frame);
            assert.ok(stones.visible && stones.count > 0 && stones.count <= stones.instanceMatrix.count);
            const poses = stones.instanceMatrix.array.slice(0, stones.count * 16);
            assert.ok(poses.every(Number.isFinite));
            if (id === "legendary-27") assert.ok(poses[13] > origin.y);
            else for (let i = 13; i < poses.length; i += 16) assert.ok(poses[i] >= 0 && poses[i] < 1.51);
            brush.draw({ ...frame, travel: .9 });
            brush.draw(frame);
            assert.deepEqual(stones.instanceMatrix.array.slice(0, stones.count * 16), poses);
            brush.draw({ ...frame, after: .9, landed: false });
            assert.equal(stones.visible, false);
        }
        const arc = { ...flight, direction: style("starter-lightning-l", "Lightning"), element: "Lightning" };
        brush.draw(arc);
        assert.equal(stones.visible, false);
        const points = brush.mesh.geometry.attributes.position;
        const first = points.array.slice();
        assert.ok(first.every(Number.isFinite));
        brush.draw({ ...arc, travel: .82 });
        assert.notDeepEqual(points.array, first);
        brush.clear();
        assert.equal(brush.mesh.visible, false);
        assert.equal(brush.mesh.geometry.drawRange.count, 0);
        brush.dispose();
        assert.equal(released.size, 3);
    }
    pigment.dispose();
});

test("normal techniques reuse one bounded brush, clear after misses and stay finite at every quality", () => {
    const pigment = new Texture(), eye = new Vector3(2, 3, 4);
    const patterns = new Set<string>();
    for (const layers of [1, 2, 3]) {
        const brush = createArenaStrokes(layers, pigment);
        const mesh = brush.mesh, geometry = mesh.geometry;
        const seen = new Set<string>();
        for (const id of Object.keys(PET_CATALOG)) {
            const event = action("Strike", { delivery: id === "legendary-20" ? "melee" : "ranged" });
            const direction = directArenaMove(id, "Water", event, ally)!;
            if (!direction.paint || seen.has(direction.paint)) continue;
            seen.add(direction.paint);
            for (const t of [0, .1, .6, 1, 1.08, 1.28, 1.9]) {
                brush.draw({ direction, origin: new Vector3(1, .88, 2), caster: [1, 0, 3], aim: [-1, 0, -3],
                    element: "Water", eye, gather: 1, travel: Math.min(1, t), after: t - 1, landed: true });
                assert.ok(mesh.visible);
                const { count } = geometry.drawRange;
                assert.ok(count > 0 && count <= geometry.index!.count);
                for (const attribute of Object.values(geometry.attributes)) {
                    assert.ok(attribute.array.every(Number.isFinite));
                }
                if (t === .6 && layers === 1) patterns.add(JSON.stringify(geometry.attributes.position.array.slice(0, 90)));
            }
            brush.draw({ direction, eye, element: "Water", gather: 1, travel: 1, after: .73,
                landed: false, origin: new Vector3(), caster: [1, 0, 3], aim: [-1, 0, -3] });
            assert.equal(mesh.visible, false);
            assert.equal(geometry.drawRange.count, 0);
        }
        assert.equal(seen.size, 12);
        brush.dispose();
    }
    assert.ok(patterns.size >= 10);
    pigment.dispose();
});

test("a control cue follows the condition result independently of damage", () => {
    const attempt = { damage: 59, applied: "freeze", guarded: false };
    assert.equal(showdownContactEffectKind("freeze", attempt), "freeze");
    assert.equal(showdownContactEffectKind("freeze", { ...attempt, conditionApplied: false }), "damage");
    assert.equal(showdownContactEffectKind("freeze", { ...attempt, conditionApplied: false, damage: 0 }), "protect");
    const shield = { ...attempt, damage: 0, guarded: true };
    assert.equal(showdownContactEffectKind("freeze", { ...shield, conditionApplied: true }), "freeze");
    assert.equal(showdownContactEffectKind("freeze", { ...shield, applied: "protect" }), "protect");
    const ev = action("Frozen Lash");
    ev.targets = ev.targets.map(t => ({ ...t, ...attempt, conditionApplied: false }));
    assert.match(describeShowdownBeat(ev, id => id), /takes 59 damage.*resists the effect/);
});

test("each equipped ranged move has a distinct path on the actual pet, including two attacks of one element", () => {
    const pigment = new Texture(), brush = createArenaStrokes(1, pigment);
    const { geometry } = brush.mesh;
    const origin = new Vector3(0, 1.3, 4);
    const frame = { origin, caster: [0, 0, 4], aim: [0, 0, -4], eye: new Vector3(3, 5, 6),
        gather: 1, travel: .67, after: -.45, landed: true };
    for (const pet of Object.values(PET_CATALOG)) {
        for (const level of [1, 30, 50, 100]) {
            const companion = { ...pet, templateId: pet.id, level };
            const session = createShowdownSession({
                sessionId: "paths", playerName: "RILL", format: "1v1", tier: "warrior", seed: 7,
                playerPets: [companion], enemyPets: [{ ...companion, id: "enemy" }], enemyTeamName: "Sparring team",
            });
            const paths = new Map<string, string>();
            for (const m of showdownStateView(session).player[0].moves) {
                if (m.signature || m.cls === "physical" || m.element === "None" || SELF_KINDS.has(m.kind)
                    || ["heal", "cleanse", "weather", "protect"].includes(m.kind)) continue;
                const ev = action(m.name, { element: m.element, moveKind: m.kind });
                const direction = directArenaMove(pet.id, pet.element, ev, ally)!;
                assert.ok(direction.paint, m.name);
                brush.draw({ ...frame, direction, element: m.element });
                const { index, drawRange, attributes } = geometry;
                assert.ok(index && drawRange.count > 0 && drawRange.count <= index.count, m.name);
                // Sample the centreline. A colour change, a new label or
                // a thicker version of the same line does not count.
                const centres: number[] = [];
                for (let i = 0; i < drawRange.count; i += 24) {
                    const v = index.getX(i), p = attributes.position;
                    centres.push(p.getX(v) + p.getX(v + 1), p.getY(v) + p.getY(v + 1), p.getZ(v) + p.getZ(v + 1));
                }
                assert.ok(centres.every(Number.isFinite));
                const signature = centres.map(n => Math.round(500 * n)).join();
                const previous = paths.get(signature);
                assert.ok(!previous || previous === m.name, `${pet.name} at ${level} repeats ${previous} for ${m.name}`);
                paths.set(signature, m.name);
            }
        }
    }
    brush.dispose();
    pigment.dispose();
});

test("learned attacks keep a stable origin, clear misses and fit the shared drawing budget", () => {
    const pigment = new Texture();
    const frame = { origin: new Vector3(0, 1.3, 4), caster: [0, 0, 4], aim: [0, 0, -4],
        eye: new Vector3(2, 3, 6), gather: 1, landed: true, link: "block" as const, ally: [3, 0, -4] };
    for (const layers of [1, 2, 3]) {
        const art = createArenaStrokes(layers, pigment);
        const geom = art.mesh.geometry;
        for (const [id, name, element, moveKind, shape] of [
            ["mythic-15", "Tempest Roar", "Wind", "damage", "roar"],
            ["mythic-13", "Stormgarden Judgment", "Lightning", "damage", "snap"],
            ["starter-lightning-l", "Arc Crunch", "Lightning", "damage", "snap"],
            ["starter-earth-l", "Granite Ram", "Earth", "damage", "avalanche"],
            ["starter-water-l", "Riptide Slam", "Water", "damage", "breaker"],
            ["starter-lightning", "Static Mark", "Lightning", "mark", "seal"],
            ["standard-13", "Iron Beetle Bind", "Earth", "movelock", "bind"],
        ] as const) {
            const ev = action(name, { element, moveKind });
            const direction = directArenaMove(id, element, ev, ally)!;
            assert.equal(direction.paint, shape);
            assert.equal(directArenaMove(id, element, ev, ally, true)?.paint, undefined);
            for (const travel of [0, .16, .45, .75, 1]) {
                art.draw({ ...frame, direction, element, travel, after: travel - 1 });
                const size = geom.drawRange.count;
                assert.ok(size > 0 && size <= geom.index!.count, name);
                const positions = geom.attributes.position.array.slice(0, 3 * (1 + geom.index!.getX(size - 1)));
                assert.ok(positions.every(Number.isFinite), name);
                assert.ok(Math.abs(art.focus.z - (4 - travel * 8)) < .001, name);
                if (shape === "breaker" && travel === .75) assert.ok(art.focus.y > 3, name);
                if (shape === "avalanche" && travel > .4) assert.ok(Math.abs(art.focus.y - .57) < .001);
                art.clear();
                assert.equal(geom.drawRange.count, 0);
                art.draw({ ...frame, direction, element, travel, after: travel - 1 });
                assert.deepEqual(geom.attributes.position.array.slice(0, positions.length), positions, name);
            }
            art.draw({ ...frame, direction, element, travel: 1, after: .63, landed: false, link: undefined });
            assert.equal(art.mesh.visible, false, name);
        }
        art.dispose();
    }
    pigment.dispose();
});

test("mixer head and outline are restored on interruption without affecting planted paws", () => {
    const [surface, outline] = [new Group(), new Group()];
    for (const root of [surface, outline]) for (const name of ["head", "root", "front_pawL", "neck", "tail_1", "earL"]) {
        const bone = new Bone(); bone.name = name;
        root.add(bone);
    }
    const expression = createArenaExpression(surface, outline, "starter-lightning")!;
    const original = surface.getObjectByName("head")!.quaternion.clone();
    const move = { motion: "idle" as const, action: 0, health: .22, time: .6, arrival: 1, won: false, celebration: 0,
        protect: .8, intensity: 1, glance: .6, acknowledge: .5, mourn: 0, threatened: 0, looking: .1, dt: .06 };
    for (let i = 0; i < 120; i++) expression.apply(move);
    const head = surface.getObjectByName("head")!.quaternion;
    assert.ok(head.angleTo(original) > .1 && head.angleTo(original) < .8);
    assert.ok(outline.getObjectByName("head")!.quaternion.equals(head));
    assert.ok(surface.getObjectByName("front_pawL")!.quaternion.equals(original));
    expression.apply({ ...move, motion: "dead" });
    assert.ok(head.equals(original));
    expression.reset();
    assert.ok(outline.getObjectByName("head")!.quaternion.equals(original));
});

test("Cover stays clear of the charge, plants for contact and gets back on the same path", () => {
    const rhythm = showdownAttackRhythm({ weight: "normal", delivery: "melee", superMove: false });
    const at = (lane: number, side: number, radius: number) => {
        const [x, z] = showdownPairMark(lane * 1.8, side * 4.1);
        return { x, z, radius };
    };
    const attacker = at(-1, 1, .83);
    const receiver = at(1, -1, 1.13);
    const tank = at(-1, -1, 1.31);
    const route = showdownMeleeRoute(attacker, receiver, attacker.radius, receiver.radius, [tank]);
    const step = showdownCoverReach(tank, receiver, tank.radius, attacker, route);
    assert.ok(step && step.distance > .7);
    for (let k = 0; k <= 100; ++k) {
        const p = showdownCoverPhase(k / 100, rhythm);
        const centre = { x: tank.x + p.distance * step.x, z: tank.z + p.distance * step.z };
        assert.ok(Math.hypot(centre.x - receiver.x, centre.z - receiver.z) > tank.radius + receiver.radius);
        for (let i = 1; i < route.points.length; i++) {
            assert.ok(showdownSegmentClearance(route.points[i-1], route.points[i], centre) > tank.radius + attacker.radius);
        }
    }
    assert.equal(showdownCoverPhase(rhythm.contact, rhythm).distance, 1);
    assert.equal(showdownCoverPhase(1, rhythm).distance, 0);
    assert.equal(showdownCoverPhase(0, rhythm).distance, 0);
    assert.equal(showdownCoverReach(tank, { ...tank, x: -2.4 }, tank.radius, attacker), undefined);
});

test("a clear lane allows one full bound, but a charge can cut across it between endpoints", () => {
    const guard = { x: 0, z: 0, radius: .38 };
    const ally = { x: 6, z: 0, radius: 1 };
    const foe = { x: 1.36, z: 4, radius: .36 };
    const reach = showdownCoverReach(guard, ally, guard.radius, foe);
    assert.ok(reach && reach.distance >= 2.6 && reach.distance < 3);
    const finish = { x: foe.x, z: -4 };
    const route = { points: [foe, finish], length: 8, impactX: 5, impactZ: 0, detoured: true };
    const stop = showdownCoverReach(guard, ally, guard.radius, foe, route);
    assert.ok(stop && stop.x > 0 && stop.x < foe.x - guard.radius - foe.radius);
});

test("the camera holds the protector, partner and opponent through both lanes and both seats", () => {
    for (const aspect of [.46, .7, 1.28, 1.92, 2.4]) for (const side of [-1, 1])
        for (const lane of [-1, 1]) for (const rival of [-1, 1]) {
            const mark = (x: number, s: number) => {
                const [a, b] = showdownPairMark(x * 1.8, s * 4.1);
                return [a, 0, b] as const;
            };
            const home = mark(rival, -side), target = mark(lane, side), helper = mark(-lane, side);
            const fov = showdownPairFieldFov(aspect);
            for (const drive of [0, .23, .54, .69]) {
                const at = new Vector3(...home).lerp(new Vector3(...target), drive).toArray();
                const guard = new Vector3(...helper).lerp(new Vector3(...target), drive * .3).toArray();
                const shot = showdownCoverCamera(at, target, guard, aspect);
                const focus = new Vector3(...shot.look);
                const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                const extent = framedExtent(shot.look, [at, target, guard], "normal");
                const min = fitDistance(extent.horiz, extent.vert, fov, aspect);
                camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
                const frame = showdownRushFrame(camera.position, focus, at, target, "rare-7", "rare-5", aspect, fov,
                    { at: guard, id: "standard-0" });
                camera.zoom = frame.zoom;
                camera.setViewOffset(aspect * 1000, 1000, frame.offsetX * aspect * 1000, 0, aspect * 1000, 1000);
                camera.lookAt(focus);
                camera.updateMatrixWorld();
                const points = [at, target, guard].map(p => new Vector3(...p).setY(1.1).project(camera));
                for (const p of points) assert.ok(Math.abs(p.x) < .91 && Math.abs(p.y) < .88, JSON.stringify(p));
                assert.ok(points[0].distanceTo(points[2]) > .16, "protector and attacker overlap");
                assert.ok(points[1].distanceTo(points[2]) > .117, "partner obscures the block");
            }
        }
});

test("a physical contact draws through the held pose and misses leave the surface clear", () => {
    const pigment = new Texture();
    const brush = createArenaStrokes(1, pigment);
    const e = action("Tackle", { element: "None", delivery: "melee" });
    for (const id of Object.keys(PET_CATALOG)) {
        const direction = directArenaMove(id, "Wind", e, ally)!;
        if (direction.paint) continue;
        const mark = { direction, eye: new Vector3(4, 3, 6), element: e.element,
            gather: 1, travel: 1, dash: 1, after: .09, origin: new Vector3(-1, .82, .08),
            caster: [-1, 0, 3], aim: [1, 0, -1] };
        brush.draw({ ...mark, landed: true });
        const geometry = brush.mesh.geometry;
        assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count <= geometry.index!.count, id);
        assert.ok(geometry.attributes.position.array.every(Number.isFinite), id);
        brush.draw({ ...mark, landed: false });
        assert.equal(geometry.drawRange.count, 0, id);
        brush.draw({ ...mark, after: .9, landed: true });
        assert.equal(geometry.drawRange.count, 0, id);
    }
    brush.dispose();
    pigment.dispose();
});

test("fourteen contact gestures keep their own centreline through a camera reversal and follow through after impact", () => {
    const pigment = new Texture(), event = action("Tackle", { delivery: "melee", element: "None" });
    const origin = new Vector3(1.2, 1.14, .06);
    const sample = { origin, caster: [1.2, 0, 5], aim: [1.2, 0, -2], element: "Water",
        gather: 1, travel: 1, dash: 1, landed: true };
    for (const layers of [1, 2, 3]) {
        const art = createArenaStrokes(layers, pigment);
        const { geometry } = art.mesh, position = geometry.attributes.position;
        const paths = new Map<string, string>();
        for (const id of Object.keys(PET_CATALOG)) {
            const direction = directArenaMove(id, "Water", event, ally)!;
            const { strike } = direction.style;
            if (paths.has(strike)) continue;
            const trace = (eye: Vector3, after: number) => {
                art.draw({ ...sample, direction, eye, after });
                const { count } = geometry.drawRange;
                assert.ok(count > 0 && count <= geometry.index!.count, id);
                const result: number[] = [];
                for (let k = 0; k < count; k += 12) {
                    const v = geometry.index!.getX(k);
                    const left = new Vector3().fromBufferAttribute(position, v);
                    const right = new Vector3().fromBufferAttribute(position, v + 1);
                    const point = left.lerp(right, .5);
                    assert.ok(Number.isFinite(point.lengthSq()), strike);
                    result.push(...point.toArray());
                }
                return result;
            };
            const eye = new Vector3(4, 3, 6);
            const a = trace(eye, .02), b = trace(new Vector3(-3, 4, -7), .02);
            assert.equal(a.length, b.length);
            assert.ok(a.every((v, i) => Math.abs(v - b[i]) < .00001), strike);
            const c = trace(eye, .34);
            assert.ok(a.some((v, i) => Math.abs(v - c[i]) > .05), strike);
            const signature = a.map(n => Math.round(n * 100)).join();
            assert.ok(!Array.from(paths.values()).includes(signature), strike);
            paths.set(strike, signature);
        }
        assert.equal(paths.size, 14);
        art.dispose();
    }
    pigment.dispose();
});

test("a protective ward never changes the colour of an incoming attack", () => {
    const attack = action("Crownfire Talon", { element: "Fire" });
    const direction = directArenaMove("mythic-10", "Fire", attack, ally)!;
    const pigment = new Texture(), brush = createArenaStrokes(1, pigment);
    const mark = { direction, eye: new Vector3(5, 3, 4), element: "Fire", gather: 1, travel: .79, after: -.2,
        landed: true, origin: new Vector3(-1, .5, 2), wing: new Vector3(-1.5, 2, 2),
        caster: [-1, 0, 2], aim: [1, 0, -3] };
    brush.draw(mark);
    const ink = brush.mesh.material.uniforms.cell.value.clone();
    const initial = brush.mesh.geometry.drawRange.count;
    brush.draw({ ...mark, ally: [-1, 0, -3], link: "block" });
    assert.ok(ink.equals(brush.mesh.material.uniforms.cell.value));
    assert.ok(brush.mesh.geometry.drawRange.count > initial);
    const attribute = brush.mesh.geometry.attributes.stroke;
    const { index, drawRange } = brush.mesh.geometry;
    for (let i = 0; i < drawRange.count; i++) {
        const opacity = attribute.getZ(index!.getX(i));
        assert.ok(i < initial ? opacity > 0 : opacity < 0, "only protection uses ward ink");
    }
    brush.dispose();
    pigment.dispose();
});

test("Iron Brace and Guard leave narrow ribs across a small head at every quality", () => {
    const pigment = new Texture();
    for (const layers of [1, 2, 3]) {
        const accent = createArenaAccent(layers, pigment);
        for (const kind of ["barrier", "guard"]) {
            accent.draw({ key: 2, kind, moveName: kind === "guard" ? "Blue Frog Guard" : "Leaf Monkey Iron Brace",
                weight: "light", element: "Wind", delivery: "self", x: 2, z: -3.98, dirX: 0, dirZ: 0,
                startedAt: 0, durationMs: 1000, superMove: false, ward: { base: .06, radius: .93, height: 1.32 } },
            .41, new Vector3(2, 3, 6));
            const { index, attributes: { stroke }, drawRange } = accent.mesh.geometry;
            let peak = 0;
            for (let i = 0; i < drawRange.count; i++) peak = Math.max(peak, Math.abs(stroke.getY(index!.getX(i))));
            assert.ok(kind === "guard" ? peak > .14 && peak < .16 : peak > .09 && peak < .11);
        }
        accent.dispose();
    }
    pigment.dispose();
});

test("self-cast plates stay on a long animal's dome and face the other rank across camera cuts", () => {
    const pigment = new Texture(), accent = createArenaAccent(3, pigment);
    const { index, attributes: { position }, drawRange } = accent.mesh.geometry;
    const ward = { base: .26, radius: 6.2, height: 3.2 };
    for (const z of [-6.02, 3.98]) for (const kind of ["barrier", "guard"]) {
        for (const t of [.06, .28, .5, .8]) {
            const centres: number[][] = [];
            for (const eye of [new Vector3(-6, 4, -9), new Vector3(8, 2, 9)]) {
                accent.draw({ key: 1, kind, moveName: "Iron Brace", weight: "light", element: "Earth",
                    delivery: "self", x: 2, z, dirX: 0, dirZ: 0, startedAt: 0, durationMs: 1000, superMove: false, ward }, t, eye);
                assert.ok(drawRange.count > 0);
                const center: number[] = [];
                for (let i = 0; i <= index!.getX(drawRange.count - 1); i += 2) {
                    const x = (position.getX(i) + position.getX(i + 1)) / 2 - 2;
                    const y = (position.getY(i) + position.getY(i + 1)) / 2;
                    const dz = (position.getZ(i) + position.getZ(i + 1)) / 2 - z;
                    assert.ok(z * dz < 0);
                    const radius = ward.radius * 1.06 * (1 + .039 * Math.sin(Math.PI * t));
                    assert.ok(Math.abs(Math.hypot(x / radius, dz / radius, y / (ward.base + ward.height)) - 1) < .001);
                    center.push(x, y, dz);
                }
                centres.push(center);
            }
            assert.ok(centres[0].every((value, i) => Math.abs(value - centres[1][i]) < .00001));
        }
    }
    accent.dispose();
    pigment.dispose();
});

test("status gestures are distinct, face the incoming move and draw only in the resolved interval", () => {
    const pigment = new Texture(), eye = new Vector3(-3, 4, 8);
    const recipient: KindAccentSpawn = {
        key: 9, kind: "", moveName: "First light", weight: "normal", delivery: "self", element: "Wind",
        x: 2, z: -3, dirX: 1, dirZ: 0, startedAt: 0, durationMs: 1000, superMove: false,
        ward: { base: .26, radius: 1.7, height: 2.3 },
    };
    for (const layers of [1, 2, 3]) {
        const accent = createArenaAccent(layers, pigment);
        const { index, attributes, drawRange } = accent.mesh.geometry;
        const backing = attributes.position.array;
        const used = () => backing.slice(0, (index!.getX(drawRange.count - 1) + 1) * 3);
        const distinct = new Set<string>();
        for (const kind of SHOWDOWN_MOVE_VFX_KINDS) {
            const event = { ...recipient, kind };
            for (const t of [-1, 1]) {
                accent.draw(event, t, eye);
                assert.equal(accent.mesh.visible, false);
                assert.equal(drawRange.count, 0);
            }
            accent.draw(event, .36, eye);
            if (!moveContactPaint(kind).accent) {
                assert.equal(drawRange.count, 0, kind);
                continue;
            }
            assert.ok(drawRange.count > 0 && drawRange.count <= index!.count, kind);
            const first = used();
            assert.ok(first.every(Number.isFinite));
            const shape = JSON.stringify(first);
            assert.ok(!distinct.has(shape), kind);
            distinct.add(shape);
            const defense = ["protect", "guard", "shield", "barrier"].includes(kind);
            const count = first.length / 3;
            for (let i = 0; i < count; i += 2) {
                assert.equal(attributes.stroke.getZ(i) < 0, defense, kind);
                if (kind === "barrier" || kind === "guard") {
                    const x = (attributes.position.getX(i) + attributes.position.getX(i + 1)) / 2;
                    assert.ok(x < event.x, "the barrier must stand between the caster and recipient");
                }
            }
            accent.draw({ ...event, reducedMotion: true }, .84, eye);
            assert.deepEqual(used(), first);
            assert.equal(attributes.position.array, backing);
            accent.draw(event, .57, eye);
            assert.notDeepEqual(used(), first, kind);
        }
        assert.equal(distinct.size, SHOWDOWN_MOVE_VFX_KINDS.filter(k => moveContactPaint(k).accent).length);
        accent.dispose();
    }
    pigment.dispose();
});

test("every fork shares a point on the moving stroke, with stable origins across camera cuts", () => {
    const pigment = new Texture();
    for (const layers of [1, 2, 3]) {
        const brush = createArenaBrush(layers, pigment);
        const { attributes: { position }, drawRange, index } = brush.mesh.geometry;
        const paths = 5 + layers;
        const centre = (line: number, j: number) => {
            const i = 2 * ((brush.steps + 1) * line + j);
            return new Vector3().fromBufferAttribute(position, i)
                .lerp(new Vector3().fromBufferAttribute(position, i + 1), .5);
        };
        for (const sky of [false, true]) {
            const first: Vector3[] = [];
            for (const eye of [new Vector3(5, 3, 5), new Vector3(-2, 4, 3)]) {
                const y = sky ? 8 : 1.19;
                brush.begin("Lightning", 1.3, eye);
                brush.discharge(-2, y, 1, 2, .97, -4, .29, 1, 1, .72);
                brush.finish();
                assert.equal(drawRange.count, paths * brush.steps * 6);
                assert.ok(drawRange.count <= index!.count);
                const spine = Array.from({ length: brush.steps + 1 }, (_, j) => centre(0, j));
                assert.ok(spine[0].distanceTo(new Vector3(-2, y, 1)) < .00001);
                assert.ok(spine.at(-1)!.distanceTo(new Vector3(2, .97, -4)) < .00001);
                for (let i = 3; i < paths; i++) {
                    const base = centre(i, 0);
                    assert.ok(spine.some(v => v.distanceTo(base) < .00001));
                    assert.ok(base.distanceTo(centre(i, brush.steps)) > .16);
                }
                if (first.length) assert.ok(first.every((v, i) => v.distanceTo(spine[i]) < .00001));
                else first.push(...spine);
                if (!sky) {
                    const root = Math.abs(brush.mesh.geometry.attributes.stroke.getY(0));
                    brush.begin("Lightning", 1.3, eye);
                    brush.discharge(-2, y, 1, 2, .97, -4, .29, 1, 1, .72, true);
                    brush.finish();
                    const mid = Math.floor(brush.steps / 2);
                    assert.ok(centre(0, mid).y - spine[mid].y > 1.8);
                    assert.ok(Math.abs(brush.mesh.geometry.attributes.stroke.getY(0)) < .2 * root);
                    assert.ok(centre(0, 0).distanceTo(spine[0]) < .00001);
                    assert.ok(centre(0, brush.steps).distanceTo(spine.at(-1)!) < .00001);
                }
            }
        }
        brush.mesh.geometry.dispose();
        brush.mesh.material.dispose();
    }
    pigment.dispose();
});

test("Cyclone Rake gathers all the way to a planted talon as the bird lifts off", () => {
    const pigment = new Texture(), eye = new Vector3(3, 5, -6);
    const direction = directArenaMove("starter-wind-r", "Wind", action("Cyclone Rake", { element: "Wind" }), ally)!;
    assert.equal(direction.paint, "claws");
    for (const detail of [1, 2, 3]) {
        const brush = createArenaStrokes(detail, pigment);
        for (const height of [0, .015, .04, .063, .064, .52, .77]) {
            const origin = new Vector3(-1, height, 3);
            brush.draw({ direction, origin, eye, caster: [-1, 0, 4], aim: [-1, 0, -4],
                gather: .32, travel: 0, after: -.8, landed: true, element: "Wind" });
            const { attributes: { position, stroke }, drawRange, index } = brush.mesh.geometry;
            let count = 0;
            for (let i = 0; i < drawRange.count; i += 6) {
                const tip = index!.getX(i + 2);
                if (stroke.getX(tip) !== 1) continue;
                const point = new Vector3().fromBufferAttribute(position, tip);
                assert.ok(point.distanceTo(origin) < .00001);
                count++;
            }
            assert.equal(count, 6);
        }
        brush.dispose();
    }
    pigment.dispose();
});

test("Moonfire Lash clears the muzzle before its two crescents open to full width", () => {
    const direction = directArenaMove("mythic-0", "Wind", action("Moonfire Lash", {
        actorSide: "enemy", weight: "heavy", element: "Wind",
    }), ally)!;
    assert.equal(direction.paint, "crescent");
    const pigment = new Texture(), origin = new Vector3(-2.53, 1.42, -2.02);
    for (const layers of [1, 2, 3]) {
        const art = createArenaStrokes(layers, pigment);
        function width(travel: number) {
            art.draw({ direction, origin, caster: [-2.56, 0, -3.98], aim: [-2.56, 0, 5],
                eye: new Vector3(1.5, 4, 11), gather: 1, travel, after: -.6, landed: true, element: "Wind" });
            const { attributes: { stroke }, index, drawRange } = art.mesh.geometry;
            // Each blade has pigment, a highlight and a trailing cut. Ignore
            // the separate gather on the socket while the blades leave it.
            const widths: number[] = [];
            for (let i = 0; i < drawRange.count; i += 6) {
                const vertex = index!.getX(i);
                if (stroke.getX(vertex) === 0) widths.push(0);
                widths[widths.length - 1] = Math.max(widths[widths.length - 1], Math.abs(stroke.getY(vertex)));
            }
            assert.ok(widths.length >= 6);
            return [widths.at(-6)!, widths.at(-3)!];
        }
        const early = width(.26), mid = width(.44), full = width(.68);
        for (let i = 0; i < 2; i++) {
            assert.ok(early[i] > 0 && early[i] < full[i] * .45);
            assert.ok(early[i] < mid[i] && mid[i] < full[i]);
        }
        // The mythic presence multiplier also applies to the two tips.
        assert.ok(full[0] > .52 && full[0] < .54);
        assert.ok(Math.abs(full[1] / full[0] - .64) < .00001);
        art.dispose();
    }
    pigment.dispose();
});

test("a short Earth cast grows with distance from the socket and the lamp follows the real trajectory", () => {
    const pigment = new Texture(), eye = new Vector3(3, 5, -6);
    const brush = createArenaStrokes(3, pigment);
    const direction = directArenaMove("standard-5", "Earth", action("Quarry", { element: "Earth" }), ally)!;
    assert.equal(direction.paint, "spines");
    const origin = new Vector3(-1, 1.45, 3);
    const mark = { direction, origin, eye, caster: [-1, 0, 4], aim: [-1, 0, -4],
        gather: 1, travel: .02, after: -.1, landed: true, element: "Earth" };
    brush.draw(mark);
    assert.ok(brush.focus.distanceTo(origin) < .16);
    const { attributes: { stroke }, index, drawRange } = brush.mesh.geometry;
    let maxWidth = 0;
    // The two ground strokes are last. Their full spread must never open
    // at a pet's feet while the head is still at the muzzle.
    for (let i = drawRange.count - 4 * 24 * 6; i < drawRange.count; i++) {
        maxWidth = Math.max(maxWidth, Math.abs(stroke.getY(index!.getX(i))));
    }
    assert.ok(maxWidth < .04);
    brush.draw({ ...mark, travel: .61 });
    assert.ok(Math.abs(brush.focus.y - .19) < .00001);
    brush.draw({ ...mark, travel: 1, after: .14 });
    assert.ok(brush.focus.distanceTo(new Vector3(-1, .19, -4)) < .00001);
    brush.dispose();
    pigment.dispose();
});
