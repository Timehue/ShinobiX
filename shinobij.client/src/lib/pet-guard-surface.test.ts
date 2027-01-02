import assert from "node:assert/strict";
import { test } from "node:test";
import { createGuardSurface } from "./pet-guard-surface";

test("Guard keeps the wave on the incoming side through the attacker's return", () => {
    const guard = createGuardSurface("#38bdf8");
    // As in the scene, the shader holds a shallow copy of each uniform.
    const source = { ...guard.uniforms.source }, clock = { ...guard.uniforms.clock };
    guard.update(1200, 1200, -3, 4, false);
    assert.ok(Math.abs(source.value.x + .6) < 1e-6);
    assert.ok(Math.abs(source.value.y - .8) < 1e-6);
    const origin = source.value.clone();
    const start = clock.value.x;
    assert.equal(clock.value.y, 0);
    guard.update(1430, 1200, 1, 0, false);
    assert.deepEqual(source.value, origin);
    assert.notEqual(clock.value.x, start);
    assert.equal(clock.value.y, .5);
    guard.update(1660, 1200, 1, 0, false);
    assert.equal(clock.value.y, 1);
    guard.update(1720, 1700, 2, 0, false);
    assert.deepEqual(source.value.toArray(), [1, 0]);
    assert.ok(clock.value.y < .1);
});

test("a quiet shield stays clear and reduced motion freezes its rim and hit wave", () => {
    const shield = createGuardSurface("#fde047");
    const other = createGuardSurface("#5eead4");
    shield.update(30, 0, 0, 0, false);
    assert.equal(shield.uniforms.clock.value.y, 1);
    shield.update(450, 300, 0, 0, false);
    assert.deepEqual(shield.uniforms.source.value.toArray(), [0, 1]);
    assert.ok(shield.uniforms.clock.value.y < 1);
    assert.equal(shield.uniforms.ink.value.getHexString(), "fde047");
    assert.equal(other.uniforms.ink.value.getHexString(), "5eead4");
    assert.deepEqual(other.uniforms.clock.value.toArray(), [0, 1]);
    shield.update(490, 300, .8, .6, true);
    assert.deepEqual(shield.uniforms.clock.value.toArray(), [0, 1]);
    shield.update(540, 0, 0, -1, false);
    assert.equal(shield.uniforms.clock.value.y, 1);
});
