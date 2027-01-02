import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sectorModelHeight, sectorPoseSize, type SectorModel } from "./sector-model-manifest";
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

// Drawn heights of four finished portrait-built players on a 1620 px map: 134 px standing, 131 walking, 121 running.
test("a portrait-built player does not grow on stopping", () => {
    const painted = bank({ count: 4, times: [0, 1.12, 1.62, 1.74] });
    const made = model({ banks: Array.from({ length: 8 }, () => painted), packed: {} as SectorModel["packed"] });
    const growth = (view: number, page: string, height: number) => 134 / (height * sectorPoseSize(made, view, page)) - 1;
    for (const view of [0, 4]) {
        assert.ok(Math.abs(growth(view, "walk", 131)) < .015);
        assert.ok(Math.abs(growth(view, "run", 121)) < .03);
    }
    for (let view = 0; view < 8; view++) {
        assert.equal(sectorPoseSize(made, view, "idle"), 1);
        assert.equal(sectorPoseSize(made, view, "pivot"), 1);
        // No running pose is ever drawn taller than the standing one, and mirrored views match.
        assert.ok(121 * sectorPoseSize(made, view, "run") <= 134);
        assert.equal(sectorPoseSize(made, view, "run"), sectorPoseSize(made, (8 - view) % 8, "run"));
        // A start, a brake and a gait change keep the size of the pose they show.
        for (const gait of ["walk", "run"])
            for (const page of ["start-" + gait, "brake-" + gait + "-3", "change-" + gait + "-0", gait + "A"])
                assert.equal(sectorPoseSize(made, view, page), sectorPoseSize(made, view, gait));
    }
    // From the side a runner leans, so some of the drop stays. It was 11% before.
    assert.ok(growth(2, "run", 121) > .03 && growth(2, "run", 121) < .07);
});

test("starters, villagers and older rigged players are drawn as painted", () => {
    const painted = bank({ count: 4, times: [0, 1.12, 1.62, 1.74] });
    assert.equal(sectorPoseSize(model({ placement: "continuous", banks: [painted] }), 0, "run"), 1);
    assert.equal(sectorPoseSize(model({ banks: [bank()], packed: {} as SectorModel["packed"] }), 0, "run"), 1);
    assert.equal(sectorPoseSize(model({ packed: {} as SectorModel["packed"] }), 0, "run"), 1);
});

test("the figure grows from its planted feet", () => {
    const source = readFileSync(new URL("../components/SectorModelFigure.tsx", import.meta.url), "utf8");
    assert.match(source, /const drawn = scale \* sectorPoseSize\(model, view, stride\.page\);/u);
    assert.match(source, /layer\.style\.height = h\*drawn\+"px";/u);
    assert.match(source, /const dx=x\*drawn\+/u);
    assert.match(source, /const dy=y\*drawn\+/u);
    assert.equal(source.match(/dx,dy,scale:drawn\}/gu)?.length, 2);
});
