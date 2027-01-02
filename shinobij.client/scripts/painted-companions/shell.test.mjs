import assert from "node:assert/strict";
import test from "node:test";
import { companionSculpt } from "./catalog.mjs";
import { tortoiseDress } from "./carapace-dress.mjs";

test("shell plates overlap at the lip and the belly fits inside the sloped dome", () => {
    for (const id of Object.keys(tortoiseDress)) for (const low of [false, true]) {
        const { geometry, pet } = companionSculpt(id, low);
        const [aft, bow, rim, peak, radius, tilt = 0] = pet.design.shell;
        const [origin, ground] = pet.origin;
        const unit = (pet.scale ?? 1) / (ground - pet.side[1]);
        const plates = geometry.sections.filter(part => part.name === "skirt");
        assert.ok(plates.length >= 10, id);
        if (low) assert.ok(geometry.index.length / 3 <= 15_000, id);

        // Express each rear rib in the local axes of the tilted ellipsoid.
        // Even the upper edge closest to the tail needs clearance under it.
        const ribs = geometry.sections.find(part => part.name === "plastron");
        for (let row = 0; row <= ribs.rings; row++) {
            for (let j = 0; j < ribs.n; j++) {
                const at = (ribs.first + row * ribs.stride + j) * 3;
                const along = (2 * (geometry.position[at + 2] / unit + origin) - aft - bow) / (bow - aft);
                if (along >= 0) continue;
                const height = ground - geometry.position[at + 1] / unit;
                const across = geometry.position[at] / (unit * radius);
                const arch = Math.sqrt(Math.max(0, 1 - along ** 2 - across ** 2));
                const outer = rim + tilt * along - (rim - peak) * arch;
                assert.ok(height > outer, `${id} rib ${row} above the shell`);
            }
        }

        // Measure the actual ring after tessellation and rounding. At the
        // shoulder and hem every plate must cross both edges of its sector.
        const half = Math.PI / plates.length;
        for (const [i, plate] of plates.entries()) {
            const middle = (i * 2 + 1) * half;
            for (const ring of low ? [1, 2, 3] : [1, 2, 3, 4, 5]) {
                const angles = [];
                for (let j = 0; j < plate.n; j++) {
                    const at = (plate.first + ring * plate.steps * plate.stride + j) * 3;
                    const depth = geometry.position[at] / (unit * radius);
                    const z = geometry.position[at + 2] / unit + origin;
                    const along = (2 * z - aft - bow) / (bow - aft);
                    const offset = Math.atan2(depth, along) - middle;
                    angles.push(Math.atan2(Math.sin(offset), Math.cos(offset)));
                }
                assert.ok(Math.min(...angles) < -half && Math.max(...angles) > half,
                    `${id} opening at plate ${i}, hem ${ring}`);
            }
        }
    }
});
