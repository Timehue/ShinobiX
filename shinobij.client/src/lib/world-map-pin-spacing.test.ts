import assert from "node:assert/strict";
import test from "node:test";
import { ATLAS_SECTOR_POINTS } from "../data/sector-points";
import { getWorldMapRegionView, WORLD_MAP_ASPECT_RATIO } from "./world-map-regions";
import { worldMapPinOffsets } from "./world-map-pin-spacing";

const crests = [
    [16, 74], [16, 20], [76, 20], [84, 71], [48, 40], [63, 65], [47, 8], [6, 90],
].map(([x, y]) => ({ x, y, fixed: true }));
const pins = [...ATLAS_SECTOR_POINTS, ...crests];

test("short portrait and landscape presets separate all 75 numbers around eight fixed crests", () => {
    const original = structuredClone(pins);
    for (const size of [{ w: 298, h: 260 }, { w: 338, h: 332 }, { w: 286, h: 300 }, { w: 342, h: 300 }]) {
        const width = getWorldMapRegionView(size, "storm").zoom * size.w;
        const offsets = worldMapPinOffsets(pins, width);
        assert.deepEqual(offsets, worldMapPinOffsets(pins, width));
        assert.ok(offsets.some(({ dx, dy }) => Math.hypot(dx, dy) > 0));
        const displayed = pins.map(({ x, y }, i) => {
            const { dx, dy } = offsets[i];
            assert.ok(Math.hypot(dx, dy) <= 8.001);
            if (i >= ATLAS_SECTOR_POINTS.length) assert.deepEqual([dx, dy], [0, 0]);
            return { x: x * width / 100 + dx, y: y * width / (100 * WORLD_MAP_ASPECT_RATIO) + dy, crest: i >= ATLAS_SECTOR_POINTS.length };
        });
        for (let i = 0; i < ATLAS_SECTOR_POINTS.length; i++) {
            for (const other of displayed.slice(i + 1)) {
                const distance = Math.hypot(other.x - displayed[i].x, other.y - displayed[i].y);
                if (other.crest && width >= 780) assert.ok(distance > 37.95, `at ${width}px a crest crowds sector ${i + 1}`);
                assert.ok(distance > 36.95, `at ${width}px sector ${i + 1} has only ${distance}px of clearance`);
            }
        }
    }
    assert.deepEqual(pins, original);
});

test("wide maps retain the original centres and transient tiny frames cannot displace a pin past its limit", () => {
    assert.ok(worldMapPinOffsets(pins, 1200).every(({ dx, dy }) => !dx && !dy));
    for (const width of [0, 1, 120, 240, 460, 600]) {
        assert.ok(worldMapPinOffsets(pins, width).every(({ dx, dy }) => Math.hypot(dx, dy) <= 8.001));
    }
});
