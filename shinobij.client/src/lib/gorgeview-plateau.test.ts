import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { RESOURCE_NODES, resourceNodePosition } from '../../../shared/resource-nodes';
import { gorgeviewPlateau } from './gorgeview-plateau';
import { paintedDistrict } from './painted-districts';
import { sectorFloorLayout } from './sector-floor-layout';
import { visitForestRim } from './world-tree-rim';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

const layout = sectorFloorLayout(14)!;

test('distant pines across the gorge belong to the painted valley, with native forest further uphill', () => {
    const space = CONTINUOUS_WORLD_SPACE;
    const chunk = space.chunks.find(c => c.sector === 14)!;
    const renderer = paintedDistrict(chunk, gorgeviewPlateau, () => undefined);
    const terrain = buildWorldNavigation(space).terrain;
    const stands: [number, number][] = [];
    visitForestRim(terrain, () => 'forest', 130, 102, 134, 109, (x, y) => {
        if (x >= 130 && x < 134 && y >= 102 && y < 109) stands.push([x, y]);
    });
    assert(stands.length >= 5, 'the closed far bank contains ordinary full-height rim trees');
    for (const [x, y] of stands) assert(renderer.replacesNativeRim!(x, y));
    assert.equal(renderer.replacesNativeRim!(130.5, 96.5), false, 'the northern forest stays at normal scale');
});

test('both Kirin fragments rest on the summit and the fortified watch post faces its approach', { skip: oldArtCheckSkipped(14) }, async () => {
    const pieces = gorgeviewPlateau.scenery;
    const fragments = pieces.filter(p => p.source.includes('/split-kirin-'));
    const watch = pieces.find(p => p.source.includes('/stone-watch-post-'))!;
    const shelter = pieces.filter(p => /\/(stone-windbreak|cold-fire-ring)-/.test(p.source));
    assert.equal(shelter.length, 2);
    assert(watch, 'the Stronghold has a fortified post in addition to the fire ring');
    const supports = fragments.flatMap(p => (p.posts ?? [p.anchorX]).map(u =>
        Math.floor(p.x + (u - p.anchorX) * p.width) + ',' + Math.floor(p.y)));
    assert(new Set(supports).size >= 2, 'each separate sculpted mass needs a supported foot');
    for (const p of [...fragments, watch, ...shelter]) {
        const file = fileURLToPath(new URL('../../public' + p.source.split('?')[0], import.meta.url));
        const image = sharp(file);
        if (p.crop) {
            const [left, top, width, height] = p.crop;
            image.extract({ left, top, width, height });
        }
        const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        // Only the bases of the plinths and the watch post touch the ground.
        // The whole low wall and the fire ring occupy the solid parcel.
        const sculpture = fragments.includes(p);
        const fraction = sculpture ? .76 : p === watch ? .92 : 0;
        const top = Math.ceil(info.height * fraction);
        for (let row = top; row < info.height; row++) {
            for (let col = 0; col < info.width; col++) {
                if (data[(row * info.width + col) * 4 + 3]! < 128) continue;
                const x = Math.floor(p.x + ((col + .5) / info.width - p.anchorX) * p.width);
                const y = Math.floor(p.y + ((row + .5) / info.height - p.anchorY) * p.height);
                assert.equal(layout.mask[y]?.[x], sculpture ? '#' : 'B',
                    p.source + ' crosses onto unsupported ground at ' + x + ',' + y);
            }
        }
    }
    const approach = layout.sites.stronghold!.approach;
    assert.equal(layout.mask[Math.floor(approach / 12)]![approach % 12], '=');
    assert(Math.abs(approach % 12 + .5 - watch.x) < 1);
    assert(Math.abs(Math.floor(approach / 12) + .5 - watch.y) < 1.2);
});

test('The cedar on the quarry shoulder leaves the ore control clear', async () => {
    const mine = RESOURCE_NODES.find(n => n.sector === 14 && n.activity === 'mining')!;
    const mark = resourceNodePosition(mine);
    const cedar = gorgeviewPlateau.scenery.find(p => p.source.includes('/grove-cedar.webp'))!;
    const file = fileURLToPath(new URL('../../public' + cedar.source.split('?')[0], import.meta.url));
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const dx of [-.19, 0, .19]) {
        for (const dy of [-.23, 0, .23]) {
            const u = cedar.anchorX + (mark.left * .12 + dx - cedar.x) / cedar.width;
            const v = cedar.anchorY + (mark.top * .12 + dy - cedar.y) / cedar.height;
            if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
            const alpha = data[4 * (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) + 3]!;
            assert(alpha < 24, 'the mining marker has visible cedar directly beneath it');
        }
    }
});
