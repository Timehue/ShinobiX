import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { FLOOR_ART_SHA256, LANDMARK_ART_SHA256, SECTOR_FLOOR_LAYOUTS } from '../shared/sector-floor-layouts.js';
import { CONTINUOUS_WORLD_SPACE } from '../shared/continuous-world-layout.js';
import { buildWorldNavigation } from '../shared/continuous-world-navigation.js';
import { pathInMask, sectorWalkMask, tileNeighbors, walkableInMask } from '../shared/sector-walk-mask.js';

test('each painted village meets continuous wilderness beyond every side of its floor', async () => {
    for (const layout of Object.values(SECTOR_FLOOR_LAYOUTS).filter(floor => floor.village)) {
        const url = new URL(`../shinobij.client/public/sector-map/world-terrain/village-fringe-${layout.sector}-v2.webp`, import.meta.url);
        const { data, info } = await sharp(readFileSync(url)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const size = info.width, mask = info.height - size;
        const alpha = (x: number, y: number) => data[(Math.floor(y) * size + Math.floor(x)) * 4 + 3]!;
        assert.ok(mask > 0 && mask * 2 <= size, layout.village!.name);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const at = (distance: number) => alpha((.5 + dx * distance / 32) * size, (.5 + dy * distance / 32) * size);
            assert.ok(at(7) > 245, 'the new terrain continues outside the six-tile half-width');
            assert.ok(at(13) > at(15) && at(15) > at(15.95), 'the far terrain fades progressively');
        }
        assert.equal(alpha(mask / 2, size + mask / 2), 255, 'the original village center stays opaque');
        assert.equal(alpha(mask * 1.5, size + mask / 2), 255, 'the matching soil remains opaque along the road');
    }
});

test('every admitted walk mask matches its delivered painting bytes', () => {
    assert.deepEqual(Object.keys(FLOOR_ART_SHA256).sort(), Object.keys(SECTOR_FLOOR_LAYOUTS).sort());
    for (const [artKey, expected] of Object.entries(FLOOR_ART_SHA256)) {
        const bytes = readFileSync(new URL(`../shinobij.client/public/sector-map/s${artKey}.webp`, import.meta.url));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), expected,
            `Floor s${artKey} changed: re-check its mask, alignment and seams before admitting the new hash`);
    }
});

test('every reviewed sector receipt identifies the current painting and movement layout', () => {
    const { floors } = JSON.parse(readFileSync(
        new URL('../docs/art/connected-sector-world-provenance.json', import.meta.url), 'utf8',
    )) as { floors: { sector: number; artKey: number; sha256: string; layoutSha256: string }[] };
    const sorted = (values: number[]) => values.sort((a, b) => a - b);
    assert.deepEqual(sorted(floors.map(row => row.artKey)), sorted(Object.keys(SECTOR_FLOOR_LAYOUTS).map(Number)));
    for (const receipt of floors) {
        const layout = SECTOR_FLOOR_LAYOUTS[receipt.artKey];
        assert.equal(receipt.sector, layout.sector);
        assert.equal(receipt.sha256, FLOOR_ART_SHA256[receipt.artKey]);
        assert.equal(receipt.layoutSha256, createHash('sha256').update(JSON.stringify(layout)).digest('hex'),
            `Review the movement layout for sector ${layout.sector} when its geometry changes`);
    }
});

test('temporary rift overlays retain their reviewed asset hashes', () => {
    for (const [key, expected] of Object.entries(LANDMARK_ART_SHA256)) {
        const bytes = readFileSync(new URL(`../shinobij.client/public/landmarks/sector-${key.replace(':', '-')}.webp`, import.meta.url));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, `Unreviewed overlay ${key}`);
    }
});

test('every village gate and road exit stays reachable while the enclosed streets are off limits', () => {
    const { floors } = JSON.parse(readFileSync(
        new URL('../docs/art/connected-sector-world-provenance.json', import.meta.url), 'utf8',
    )) as { floors: { sector: number; villagePerimeter?: {
        courtyardTile: number; gateTiles: number[]; wallCorners: [number, number][];
    } }[] };
    const { byId } = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
    for (const { sector, mask, village, exits } of Object.values(SECTOR_FLOOR_LAYOUTS)) {
        if (!village) continue;
        const perimeter = floors.find(floor => floor.sector === sector)?.villagePerimeter;
        assert.ok(perimeter, village.name);
        const { courtyardTile, gateTiles } = perimeter;
        const columns = perimeter.wallCorners.map(([x]) => x);
        const width = Math.max(...columns) - Math.min(...columns);
        assert.ok(width >= 6 && width <= 7, `${village.name} defenses span half to seven twelfths of its sector`);
        const outside = sectorWalkMask(sector);
        const gates = new Set(gateTiles);
        for (const tile of [...gateTiles, ...(exits ?? []).map(exit => exit.tile)]) {
            assert.ok(pathInMask(outside, village.approach, tile), `${village.name} can reach tile ${tile}`);
        }
        // Flood the painted lanes to the inside face of each gate, then check
        // that neither pointer routes nor directional steps have nodes there.
        const interior = new Set([courtyardTile]);
        for (const tile of interior) {
            assert.ok(!byId.has(`${sector}:${tile}`), `${village.name} admits tile ${tile}`);
            for (const next of tileNeighbors(tile)) {
                if (!gates.has(next) && walkableInMask(mask, next)) interior.add(next);
            }
        }
    }
});
