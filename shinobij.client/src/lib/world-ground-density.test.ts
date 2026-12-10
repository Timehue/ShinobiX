import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import bands from '../../../shared/coast-border-bands.json';
import { coastWalkSpace } from '../../../api/_coast-walk-space';
import { districtPaintings } from './painted-districts';
import { heartwoodGrovePainting } from './heartwood-trial-assets';

test('painted ground and coastal approaches stay above 45 native pixels per displayed cell', async () => {
    const placements = [{ path: heartwoodGrovePainting, width: 24, height: 24, gutter: 0 }];
    for (const chunk of coastWalkSpace.chunks) {
        placements.push({ path: chunk.floor, width: chunk.size, height: chunk.size, gutter: 0 });
    }
    for (const district of districtPaintings) {
        placements.push({ path: district.ground, width: district.rect[2], height: district.rect[3], gutter: 0 });
        for (const border of district.borders ?? []) for (const slice of border.slices) {
            placements.push({ path: slice.source, width: slice.rect[2], height: slice.rect[3], gutter: slice.gutter ?? 0 });
        }
    }
    for (const layer of [bands, ...bands.layers]) for (const tile of layer.tiles) {
        placements.push({ path: '/coast-map/' + tile.image, width: tile.cover.length, height: tile.cover.length, gutter: 0 });
    }
    for (let i = 0; i < placements.length; i += 16) {
        await Promise.all(placements.slice(i, i + 16).map(async p => {
            const path = p.path.split('?')[0];
            const file = fileURLToPath(new URL('../../public' + path, import.meta.url));
            const { width, height } = await sharp(file).metadata();
            const density = Math.min((width - 2 * p.gutter) / p.width, (height - 2 * p.gutter) / p.height);
            assert.ok(density > 45, `${path} supplies ${density} pixels per cell`);
        }));
    }
});
