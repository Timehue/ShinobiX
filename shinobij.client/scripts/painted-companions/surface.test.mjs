import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { surfaceSample } from "./surface.mjs";

// Unequal radii make a bilinear approximation visibly miss the triangles.
function fixture(open) {
    const corners = [[1,0], [0,1], [-1,0], [0,-1]];
    if (open) corners.push([.5,-.5]);
    const part = { first: 1, n: 4, stride: corners.length, rings: 1 };
    const points = [null], weights = [null], uv = [0,0];
    for (let ring = 0; ring < 2; ring++) for (const [x,z] of corners) {
        points.push(new Vector3(x*(1+ring), ring, z*(1+ring)));
        weights.push([["base", .25], [ring ? "tip" : "root", .75]]);
        uv.push(x,ring);
    }
    return (along, angle) => surfaceSample(part, along, angle, i => points[i].clone(), weights, uv);
}

test("an elemental line follows both triangles and shares their skin", () => {
    const point = fixture(false);
    const a = point(.25, .1875);
    assert.deepEqual(a.p.toArray(), [.25,.25,1]);
    assert.deepEqual(a.sample, [.25,.25]);
    assert.deepEqual(Object.fromEntries(a.skin), { root: .5625, base: .25, tip: .1875 });
    const b = point(.75, .0625);
    assert.deepEqual(b.p.toArray(), [1.25,.75,.5]);
    assert.deepEqual(b.mid.toArray(), [0,.75,0]);
    assert.deepEqual(Object.fromEntries(b.skin), { root: .1875, base: .25, tip: .5625 });
});

test("closed coats wrap and open feathers keep distinct edges", () => {
    const coat = fixture(false), feather = fixture(true);
    assert.deepEqual(coat(.5, -.125), coat(.5, .875));
    assert.deepEqual(coat(.5, 1), coat(.5, 0));
    assert.deepEqual(feather(-.1, -.125).p.toArray(), [1,0,0]);
    assert.deepEqual(feather(1.1, 1.1).p.toArray(), [1,1,-1]);
    assert.deepEqual(feather(1, 1).mid.toArray(), [1.5,1,-.5]);
});

test("packed skin keeps the four strongest influences and normalizes them", () => {
    const weights = Array.from({ length: 8 }, (_, i) => [["main"+i, .8], ["tip"+i, .2]]);
    const part = { first: 0, stride: 4, n: 4, rings: 1 };
    const { skin } = surfaceSample(part, .25, .125, () => new Vector3(), weights, Array(16).fill(0));
    assert.equal(skin.length, 4);
    assert.deepEqual(skin.map(([name]) => name), ["main0","main1","main5","tip0"]);
    assert(Math.abs(skin.reduce((sum, [,w]) => sum+w, 0)-1) < 1e-12);
});
