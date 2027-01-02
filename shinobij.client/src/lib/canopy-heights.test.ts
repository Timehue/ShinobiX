import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canopyHeights } from './canopy-heights';
import { sectorFloorLayout } from './sector-floor-layout';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

const layout = sectorFloorLayout(12)!;

test('the two halves of the root arch meet over the road and sort on opposite banks', { skip: oldArtCheckSkipped(12) }, () => {
    const halves = canopyHeights.scenery.filter(piece => piece.source.includes('/vault-root-'));
    assert.equal(halves.length, 2);
    const [back, front] = halves.sort((a, b) => a.y - b.y);
    const road = Math.floor((back!.y + front!.y) / 2);
    for (const foot of halves) {
        const x = Math.floor(foot.x);
        assert.equal(layout.mask[Math.floor(foot.y)]![x], '#');
        assert.equal(layout.mask[road]![x], '=');
    }
    assert(back!.y < road && front!.y > road + 1);
    const rightOfBack = back!.x + (1 - back!.anchorX) * back!.width;
    const leftOfFront = front!.x - front!.anchorX * front!.width;
    const overlap = rightOfBack - leftOfFront;
    assert(overlap >= 0 && overlap < .05, 'the atlas crops share just their painted edge');
    assert(Math.abs((back!.y - back!.anchorY * back!.height) -
        (front!.y - front!.anchorY * front!.height)) < .01, 'the two drawings meet at the same height');
});

test('the tree post lands inside the Stronghold footprint beside its existing approach', () => {
    const stronghold = layout.sites.stronghold!;
    const [left, top, size] = stronghold.footprint;
    const pieces = canopyHeights.scenery.filter(piece => piece.source.includes('/guard-platform-'));
    assert(pieces.length > 0, 'the site needs its own visible post');
    for (const piece of pieces) {
        assert(piece.x >= left && piece.x < left + size);
        assert(piece.y >= top && piece.y < top + size);
    }
    const landing = pieces.reduce((a,b) => a.y >= b.y ? a : b);
    const approachX = stronghold.approach % 12 + .5;
    const approachY = Math.floor(stronghold.approach / 12) + .5;
    assert(Math.abs(landing.x - approachX) < .6 && Math.abs(landing.y - approachY) < 1,
        'the walker reaches the painted ladder from the Stronghold interaction tile');
});
