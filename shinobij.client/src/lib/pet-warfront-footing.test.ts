import test from "node:test";
import assert from "node:assert/strict";
import { Bone, Group } from "three";
import { collectWarfrontFeet, warfrontFootContact, WARFRONT_MAX_FEET } from "./pet-warfront-footing";

test("a field contact follows the live paw and never counts the outline or a wing twice", () => {
    const body = new Group();
    for (const name of ["front_pawL", "hind_pawR", "leg_mid_footR", "wing_tipL", "tail_1", "front_pawL"]) {
        const joint = new Bone();
        joint.name = name;
        body.add(joint);
    }
    const feet = collectWarfrontFeet(body);
    assert.deepEqual(feet.map(j => j.name), ["front_pawL", "hind_pawR", "leg_mid_footR"]);
    assert.equal(feet[0], body.children[0]);
    for (let i = 0; i < 12; i++) {
        const leg = new Bone();
        leg.name = "leg_" + i + "_footL";
        body.add(leg);
    }
    assert.equal(collectWarfrontFeet(body).length, WARFRONT_MAX_FEET);
});

test("contacts disappear on lift and return at pad height on both small and large rigs", () => {
    for (const height of [.5, 1.46, 2]) {
        const size = (elevation: number) => warfrontFootContact(elevation * height, height);
        assert.equal(size(.026), 1);
        assert.equal(size(.07), 1);
        assert.ok(size(.09) > size(.12) && size(.12) > size(.14));
        assert.equal(size(.16), 0);
        assert.equal(size(.9), 0);
    }
    assert.equal(warfrontFootContact(.05, 0), 0);
    assert.equal(warfrontFootContact(NaN, 1), 0);
});
