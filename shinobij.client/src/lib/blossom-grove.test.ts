import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blossomGrove } from './blossom-grove';
import { sectorFloorLayout } from './sector-floor-layout';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

test('the grove has a single whole Stag visited from the path and one keeper at the existing Stronghold', { skip: oldArtCheckSkipped(11) }, () => {
    const layout = sectorFloorLayout(blossomGrove.sector)!;
    const grove = blossomGrove.scenery;
    const statues = grove.filter(piece => piece.source.includes('stag-'));
    const huts = grove.filter(piece => piece.source.includes('keepers-hut'));
    assert.equal(statues.length,1);
    assert.equal(huts.length,1);
    const stag = statues[0]!, hut = huts[0]!;
    assert.equal(layout.mask[Math.floor(stag.y)]?.[Math.floor(stag.x)],'T');
    assert.equal(layout.mask[4]?.[5],'.', 'the approach to the offering ledge is open');
    const {footprint:[x,y,span], approach} = layout.sites.stronghold!;
    assert.ok(hut.x>=x && hut.x<x+span && hut.y>=y && hut.y<y+span);
    assert.equal(approach,112);
    const flowering = grove.filter(piece => piece.source.includes('-cherry-'));
    assert.ok(new Set(flowering.map(p=>p.source)).size>=3);
    assert.ok(flowering.some(p=>p.y<stag.y-2) && flowering.some(p=>p.y>stag.y+2));
    assert.ok(flowering.some(p=>p.x<stag.x-2) && flowering.some(p=>p.x>stag.x+1));
    assert.ok(grove.every(p=>!/(torii|lantern|ruin|watchhouse)/.test(p.source)));
});
