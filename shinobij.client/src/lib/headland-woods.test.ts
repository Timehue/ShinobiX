import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { headlandWoods } from './headland-woods';
import { visibleBorderArt } from './painted-borders';
import { districtPaintings } from './painted-districts';
import { sectorFloorLayout } from './sector-floor-layout';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

test('arrivals from each side of Headland warm the two halves of the correct road', () => {
    assert(headlandWoods);
    // the bands as the world draws them (a repainted band keeps its slices, with new art versions)
    const roads = districtPaintings.find(p => p.sector === 13)!.borders!;
    assert.deepEqual(roads.map(b => b.neighbor).sort((a,b) => a-b), [12,14]);
    for (const [neighbor, x, y] of [[12,98,51.5],[14,119.5,74]] as const) {
        const road = roads.find(b => b.neighbor === neighbor)!;
        const other = roads.find(b => b !== road)!;
        for (const sector of [13,neighbor]) {
            const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === sector)!;
            const cx = x - chunk.x, cy = y - chunk.y;
            const sources = visibleBorderArt(sector,[cx-.25,cy-.25,cx+.25,cy+.25],districtPaintings,15);
            assert(road.slices.filter(s => sources.includes(s.source)).length >= 2);
            assert(other.slices.every(s => !sources.includes(s.source)));
        }
    }
});

test('the headland patrol post serves the site and the shrine occupies its own roadside shoulder', { skip: oldArtCheckSkipped(13) }, () => {
    assert(headlandWoods);
    const site = sectorFloorLayout(13)!.sites.stronghold!;
    const [left, top, size] = site.footprint;
    const post = headlandWoods.scenery.find(p => p.source.includes('/headland-patrol-post-'));
    assert(post && post.x >= left && post.x < left + size && post.y >= top && post.y < top + size);
    assert(Math.hypot(post.x - (site.approach % 12 + .5), post.y - (Math.floor(site.approach / 12) + .5)) < 1.45);
    const shrines = headlandWoods.scenery.filter(p => p.source.includes('/wayside-shrine-'));
    assert.equal(shrines.length, 1);
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 13)!;
    const shrine = shrines[0]!;
    const cx = chunk.x + Math.floor(shrine.x), cy = chunk.y + Math.floor(shrine.y);
    const nodes = buildWorldNavigation(CONTINUOUS_WORLD_SPACE).nodes;
    assert(!nodes.some(n => Math.floor(n.x) === cx && Math.floor(n.y) === cy));
    assert(nodes.some(n => Math.abs(Math.floor(n.x)-cx) + Math.abs(Math.floor(n.y)-cy) === 1));
});
