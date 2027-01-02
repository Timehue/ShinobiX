import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VILLAGE_OUTSKIRTS } from './sector-geo';
import { SECTOR_FLOOR_LAYOUTS } from './sector-floor-layouts';
import { sectorArtKey } from './sector-geo';
import { lifeStandingTiles } from './sector-life-standing';
import { travelArrivalTile } from './sector-links';
import { isWalkableTile } from './sector-walk-mask';
import { worldCanvasHiddenTile, worldCanvasShadedTile } from './world-canvas-hidden';

for (const [village, sector] of Object.entries(VILLAGE_OUTSKIRTS)) {
    test(`leaving ${village} puts the player on the road straight in front of its gate`, () => {
        const gate = SECTOR_FLOOR_LAYOUTS[sectorArtKey(sector)]!.village!.approach;
        for (const home of [undefined, sector]) {
            const tile = travelArrivalTile(0, sector, true, home)!;
            assert.equal(tile % 12, gate % 12, 'the player lines up with the gate, not beside it');
            assert.ok(tile >= gate && tile <= gate + 24, 'within two steps of the gate');
            assert.ok(isWalkableTile(sector, tile));
            assert.ok(!lifeStandingTiles(sector).includes(tile), 'not inside a resident');
            assert.ok(!worldCanvasHiddenTile(sector, tile) && !worldCanvasShadedTile(sector, tile), 'in plain sight');
        }
    });
}
