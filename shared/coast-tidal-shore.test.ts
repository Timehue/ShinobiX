import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { coastWalkSpace } from '../api/_coast-walk-space';
import { tidalShore } from '../shinobij.client/src/lib/coastal-shore-registration';
import { buildWorldNavigation } from './continuous-world-navigation';

test('the outer tidal painting keeps water clear of every coastal walking cell', async () => {
    const file = fileURLToPath(new URL('../shinobij.client/public/sector-map/world-terrain/tidal-shore.webp', import.meta.url));
    const { data, info } = await sharp(file).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
    const scale = info.width / tidalShore.width;
    assert.ok(Number.isInteger(scale) && scale > 0);
    assert.equal(info.height, 2 * tidalShore.height * scale);
    const sea = data.subarray(data.length / 2);
    assert.ok(sea.some(alpha => alpha > 240));
    for (const node of buildWorldNavigation(coastWalkSpace).nodes) {
        const x = (Math.floor(node.x) - tidalShore.x) * scale;
        const y = (Math.floor(node.y) - tidalShore.y) * scale;
        if (x < 0 || y < 0 || x >= info.width || y >= info.height / 2) continue;
        for (let row = y; row < y + scale; row++) {
            const offset = row * info.width + x;
            assert.ok(sea.subarray(offset, offset + scale).every(alpha => alpha === 0), node.id);
        }
    }
});
