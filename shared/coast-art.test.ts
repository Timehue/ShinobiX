import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import art from './coast-art.json';
import type { CoastForegroundCrop } from './coast-world-rules';
import settlementArt from './coast-settlement-art.json';
import trailArt from './coast-trail-art.json';
import sharp from 'sharp';
import borderBands from './coast-border-bands.json';
import { indexBorderSheets } from './coast-border-index';
import { COAST_WORLD, OPEN_COAST_SECTOR_IDS } from './coast-world.js';

/*
 * The coast's admitted art against the files on disk, the geography that points
 * at it, and the byte allowances that pay for it. A painting changed without
 * re-running scripts/admit-coast-art.mts, a stray file in the folder, a site
 * naming art that was never admitted, or an allowance that no longer matches
 * what shipped all fail here.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART_DIR = join(ROOT, 'shinobij.client', 'public', 'coast-map');
type Entry = { bytes: number; sha256: string };
type FloorEntry = Entry & { foreground?: CoastForegroundCrop[]; groundSamples?: number[] };
const manifest = art as { floorBytes: number; floors: Record<string, FloorEntry>; siteBytes: number; files: Record<string, Entry> };

/** Every file under the art folder, as forward-slash paths relative to it. */
function filesOnDisk(dir = ART_DIR): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
        ? filesOnDisk(join(dir, entry.name))
        : [relative(ART_DIR, join(dir, entry.name)).replaceAll('\\', '/')]);
}

function assertMatches(path: string, entry: Entry): number {
    const bytes = readFileSync(join(ART_DIR, ...path.split('/')));
    assert.equal(bytes.length, entry.bytes, `${path} changed size since it was admitted`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, `${path} changed since it was admitted`);
    assert.equal(bytes.subarray(0, 4).toString('latin1') + bytes.subarray(8, 12).toString('latin1'), 'RIFFWEBP', `${path} is not a WebP`);
    return bytes.length;
}

test('every open coast sector has exactly one admitted floor painting', () => {
    assert.deepEqual(Object.keys(manifest.floors).map(Number).sort((a, b) => a - b), [...OPEN_COAST_SECTOR_IDS]);
});

test('the rear of the Stair Houses is screened by registered roof pieces', () => {
    const houses = COAST_WORLD.layouts['105'].sites['saltstair-houses-105'];
    const roof = manifest.floors['105'].foreground?.find(crop => crop.image === '/coast-map/' + houses.sprite);
    const pieces = roof?.pieces ?? [];
    assert.ok(pieces.length >= 2);
    for (const piece of pieces) {
        assert.equal(piece.sortActors, true);
        assert.ok(manifest.files[piece.image.slice('/coast-map/'.length)]);
    }
});

test('authored terrain samples use open ground clear of walk-behind paintings', () => {
    for (const [id, floor] of Object.entries(manifest.floors)) {
        for (const tile of floor.groundSamples ?? []) {
            const x = tile % 12, y = Math.floor(tile / 12);
            assert.equal(COAST_WORLD.layouts[id].mask[y]?.[x], '.', `sector ${id}, tile ${tile}`);
            for (const crop of floor.foreground ?? []) {
                assert.ok((x + 1) / 12 <= crop.left || x / 12 >= crop.left + crop.width
                    || (y + 1) / 12 <= crop.top || y / 12 >= crop.top + crop.width,
                `sector ${id} would repeat ${crop.image} in its terrain border at tile ${tile}`);
            }
        }
    }
});

test('the art folder holds exactly the admitted files, and nothing else', () => {
    const expected = [...OPEN_COAST_SECTOR_IDS.map(sector => `s${sector}.webp`), ...Object.keys(manifest.files), ...Object.keys(settlementArt), ...Object.keys(trailArt)].sort();
    assert.deepEqual(filesOnDisk().sort(), expected);
});

test('Rebuilt coast border paintings cover each exit, bend and intervening tile', () => {
    const layers = [borderBands, ...borderBands.layers].map(layer => {
        const sheets = layer.tiles.map(t => [t.x, t.y, ...t.cover]);
        const single = indexBorderSheets({ ...borderBands, layers: [], imagePrefix: layer.imagePrefix, sheets });
        assert.equal(new Set(layer.tiles.map(t => `${t.x},${t.y}`)).size, sheets.length);
        for (const tile of layer.tiles) {
            const size = tile.cover.length;
            assert.ok([4, 8, 16].includes(size));
            assert.deepEqual([...single.inBounds(tile.x, tile.y, tile.x + size, tile.y + size)].map(t => t.image), [tile.image]);
            assert.equal(tile.x % size, 0);
            assert.equal(tile.y % size, 0);
            assert.equal(tile.image, `${layer.imagePrefix}${tile.x}-${tile.y}.webp`);
            assert.ok(tile.cover.every(row => Number.isInteger(row) && row >= 0 && row < 2 ** size));
            assert.ok(manifest.files[tile.image], tile.image);
        }
        return { imagePrefix: layer.imagePrefix, sheets };
    });
    const index = indexBorderSheets({ ...borderBands, ...layers[0], layers: layers.slice(1) });
    const roads = COAST_WORLD.space.roads;
    assert.deepEqual([...borderBands.exits].sort(), roads.map(r => r.a).sort());
    for (const road of roads) {
        for (let i = 1; i < road.points.length; i++) {
            const a = road.points[i - 1]!, b = road.points[i]!;
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            for (let n = 0; n <= length; n++) {
                const x = Math.floor(a.x + (b.x - a.x) * n / length);
                const y = Math.floor(a.y + (b.y - a.y) * n / length);
                assert.ok(index.at(x, y), `${road.a} at step ${n} of segment ${i}`);
            }
        }
    }
});

test('border queries ignore empty views and keep row order across sparse views', () => {
    const index = indexBorderSheets({
        tileSize: 2, exits: [], imagePrefix: 'edge-', sheets: [[2, 2, 3, 3], [0, 0, 3, 3], [-2, 0, 3, 3]],
    });
    assert.deepEqual([...index.inBounds(1, 1, 1, 2)], []);
    assert.deepEqual([...index.inBounds(1, 1, 2, 0)], []);
    assert.deepEqual([...index.inBounds(-Infinity, 0, 2, 2)], []);
    assert.deepEqual([...index.inBounds(0, 0, 1e12, 1e12)].map(t => t.x), [0, 2]);
});

test('an adjoining painting preserves the older ground through its transparent cells', () => {
    const index = indexBorderSheets({
        tileSize: 2, exits: [], imagePrefix: 'older-', sheets: [[0, 0, 3, 3]],
        layers: [{ imagePrefix: 'adjoining-', sheets: [[0, 0, 2, 0]] }],
    });
    assert.deepEqual([...index.inBounds(0, 0, 2, 2)].map(sheet => sheet.image),
        ['older-0-0.webp', 'adjoining-0-0.webp']);
    assert.equal(index.at(0, 0)?.image, 'older-0-0.webp');
    assert.equal(index.at(1, 0)?.image, 'adjoining-0-0.webp');
    assert.equal(index.at(1, 1)?.image, 'older-0-0.webp');
});

test('Wrack Cartway uses native-resolution border sheets along the whole crossing', async () => {
    const layers = [borderBands, ...borderBands.layers].map(layer => ({
        imagePrefix: layer.imagePrefix, sheets: layer.tiles.map(t => [t.x, t.y, ...t.cover]),
    }));
    const index = indexBorderSheets({ ...borderBands, ...layers[0], layers: layers.slice(1) });
    const road = COAST_WORLD.space.roads.find(r => r.a === '102:west:103' || r.b === '102:west:103');
    assert.ok(road);
    const sheets = new Map<string, number>();
    for (let i = 1; i < road.points.length; i++) {
        const from = road.points[i - 1]!, to = road.points[i]!;
        const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y));
        for (let n = 0; n <= steps; n++) {
            const sheet = index.at(from.x + (to.x - from.x) * n / steps, from.y + (to.y - from.y) * n / steps);
            assert.ok(sheet);
            sheets.set(sheet.image, sheet.size);
        }
    }
    for (const [image, tiles] of sheets) {
        const { width, height } = await sharp(join(ART_DIR, image)).metadata();
        assert.deepEqual([width, height], [tiles * 86, tiles * 86], image);
    }
});

test('the bridge and five regional trail sets match the reviewed delivery', () => {
    const expected = ['trail-bridge.webp', ...[1, 2, 3, 4, 5].flatMap(region =>
        ['straight', 'corner', 'relief'].map(kind => `trail-${kind}-${region}.webp`))].sort();
    assert.deepEqual(Object.keys(trailArt).sort(), expected);
    const total = Object.entries(trailArt).reduce((sum, [path, entry]) => sum + assertMatches(path, entry), 0);
    assert.ok(total <= 143_406, 'trail paintings must fit their measured share of the existing client ceiling');
});

test('each file on disk is the one that was admitted, within its size limit', () => {
    let floorTotal = 0;
    for (const [sector, floor] of Object.entries(manifest.floors)) {
        const size = assertMatches(`s${sector}.webp`, floor);
        assert.ok(size <= 250_000, `s${sector}.webp is over 250,000 bytes`);
        floorTotal += size;
    }
    assert.equal(floorTotal, manifest.floorBytes);

    const limits: Record<string, number> = { approaches: 128_000, foreground: 128_000, floors: 250_000, interiors: 250_000, landmarks: 128_000, scenes: 128_000, markers: 128_000, landing: 128_000, atlas: 600_000, boats: 128_000 };
    let siteTotal = 0;
    for (const [path, entry] of Object.entries(manifest.files)) {
        const kind = path.split('/').at(-2) ?? '';
        assert.ok(kind in limits, `${path} is in a folder with no size limit`);
        const size = assertMatches(path, entry);
        assert.ok(size <= limits[kind], `${path} is over ${limits[kind]} bytes`);
        siteTotal += size;
    }
    assert.equal(siteTotal, manifest.siteBytes);
    for (const [path, entry] of Object.entries(settlementArt)) {
        const ceiling = path.startsWith('town/') ? 200_000 : path.includes('/scenes/') ? 400_000 : 128_000;
        assert.ok(assertMatches(path, entry) <= ceiling, path + ' exceeds its painting limit');
    }
});

test('every painting a coast site names was admitted', () => {
    let named = 0;
    for (const [sector, layout] of Object.entries(COAST_WORLD.layouts)) {
        if (layout.floor) assert.ok(manifest.files[layout.floor], `sector ${sector} names an unadmitted revised floor`);
        for (const site of Object.values(layout.sites)) {
            for (const ref of [site.sprite, site.scene, ...site.floors.map(floor => floor.art)]) {
                if (!ref) continue;
                named += 1;
                assert.ok(Object.hasOwn(manifest.files, ref), `sector ${sector} site ${site.id} names ${ref}, which was never admitted`);
            }
            for (const floor of site.floors) assert.ok(floor.art, `sector ${sector} site ${site.id}: an interior floor has no painting`);
            assert.ok(site.sprite && site.scene, `sector ${sector} site ${site.id} needs a landmark and an entry scene`);
        }
    }
    assert.ok(named > 100, 'the coast names its art');
    assert.ok(Object.hasOwn(manifest.files, 'atlas/hushstone-basin-v2.webp'), 'the world map is admitted');
    assert.deepEqual(Object.keys(manifest.files).filter(path => path.startsWith('boats/')).sort(), [
        'boats/reedwatch-skiff-v1.webp', 'boats/shard-crossing-v1.webp', 'boats/shuttered-boat-coast-v1.webp', 'boats/shuttered-boat-home-v1.webp',
    ], 'the watch skiff, ferry paintings and shard-lit crossing are admitted');
});

test('the byte allowances are exactly what was admitted', () => {
    const source = readFileSync(join(ROOT, 'scripts', 'verify-dist.mjs'), 'utf8');
    const town = Object.entries(settlementArt).filter(([ref]) => ref.startsWith('town/'));
    assert.deepEqual(town.map(([ref]) => ref), ['town/tier-1.webp', 'town/tier-2.webp', 'town/tier-3.webp']);
    const townBytes = town.reduce((sum, [, entry]) => sum + entry.bytes, 0);
    const streetBytes = Object.values(settlementArt).reduce((sum, entry) => sum + entry.bytes, 0) - townBytes;
    const sector = COAST_WORLD.layouts['105'];
    const houses = sector.sites['saltstair-houses-105'];
    const settlement = [sector.floor!, houses.sprite!, houses.scene!, houses.floors[0].art!]
        .reduce((sum, ref) => sum + manifest.files[ref].bytes, 0);
    // The two shared starter poses release 7,340 bytes. The four admitted masks
    // use 5,956. Keep the remaining 1,384 bytes unspent under the owner's allowance.
    for (const [name, total] of [['maxCoastFloorArtBytes', manifest.floorBytes], ['maxCoastSiteArtBytes', manifest.siteBytes - settlement], ['maxCoastSettlementArtBytes', settlement], ['maxCoastTownArtBytes', townBytes], ['maxCoastStreetAndHallsArtBytes', streetBytes + 1_384]] as const) {
        const declared = new RegExp(`const ${name} = ([\\d_]+(?: \\+ [\\d_]+)*);`).exec(source);
        assert.ok(declared, `scripts/verify-dist.mjs declares ${name}`);
        assert.equal(declared[1].split(' + ').reduce((sum, term) => sum + Number(term.replaceAll('_', '')), 0), total,
            `${name} must equal the admitted bytes: re-run scripts/admit-coast-art.mts and get the owner to approve the new figure`);
        assert.match(source, new RegExp(`maxOtherClientBytes = [^;]*${name}`), `${name} is counted in the ceiling`);
    }
});
