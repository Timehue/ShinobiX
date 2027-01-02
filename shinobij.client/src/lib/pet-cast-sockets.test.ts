import assert from "node:assert/strict";
import test from "node:test";
import {
    Bone, BufferGeometry, Float32BufferAttribute, Group, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";
import { PET_CAST_SOCKETS } from "../generated/pet-cast-sockets";
import { PET_IDLE_MOUTH } from "../generated/pet-pose-cast";
import { WARFRONT_CAST_UV } from "../generated/pet-warfront-cast";
import { createPetCombatRigMotion } from "./pet-combat-rig-motion";
import { calibratePetMouth, createPetMouthTracker, petCastModelName } from "./pet-mouth-anchor";
import { petCastSkin, petCastVertex, petIdleMouth, usesPetBill, usesPetFist, usesPetTalons } from "./pet-cast-sockets";
import { stoneFragment } from "./showdown-technique-geometry";
import { showdownAttackRhythm, showdownChargeEnvelope } from "./pet-showdown-choreography";

const move = (moveName: string, delivery = "ranged", moveKind = "damage") => ({ moveName, delivery, moveKind });

test("the Manticore fires from its stinger and bites with the mouth at both detail levels", () => {
    for (const skin of PET_CAST_SOCKETS["legendary-26"]) {
        const [,mouth,,,tail]=skin;
        assert.ok(tail >= 0 && tail !== mouth);
        for (const name of ["Galvanic Manticore Death Mark","Thunderbreak","Heaven's Sundering"]) {
            assert.equal(petCastVertex(skin,move(name)),tail);
        }
        assert.equal(petCastVertex(skin,move("Galvanic Manticore Fang Art","melee")),mouth);
    }
    const fox=PET_CAST_SOCKETS["rare-0"][0];
    assert.equal(petCastVertex(fox,move("Thunderbreak")),fox[1]);
});

test("each painted form has full, distance, cutout and sixteen atlas release points", () => {
    const ids = Object.keys(PET_CAST_SOCKETS).sort();
    assert.equal(ids.length, 161);
    assert.deepEqual(Object.keys(PET_IDLE_MOUTH).sort(), ids);
    assert.deepEqual(Object.keys(WARFRONT_CAST_UV).sort(), ids);
    for (const id of ids) {
        const pair = PET_CAST_SOCKETS[id];
        assert.ok(pair[0][0] > pair[1][0], id);
        for (const skin of pair) {
            assert.equal(petCastSkin(id, skin[0]), skin);
            assert.ok(skin[1] >= 0);
            for (const index of skin.slice(1)) assert.ok(Number.isInteger(index) && index >= -1 && index < skin[0], id);
            for (const attack of ["Breath", "Wing", "Bite", "Claw", "Tail Lash", "Horn", "Boulder Press", "Shell Bash"]) {
                assert.ok(petCastVertex(skin, move(attack)) >= 0, id + " " + attack);
            }
        }
        const [x, y] = petIdleMouth(id, 4, 2);
        assert.ok(Math.abs(x) < 2 && Math.abs(y) < 1);
        assert.equal(x, PET_IDLE_MOUTH[id][0] * 4);
        assert.equal(y, PET_IDLE_MOUTH[id][1] * 2);
        assert.equal(WARFRONT_CAST_UV[id].length, 16);
        for (const packed of WARFRONT_CAST_UV[id]) {
            assert.ok(Number.isInteger(packed) && (packed & 255) > 0 && (packed & 255) < 255 && packed >>> 8 > 0 && packed >>> 8 < 255);
        }
        assert.equal(petCastSkin(id, 0), undefined);
    }
    assert.equal(petCastSkin("constructor", 5), undefined);
    assert.deepEqual(petIdleMouth(undefined, 1, 2), [0, .18, 0]);
});

test("named moves pick the animal's actual surface and cross-trained attacks have an anatomical fallback", () => {
    for (const lod of [0, 1]) {
        const osprey = PET_CAST_SOCKETS["rare-36"][lod], phoenix = PET_CAST_SOCKETS["mythic-10"][lod];
        assert.equal(petCastVertex(phoenix, move("Phoenix Ashfall")), phoenix[1]);
        assert.equal(petCastVertex(osprey, move("Talon Rake", "melee")), osprey[2]);
        assert.equal(petCastVertex(osprey, move("Wind Slash")), osprey[3]);
        assert.equal(petCastVertex(osprey, move("Gale Peck")), osprey[1]);
        assert.equal(petCastVertex(osprey, move("Iron Feather", "self", "barrier")), osprey[3]);
        const viper = PET_CAST_SOCKETS["rare-6"][lod];
        assert.equal(viper[2], -1);
        assert.equal(petCastVertex(viper, move("Rending Maul", "melee")), viper[1]);
        assert.equal(petCastVertex(viper, move("Tail Lash", "melee")), viper[4]);
        assert.equal(petCastVertex(viper, move("Frozen Lash")), viper[1]);
        assert.equal(petCastVertex(viper, move("Radiant Horn")), viper[5]);
        const crab = PET_CAST_SOCKETS["standard-31"][lod], kraken = PET_CAST_SOCKETS["legendary-20"][lod];
        assert.equal(crab[3], -1);
        assert.equal(petCastVertex(crab, move("Pincer")), crab[2]);
        assert.equal(petCastVertex(kraken, move("Abyss Grasp")), kraken[2]);
        assert.equal(kraken[4], -1);
        const wolf = PET_CAST_SOCKETS["starter-lightning"][lod];
        assert.equal(petCastVertex(wolf, move("Bolt Fang Rending Maul", "melee")), wolf[2]);
    }
    assert.ok(usesPetTalons("rare-36", move("Rending Maul", "melee")));
    assert.ok(!usesPetTalons("rare-36", move("Gale Peck", "melee")));
    assert.ok(usesPetTalons("legendary-21", move("Gale Talons")));
    assert.ok(usesPetTalons("mythic-10", move("Crownfire Talon")));
    assert.ok(!usesPetTalons("mythic-10", move("Phoenix Ashfall")));
    assert.ok(!usesPetTalons("rare-36", move("Gale Talons", "self")));
});

test("a charge lands on the leading horn, pincer or raised guard at both detail levels", () => {
    const tackle = move("Tackle", "melee");
    for (const lod of [0, 1]) {
        const steel = PET_CAST_SOCKETS["rare-13"][lod], iron = PET_CAST_SOCKETS["standard-13"][lod];
        const crab = PET_CAST_SOCKETS["standard-31"][lod];
        assert.equal(petCastVertex(steel, tackle), steel[5]);
        assert.equal(petCastVertex(iron, tackle), iron[1]);
        assert.equal(petCastVertex(steel, move("Shock Sigil")), steel[5]);
        assert.equal(petCastVertex(iron, move("Shock Sigil")), iron[1]);
        assert.equal(petCastVertex(crab, tackle), crab[2]);
        assert.equal(petCastVertex(crab, move("Frost Shatter")), crab[2]);
        assert.equal(petCastVertex(crab, move("Frost Bite")), crab[1]);
        for (const id of ["legendary-20", "legendary-27", "mythic-9", "rare-20"]) {
            const guard = PET_CAST_SOCKETS[id][lod];
            assert.equal(petCastVertex(guard, tackle), guard[2]);
            assert.ok(usesPetFist(id, tackle));
            assert.equal(petCastVertex(guard, move("Breath")), guard[1]);
        }
    }
    assert.ok(!usesPetFist("standard-31", tackle));
    assert.ok(!usesPetFist("mythic-15", tackle));
});

test("personal techniques use the same anatomical source on the close and distance skins", () => {
    const sources = [
        ["legendary-1", 2, ["Thunder Talons"]],
        ["legendary-3", 5, ["Spirit Antler"]],
        ["legendary-5", 5, ["Rime Horn"]],
        ["legendary-6", 2, ["Cinder Talons"]],
        ["legendary-10", 1, ["Midnight Peck"]],
        ["legendary-14", 1, ["Jade Peck"]],
        ["legendary-16", 2, ["Scorching Talons"]],
        ["legendary-17", 5, ["Furnace Horn"]],
        ["legendary-20", 2, ["Undertow Grasp"]],
        ["legendary-21", 2, ["Sky Talons"]],
        ["legendary-22", 3, ["Gale Wing"]],
        ["legendary-27", 2, ["Quarry Fist"]],
        ["legendary-28", 2, ["Basalt Claw"]],
        ["legendary-29", 2, ["Root Fist"]],
        ["legendary-21", 2, ["Skytalon: Tempest Dive"]],
        ["legendary-27", 2, ["Titanfall: Seismic Ruin", "Mountain Crush"]],
        ["mythic-8", 2, ["Raijin Claw"]],
        ["mythic-9", 2, ["Boulder Fist"]],
        ["mythic-2", 2, ["Glacier Crush", "Frozen World Slam"]],
        ["mythic-9", 2, ["Continental Slam"]],
        ["mythic-7", 1, ["Heavenfall: Crow Tempest"]],
        ["mythic-7", 3, ["Tengu Sky Requiem"]],
        ["mythic-3", 5, ["Blinding Flash", "Sunfall Judgment", "Supernova: Solar Communion"]],
        ["mythic-8", 5, ["Thundergod Arc", "Stormgod Judgement"]],
        ["mythic-12", 5, ["Skyglass Tempest", "Skyglass Horizon: Celestial Stampede"]],
        ["mythic-13", 5, ["Blooming Bolt", "Stormgarden Brand", "Stormgarden Judgment", "Thunderbloom: Stormgarden Dominion"]],
    ] as const;
    for (const [id, slot, names] of sources) {
        for (const skin of PET_CAST_SOCKETS[id]) {
            assert.ok(skin[slot] >= 0, id);
            for (const name of names) {
                const delivery = name === "Sunfall Judgment" || name === "Heavenfall: Crow Tempest" ? "melee" : "ranged";
                assert.equal(petCastVertex(skin, move(name, delivery)), skin[slot], name);
            }
            assert.equal(petCastVertex(skin, move("Water Pulse")), skin[1]);
        }
    }
    assert.ok(!usesPetBill("mythic-7", move("Heavenfall: Crow Tempest", "melee")));
    assert.ok(usesPetTalons("legendary-21", move("Skytalon: Tempest Dive")));
    assert.ok(!usesPetBill("legendary-21", move("Skytalon: Tempest Dive")));
    for (const skin of PET_CAST_SOCKETS["rare-6"]) {
        assert.equal(petCastVertex(skin, move("Skytalon: Tempest Dive")), skin[1]);
    }
});

test("detached shots latch once, a beam follows the mount and a replacement scene never inherits it", () => {
    const stage = new Group(), actor = new Group(), lip = new Group();
    actor.name = petCastModelName("a:0");
    stage.add(actor);
    const shot = createPetMouthTracker(), jet = createPetMouthTracker();
    const sample = (source: typeof shot, t = 1, scene = stage) => source(scene, "a:0", t, 1, 0, undefined, source === shot)?.toArray();
    assert.equal(sample(shot), undefined);
    lip.name = "beak_socket";
    actor.add(lip);
    actor.scale.setScalar(2);
    lip.position.set(1, 2, 3);
    assert.deepEqual(sample(shot), [2, 4, 6]);
    assert.deepEqual(sample(jet), [2, 4, 6]);
    lip.position.set(0, 1, -2);
    assert.deepEqual(sample(shot), [2, 4, 6]);
    assert.deepEqual(sample(jet), [0, 2, -4]);
    actor.remove(lip);
    assert.equal(sample(jet), undefined);
    const replacement = new Group();
    replacement.name = "mouth_socket";
    actor.add(replacement);
    assert.deepEqual(sample(jet), [0, 0, 0]);
    assert.deepEqual(sample(shot, 2), [0, 0, 0]);
    assert.equal(sample(shot, 2, new Group()), undefined);
});

test("both delivered skins track the correct pose without waiting a frame for world matrix updates", () => {
    const scene = new Group(), group = new Group();
    group.name = petCastModelName("a");
    scene.add(group);
    const id = "rare-36";
    const read = createPetMouthTracker();
    for (const [count, lip, claw, wing, , , , palate] of PET_CAST_SOCKETS[id]) {
        const geometry = new BufferGeometry();
        const positions = new Float32BufferAttribute(new Float32Array(3 * count), 3);
        const weights = new Float32BufferAttribute(new Float32Array(4 * count), 4);
        positions.setXYZ(lip, 0, 3, 1);
        positions.setXYZ(palate, 0, 5, 1);
        positions.setXYZ(claw, 1, 0, 2);
        positions.setXYZ(wing, 2, 2, 0);
        for (const i of [lip, claw, wing, palate]) weights.setX(i, 1);
        geometry.setAttribute("position", positions);
        geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(4 * count), 4));
        geometry.setAttribute("skinWeight", weights);
        geometry.setAttribute("_affinity", weights);
        const mesh = new SkinnedMesh(geometry);
        const root = new Bone(), jaw = new Bone();
        root.add(jaw);
        mesh.add(root);
        geometry.attributes.skinIndex.setX(lip, 1);
        mesh.bind(new Skeleton([root, jaw]));
        group.add(mesh);
        calibratePetMouth(group, 0, id);
        root.position.y = 1;
        group.position.x = 4;
        assert.deepEqual(read(scene, "a", 1, 0, 1, move("Peck"))?.toArray(), [4, 5, 1]);
        jaw.position.y = -1;
        assert.deepEqual(read(scene, "a", 1, 0, 1, move("Peck"))?.toArray(), [4, 4.5, 1]);
        root.position.y = 2;
        group.position.x = 6;
        assert.deepEqual(read(scene, "a", 2, 0, 1, move("Maul"))?.toArray(), [7, 2, 2]);
        assert.deepEqual(read(scene, "a", 3, 0, 1, move("Wing"))?.toArray(), [8, 4, 0]);
        group.remove(mesh);
        assert.equal(read(scene, "a", 3, 0, 1, move("Wing")), undefined);
        geometry.dispose();
        mesh.skeleton.dispose();
    }
});

test("a grasp extends both avian ankles during contact, restores exactly and never becomes a third pair of limbs", () => {
    const scene = new Group();
    const joint = (name: string, parent: Group | Bone) => {
        const bone = new Bone();
        bone.name = name;
        parent.add(bone);
        return bone;
    };
    const feet = ["L", "R"].map(side => {
        joint("wing_upper" + side, scene);
        const hip = joint("hind_upper" + side, scene);
        const ankle = joint("hind_lower" + side, hip);
        const foot = joint("hind_paw" + side, ankle);
        ankle.position.y = foot.position.y = -.5;
        return foot;
    });
    const neck = joint("neck", scene), head = joint("head", neck);
    const layer = createPetCombatRigMotion([scene], true);
    assert.ok(layer.hasTalons);
    const options = { phase: .5, delta: 0, timeline: 1, galloping: false, locomotion: false, wingPhase: null,
        breath: 1, lookYaw: 0, contact: true, motion: "strike" as const, talonReach: 1 };
    const z = () => feet.map(foot => foot.getWorldPosition(new Vector3()).z);
    for (let n = 0; n < 12; n++) {
        layer.apply({ ...options, talonDive: true }, null);
        assert.ok(head.rotation.x > .2 && neck.rotation.x > .1);
        const [a, b] = z();
        assert.ok(a > b && b > .55);
        layer.restore();
        assert.deepEqual(z(), [0, 0]);
        assert.ok(Math.abs(head.rotation.x) < 1e-10);
        assert.ok(Math.abs(neck.rotation.x) < 1e-10);
    }
    layer.apply({ ...options, motion: "windup", talonReach: .87 }, null);
    assert.ok(z().every(value => value > .45));
    assert.ok(Math.abs(head.rotation.x) < 1e-10, "ranged casts keep the beak angle");
    layer.restore();
    layer.apply({ ...options, motion: "idle" }, null);
    assert.deepEqual(z(), [0, 0]);
    joint("front_upperL", scene);
    assert.equal(createPetCombatRigMotion([scene]).hasTalons, false);
});

test("a bird presents its feet first regardless of the export axis and releases the pose on interruption", () => {
    const pose = (yaw: number, bill: number) => {
        const scene = new Group();
        const joint = (name: string, parent: Group | Bone, y = 0, z = 0) => {
            const bone = new Bone();
            parent.add(bone);
            bone.name = name;
            bone.position.set(0, y, z);
            return bone;
        };
        const root = joint("root", scene);
        root.rotation.y = yaw;
        const spine = joint("spine", root, .43, .07), chest = joint("chest", spine, .1, .08);
        const neck = joint("neck", chest, .08, .13), head = joint("head", neck, .15, .06);
        const feet = ["L", "R"].map(side => {
            joint("wing_upper" + side, chest);
            const hip = joint("hind_upper" + side, root, .36);
            const ankle = joint("hind_lower" + side, hip, -.19, -.06);
            return joint("hind_paw" + side, ankle, -.14, .04);
        });
        // Supply the real indexed pair on a minimal skin so that the test
        // exercises calibration, including the reversed source orientation.
        const id = "standard-36";
        const [count, lip, toe] = PET_CAST_SOCKETS[id][1];
        const geometry = new BufferGeometry();
        const positions = new Float32BufferAttribute(new Float32Array(3 * count), 3);
        const weights = new Float32BufferAttribute(new Float32Array(4 * count), 4);
        positions.setXYZ(lip, bill * Math.sin(yaw), .74, bill * Math.cos(yaw));
        positions.setXYZ(toe, .12 * Math.sin(yaw), .01, .12 * Math.cos(yaw));
        weights.setX(lip, 1);
        weights.setX(toe, 1);
        geometry.setAttribute("position", positions);
        geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(4 * count), 4));
        geometry.setAttribute("skinWeight", weights);
        const mesh = new SkinnedMesh(geometry);
        scene.add(mesh);
        scene.updateMatrixWorld(true);
        mesh.bind(new Skeleton([root]));
        const layer = createPetCombatRigMotion([scene], true, id);
        const options = { phase: .5, delta: 0, timeline: 1, galloping: false, locomotion: false, wingPhase: null,
            breath: 1, lookYaw: 0, contact: true, motion: "strike" as const, talonReach: 1, talonDive: true };
        scene.rotation.set(-.45, -yaw, 0);
        neck.rotation.x = .18;
        const bones = [spine, chest, neck, head, ...feet];
        const initial = bones.map(b => b.quaternion.clone());
        const neutral = () => assert.ok(bones.every((b, i) => b.quaternion.equals(initial[i])));
        layer.apply(options, null);
        const reach = () => feet[0].getWorldPosition(new Vector3()).z - head.getWorldPosition(new Vector3()).z;
        const extension = reach();
        assert.ok(extension > .1 && head.getWorldDirection(new Vector3()).z > .95);
        layer.apply(options, null);
        assert.equal(reach(), extension);
        layer.apply({ ...options, motion: "stagger" }, null);
        neutral();
        layer.apply({ ...options, talonDive: false }, null);
        assert.ok(spine.quaternion.equals(initial[0]) && neck.quaternion.equals(initial[2]));
        layer.reset();
        neutral();
        geometry.dispose();
        mesh.skeleton.dispose();
        return extension;
    };
    const longer = pose(0, .74);
    assert.ok(longer > pose(0, .44) + .06);
    for (const angle of [Math.PI, -.785, .393]) assert.ok(Math.abs(pose(angle, .74) - longer) < 1e-6);
});

test("a painted ankle may inherit its take through a pair of bind matrices and a bank joint", () => {
    const scene = new Group();
    const attach = (name: string, parent: Group | Bone) => {
        const child = new Bone();
        child.name = name;
        parent.add(child);
        return child;
    };
    const bridge = (from: Bone) => {
        const entry = new Group(), driver = new Group(), exit = new Group();
        driver.name = "bank_original";
        from.add(entry);
        entry.add(driver);
        driver.add(exit);
        return exit;
    };
    for (const side of ["L", "R"]) {
        attach("wing_upper" + side, scene);
        const hip = attach("hind_upper" + side, scene);
        const ankle = attach("hind_lower" + side, bridge(hip));
        attach("hind_paw" + side, bridge(ankle));
    }
    assert.equal(createPetCombatRigMotion([scene], true).hasTalons, true);
    scene.getObjectByName("bank_original")!.name = "different_parent";
    assert.equal(createPetCombatRigMotion([scene], true).hasTalons, false);
});

test("only calibrated limbs reach for a maul, without taking over guard or breath attacks", () => {
    const maul = move("Rending Maul", "melee");
    const ids = Object.keys(PET_CAST_SOCKETS).filter(id => usesPetFist(id, maul)).sort();
    assert.deepEqual(ids, ["legendary-20", "legendary-27", "legendary-28", "legendary-29",
        "mythic-2", "mythic-8", "mythic-9", "rare-20", "standard-20"]);
    for (const id of ids) {
        for (const skin of PET_CAST_SOCKETS[id]) {
            assert.equal(petCastVertex(skin, maul), skin[2]);
            assert.notEqual(skin[1], skin[2]);
        }
        assert.ok(usesPetFist(id, move("Strike")));
        assert.ok(usesPetFist(id, move("Fist")));
        assert.equal(usesPetFist(id, move("Fire Breath")), false);
        for (const skin of PET_CAST_SOCKETS[id]) assert.equal(petCastVertex(skin, move("Strike")), skin[2]);
        assert.equal(usesPetFist(id, move("Crunch", "melee")), false);
        assert.equal(usesPetFist(id, move("Guard", "self")), false);
    }
});

test("a fist extends through hit-stop in model space and releases to the exact mixer pose", () => {
    const build = (yaw: number) => {
        const scene = new Group();
        scene.rotation.set(.1, yaw, -.08);
        scene.scale.setScalar(1.6);
        const joint = (name: string, parent: Group | Bone, y: number, z: number) => {
            const bone = new Bone();
            bone.name = name;
            bone.position.set(0, y, z);
            bone.rotation.set(.2, .04, -.07);
            parent.add(bone);
            return bone;
        };
        const chest = joint("chest", scene, .6, .3), shoulder = joint("front_upper.L", chest, 0, 0);
        const elbow = joint("front_lower.L", shoulder, -.157, -.073);
        const wrist = joint("front_paw.L", elbow, -.235, .145);
        const neck = joint("neck", chest, 0, .16), head = joint("head", neck, .12, .1);
        const tip = () => scene.worldToLocal(wrist.localToWorld(new Vector3(0, -.094, .093)));
        return { scene, chest, shoulder, elbow, wrist, neck, head, tip };
    };
    const skin = build(1.42), outline = build(-.54);
    const bones = [skin, outline].flatMap(({ shoulder, elbow, wrist, neck, head }) => [shoulder, elbow, wrist, neck, head]);
    const base = bones.map(b => b.quaternion.clone());
    const layer = createPetCombatRigMotion([skin.scene, outline.scene], true, "rare-20");
    const options = { phase: .4, timeline: .41, galloping: false, locomotion: false, wingPhase: null,
        breath: 1, lookYaw: 0, delta: 0, contact: true, motion: "strike" as const, fistReach: 1 };
    assert.ok(layer.hasFist);
    const atRest = skin.tip();
    for (let i = 0; i < 6; i++) {
        layer.apply(options, null);
        assert.ok(skin.tip().z > .75);
        assert.ok(skin.tip().distanceTo(outline.tip()) < .00001);
    }
    layer.apply({ ...options, motion: "guard" }, null);
    assert.ok(skin.tip().distanceTo(atRest) < .00001);
    layer.apply({ ...options, motion: "recover", fistReach: .5 }, null);
    assert.ok(skin.tip().z > atRest.z && skin.tip().z < .75);
    layer.reset();
    bones.forEach((bone, i) => assert.ok(base[i].equals(bone.quaternion)));
    assert.equal(createPetCombatRigMotion([skin.scene], true, "rare-19").hasFist, false);
    skin.chest.add(skin.wrist);
    assert.equal(createPetCombatRigMotion([skin.scene], true, "rare-20").hasFist, false);
});

test("melee light rides the moving limb until contact then hands off to the impact burst", () => {
    for (const weight of ["light", "normal", "heavy"] as const) {
        const timing = showdownAttackRhythm({ weight, superMove: false, delivery: "melee" });
        assert.equal(showdownChargeEnvelope(timing.windupStart, timing, true), 0);
        assert.equal(showdownChargeEnvelope(timing.contact, timing, true), 1);
        assert.equal(showdownChargeEnvelope(timing.recoverEnd, timing, true), 0);
    }
});

test("the two lion muzzles track both lips without triggering the bird hinge", () => {
    for (const id of ["legendary-15", "mythic-15"]) {
        const roar = move("Tempest Roar");
        assert.equal(usesPetBill(id, roar), false);
        for (const skin of PET_CAST_SOCKETS[id]) {
            assert.equal(petCastVertex(skin, roar), skin[1]);
            assert.ok(skin[7] > 0 && skin[7] < skin[0] && skin[1] !== skin[7]);
        }
    }
});

test("only an outward call opens the paired beak and never the talons or a single-piece bill", () => {
    const calls = Object.keys(PET_CAST_SOCKETS).filter(id => usesPetBill(id, move("Ashfall")));
    assert.equal(calls.length, 37);
    for (const id of calls) {
        const [a, b] = PET_CAST_SOCKETS[id];
        assert.ok(a[7] > 0 && b[7] > 0 && a[7] !== a[1] && b[7] !== b[1]);
        assert.equal(usesPetBill(id, move("Fire Breath")), true);
        assert.equal(usesPetBill(id, move("Feather Hex")), false);
        assert.equal(usesPetBill(id, move("Talon Rake")), false);
        assert.equal(usesPetBill(id, move("Peck", "melee")), false);
        assert.equal(usesPetBill(id, move("Iron Brace", "self")), false);
    }
    assert.equal(usesPetBill("mythic-7", move("Fire Breath")), false);
    assert.equal(usesPetBill("constructor", move("Fire Breath")), false);
});

test("both painted bill hinges turn with the cast and restore without drift on interruption", () => {
    function rig(angle: number) {
        const root = new Group(), head = new Bone(), bill = new Bone();
        root.add(head);
        head.name = "head";
        head.add(bill);
        bill.name = "lower_bill";
        bill.userData.gape = angle;
        return { root, bill };
    }
    const skin = rig(.5), outline = rig(.5), crane = rig(.225);
    const layer = createPetCombatRigMotion([skin.root, outline.root, crane.root], true);
    const options = { phase: .5, delta: 0, timeline: 1, galloping: false, locomotion: false, wingPhase: null,
        breath: 1, lookYaw: 0, contact: true, motion: "strike" as const, billOpen: 1 };
    for (const repeat of [1, 2]) {
        layer.apply(options, null);
        assert.ok(Math.abs(skin.bill.rotation.x - .5) < 1e-6, "cast " + repeat);
        assert.ok(skin.bill.quaternion.equals(outline.bill.quaternion));
        assert.ok(Math.abs(crane.bill.rotation.x - .225) < 1e-6);
    }
    layer.apply({ ...options, motion: "dead" }, null);
    assert.equal(skin.bill.rotation.x + 0, 0);
    layer.apply({ ...options, motion: "recover", billOpen: .4 }, null);
    assert.ok(Math.abs(outline.bill.rotation.x - .2) < 1e-6);
    layer.reset();
    for (const { bill } of [skin, outline, crane]) assert.ok(Math.abs(bill.rotation.x) < 1e-6);
});

test("stone splinters use only the painted earth tile and keep sealed edges at every shared corner", () => {
    const stone = stoneFragment();
    const { position, uv } = stone.attributes;
    const edges = new Map<string, number>();
    const key = (i: number) => [position.getX(i), position.getY(i), position.getZ(i)].map(x => Math.round(x * 1e6)).join();
    for (let i = 0; i < position.count; i++) {
        assert.ok(uv.getX(i) > 1 / 3 && uv.getX(i) < 2 / 3 && uv.getY(i) > .5 && uv.getY(i) < .75);
        const edge = [key(i), key(i % 3 === 2 ? i - 2 : i + 1)].sort().join("/");
        edges.set(edge, 1 + (edges.get(edge) ?? 0));
    }
    assert.ok(edges.size > 80 && Array.from(edges.values()).every(n => n === 2));
    stone.dispose();
});
