import assert from "node:assert/strict";
import test from "node:test";
import { paintedStudies, studyById } from "./catalog.mjs";
import { plateLayout, swatch } from "./plates.mjs";

function checkPacking(pet) {
    const { side, front, mask, charts } = pet;
    const { panels, width, height, inlays, top, columns } = plateLayout(side, front, mask, charts, pet.id);
    const raw = plateLayout(side, front, mask);
    const prior = [];
    const squares = new Set();
    for (const [key, { left, top: y, size = swatch }] of Object.entries(inlays)) {
        assert.ok(left + size <= width && y + size <= height, key);
        assert.ok(y >= raw.height || (y - top) / swatch * columns + left / swatch >= 9, key);
        assert.ok(!squares.has([left,y].join()), key);
        squares.add([left,y].join());
        for (const { y: chart, h } of Object.values(panels)) {
            assert.ok(chart >= y+size+4 || chart+h+4 <= y, key);
        }
    }
    for (const [key, rect] of Object.entries(panels)) {
        const { x, y, w, h } = rect;
        const label = pet.id + " " + key;
        assert.ok(y >= raw.height + 4, label + " overwrites original paint");
        assert.ok(x >= 4 && x + w + 4 <= width && y + h + 4 <= height, label + " margin");
        for (const other of prior) {
            assert.ok(other.x + other.w + 8 <= x || other.y + other.h + 8 <= y,
                label + " overlaps " + other.key);
        }
        prior.push({ ...rect, key });
    }
}

test("a tall UV chart starts its own row even if a short chart leaves horizontal space", () => {
    checkPacking({
        id: "example", side: [0, 0, 600, 414], front: [600, 0, 424, 412],
        charts: { skull: [428, 247], scales: [318, 732], throat: [180, 104] },
    });
});

test("companion UV charts leave a mip border around every source and projection", () => {
    for (const id of paintedStudies) checkPacking(studyById(id).pet);
});
