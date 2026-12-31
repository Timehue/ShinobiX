import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import { standingPose } from './painted-npcs/standing.mjs';
import { movementSheet } from './painted-npcs/export.mjs';
import { worldStandingFigureUrl } from '../shared/world-standing-figure.ts';
import residents from '../shared/cinderhold-world-models.json' with { type: 'json' };
import excluded from '../shared/world-gesture-exclusions.json' with { type: 'json' };
import versions from '../shinobij.client/src/data/painted-npcs.json' with { type: 'json' };
import sources from '../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };
import { npcIdleBytes, npcRevision } from '../shinobij.client/src/lib/painted-npc.ts';
import { assignment } from '../shinobij.client/src/lib/post-actions.ts';
import { terrainStarter } from '../shinobij.client/src/lib/terrain-starter.ts';
import fits from '../shinobij.client/src/data/post-joints.json' with { type: 'json' };
import { coastResidentArt, roomModelDetail } from '../shinobij.client/src/screens/world-map/room-model-detail.ts';
import { residentSpots } from '../shinobij.client/src/screens/world-map/stair-houses-rooms.ts';

const client = new URL('../shinobij.client/', import.meta.url);
const world = new URL('public/world-figures/', client);
const ids = Object.keys(versions).sort();
const creatures = sources.creatureRest.ids;
const files = (dir, suffix) => readdir(dir).then(list =>
    list.filter(name => name.endsWith(suffix)).map(name => name.slice(0, -suffix.length)).sort());

test('both players keep their painted starter through loading and standing-only views', async () => {
    for (const kind of ['starter-one', 'starter-two']) {
        const { folder, revision } = terrainStarter(kind, '');
        const directory = new URL('public' + folder, client);
        const model = JSON.parse(await readFile(new URL(revision + '.json', directory)));
        const still = await readFile(new URL(model.banks[0].idle.url, directory));
        const fallback = await readFile(new URL('v1/' + kind + '.webp', world));
        const expected = await standingPose(still);
        assert.ok((await sharp(fallback).raw().toBuffer()).equals(await sharp(expected).raw().toBuffer()), kind);
        const { data, info: { width, height } } = await sharp(fallback).extractChannel('alpha').raw().toBuffer({resolveWithObject: true});
        const boots = [];
        for (let i = width * (height - 6); i < data.length; i++) if (data[i] > 128) boots.push(i % width);
        assert.ok(boots.length > 16 && Math.abs(Math.min(...boots) + Math.max(...boots) + 1 - width) < 6, kind);
    }
});

test('room close-ups keep standing duties and use seated gestures only on the cushion', () => {
    for (const job of ['merchant', 'tracker', 'gambler']) {
        const worker = { id: job, job };
        for (const night of [false, true]) {
            const standing = assignment(worker, true, night);
            const indoors = assignment({ ...worker, closeUp: job }, true, night);
            if (job === 'gambler') {
                assert.ok(standing.includes('cards'));
                assert.deepEqual(indoors, ['listen', 'scan', 'attend']);
            } else {
                assert.deepEqual(indoors, standing);
                assert.ok(indoors.includes(job === 'merchant' ? 'ledger' : 'tracks'));
            }
        }
    }
});

test('close-up gestures retain the room painting at the boots and cushion', async () => {
    const rooms = new URL('public/coast-map/residents/', client);
    const sheets = new URL('room-gestures/', world);
    assert.deepEqual(Object.keys(fits.rooms).sort(), ['gambler', 'merchant', 'tracker']);
    assert.deepEqual(await files(sheets, '.webp'), Object.keys(fits.rooms).sort());
    for (const [kind, { revision }] of Object.entries(fits.rooms)) {
        const seated = kind === 'gambler';
        const file = kind + (seated ? '-seated-v1.webp' : '-room-v1.webp');
        const { data: art, info: {width, height} } = await sharp(await readFile(new URL(file, rooms)))
            .ensureAlpha().raw().toBuffer({resolveWithObject: true});
        const bytes = await readFile(new URL(kind + '.webp', sheets));
        assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 12), revision);
        const { data: atlas, info } = await sharp(bytes).raw().toBuffer({resolveWithObject: true});
        const size = height + 2;
        assert.equal(info.width, size * 3);
        assert.equal(info.height, size * 3);
        const inset = Math.floor(height / 2) - Math.floor(width / 2) + 1;
        for (let y = Math.floor(height * .79); y < height; y++) {
            for (let x = 0; x < width; x++) {
                const from = (y * width + x) * 4;
                const to = ((y + 1) * info.width + x + inset) * 4;
                assert.equal(atlas[to+3], art[from+3], kind);
                if (art[from+3]) assert.equal(atlas.readUInt32LE(to), art.readUInt32LE(from), kind);
            }
        }
        for (const cell of seated ? [0, 1, 2] : [0, 1, 2, 3, 4, 5, 6, 7]) {
            const part = await sharp(bytes).extract({ left: cell % 3 * size, top: Math.floor(cell / 3) * size,
                width: size, height: size }).extractChannel('alpha').raw().toBuffer();
            assert.ok(part.some(a => a > 192), kind + ' empty layer ' + cell);
        }
    }
});

test('every map NPC, including reserved residents, has its own painting in both motion tiers', async () => {
    const models = await files(new URL('src/data/sector-models/', client), '.json');
    const people = models.filter(id => id !== 'starter-one' && id !== 'starter-two');
    assert.deepEqual(ids, [...people, ...residents.map(({id}) => 'cinderhold-' + id),
        ...Object.keys(sources.eventReferences)].sort());
    assert.equal(new Set(Object.values(versions)).size, ids.length);
    for (const folder of ['idle', 'motion', 'motion-1x'])
        assert.deepEqual(await files(new URL('painted/' + folder + '/', world), '.webp'), ids);
    const art = new URL('art/painted-npcs/', client);
    assert.deepEqual(ids.filter(id => excluded.includes(id)), [...creatures].sort());
    assert.deepEqual(await files(new URL('turns/', art), '.webp'), ids.filter(id => !creatures.includes(id)));
    assert.deepEqual(await files(new URL('creatures/', art), '.webp'), [...creatures].sort());
    assert.deepEqual(await files(new URL('rest/', art), '.webp'), creatures.filter(id => id !== 'bell-wraith').sort());
});

test('the artist sheets cover each costume once and match its portrait binding', async () => {
    const turns = sources.turns.flatMap(batch => {
        assert.ok(sources.turnPrompts[batch.template]);
        assert.equal(batch.rows.length, batch.ids.length);
        return batch.ids;
    });
    assert.deepEqual([...turns, ...sources.creatureRest.ids].sort(), ids);
    assert.deepEqual(sources.creaturePoses.map(row => row.id).sort(), [...creatures].sort());
    assert.deepEqual(sources.creatureIdles.map(row => row.id).sort(), creatures.filter(id => id !== 'bell-wraith').sort());
    assert.deepEqual([...Object.keys(sources.portraitSha256), ...Object.keys(sources.eventReferences)].sort(), ids);
    for (const id of ids) {
        if (Object.hasOwn(sources.eventReferences, id)) {
            const sheet = await readFile(new URL('art/painted-npcs/turns/' + id + '.webp', client));
            const { width, height, hasAlpha } = await sharp(sheet).metadata();
            assert.deepEqual([width, height, hasAlpha], [1000, 216, true], id);
            assert.equal(createHash('sha256').update(sheet).digest('hex'), sources.eventReferences[id].turnSha256, id);
            continue;
        }
        const pin = residents.find(row => 'cinderhold-' + row.id === id) ??
            JSON.parse(await readFile(new URL('src/data/sector-models/' + id + '.json', client)));
        assert.equal(sources.portraitSha256[id], pin.portraitSha256, id);
    }
});

test('street art matches the standing figure and room close-ups land over the same idle pose', async () => {
    for (const id of ['courier', 'gambler', 'medic', 'merchant', 'pilgrim', 'tracker']) {
        assert.equal(coastResidentArt(id), worldStandingFigureUrl(id));
        const small = await readFile(new URL('public' + coastResidentArt(id), client));
        const idle = await readFile(new URL('painted/idle/' + id + '.webp', world));
        assert.ok(small.equals(await standingPose(idle)), id);
        const pose = roomModelDetail(id);
        if (id !== 'merchant' && id !== 'tracker') {
            assert.equal(pose, undefined, id);
            continue;
        }
        assert.equal(pose.revision, npcRevision(id));
        assert.equal(pose.src, '/coast-map/residents/' + id + '-room-v1.webp?v=' + pose.revision);
        const detail = await sharp(await readFile(new URL('public' + pose.src, client))).metadata();
        assert.ok(detail.hasAlpha && detail.height === 384, id);
        const bytes = await readFile(new URL('painted/idle/' + id + '.webp', world));
        const alpha = await sharp(bytes).extract({ top: 0, left: 0, width: 144, height: 144 })
            .extractChannel('alpha').raw().toBuffer();
        let left = 144, top = 144, right = 0, bottom = 0;
        for (let i = 0; i < alpha.length; i++) {
            if (alpha[i] < 24) continue;
            const x = i % 144, y = Math.floor(i / 144);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + 1);
            bottom = Math.max(bottom, y + 1);
        }
        assert.deepEqual(pose.bounds.map(n => Math.round(n * 1.44)), [left, top, right - left, bottom - top], id);
        assert.ok(Math.abs(detail.width / detail.height - (right - left) / (bottom - top)) < .025, id);
    }
    const cushion = residentSpots['A woman sitting apart'].seatedArt;
    assert.equal(cushion, '/coast-map/residents/gambler-seated-v1.webp?v=' + npcRevision('gambler'));
    const seated = await sharp(await readFile(new URL('public' + cushion, client))).metadata();
    assert.ok(seated.hasAlpha && seated.height === 384 && seated.width / seated.height > .55);
});

function checkFrame(data, width, left, top, size, planted, label) {
    let foot = 0, area = 0, edge = 0, yellow = 0;
    const alpha = Buffer.alloc(size * size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = ((top + y) * width + left + x) * 4;
            const a = data[i + 3];
            alpha[y * size + x] = a;
            if (a < 32) continue;
            if (!x || !y || x === size - 1 || y === size - 1) assert.fail(label + ' touches its neighbour');
            if (a >= 93) { area++; foot = y + 1; }
            if (a >= 140 && data[i-1] >= 32 && data[i+7] >= 32 &&
                data[i+3-4*width] >= 32 && data[i+3+4*width] >= 32) continue;
            edge++;
            const r = data[i], g = data[i+1], b = data[i+2];
            if (r > 170 && g > 125 && g-b > 44 && r-b > 60) yellow++;
        }
    }
    assert.ok(area > size * size * .09, label + ' has no readable silhouette');
    assert.ok(edge && yellow / edge < .01, label + ' has a yellow edge');
    assert.ok(foot >= size * .86, label + ' is too far off the ground');
    if (planted) assert.ok(Math.abs(foot - 139 * size / 144) <= 2, label + ' misses its plant');
    return createHash('sha256').update(alpha).digest('hex');
}

test('the transparent export has eight directions and preserves the leading foot on mirrored strides', async () => {
    const { data, info } = await sharp(await movementSheet('merchant')).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.format, info.width, info.height, info.channels], ['raw', 2000, 1000, 4]);
    for (let row = 0; row < 8; row++) {
        const poses = new Set();
        for (let col = 0; col < 16; col++) {
            poses.add(checkFrame(data, info.width, col * 125, row * 125, 125, col < 8 || col % 4 === 1,
                'merchant/' + row + '/' + col));
            if (row <= 4) continue;
            const opposite = col % 8 < 4 ? col + 4 : col - 4;
            for (let y = 0; y < 125; y++) {
                const left = ((row * 125 + y) * info.width + col * 125) * 4;
                const right = (((8 - row) * 125 + y) * info.width + opposite * 125 + 124) * 4;
                for (let x = 0; x < 125; x++) {
                    // The conversion from 144 to 125 pixels can round alpha in either direction.
                    assert.ok(Math.abs(data[left + x * 4 + 3] - data[right - x * 4 + 3]) <= 2);
                }
            }
        }
        assert.equal(poses.size, 16);
    }
});

test('all painted views have clean edges, distinct steps, grounded contacts and a matching standing fallback', async () => {
    for (const id of ids) {
        const hash = createHash('sha256');
        for (const tier of ['idle', 'motion', 'motion-1x']) {
            const bytes = await readFile(new URL('painted/' + tier + '/' + id + '.webp', world));
            hash.update(bytes);
            const idle = tier === 'idle';
            const size = tier === 'motion-1x' ? 96 : 144;
            const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
            const cols = idle ? (creatures.includes(id) ? 4 : 5) : 8;
            const rows = idle ? (creatures.includes(id) ? 5 : 1) : 10;
            assert.deepEqual([info.width, info.height, info.channels], [size * cols, size * rows, 4], id);
            if (idle) {
                assert.equal(data.length, npcIdleBytes(id), id);
                const still = await readFile(new URL('v1/' + id + '.webp', world));
                const expected = await standingPose(bytes);
                if (!still.equals(expected))
                    assert.deepEqual(await sharp(still).raw().toBuffer(), await sharp(expected).raw().toBuffer(), id);
            }
            for (let row = 0; row < rows; row++) {
                const poses = new Set();
                for (let col = 0; col < cols; col++) {
                    const planted = !creatures.includes(id) && (idle || row % 2 === 0 || col % 4 === 1);
                    poses.add(checkFrame(data, info.width, col * size, row * size, size, planted,
                        [id, tier, row, col].join('/')));
                }
                assert.equal(poses.size, cols, id + ' repeats a pose in ' + tier + ' row ' + row);
            }
        }
        assert.equal(hash.digest('hex').slice(0, 16), versions[id], id);
    }
});
