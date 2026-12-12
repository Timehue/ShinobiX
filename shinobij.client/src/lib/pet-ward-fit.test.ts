import assert from "node:assert/strict";
import test from "node:test";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three";
import { fitWardToPoints, measurePetWard, PET_WARD_BASE, PET_WARD_MIN_RADIUS, petWardFit, releasePetWard, statusAuraPlacement } from "./pet-ward-fit";

const inside = (fit: ReturnType<typeof fitWardToPoints>, x: number, y: number, z: number) =>
    (Math.hypot(x, z) / fit.radius) ** 2 + (Math.max(0, y - fit.base) / fit.height) ** 2 <= 1;

test("a small pet keeps the classic ward", () => {
    const fit = fitWardToPoints([0.4, 0, 0.3, -0.4, 1.1, -0.5, 0, 0.9, 0.6]);
    assert.equal(fit.radius, PET_WARD_MIN_RADIUS);
    assert.equal(fit.height, PET_WARD_MIN_RADIUS);
    assert.equal(fit.base, PET_WARD_BASE);
});

test("a long, tall pet fits entirely inside its ward, corners included", () => {
    // A dragon-like body: long snout and tail, high wing tips, a head up front.
    const points = [2.4, 1.2, 0.3, -2.6, 0.6, -0.2, 0.9, 3.1, 1.4, -1.0, 2.9, -1.3, 1.8, 2.2, 0.0, 0, 0, 0];
    const fit = fitWardToPoints(points);
    for (let i = 0; i < points.length; i += 3) assert.ok(inside(fit, points[i], points[i + 1], points[i + 2]), `point ${i / 3} sticks out`);
    assert.ok(fit.radius > PET_WARD_MIN_RADIUS && fit.height > PET_WARD_MIN_RADIUS);
});

test("status icons follow the head; body auras only grow", () => {
    const stun = { scale: 1.4, y: 1.7 }, burn = { scale: 1.5, y: 0.9 };
    assert.equal(statusAuraPlacement(stun, 2.2, 1.0).y, 1.7);
    assert.ok(statusAuraPlacement(stun, 3.3, 1.4).y > 2.5);
    assert.ok(statusAuraPlacement(stun, 1.3, 0.7).y < 1.1);
    assert.deepEqual(statusAuraPlacement(burn, 1.3, 0.7), { y: 0.9, scale: 1.5 });
    assert.ok(statusAuraPlacement(burn, 3.3, 1.4).scale > 1.5);
});

test("a pose read before the skeleton is ready never becomes the ward", () => {
    // The Abyss Kraken read NaN for its first frames, and the NaN ward drew
    // every shield at no size. Wait for a clean pose; until then, classic.
    const group = new Group();
    const geometry = new BufferGeometry();
    const position = new Float32BufferAttribute([0, 0, 0, 3, 3, 3, 0, 1, 0], 3);
    geometry.setAttribute("position", position);
    group.add(new Mesh(geometry));
    position.setXYZ(1, NaN, NaN, NaN);
    measurePetWard("nan-pet", group);
    assert.deepEqual(petWardFit("nan-pet"), petWardFit("nobody"));
    position.setXYZ(1, 3, 3, 3);
    measurePetWard("nan-pet", group);
    const fit = petWardFit("nan-pet");
    assert.ok(Number.isFinite(fit.radius) && fit.radius > PET_WARD_MIN_RADIUS);
    releasePetWard("nan-pet", group);
});

test("an unmeasured fighter gets the classic ward", () => {
    assert.deepEqual(petWardFit("nobody"), { radius: PET_WARD_MIN_RADIUS, height: PET_WARD_MIN_RADIUS, base: PET_WARD_BASE });
    assert.deepEqual(petWardFit(undefined), petWardFit("nobody"));
});
