import test from "node:test";
import assert from "node:assert/strict";
import { Group, Object3D, Scene } from "three";
import { petCastModelName } from "./pet-mouth-anchor";
import type { WarfrontActionVisual } from "./pet-warfront-action-vfx";
import { createWarfrontRigImpacts, createWarfrontRigReleases } from "./pet-warfront-rig-release";

test("a skinned or atlas shot and its trail detach together while the next blow follows the limb", () => {
    const release = createWarfrontRigReleases();
    const actorId = "player-0";
    const scene = new Scene();
    const pet = new Group();
    pet.name = petCastModelName(actorId);
    const point = new Object3D();
    point.name = "mouth_socket";
    pet.add(point);
    scene.add(pet);
    const shot: WarfrontActionVisual = {
        actorId, targetId: "enemy-1", kind: "attack", element: "Fire", effect: "strike",
        start: 4, contact: 10, end: 13, ox: 1, oz: 0, tx: 4, tz: 2,
        technique: { moveName: "Breath", moveKind: "damage", delivery: "ranged" },
    };
    const swipe = { ...shot, start: 8, contact: 13, end: 16,
        technique: { moveName: "Claw", moveKind: "damage", delivery: "melee" } };
    point.position.set(1, .42, 0);
    assert.equal(release(scene, shot, 1)?.x, 1);
    pet.position.x = 2;
    assert.equal(release(scene, shot, 4)?.x, 3);
    pet.position.x = 3;
    assert.equal(release(scene, swipe, 8)?.x, 4);
    assert.equal(release(scene, shot, 8)?.x, 3);
    point.position.y = .7;
    assert.equal(release(scene, shot, 10)?.y, .42);
    assert.equal(release(scene, swipe, 10)?.y, .7);
    point.position.y = .8;
    assert.equal(release(scene, swipe, 13)?.y, .8);
    point.position.y = .2;
    assert.equal(release(scene, swipe, 14)?.y, .8);
    assert.equal(release(scene, shot, 2)?.y, .2);
});

test("a strike meets the receiving torso and leaves the flash at contact through recoil and replay", () => {
    const hit = createWarfrontRigImpacts();
    const action: WarfrontActionVisual = {
        actorId: "player-0", targetId: "enemy-2", kind: "attack", element: "Earth", effect: "strike",
        start: 4, contact: 9, end: 12, ox: 1, oz: 0, tx: 2, tz: 3,
        technique: { moveName: "Stone", moveKind: "damage", delivery: "ranged" },
    };
    const owner = new Group();
    owner.position.set(2, 0, 3);
    const bone = new Object3D();
    owner.add(bone);
    for (const name of ["chest", "thorax", "pelvis"]) {
        bone.name = name;
        hit.bind(action.targetId, owner);
        bone.position.set(-.25, .5, 0);
        assert.deepEqual(hit.point(action, 6)?.toArray(), [1.75, .5, 3]);
        bone.position.set(.25, .625, -.125);
        assert.deepEqual(hit.point(action, 9)?.toArray(), [2.25, .625, 2.875]);
        bone.position.y = .25;
        assert.equal(hit.point(action, 11)?.y, .625);
        assert.equal(hit.point({ ...action, contact: 11 }, 11)?.y, .25);
        assert.equal(hit.point({ ...action, effect: "miss" }, 11), undefined);
        assert.equal(hit.point({ ...action, effect: "restore" }, 11), undefined);
        hit.bind(action.targetId, null);
        assert.equal(hit.point(action, 0), undefined);
    }
});
