import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cliffsideDeepwood } from './cliffside-deepwood';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { paintedDistrict } from './painted-districts';
import { sectorFloorLayout } from './sector-floor-layout';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

test('the two ends of the tide shelf look out over sea without displacing inland forest', () => {
    assert(cliffsideDeepwood);
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 10)!;
    const rim = paintedDistrict(chunk,cliffsideDeepwood,() => undefined).replacesNativeRim!;
    for (const [y, offshore, inland] of [[69,20,29], [72,18,28], [98,16,26], [101,17,27]]) {
        assert(rim(offshore!,y!), 'ordinary pines cannot stand in open water at '+offshore+','+y);
        assert(!rim(inland!,y!), 'preserve the inland tree line at '+inland+','+y);
    }
});

test('the lookout door meets the Stronghold approach and the single cairn stands beside the cliff path', { skip: oldArtCheckSkipped(10) }, () => {
    assert(cliffsideDeepwood);
    const layout = sectorFloorLayout(10)!;
    const site = layout.sites.stronghold!;
    const [left, top, size] = site.footprint;
    const lookout = cliffsideDeepwood.scenery.find(p => p.source.includes('/cliff-lookout-'));
    assert(lookout);
    assert(lookout.x >= left && lookout.x < left + size && lookout.y >= top && lookout.y < top + size);
    assert(Math.hypot(lookout.x - (site.approach % 12 + .5), lookout.y - (Math.floor(site.approach / 12) + .5)) < 1.45);

    const cairns = cliffsideDeepwood.scenery.filter(p => p.source.includes('/wayside-cairn-'));
    assert.equal(cairns.length, 1);
    const x = Math.floor(cairns[0]!.x), y = Math.floor(cairns[0]!.y);
    assert.equal(layout.mask[y]![x], '#');
    assert([[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([cx,cy]) => layout.mask[cy!]?.[cx!] === '='));
});
