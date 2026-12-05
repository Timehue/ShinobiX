import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FLOOR_ART_SHA256, LANDMARK_ART_SHA256, SECTOR_FLOOR_LAYOUTS } from '../shared/sector-floor-layouts.js';
import { CONTINUOUS_WORLD_SPACE } from '../shared/continuous-world-layout.js';
import { buildWorldNavigation } from '../shared/continuous-world-navigation.js';
import { pathInMask } from '../shared/sector-walk-mask.js';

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

test('village walls keep players inside unless they pass through a painted gate', () => {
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
        assert.ok(gateTiles.length && pathInMask(mask, village.approach, courtyardTile), village.name);
        const gates = new Set(gateTiles.map(tile => `${sector}:${tile}`));
        for (const tile of [...gateTiles, ...(exits ?? []).map(exit => exit.tile)]) {
            assert.ok(pathInMask(mask, village.approach, tile), `${village.name} can reach tile ${tile}`);
        }
        // Walk the real graph, including diagonal moves. Temporarily exclude the
        // gate thresholds so even an unmarked side opening will reach the exterior.
        const interior = new Set([`${sector}:${courtyardTile}`]);
        for (const id of interior) {
            const node = byId.get(id);
            assert.ok(node?.sector === sector && node.tile !== undefined, `${village.name} leaked at ${id}`);
            const x = node.tile % 12, y = Math.floor(node.tile / 12);
            assert.ok(x > 0 && x < 11 && y > 0 && y < 11, `${village.name} leaked to its sector edge`);
            for (const neighbor of node.neighbors) if (!gates.has(neighbor)) interior.add(neighbor);
        }
        for (const gate of gates) {
            const neighbors = byId.get(gate)?.neighbors ?? [];
            assert.ok(neighbors.some(id => interior.has(id)), `${gate} opens into the village`);
            assert.ok(neighbors.some(id => !gates.has(id) && !interior.has(id)), `${gate} opens outside`);
        }
    }
});
