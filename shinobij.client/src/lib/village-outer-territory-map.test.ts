import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { sectorArtKey, VILLAGE_OUTSKIRTS } from "../../../shared/sector-geo";
import { villageOuterTerritoryMapSector, villageOuterTerritoryMapUrl } from "./village-outer-territory-map";
import { paintedBoardPreview, sectorFloorLayout, sectorFloorImage } from "./sector-floor-layout";
import { isWalkableTile, nearestWalkableTile, walkPath } from "../../../shared/sector-walk-mask";

const compoundArtKeys: Readonly<Record<string, number>> = {
    "Stormveil Village": 31,
    "Ashen Leaf Village": 38,
    "Moonshadow Village": 11,
    "Frostfang Village": 47,
};

test("every village outer territory shows its gate compound, including rival visits", () => {
    for (const [village, outskirtsSector] of Object.entries(VILLAGE_OUTSKIRTS)) {
        const url = villageOuterTerritoryMapUrl(village, outskirtsSector + 4);
        assert.equal(villageOuterTerritoryMapSector(village, outskirtsSector + 4), outskirtsSector);
        assert.equal(url, sectorFloorImage(outskirtsSector), village);
        const layout = sectorFloorLayout(outskirtsSector);
        assert.ok(layout?.village);
        assert.equal(layout.village.name, village);
        const pathname = url.split('?')[0];
        assert.equal(sectorArtKey(outskirtsSector), compoundArtKeys[village]);
        const painted = paintedBoardPreview(outskirtsSector);
        assert.equal(pathname, painted ? `/sector-map/previews/p${outskirtsSector}.webp` : `/sector-map/s${compoundArtKeys[village]}.webp`);
        assert.equal(existsSync(new URL(`../../public${pathname}`, import.meta.url)), true, `${village}: ${url}`);
        // The target village owns the artwork even when gameplay uses another sector.
        assert.equal(villageOuterTerritoryMapUrl(village, 99), url);
        const arrival = nearestWalkableTile(outskirtsSector, 78);
        const roofs = [...layout.mask.join('')].flatMap((cell, tile) => cell === 'B' ? [tile] : []);
        assert.ok(roofs.length > 1, `${village}: the settlement has multiple roof tiles`);
        for (const tile of roofs) {
            assert.equal(isWalkableTile(outskirtsSector, tile), false, `${village}: roof tile ${tile} is blocked`);
            const restored = nearestWalkableTile(outskirtsSector, tile);
            assert.ok(walkPath(outskirtsSector, restored, layout.village.approach), `${village}: a save under roof ${tile} recovers on a path to the gate`);
        }
        assert.equal(isWalkableTile(outskirtsSector, arrival), true);
        assert.ok(walkPath(outskirtsSector, arrival, layout.village.approach), `${village}: arrival reaches the gate`);
    }
});

test("unknown villages retain the virtual sector artwork fallback", () => {
    assert.equal(villageOuterTerritoryMapSector("Unknown Village", 13), 13);
    assert.equal(villageOuterTerritoryMapUrl("Unknown Village", 13), sectorFloorImage(13));
    assert.equal(villageOuterTerritoryMapUrl("Unknown Village", 999), "/sector-map/s999.webp");
});
