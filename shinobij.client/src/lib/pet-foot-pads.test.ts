import assert from "node:assert/strict";
import test from "node:test";
import {
    BackSide, Bone, BufferGeometry, Float32BufferAttribute, Group, MeshBasicMaterial,
    Skeleton, SkinnedMesh, Uint8BufferAttribute, Vector3, Vector4,
} from "three";
import { collectPetFootPads, createPetPadProjection, petFootPoint } from "./pet-foot-pads";
import { WARFRONT_MAX_FEET } from "./pet-warfront-footing";

function claw(geometry = new BufferGeometry()) {
    // A tall ankle, a narrow point and a bright wisp below it.
    if (!geometry.getAttribute("position")) {
        geometry.setAttribute("position", new Float32BufferAttribute([.25, .55, 0, .2, 0, .04, .3, 0, .06, .9, -.8, .5], 3));
        geometry.setAttribute("skinWeight", new Float32BufferAttribute(Array(4).fill([1, 0, 0, 0]).flat(), 4));
        geometry.setAttribute("skinIndex", new Uint8BufferAttribute(Array(16).fill(0), 4));
        geometry.setAttribute("_affinity", new Uint8BufferAttribute([...Array(15).fill(0), 19], 4, true));
    }
    const joint = new Bone();
    joint.name = "leg_mid_footL";
    joint.position.set(.25, .55, 0);
    const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
    mesh.add(joint);
    mesh.bind(new Skeleton([joint]));
    return { mesh, joint };
}

test("a crab stands on the painted claw tip, excluding the outline and the flare below its ankle", () => {
    const body = new Group();
    const outline = claw(), actor = claw();
    outline.mesh.material.side = BackSide;
    body.add(outline.mesh, actor.mesh);
    const pads = collectPetFootPads(body);
    assert.equal(pads.length, 1);
    assert.equal(pads[0].joint, actor.joint);
    const point = petFootPoint(pads[0], new Vector3());
    assert.ok(point.distanceTo(new Vector3(.25, 0, .05)) < 1e-6);
    assert.ok(Math.abs(pads[0].radius - .084) < 1e-6);
    const copy = claw(actor.mesh.geometry);
    copy.joint.position.y += .45;
    const raised = collectPetFootPads(copy.mesh);
    assert.equal(raised[0].joint, copy.joint);
    assert.ok(Math.abs(petFootPoint(raised[0], point).y - .45) < 1e-6);
    assert.ok(Math.abs(petFootPoint(pads[0], point).y) < 1e-6);
});

test("the same ground print survives a turn, fades on toe-off and clears on withdrawal", () => {
    const { mesh, joint } = claw();
    const step = collectPetFootPads(mesh);
    const mark = new Group();
    mark.scale.set(.85, 1.45, 1);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(.5, .018, -.24);
    mesh.position.set(.42, 0, .19);
    mesh.rotation.y = .7;
    const project = createPetPadProjection();
    const output = Array.from({ length: WARFRONT_MAX_FEET }, () => new Vector4());
    for (const turn of [0, .37, 1.7, -2.9]) {
        mark.rotation.z = turn;
        const aspect = project(step, mark, output);
        assert.ok(Math.abs(aspect - .85 / 1.45) < 1e-6);
        const { x, y, w } = output[0];
        assert.equal(w, 1);
        const expected = petFootPoint(step[0], new Vector3());
        expected.y = .018;
        assert.ok(mark.localToWorld(new Vector3(x, y, 0)).distanceTo(expected) < 1e-6);
    }
    joint.position.y += .1;
    project(step, mark, output);
    assert.ok(output[0].w < 1 && output[0].w > 0);
    joint.position.y += .15;
    project(step, mark, output);
    assert.ok(output.every(p => p.w === 0));
    joint.position.y -= .25;
    project(step, mark, output);
    assert.equal(output[0].w, 1);
    project([], mark, output);
    assert.ok(output.every(p => p.w === 0));
});
