import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build, transformSync } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { packedDataExpression, packedWorldData, PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME } from './packed-world-data.mjs';
import { journeyRoadRuntimeData, sectorRuntimeData } from './sector-runtime-data.mjs';
import { packStaticCatalog, staticCatalogValue } from './pack-static-catalog.mjs';

const unpack = async source => (await import(`data:text/javascript;base64,${Buffer.from(packedWorldData(source).replace(PACKED_DATA_IMPORT, `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`)).toString('base64')}`)).default;

test('packed geometry retains every coordinate, collision cell, landmark and full cache hash', async () => {
    let saved = 0;
    for (const file of ['continuous-world-layout', 'sector-floor-layout-data']) {
        let source = readFileSync(new URL(`../../shared/${file}.json`, import.meta.url), 'utf8');
        if (file === 'sector-floor-layout-data') source = sectorRuntimeData(source);
        assert.deepEqual(await unpack(source), JSON.parse(source));
        saved += Buffer.byteLength(JSON.stringify(JSON.parse(source))) - Buffer.byteLength(packedWorldData(source));
    }
    assert(saved > 35000, `world data saves ${saved} bytes without changing the code budget`);
});

test('packing preserves every combat sheet, NPC revision and gesture joint', async () => {
    const roster = readFileSync(new URL('../../shared/cinderhold-world-models.json', import.meta.url), 'utf8');
    assert.deepEqual(await unpack(roster), JSON.parse(roster));
    for (const file of ['combat-motion', 'painted-npcs', 'post-joints']) {
        const source = readFileSync(new URL(`../src/data/${file}.json`, import.meta.url), 'utf8');
        assert.deepEqual(await unpack(source), JSON.parse(source));
    }
});

test('packing preserves district placements, border revisions, coastal uniforms and portraits', async () => {
    for (const file of ['world-repaint-art', 'world-repaint-borders']) {
        const source = readFileSync(new URL(`../src/lib/${file}.json`, import.meta.url), 'utf8');
        assert.deepEqual(await unpack(source), JSON.parse(source));
    }
    for (const [file, key] of [['components/underground/coast-cast', 'units'], ['lib/chronicle-portrait', 'mythicPortraits']]) {
        const source = readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8');
        const value = staticCatalogValue(source, key);
        assert.deepEqual(await unpack(JSON.stringify(value)), value);
    }
});

test('packing resolved actor tables keeps every story portrait, pose and scene cue', async () => {
    const file = new URL('../src/lib/vn-storywide-direction.ts', import.meta.url);
    const load = async contents => {
        const { outputFiles } = await build({
            stdin: { contents, resolveDir: fileURLToPath(new URL('.', file)), loader: 'ts' },
            bundle: true, write: false, format: 'esm', target: 'es2022',
        });
        return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
    };
    const source = readFileSync(file, 'utf8');
    const original = await load(source);
    const tables = Object.entries(original).filter(([, value]) => typeof value === 'object');
    const packed = tables.reduce((code, [key, value]) => packStaticCatalog(code, key, value), source);
    const delivered = await load(packed);
    for (const [key, value] of tables) assert.deepEqual(delivered[key], value, key);
});

test('packing preserves every story boss description, world lead and hideout', async () => {
    for (const [file, key] of [
        ['chronicle-duel', 'STORY_BOSS_LORE'],
        ['compact-world', 'WORLD_LEADS'],
        ['compact-hideouts', 'COMPACT_HIDEOUTS'],
    ]) {
        const source = readFileSync(new URL(`../../shared/${file}.ts`, import.meta.url), 'utf8');
        const value = staticCatalogValue(source, key);
        assert.deepEqual(await unpack(JSON.stringify(value)), value);
    }
});

test('delivery preserves Unicode, escapes, overlapping runs and unknown future fields', async () => {
    for (const value of [{ text: '忍者 🌊 é \\ "\n'.repeat(600), futureField: [null, false, 1.2345678901234567] }, {}, { text: 'a'.repeat(10000) }]) {
        assert.deepEqual(await unpack(JSON.stringify(value)), value);
    }
});

test('the field client receives each authored encounter and return conversation', async () => {
    const source=readFileSync(new URL('../../shared/first-pact-roads.json',import.meta.url),'utf8');
    const roads=JSON.parse(source), delivered=await unpack(journeyRoadRuntimeData(source));
    for(const [i,road] of delivered.entries()){
        assert.ok(!('returnJob' in road));
        road.returnJob=roads[i].returnJob;
        assert.ok(!('ground' in road));
        road.ground=roads[i].ground;
        for(const [j,path] of road.paths.entries()){
            assert.ok(!('name' in path));
            path.name=roads[i].paths[j].name;
        }
        for(const [j,handler] of road.handlers.entries()){
            assert.ok(!('site' in handler || 'lesson' in handler));
            Object.assign(handler,{site:roads[i].handlers[j].site,lesson:roads[i].handlers[j].lesson});
        }
    }
    assert.deepEqual(delivered,roads);
});

test('a module with an unused map table ships none of its decoding work',()=>{
    const table=packedDataExpression(JSON.stringify({landmarks:['Ropewalk','Signal Notch']}));
    const output=transformSync('const retired='+table+'; export const current=1;', {treeShaking:true,format:'esm'}).code;
    assert.doesNotMatch(output,/__unpackWorldData|JSON\.parse/);
});
