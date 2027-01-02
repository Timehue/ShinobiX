import { PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME } from './packed-world-data.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { packStaticCatalogLiteral, staticCatalogValue } from './pack-static-catalog.mjs';
import { progressionCatalogDelivery } from './progression-catalog-delivery.mjs';

function moduleUrl(source) {
    const code = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    return `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
}

// Data URLs have no directory for the progression module's relative import.
// Run both catalogs with the same real technique history used by saved pets.
const history = moduleUrl(readFileSync(new URL('../../shared/pet-element-history.ts', import.meta.url), 'utf8'));
// Vite accepts an absolute path. Node's data URL loader needs a file URL
// for every import from that module, including the shared pet decoder.
const runtimePath = JSON.stringify(fileURLToPath(PACKED_DATA_RUNTIME).replace(/\\/g, '/'));
async function moduleFrom(source) {
    return import(moduleUrl(source
        .replaceAll(`from ${runtimePath};`, `from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`)
        .replace(/(['"])\.\/pet-element-history\.js\1/g, JSON.stringify(history))));
}

test('roads retain the ordered encounter weights, NPC names, colors and dialogue after packing', async () => {
    const source = readFileSync(new URL('../../shared/wanderer-roster.ts', import.meta.url), 'utf8');
    const original = staticCatalogValue(source, 'WANDERER_ARCHETYPES');
    const { code } = progressionCatalogDelivery().transform(source, '/shared/wanderer-roster.ts');
    const parsed = ts.createSourceFile('roster.ts', code, ts.ScriptTarget.Latest, true);
    const declaration = parsed.statements.flatMap(statement =>
        ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []
    ).find(binding => binding.name.getText(parsed) === 'WANDERER_ARCHETYPES');
    const delivered = await moduleFrom(PACKED_DATA_IMPORT + '\nexport const roster = ' + declaration.initializer.getText(parsed));
    assert.deepEqual(Object.keys(delivered.roster), Object.keys(original));
    assert.deepEqual(delivered.roster, original);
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

test('packed battle attachments retain all sixteen poses, including negative offsets and wraps', async () => {
    const file = '/src/generated/pet-warfront-cast.ts';
    const source = readFileSync(new URL('..' + file, import.meta.url), 'utf8');
    const { code } = progressionCatalogDelivery().transform(source, file);
    const authored = await moduleFrom(source);
    const delivered = await moduleFrom(code);
    assert.deepEqual(delivered.WARFRONT_CAST_UV, authored.WARFRONT_CAST_UV);
    assert.deepEqual(delivered.WARFRONT_PART_UV, authored.WARFRONT_PART_UV);
    assert.deepEqual(Object.keys(delivered), Object.keys(authored));
    assert.ok(code.length < source.length / 3, 'keep the pose data compact');
    const row = [65535, 0, 32768, 1, ...Array(12).fill(65535)];
    const sample = 'export const WARFRONT_CAST_UV = {bat:' + JSON.stringify(row) + '}; export const WARFRONT_PART_UV = {};';
    const transform = text => progressionCatalogDelivery().transform(text, file).code;
    assert.deepEqual((await moduleFrom(transform(sample))).WARFRONT_CAST_UV.bat, row);
    assert.throws(() => transform(sample.replace('65535', '65536')), /unsigned UV/);
    assert.throws(() => transform(sample.replace('65535,', '')), /sixteen/);
});

test('packed kits preserve species moves and their saved instance lookup', async () => {
    const path = '/shared/pet-showdown-kits.ts';
    const source = readFileSync(new URL('../..' + path, import.meta.url), 'utf8');
    const { code } = progressionCatalogDelivery().transform(source, path);
    const delivered = await moduleFrom(code);
    for (const [id, kit] of Object.entries(staticCatalogValue(source, 'SHOWDOWN_KIT_OVERRIDES'))) {
        assert.deepEqual(delivered.showdownKitFor(id), kit);
        assert.deepEqual(delivered.showdownKitFor(id + '-1799200000000'), kit);
    }
});

test('delivery keeps depths to the hundredth and preserves missing landing points', async () => {
    const transform = text => progressionCatalogDelivery().transform(text, '/src/generated/pet-windup-bounds.ts').code;
    const input = `
        export const PET_WINDUP_BOUNDS = { crane: [0, 0.29], seal: [2.55, 2.56] };
        export const PET_CONTACT_DEPTH = { seal: [655.35, 1.24, 2] };
        export const PET_RUSH_OUTLINE = { crane: [7.1], seal: [8.1, 4] };
        export const retained = "checked";
    `;
    assert.deepEqual({ ...await moduleFrom(transform(input)) }, { ...await moduleFrom(input) });
    for (const invalid of ['-0.01', '655.36', '1.001']) {
        assert.throws(() => transform(input.replace('655.35', invalid)), /cannot be represented exactly/);
    }
    assert.throws(() => transform(input.replace('[655.35, 1.24, 2]', '[]')), /Invalid measurements/);
    assert.throws(() => transform(input.replace('crane: [7.1]', 'eagle: [7.1]')), /Unexpected companion order/);
});

test('cast delivery keeps the absent landmark distinct from vertex zero on both meshes', async () => {
    const transform = text => progressionCatalogDelivery().transform(text, '/src/generated/pet-cast-sockets.ts').code;
    const input = 'export const PET_CAST_SOCKETS = { seal: [[65534, 0, 255, 256, 3, 9, -1, 12], [15, 5, 0, -1, 2, 7, 3, -1]] };';
    assert.deepEqual((await moduleFrom(transform(input))).PET_CAST_SOCKETS, (await moduleFrom(input)).PET_CAST_SOCKETS);
    for (const invalid of ['-2', '65535', '12.2']) {
        assert.throws(() => transform(input.replace('65534', invalid)), /Invalid cast measurement/);
    }
    assert.throws(() => transform(input.replace('5, 0, -1,', '5, 0,')), /two sets of eight/);
    assert.throws(() => transform(input.replace(', [15, 5, 0, -1, 2, 7, 3, -1]', '')), /two sets of eight/);
});

test('measurement orders preserve custom ids, gaps and deliberate reorderings', async () => {
    for (const ids of [
        ['rare-0', 'rare-2'],
        ['rare-2', 'rare-0', 'rare-1'],
        ['starter-lightning', 'starter-lightning-r'],
        ['rare-0', 'other', 'rare-1'],
    ]) {
        const expected = Object.fromEntries(ids.map((id, i) => [id, [i, 22]]));
        const source = 'export const PET_FIELD_STRIKES = ' + JSON.stringify(expected) + ';';
        const { code } = progressionCatalogDelivery().transform(source, '/src/generated/pet-field-strikes.ts');
        const { PET_FIELD_STRIKES } = await moduleFrom(code);
        assert.deepEqual(Object.entries(PET_FIELD_STRIKES), Object.entries(expected));
    }
});

test('packed companion data retains every portrait URL, motion clock, framing and former affinity', async () => {
    for (const [path, fields] of [
        ['/src/lib/pet-portrait-assets.generated.ts', ['PET_SCENIC_PORTRAITS']],
        ['/src/generated/pet-preview-fit.ts', ['PET_PREVIEW_FIT']],
        ['/src/generated/pet-cast-sockets.ts', ['PET_CAST_SOCKETS']],
        ['/src/generated/pet-landing-range.ts', ['PET_LANDING_RANGE']],
        ['/src/generated/pet-pose-cast.ts', ['PET_IDLE_MOUTH']],
        ['/src/generated/pet-windup-bounds.ts', ['PET_WINDUP_BOUNDS', 'PET_CONTACT_DEPTH', 'PET_RUSH_OUTLINE']],
        ['/src/data/pet-elements.ts', ['petElementByName']],
        ['/src/generated/pet-travel.ts', ['PET_TRAVEL_MS', 'PET_FIELD_CONTACTS', 'PET_PAINT_REVISION']],
        ['/src/generated/pet-field-strikes.ts', ['PET_FIELD_STRIKES']],
        ['/src/generated/pet-atlas-pivots.ts', ['PET_ATLAS_PIVOTS']],
        ['/shared/pet-element-history.ts', ['names', 'original', 'formerArts']],
    ]) {
        const input = path.startsWith('/shared/') ? '../..' + path : '..' + path;
        const expose = path.startsWith('/shared/') ? '\nexport { names, original, formerArts };' : '';
        const source = readFileSync(new URL(input, import.meta.url), 'utf8');
        const { code } = progressionCatalogDelivery().transform(source, path);
        const original = await moduleFrom(source + expose);
        const delivered = await moduleFrom(code + expose);
        assert(code.includes(PACKED_DATA_IMPORT));
        assert(code.length < source.length, path);
        for (const name of fields) {
            assert.ok(original[name]);
            assert.deepEqual(Object.keys(delivered[name]), Object.keys(original[name]), name + ' key order');
            assert.deepEqual(delivered[name], original[name], name);
        }
    }
});
