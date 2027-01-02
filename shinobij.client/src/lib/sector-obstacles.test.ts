import assert from "node:assert/strict";
import { test } from "node:test";
import { WILD_SECTOR_IDS } from "../../../shared/sector-geo";
import { isWalkableTile, tileNeighbors } from "../../../shared/sector-walk-mask";
import { safeSectorTile, stepSectorTile } from "./sector-obstacles";

test("keyboard movement never wraps an edge or enters a blocked tile in any wild sector", () => {
    const moves = { w: -12, a: -1, s: 12, d: 1 };
    for (const sector of WILD_SECTOR_IDS) {
        for (let tile = 0; tile < 144; tile++) {
            const start = safeSectorTile(sector, tile);
            assert.ok(isWalkableTile(sector, start));
            assert.equal(stepSectorTile(sector, start, "Escape"), start);
            for (const [key, offset] of Object.entries(moves)) {
                const target = start + offset;
                const valid = tileNeighbors(start).includes(target) && isWalkableTile(sector, target);
                assert.equal(stepSectorTile(sector, start, key), valid ? target : start,
                    `Sector ${sector}, tile ${start}, key ${key}`);
            }
        }
    }
});
