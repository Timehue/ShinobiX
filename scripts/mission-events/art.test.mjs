import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import excluded from '../../shared/world-gesture-exclusions.json' with { type: 'json' };
import record from '../../shinobij.client/art-source/mission-events.json' with { type: 'json' };
import batches from '../../shinobij.client/art/mission-events/combat/batch.json' with { type: 'json' };
import sources from '../../shinobij.client/art/mission-events/sources.json' with { type: 'json' };
import fieldSources from '../../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };
import field from '../../shinobij.client/src/data/painted-npcs.json' with { type: 'json' };
import battle from '../../shinobij.client/src/data/combat-motion.json' with { type: 'json' };
import { cards, cast, forms, holdout, opponents, places, receipt, rift } from './receipt.mjs';

const client = new URL('../../shinobij.client/', import.meta.url);
const read = path => readFile(new URL(path, client));
const webp = name => read('public/' + name + '.webp');
const image = async name => sharp(await webp(name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

test('all event paintings used by the bakes match their source records', async () => {
    const plates = [...sources.files, ...sources.guard];
    assert.deepEqual(plates.filter(p => p.file.startsWith('combat/')).map(p => p.file).sort(),
        batches.flatMap(b => [b.source, b.extra.source]).map(file => 'combat/' + file).sort());
    for (const [id, { turnSha256 }] of Object.entries(fieldSources.eventReferences)) {
        plates.push({ file: '../painted-npcs/turns/' + id + '.webp', sha256: turnSha256 });
    }
    for (const { file, sha256 } of plates) {
        const bytes = await read('art/mission-events/' + file);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, file);
    }
});

test('mission art is accounted for once and every field fighter has action paintings', async () => {
    assert.deepEqual(await receipt(), record);
    assert.equal(new Set(record.files.map(row => row.file)).size, 72);
    assert.equal(cast.length, 14);
    assert.deepEqual(batches.flatMap(batch => batch.ids).sort(), [...cast, ...forms].sort());
    for (const id of [...cast, ...forms]) {
        assert.ok(battle[id], id);
        assert.equal(Object.hasOwn(field, id), cast.includes(id), id);
    }
    for (const id of [...cast, ...places]) assert.equal(excluded.includes(id), places.includes(id), id);
});

test('portraits and mission scenes fill their squares while the battle bodies keep clear backgrounds', async () => {
    for (const [dir, ids, size] of [['portraits', [...opponents, 'holdout-chief'], 512], ['ui/missions', cards, 256]]) {
        for (const id of ids) {
            const name = dir + '/' + id;
            const data = await webp(name);
            const { width, height, hasAlpha } = await sharp(data).metadata();
            assert.deepEqual([width, height, hasAlpha], [size, size, false], name);
            if (dir === 'portraits') assert.ok(data.length >= 30_000 && data.length <= 60_000, name);
        }
    }
    for (const id of opponents) {
        const data = await webp('combat-actors/named/' + id + '-idle');
        const { height, hasAlpha } = await sharp(data).metadata();
        assert.ok(height === 148 && hasAlpha && data.length >= 5_000 && data.length <= 8 * 1024, id);
    }
    for (const id of forms) {
        const { data, info: { width, height } } = await image('combat-actors/forms/' + id);
        assert.deepEqual([width, height], [384, 384]);
        const foot = data.findLastIndex((a, i) => i % 4 === 3 && a >= 128);
        assert.equal(Math.floor(foot / (4 * width)), 369, id);
    }
});

test('the gate stays registered until it opens, and the stones never move as the rift closes', async () => {
    for (const [base, phases, size] of [['bandit-holdout', holdout, 187], ['rift-mouth', rift, 266]]) {
        const reference = await read('art/mission-events/places/' + base + '.webp');
        const expected = await sharp(reference).ensureAlpha().raw().toBuffer();
        for (const id of phases) {
            const { data, info: { width, height } } = await image('world-figures/v1/' + id);
            assert.deepEqual([width, height], [size, 190], id);
            const lastRow = data.subarray(data.length - 4 * width);
            assert.ok(lastRow.some((v, i) => i % 4 === 3 && v >= 128), id + ' lost the ground line');
            if (id === 'bandit-holdout-ruin') continue;
            let changed = 0;
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const i = 4 * (y * width + x);
                    if (!data[i + 3] && !expected[i + 3]) continue;
                    if (data.readUInt32LE(i) === expected.readUInt32LE(i)) continue;
                    const fixed = base === 'bandit-holdout' ? y >= 125 : x <= 43 || x >= 207 || y >= 148 || y <= 35;
                    if (fixed) assert.fail(id + ' moved an anchor at ' + x + ', ' + y);
                    changed++;
                }
            }
            assert.ok(changed > 1_000, id + ' has no visible change');
        }
    }
    for (const [id, target] of [['weekly-camp', 190], ['relay-post', 110], ['infiltration/exit', 192]]) {
        const name = id.includes('/') ? id : 'world-figures/v1/' + id;
        const { height, hasAlpha } = await sharp(await webp(name)).metadata();
        assert.ok(height === target && hasAlpha, name);
    }
});

test('both chalk directions fit a tile and the challenge icons survive a 22 px crop', async () => {
    const { data, info: { width, height } } = await image('infiltration/sight-mark');
    assert.deepEqual([width, height], [256, 128]);
    for (let cell = 0; cell < 2; cell++) {
        let ink = 0, direction = 0;
        for (let y = 0; y < 128; y++) {
            for (let x = 0; x < 128; x++) {
                const a = data[4 * (y * width + cell * 128 + x) + 3];
                if (!x || !y || x === 127 || y === 127) assert.equal(a, 0);
                ink += a;
                direction += (x - 63.5) * (y - 63.5) * a;
            }
        }
        assert.ok(ink > 200 * 255 && ink < 4500 * 255, 'worn chalk in cell ' + cell);
        assert.ok(cell === 0 ? direction > 0 : direction < 0, 'projected axis in cell ' + cell);
    }
    for (const id of ['bare-handed', 'unbroken']) {
        const icon = sharp(await webp('ui/game-icons/condition-' + id));
        const { width, height, hasAlpha } = await icon.metadata();
        assert.deepEqual([width, height, hasAlpha], [256, 256, true], id);
        const alpha = await icon.resize(22).extractChannel('alpha').raw().toBuffer();
        assert.ok(alpha.filter(a => a > 127).length > 80, id + ' lost its silhouette');
    }
});

test('the five loose guard views share a key and wagon scale', async () => {
    for (const side of ['s', 'se', 'e', 'ne', 'n']) {
        const bytes = await read('art-source/merchant-cart-v1/roll-guard-' + side + '.png');
        const { data, info: { width, height, channels } } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
        assert.deepEqual([height, channels], [247, 3], side);
        for (const x of [0, width - 1]) {
            for (const y of [0, height - 1]) {
                const i = (y * width + x) * 3;
                assert.deepEqual([...data.subarray(i, i + 3)], [0, 255, 0], side);
            }
        }
    }
    const { width, height, hasAlpha } = await sharp(await webp('world-figures/cart/cart-robbed')).metadata();
    assert.deepEqual([width, height, hasAlpha], [284, 284, true]);
});
