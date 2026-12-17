import { it } from "node:test";
import { strict as assert } from "node:assert";
import { PET_TACTICS_IDENTITIES } from "../../../shared/pet-tactics-catalog";
import { fieldPetFrame, idleFrameMs, petGait, petHeading } from "./field-pet-motion";

it("selects all four painted frames in order on each front and rear stride", () => {
    for (const [id] of PET_TACTICS_IDENTITIES) {
        const { step } = petGait(id);
        for (const rear of [false, true]) {
            const stride = [0, 1, 2, 3, 4].map(n => fieldPetFrame(id, n * step, true, rear));
            assert.deepEqual(stride.map(cell => cell.column), [0, 1, 2, 3, 0], id);
            assert.ok(stride.every(cell => cell.row === (rear ? 3 : 2)), id);
            const stopped = fieldPetFrame(id, idleFrameMs * 3, false, rear);
            assert.equal(stopped.row, rear ? 1 : 0);
            assert.equal(stopped.lift, 0);
            if (!rear) assert.equal(stopped.column, 3);
        }
    }
});

it("uses the painted rear idles without marching in place on paired sheets", () => {
    for (const id of ["standard-7", "rare-26"]) assert.equal(fieldPetFrame(id, 620, false, true).column, 2);
    for (const id of ["standard-11", "rare-6", "rare-7"]) assert.equal(fieldPetFrame(id, 620, false, true).column, 0);
});

it("gives the crow and raven lift while both snakes stay grounded", () => {
    for (const id of ["standard-7", "rare-7"]) assert.ok(fieldPetFrame(id, 125, true, false).lift > 0);
    for (const id of ["standard-11", "rare-6"]) assert.equal(fieldPetFrame(id, 125, true, false).lift, 0);
    assert.ok(petGait("starter-earth").step > petGait("standard-7").step);
});

it("holds direction when stopping or travelling vertically, and turns on diagonals", () => {
    const left = { right: false, rear: false };
    const up = petHeading(.001, -1, left);
    assert.deepEqual(up, { right: false, rear: true });
    assert.deepEqual(petHeading(0, 0, up), up);
    assert.deepEqual(petHeading(1, -1, up), { right: true, rear: true });
    assert.deepEqual(petHeading(-1, .1, up), left);
});
