import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { fernTerraces } from './fern-terraces';
import { sectorFloorLayout } from './sector-floor-layout';
import { visibleBorderArt } from './painted-borders';
import { districtPaintings } from './painted-districts';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

test('the roofless hut and the working terrace post occupy separate supported sites', { skip: oldArtCheckSkipped(16) }, () => {
    assert(fernTerraces);
    const layout = sectorFloorLayout(16)!;
    const site = layout.sites.stronghold!;
    const [left, top, size] = site.footprint;
    const warden = fernTerraces.scenery.find(p => p.source.includes('/warden-post'));
    const hut = fernTerraces.scenery.find(p => p.source.includes('/terrace-hut'));
    assert(warden && hut);
    assert(warden.x >= left && warden.x < left + size && warden.y >= top && warden.y < top + size);
    assert(Math.hypot(warden.x - (site.approach % 12 + .5), warden.y - (Math.floor(site.approach / 12) + .5)) < 1.5);
    assert.equal(layout.mask[Math.floor(hut.y)]![Math.floor(hut.x)], '#');
    for (const piece of [hut, warden]) {
        const foot = Math.floor(piece.y) * 12 + Math.floor(piece.x);
        assert(foot !== layout.sites.rift?.approach && foot !== 88);
    }
});

test('both approaches to the Fern and Gorgeview crossing can warm its two matching cuts', () => {
    assert(fernTerraces);
    // the band as the world draws it (a repainted band keeps its slices, with new art versions)
    const borders = districtPaintings.find(p => p.sector === 16)!.borders!;
    assert.deepEqual(borders.map(b => b.neighbor), [14]);
    for (const id of [14, 16]) {
        const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === id)!;
        const x = 98 - chunk.x, y = 106.5 - chunk.y;
        const urls = visibleBorderArt(id, [x - .25, y - .25, x + .25, y + .25], districtPaintings, 15);
        assert(borders[0]!.slices.filter(s => urls.includes(s.source)).length >= 2);
    }
});
