import { it } from "node:test";
import { strict as assert } from "node:assert";
import { PET_TACTICS_IDENTITIES } from "../../../shared/pet-tactics-catalog";
import { companionFrame, fieldPetFrame, idleFrameMs, paintFieldPet, petGait, petHeading } from "./field-pet-motion";
import { PET_TRAVEL_MS } from "../generated/pet-travel";

it("cycles every direction of every active rig at its own idle, walk and run tempos", () => {
    assert.deepEqual(new Set(Object.keys(PET_TRAVEL_MS)), new Set(PET_TACTICS_IDENTITIES.map(([id]) => id)));
    const actions = ["idle", "walk", "run"] as const;
    for (const [id, duration] of Object.entries(PET_TRAVEL_MS)) {
        assert.ok(duration[0] > duration[1] && duration[1] > duration[2], id);
        for (let direction = 0; direction < 8; direction++) {
            const angle = (direction - 8) * Math.PI / 4;
            for (const [i, motion] of actions.entries()) for (let frame = 0; frame <= 8; frame++) {
                const ms = duration[i] * (frame + .1) / 8;
                assert.deepEqual(companionFrame(id, ms, motion, angle),
                    { column: frame % 8, row: direction * 3 + i }, id);
            }
        }
    }
});

it("draws the actual westbound run without mirroring, even after a full turn", () => {
    const img = { naturalWidth: 768, naturalHeight: 2304 } as HTMLImageElement;
    const calls: unknown[][] = [];
    const canvas = { drawImage: (...args: unknown[]) => calls.push(args) } as unknown as CanvasRenderingContext2D;
    paintFieldPet(canvas, img, "standard-0", 50, 100, 93, 3.5 * Math.PI, "run", 0);
    assert.equal(calls.length, 1);
    // The west-facing contact of the painted rig is (425, 934) per thousand.
    assert.ok(Math.abs(Number(calls[0][5]) - 7.5) < .0001);
    assert.deepEqual(calls[0].slice(0, 5), [img, 0, 20 * 96, 96, 96]);
    assert.ok(Math.abs(Number(calls[0][6]) - 6.6) < .0001);
    for (const ms of [130, 260, 390, 520]) {
        paintFieldPet(canvas, img, "standard-0", 50, 100, 93, -Math.PI / 2, "run", ms);
        assert.deepEqual(calls.at(-1)!.slice(5), calls[0].slice(5), "each stride holds the same pivot");
    }
});

it("selects all four frames on a legacy sheet still open during an update", () => {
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
