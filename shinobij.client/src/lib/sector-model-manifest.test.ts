import test from "node:test";
import assert from "node:assert/strict";
import { sectorModelHeight, type SectorModel } from "./sector-model-manifest";
import type { SpriteView } from "./sector-pose-delivery";

const idle = { page: "idle", count: 1, period: 1, cell: [144, 144], cols: 4, origins: [[-72, -139]], url: "x" };
const bank = (extra: object = {}) => ({ idle: { ...idle, ...extra } }) as unknown as SpriteView;
const model = (extra: Partial<SectorModel> = {}): SectorModel => ({ mapWidth: 1620, banks: [], ...extra });

// Measured on two finished portrait-built players: 133 to 135 px above the feet on a 1620 px map.
// Their tag sat at .068 (110 px), across the top of the face.
test("a name tag clears the head of a portrait-built player", () => {
    const painted = bank({ count: 4, times: [0, 1.12, 1.62, 1.74] });
    assert.ok(sectorModelHeight(model(), painted) * 1620 >= 135);
    // The low-memory tier is the same share of its smaller map.
    assert.equal(sectorModelHeight(model({ mapWidth: 1080 }), painted), 1 / 12);
});

test("starters, villagers and older rigged players keep their tag height", () => {
    assert.equal(sectorModelHeight(model({ placement: "continuous" }), bank()), 1 / 12);
    assert.equal(sectorModelHeight(model(), bank()), .068);
    assert.equal(sectorModelHeight(model(), undefined), .068);
});
