import { PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME } from './packed-world-data.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { packStaticCatalogLiteral, staticCatalogValue } from './pack-static-catalog.mjs';
import { paintedDistrictData } from './painted-district-data.mjs';
import { progressionCatalogDelivery } from './progression-catalog-delivery.mjs';

async function moduleFrom(source) {
    const code = ts.transpileModule(source.replace(PACKED_DATA_IMPORT, `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

async function deliveredCatalog(source, file, name) {
    const { code } = progressionCatalogDelivery().transform(source, file);
    const parsed = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const declaration = parsed.statements.flatMap(statement =>
        ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []
    ).find(binding => binding.name.getText(parsed) === name);
    const delivered = await moduleFrom(PACKED_DATA_IMPORT + '\nexport const catalog = ' + declaration.initializer.getText(parsed));
    return delivered.catalog;
}

test('packed pet lessons retain all pages, requirements and tips', async () => {
    const source = readFileSync(new URL('../src/lib/pet-tutorial.ts', import.meta.url), 'utf8');
    const delivered = await deliveredCatalog(source, '/src/lib/pet-tutorial.ts', 'PET_TUTORIAL_LESSONS');
    assert.deepEqual(delivered, staticCatalogValue(source, 'PET_TUTORIAL_LESSONS'));
});

test('roads retain the ordered encounter weights, NPC names, colors and dialogue after packing', async () => {
    const source = readFileSync(new URL('../../shared/wanderer-roster.ts', import.meta.url), 'utf8');
    const original = staticCatalogValue(source, 'WANDERER_ARCHETYPES');
    const delivered = await deliveredCatalog(source, '/shared/wanderer-roster.ts', 'WANDERER_ARCHETYPES');
    assert.deepEqual(Object.keys(delivered), Object.keys(original));
    assert.deepEqual(delivered, original);
});

test('packed progression retains every species, unlock boundary, mastery and authored override', async () => {
    const source = readFileSync(new URL('../../shared/pet-ability-progression.ts', import.meta.url), 'utf8');
    const packed = progressionCatalogDelivery().transform(source, '/shared/pet-ability-progression.ts').code;
    const before = await moduleFrom(source);
    const after = await moduleFrom(packed);
    const definitions = staticCatalogValue(source, 'SPECIES_ABILITIES');
    assert.equal(Object.keys(definitions).length, 161);
    assert.deepEqual(after.PET_ABILITY_SPECIES_IDS, before.PET_ABILITY_SPECIES_IDS);
    for (const [id, definition] of Object.entries(definitions)) {
        for (const level of [1, 4, 5, 9, 10, 19, 20, 29, 30, 49, 50, 74, 75, 100]) {
            for (const abilities of [undefined, Object.values(definition.moves), ...(definition.overrideMoves ? [Object.values(definition.overrideMoves)] : [])]) {
                const input = { templateId: id, level, ...(abilities ? { abilities } : {}) };
                assert.deepEqual(after.resolvePetAbilityProgression(input), before.resolvePetAbilityProgression(input), `${id} at ${level}`);
            }
            const input = { templateId: id, level, abilities: [
                { id: 'fire-strike', name: 'Fire Strike', kind: 'damage', power: 85 },
                { id: 'mend', name: 'Mend', kind: 'heal', power: 0, cooldown: 2 },
                { id: id + '-signature', name: 'Final Art', kind: 'damage', power: 100, signature: true },
            ] };
            for (const ruleset of ['progression', 'competitive-tactics']) {
                const options = { abilitySource: 'tactics', ruleset };
                assert.deepEqual(after.resolvePetAbilityProgression(input, options), before.resolvePetAbilityProgression(input, options));
            }
        }
    }
    assert(packed.length < source.length - 85000, 'both app and worker avoid the repeated full literal');
});

test('packed URL registries preserve all paths, Unicode and frozen lookup contracts', async () => {
    const source = readFileSync(new URL('../../shared/chronicle-painted-art.ts', import.meta.url), 'utf8');
    const packed = progressionCatalogDelivery().transform(source, '/shared/chronicle-painted-art.ts').code;
    const before = await moduleFrom(source);
    const after = await moduleFrom(packed);
    for (const name of ['CHRONICLE_PAINTED_ART', 'CHRONICLE_PAINTED_FIGURES']) {
        assert.deepEqual(after[name], before[name]);
        assert(Object.isFrozen(after[name]));
    }
    assert(packed.length < source.length - 35000);
    const fixture = 'export const catalog = Object.freeze({text:"\u96ea\u00e9\\n\\\"", cooldown:0, currentCooldown:3, signature:true, future:{enabled:false,value:null}, delta:-1});';
    const result = await moduleFrom(packStaticCatalogLiteral(fixture, 'catalog'));
    assert.deepEqual(result.catalog, (await moduleFrom(fixture)).catalog);
    assert(Object.isFrozen(result.catalog));
});

test('portrait delivery preserves all versioned paths with both generated table formats', async () => {
    const file = '/src/lib/pet-portrait-assets.generated.ts';
    const source = readFileSync(new URL('..' + file, import.meta.url), 'utf8');
    const catalog = progressionCatalogDelivery();
    const full = 'export const PET_SCENIC_PORTRAITS = {moss: "/pet-portraits/shinobi-v1/moss.webp?v=1"};';
    const compact = `const revisions = {moss: "1"};
        export const PET_SCENIC_PORTRAITS = Object.fromEntries(Object.entries(revisions)
            .map(([id, rev]) => [id, "/pet-portraits/shinobi-v1/" + id + ".webp?v=" + rev]));`;
    for (const input of [source, full, compact]) {
        const original = (await moduleFrom(input)).PET_SCENIC_PORTRAITS;
        const packed = catalog.transform(input, file).code;
        assert.ok(packed.includes(PACKED_DATA_IMPORT));
        assert.deepEqual((await moduleFrom(packed)).PET_SCENIC_PORTRAITS, original);
        if (input === source) {
            assert.equal(Object.keys(original).length, 161);
            for (const [id, url] of Object.entries(original)) {
                assert.ok(url.startsWith('/pet-portraits/shinobi-v1/' + id + '.webp?v='));
                assert.match(url, /\?v=[0-9a-f]{12}$/);
            }
        }
    }
    assert.throws(() => catalog.transform('const revisions = getRevisions();', file), /Non-literal/);
});

test('delivered companion skins retain each model repair revision', async () => {
    const source = readFileSync(new URL('../src/generated/pet-skin-repair-revisions.ts', import.meta.url), 'utf8');
    const original = await moduleFrom(source);
    const packed = await moduleFrom(packStaticCatalogLiteral(source, 'PET_SKIN_REPAIR_REVISIONS'));
    assert.deepEqual(packed.PET_SKIN_REPAIR_REVISIONS, original.PET_SKIN_REPAIR_REVISIONS);
});

test('packed battle model rows retain every model URL and triangle count', async () => {
    const source = readFileSync(new URL('../src/generated/pet-warfront-lod-manifest.ts', import.meta.url), 'utf8');
    const original = await moduleFrom(source);
    const packed = await moduleFrom(packStaticCatalogLiteral(source, 'modelRows'));
    assert.deepEqual(packed.WARFRONT_PET_LOD_MANIFEST, original.WARFRONT_PET_LOD_MANIFEST);
});

test('literal packing refuses executable expressions and leaves unrelated modules alone', () => {
    assert.throws(() => staticCatalogValue('const data = {get value(){return 1}};', 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('const data = execute();', 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('const shared = {}; const data = {shared};', 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('const shared = {}; const data = {shared:shared};', 'data'), /Non-literal/);
    assert.deepEqual(staticCatalogValue('const art = {a:"x.webp", n:[1]}; const data = {value:art.a};', 'data'), { value: 'x.webp' });
    for (const source of ['const art = {a:"x"}; const data = {value:art.b};', 'const art = {n:[1]}; const data = {value:art.n};', 'let art = {a:"x"}; const data = {value:art.a};', 'const data = {value:art.a}; const art = {a:"x"};']) assert.throws(() => staticCatalogValue(source, 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('let mutable = "before"; const data = {value:mutable};', 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('const executable = execute(); const data = {value:executable};', 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('const data = {value:future}; const future = "later";', 'data'), /Non-literal/);
    assert.throws(() => staticCatalogValue('const data = {value:future}, future = "later";', 'data'), /Non-literal/);
    assert.equal(progressionCatalogDelivery().transform('const value = 1;', '/shared/other.ts'), undefined);
});

test('packed Chronicle expansion preserves every common, stat, element and lore line', async () => {
    const source = readFileSync(new URL('../../shared/chronicle-expansion-monsters.ts', import.meta.url), 'utf8');
    const packed = progressionCatalogDelivery().transform(source, 'C:\\project\\shared\\chronicle-expansion-monsters.ts?build').code;
    const before = (await moduleFrom(source)).CHRONICLE_COMMON_EXPANSION;
    const after = (await moduleFrom(packed)).CHRONICLE_COMMON_EXPANSION;
    assert.equal(before.length, 30);
    assert.deepEqual(after, before);
    assert.deepEqual(after.map(card => card.id), before.map(card => card.id));
    assert.equal(Object.isFrozen(after), Object.isFrozen(before));
    assert(packed.length < source.length - 5000, 'lossless delivery must recover meaningful runtime space');
    assert.equal(readFileSync(new URL('../../shared/chronicle-expansion-monsters.ts', import.meta.url), 'utf8'), source);
});

test('world catalog delivery retains every card, reviewed effect and reckoning', async () => {
    for (const [relative, name] of [
        ['../../shared/tile-cards.ts', 'shinobiTileCards'],
        ['../../shared/chronicle-duel.ts', 'REVIEWED_MONSTER_EFFECTS'],
        ['../src/data/story-reckonings.ts', 'storyReckonings'],
    ]) {
        const source = readFileSync(new URL(relative, import.meta.url), 'utf8');
        const parsed = ts.createSourceFile('catalog.ts', source, ts.ScriptTarget.Latest, true);
        const declaration = parsed.statements.flatMap(statement => ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [])
            .find(binding => binding.name.getText(parsed) === name);
        const isolated = `export const ${name} = ${declaration.initializer.getText(parsed)};`;
        const original = (await moduleFrom(isolated))[name];
        const packed = progressionCatalogDelivery().transform(isolated, relative.replace('../../shared/', '/shared/').replace('../src/', '/src/')).code;
        const delivered = (await moduleFrom(packed))[name];
        assert.deepEqual(delivered, original);
        assert.equal(Object.isFrozen(delivered), Object.isFrozen(original));
        assert.deepEqual(Object.keys(delivered), Object.keys(original));
        assert.deepEqual(staticCatalogValue(source, name), original);
        assert(packed.length < isolated.length - 6000);
    }
});

test('packed village rosters retain all playable definitions and their order', async () => {
    const source = readFileSync(new URL('../../shared/chronicle-village-monsters.ts', import.meta.url), 'utf8');
    const built = progressionCatalogDelivery().transform(source, '/shared/chronicle-village-monsters.ts').code;
    const original = (await moduleFrom(source)).CHRONICLE_VILLAGE_MONSTERS;
    assert.equal(original.length, 100);
    assert.deepEqual((await moduleFrom(built)).CHRONICLE_VILLAGE_MONSTERS, original);
});

test('packed lazy story and clan catalogs retain every identity, price, reward, limit and row order', async () => {
    for (const [file, name] of [
        ['story-card-sources.ts', 'CHRONICLE_STORY_SOURCES'],
        ['clan-exchange-catalog.ts', 'CLAN_EXCHANGE_ITEMS'],
    ]) {
        const source = readFileSync(new URL(`../../shared/${file}`, import.meta.url), 'utf8');
        const original = await moduleFrom(source);
        const packed = progressionCatalogDelivery().transform(source, `/shared/${file}`).code;
        const delivered = await moduleFrom(packed);
        assert.deepEqual(delivered[name], original[name]);
        assert.deepEqual(Object.keys(delivered), Object.keys(original));
        assert(packed.length < source.length - 1500, 'repeated static keys stay compact');
    }
});

test('pet identities and legacy technique rows pack exactly with safe scalar constants', async () => {
    for (const [relative, name, minimum] of [
        ['../../shared/pet-tactics-catalog.ts', 'PET_TACTICS_IDENTITIES', 4500],
        ['../../shared/pet-tactics-kits.ts', 'PET_TACTICS_KITS', 2000],
        ['../src/data/legacy-jutsu.ts', 'ROWS', 32000],
    ]) {
        const source = readFileSync(new URL(relative, import.meta.url), 'utf8');
        const value = staticCatalogValue(source, name);
        const parsed = ts.createSourceFile('catalog.ts', source, ts.ScriptTarget.Latest, true);
        const declaration = parsed.statements.flatMap(statement => ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [])
            .find(binding => binding.name.getText(parsed) === name);
        const isolated = `const S = "S Rank"; const A = "A Rank"; export const ${name} = ${declaration.initializer.getText(parsed)};`;
        const packed = packStaticCatalogLiteral(isolated, name);
        const original = (await moduleFrom(isolated))[name];
        assert.deepEqual(value, original, 'AST reading agrees with the original literal execution');
        assert.deepEqual((await moduleFrom(packed))[name], original);
        assert(isolated.length - packed.length > minimum);
        const transformed = progressionCatalogDelivery().transform(source, relative.replace('../src/', '/src/').replace('../../shared/', '/shared/'));
        assert.ok(transformed?.code.includes(PACKED_DATA_IMPORT));
        assert.ok(transformed.code.includes('__unpackWorldData('));
    }
    const source = 'const fixed = "S Rank"; const alias = fixed; export const data = [{rank:alias, cooldown:0, signature:false}];';
    assert.deepEqual((await moduleFrom(packStaticCatalogLiteral(source, 'data'))).data, (await moduleFrom(source)).data);
});

test('each lazy table has just one packing step in the production transform order', () => {
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    const tables = staticCatalogValue(config, 'STATIC_LITERAL_TABLES');
    // The production lookup uses find(). A second entry for a file is unreachable.
    assert.equal(new Set(tables.map(([file]) => file)).size, tables.length, 'group all tables from a file in one entry');
    for (const [file, names] of tables) assert.equal(new Set(names).size, names.length, file);
    const districts = paintedDistrictData();
    const delivery = progressionCatalogDelivery();
    for (const [file, names] of tables) {
        const base = file.startsWith('/shared/') ? '../..' : '..';
        const source = readFileSync(new URL(base + file, import.meta.url), 'utf8');
        assert.equal(districts.transform(source, file), undefined, `${file} is already delivered as a painted district`);
        if (!delivery.transform(source, file)) continue;
        const packed = names.reduce((code, name) => packStaticCatalogLiteral(code, name), source);
        assert.doesNotThrow(() => delivery.transform(packed, file), file);
    }
});
