import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build, transformSync } from 'esbuild';
import ts from 'typescript';
import { packStaticCatalog, packStaticCatalogLiteral, staticCatalogValue } from './pack-static-catalog.mjs';
import { progressionCatalogDelivery } from './progression-catalog-delivery.mjs';

async function moduleFrom(source, file) {
    const result = await build({
        stdin: { contents: source, resolveDir: dirname(file), sourcefile: file, loader: 'ts' },
        bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022',
    });
    return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}

test('release packing preserves the full literal sound catalog including native battle cues', async () => {
    const file = fileURLToPath(new URL('../src/lib/game-audio.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    const cues = staticCatalogValue(source, 'SFX_DEFINITIONS');
    const packed = packStaticCatalogLiteral(source, 'SFX_DEFINITIONS');
    const delivered = await moduleFrom(packed + '\nexport { SFX_DEFINITIONS };', file);
    assert.deepEqual(delivered.SFX_DEFINITIONS, cues);
    assert.equal(cues['arena-wing'].group, 'duel');
    assert.equal(cues['arena-land'].path, '/sfx/production/arena-land.wav');
});

test('compact pet kits keep the original mechanics, elements and named signatures', async () => {
    const file = fileURLToPath(new URL('../src/lib/pet-balance.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    const fields = ['elementalSpecialByRarityElement', 'signatureByRarityElement', 'flagshipSignatureByName',
        'ARCHETYPE_KIT', 'mythicMechByName'];
    const expose = '\nexport { ' + fields.join(', ') + ' };';
    const { code } = progressionCatalogDelivery().transform(source, file);
    const before = await moduleFrom(source + expose, file);
    const after = await moduleFrom(code + expose, file);
    for (const name of fields) {
        assert.deepEqual(after[name], before[name], name);
        assert.equal(JSON.stringify(after[name]), JSON.stringify(before[name]), name + ' entry order');
    }
    for (const [rarity, elements] of Object.entries(before.signatureByRarityElement)) {
        for (const element of Object.keys(elements)) {
            assert.deepEqual(after.elementalSpecialFor(element, rarity), before.elementalSpecialFor(element, rarity));
            assert.deepEqual(after.signatureMoveFor(element, rarity), before.signatureMoveFor(element, rarity));
            for (const name of Object.keys(before.flagshipSignatureByName)) {
                assert.deepEqual(after.signatureMoveFor(element, rarity, name), before.signatureMoveFor(element, rarity, name));
            }
        }
    }
    for (const name of Object.keys(before.mythicMechByName)) {
        assert.deepEqual(after.mythicSignatureMechanic(name), before.mythicSignatureMechanic(name));
    }
    const bytes = value => Buffer.byteLength(transformSync(value, { loader: 'ts', minify: true }).code);
    assert.ok(bytes(code) < bytes(source));
});

test('the production pet measurement transform preserves the movement bounds and individual lift values', async () => {
    const file = fileURLToPath(new URL('../src/generated/pet-windup-bounds.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    const packed = progressionCatalogDelivery().transform(source, file).code;
    const original = await moduleFrom(source, file);
    const delivered = await moduleFrom(packed, file);
    for (const key of ['PET_WINDUP_BOUNDS', 'PET_CONTACT_DEPTH', 'PET_RUSH_OUTLINE', 'PET_RUSH_LIFT']) {
        assert.ok(original[key], key);
        assert.deepEqual(delivered[key], original[key], key);
        assert.deepEqual(Object.keys(delivered[key]), Object.keys(original[key]), key);
    }
});

test('the shared pet decoder preserves field contact omissions, atlas pivots, strikes and preview scale', async () => {
    for (const name of ['pet-travel', 'pet-field-strikes', 'pet-atlas-pivots', 'pet-preview-fit']) {
        const file = fileURLToPath(new URL(`../src/generated/${name}.ts`, import.meta.url));
        const source = readFileSync(file, 'utf8');
        const code = progressionCatalogDelivery().transform(source, file).code;
        assert.match(code, /unpackPetMeasurements/);
        const original = await moduleFrom(source, file);
        const delivered = await moduleFrom(code, file);
        assert.deepEqual(Object.keys(delivered), Object.keys(original));
        for (const key of Object.keys(original)) {
            assert.deepEqual(delivered[key], original[key], key);
            assert.deepEqual(Object.keys(delivered[key]), Object.keys(original[key]), key);
        }
    }
});

test('on-demand field notes, map plates and ordered epilogues survive release delivery exactly', async () => {
    for (const [module, keys] of [
        ['data/pet-field-notes', ['PET_FIELD_NOTES']],
        ['data/story-epilogues', ['storyEpiloguesByVillage']],
        ['screens/first-pact/journey-room-paint', ['paintedRooms', 'frontierPlates', 'roadPlates']],
    ]) {
        const file = fileURLToPath(new URL(`../src/${module}.ts`, import.meta.url));
        const source = readFileSync(file, 'utf8');
        const packed = keys.reduce((code, key) => packStaticCatalogLiteral(code, key), source);
        const before = await moduleFrom(source, file), after = await moduleFrom(packed, file);
        for (const key of keys) {
            assert.ok(before[key], key);
            assert.deepEqual(after[key], before[key], key);
            assert.equal(JSON.stringify(after[key]), JSON.stringify(before[key]), key + ' traversal order');
        }
    }
});

test('release packing preserves pet directions and every optional caravan action in order', async () => {
    const path = fileURLToPath(new URL('../src/lib/pet-arena-style.ts', import.meta.url));
    const original = readFileSync(path, 'utf8');
    const before = await moduleFrom(original, path);
    const compact = await moduleFrom(packStaticCatalogLiteral(original, 'directions'), path);
    for (const id of Object.keys(staticCatalogValue(original, 'directions'))) {
        assert.deepEqual(compact.petArenaStyle(id), before.petArenaStyle(id), id);
    }
    const eventPath = fileURLToPath(new URL('../../shared/sunscar/caravan-events.ts', import.meta.url));
    const source = readFileSync(eventPath, 'utf8');
    const library = await moduleFrom(source, eventPath);
    const delivered = await moduleFrom(packStaticCatalog(source, 'CARAVAN_EVENTS', library.CARAVAN_EVENTS), eventPath);
    assert.deepEqual(delivered.CARAVAN_EVENTS, library.CARAVAN_EVENTS);
    assert.equal(JSON.stringify(delivered.CARAVAN_EVENTS), JSON.stringify(library.CARAVAN_EVENTS));
    for (const event of library.CARAVAN_EVENTS) assert.deepEqual(delivered.caravanEvent(event.id), event);
});

test('the delivered pet revision map preserves every override and final asset key', async () => {
    const file = fileURLToPath(new URL('../src/lib/pet-proper-animation-assets.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    const original = await moduleFrom(source, file);
    const { code } = progressionCatalogDelivery(undefined, undefined, original.REPAIRED_RIG_REVISIONS).transform(source, file);
    const packed = await moduleFrom(code, file);
    assert.equal(Object.keys(original.PET_RIG_REPAIR_REVISIONS).length, 161);
    assert.deepEqual(Object.keys(packed), Object.keys(original));
    for (const name of Object.keys(original)) {
        assert.deepEqual(packed[name], original[name], name);
        assert.equal(Object.isFrozen(packed[name]), Object.isFrozen(original[name]), name);
    }
    assert.ok(code.length < source.length - 3000);
});

test('packed room layouts preserve every door, tile, resident and dialogue line', async () => {
    const file = fileURLToPath(new URL('../src/lib/first-pact-interiors.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    const original = await moduleFrom(source, file);
    const packed = await moduleFrom(packStaticCatalogLiteral(source, 'FIRST_PACT_INTERIORS'), file);
    assert.deepEqual(packed.FIRST_PACT_INTERIORS, original.FIRST_PACT_INTERIORS);
});

test('compact map delivery preserves roads, standing tiles, gathering sites and find descriptions', async () => {
    for (const [path, names] of [
        ['../../shared/coast-resource-nodes.ts', ['placements']],
        ['../../shared/sector-geo.ts', ['SECTOR_PLACES']],
        ['../../shared/sector-links.ts', ['SECTOR_POINTS', 'SECTOR_ROAD_PAIRS']],
        ['../../shared/sector-life-standing.ts', ['LIFE_STANDING_CODES']],
        ['../../shared/gear-step-names.ts', ['GEAR_STEP_NAMES']],
        ['../../shared/gear-step-art-ready.ts', ['GEAR_STEP_ART_READY']],
        ['../src/data/starter-pets.ts', ['STARTER_PETS']],
        ['../../shared/resource-node-terrain.ts', ['RESOURCE_MEADOW_TILES', 'RESOURCE_ROCK_TILES']],
        ['../src/lib/gathering-vn.ts', ['FIND_SCENES']],
        ['../../shared/compact-hideouts.ts', ['COMPACT_HIDEOUTS']],
        ['../../shared/compact-case.ts', ['COMPACT_LEADS']],
    ]) {
        const file = fileURLToPath(new URL(path, import.meta.url));
        const source = readFileSync(file, 'utf8');
        const before = await moduleFrom(source, file);
        const after = await moduleFrom(names.reduce((text, name) => packStaticCatalogLiteral(text, name), source), file);
        for (const [key, value] of Object.entries(before)) {
            if (typeof value !== 'function') assert.deepEqual(after[key], value, path + '/' + key);
        }
    }
});

test('packed fieldwork catalogs preserve outpost guidance, professions and NPC choices', async () => {
    for (const [path, name] of [
        ['components/OutpostResourcePanel.tsx', 'PANEL'],
        ['data/professions.ts', 'PROFESSION_INFO'],
        ['lib/hunt-encounter.ts', 'SIGNS'],
        ['lib/wanderers.ts', 'WANDERER_QUEST_CATALOG'],
    ]) {
        const file = fileURLToPath(new URL('../src/' + path, import.meta.url));
        const tree = ts.createSourceFile(path, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        const declarations = tree.statements.filter(ts.isVariableStatement).flatMap(s => [...s.declarationList.declarations]);
        const binding = declarations.find(d => d.name.getText(tree) === name);
        assert.ok(binding?.initializer, path);
        const constants = declarations.filter(d => d.initializer && ts.isStringLiteral(d.initializer))
            .map(d => 'const ' + d.getText(tree) + ';');
        const source = [...constants, `export const ${name} = ${binding.initializer.getText(tree)};`].join('\n');
        const original = await moduleFrom(source, file);
        const packed = await moduleFrom(packStaticCatalogLiteral(source, name), file);
        assert.deepEqual(packed[name], original[name], path);
    }
});

test('companion descriptions and mythic kits retain the exact pool and move order after packing', async () => {
    const file = fileURLToPath(new URL('../src/data/pet-pool.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    const { rawPetPool } = await moduleFrom(source, file);
    const packed = progressionCatalogDelivery(undefined, rawPetPool).transform(source, file).code;
    const shipped = (await moduleFrom(packed, file)).rawPetPool;
    assert.deepEqual(shipped, rawPetPool);
    const mythics = staticCatalogValue(source, 'mythicTemplates');
    const expected = rawPetPool.filter(pet => pet.rarity === 'mythic');
    assert.ok(expected.length > 0);
    assert.deepEqual(mythics.map(pet => pet.id), expected.map(pet => pet.id));
    assert.ok(packed.length < source.length);
});

test('on-demand catalog delivery retains lessons, rumors, portrait and model URLs, and row order', async () => {
    for (const name of ['lib/pet-tutorial', 'lib/legacy-rumors', 'lib/pet-portrait-assets.generated', 'generated/pet-warfront-lod-manifest']) {
        const file = fileURLToPath(new URL(`../src/${name}.ts`, import.meta.url));
        const source = readFileSync(file, 'utf8');
        const transformed = progressionCatalogDelivery().transform(source, file).code;
        const before = await moduleFrom(source, file);
        const after = await moduleFrom(transformed, file);
        assert.deepEqual(Object.keys(after), Object.keys(before), name);
        for (const [key, value] of Object.entries(before)) {
            if (typeof value === 'function') continue;
            assert.deepEqual(after[key], value, `${name}/${key}`);
            assert.equal(Object.isFrozen(after[key]), Object.isFrozen(value), `${name}/${key}: freezing`);
        }
        if (name === 'lib/pet-tutorial') {
            for (const level of [1, 10, 50, 100]) for (const count of [0, 1, 3]) {
                const character = { level, pets: Array.from({ length: count }, () => ({})) };
                assert.deepEqual(after.nextPetTutorialLesson(character), before.nextPetTutorialLesson(character));
                for (const lesson of before.PET_TUTORIAL_LESSONS) {
                    assert.equal(after.petTutorialLessonAvailable(lesson, character), before.petTutorialLessonAvailable(lesson, character));
                    assert.deepEqual(after.completePetTutorialLesson({}, lesson.id), before.completePetTutorialLesson({}, lesson.id));
                }
            }
        }
        if (name === 'lib/legacy-rumors') {
            for (const category of [...before.RUMOR_CATEGORIES, 'unknown', undefined]) {
                assert.deepEqual(after.rumorArc(category), before.rumorArc(category));
                for (const level of [1, 10, 20, 30, 40, 45, 100]) for (const playerName of ['', 'Maple', 'River']) {
                    for (const tier of ['stirring', 'taking shape', 'strong', 'dominant']) {
                        const options = { playerName, tier };
                        assert.equal(after.rumorForCategory(category, level, options), before.rumorForCategory(category, level, options));
                    }
                }
            }
        }
    }
});

test('eager technique descriptions remain exact while using the smaller gzip representation', async () => {
    const file = fileURLToPath(new URL('../src/data/jutsu.ts', import.meta.url));
    const source = readFileSync(file, 'utf8');
    assert.equal(progressionCatalogDelivery().transform(source, file), undefined);
    const value = staticCatalogValue(source, 'nonBloodlineFlavor');
    const literal = `export const flavor = ${JSON.stringify(value)};`;
    const packed = packStaticCatalogLiteral(literal, 'flavor');
    assert.deepEqual((await moduleFrom(packed, file)).flavor, (await moduleFrom(literal, file)).flavor);
    const bytes = code => gzipSync(transformSync(code, { minify: true }).code, { level: 9 }).length;
    const shipped = bytes(literal);
    assert.ok(shipped <= 2900, 'eager technique descriptions must fit the shipped gzip budget');
    assert.ok(shipped < bytes(packed), 'eager prose should use the smaller gzip representation');
});
