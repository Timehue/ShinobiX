import assert from "node:assert/strict";
import { test } from "node:test";
import { towerNameplates } from "./tower-nameplates";
import { towerHexPixel } from "./tower-grid";

test("pairs on opposite edges expose all four labels, facing into open space", () => {
    const occupied = new Map([0, 8, 55, 63].map(pos => [pos, true]));
    for (const scale of [.57, .69, 1, 1.53]) {
        const plates = towerNameplates(occupied, 8, scale);
        assert.equal(plates.size, 4);
        const boxes = [...plates.entries()].map(([pos, { side, width }]) => {
            assert.equal(side, pos < 9 ? "right" : "left");
            const { left, top } = towerHexPixel(pos, 8);
            const x = left + 36 + (side === "right" ? 28 : -28 - width);
            return { left: x, right: x + width, top, bottom: top + 28 };
        });
        for (const a of boxes) {
            for (const b of boxes) {
                if (a === b) continue;
                assert.ok(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top);
            }
            assert.ok(a.left >= 0 && a.right <= 450);
        }
    }
});

test("nameplates keep empty rows, staggered neighbors and dense columns distinct", () => {
    const layout = (...tiles: number[]) => towerNameplates(new Map(tiles.map(pos => [pos, true])), 8, .7);
    assert.equal(layout(0, 9, 16).size, 0);
    assert.equal(layout(10, 18, 3).get(10)?.side, "left");
    assert.equal(layout(0, 8, 9).get(0)?.side, "inside");
    assert.equal(layout(0, 8, 2, 10).get(0)?.width, 49);
    const narrowGap = layout(0, 8, 2, 10, 4, 12);
    assert.equal(narrowGap.get(0)?.side, "right");
    assert.equal(narrowGap.get(2)?.side, "right");
    assert.equal(narrowGap.get(4)?.side, "right");
});
