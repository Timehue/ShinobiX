import { PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME } from './packed-world-data.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { CHRONICLE_LEGACY_SOURCES } from '../../shared/legacy-card-sources';
import { hollowRifts, hollowRiftById } from '../src/data/hollow-rifts';
import { CARAVAN_EVENTS } from '../../shared/sunscar/caravan-events';
import { ECHOES_OPPONENTS } from '../src/data/echoes-of-war';
import { packStaticCatalog } from './pack-static-catalog.mjs';

test('packed lazy catalogs preserve all content, identifiers, functions and future fields', async () => {
    for (const [path, name, value] of [
        ['../../shared/legacy-card-sources.ts', 'CHRONICLE_LEGACY_SOURCES', CHRONICLE_LEGACY_SOURCES],
        ['../src/data/hollow-rifts.ts', 'hollowRifts', hollowRifts],
        ['../../shared/sunscar/caravan-events.ts', 'CARAVAN_EVENTS', CARAVAN_EVENTS],
        ['../src/data/echoes-of-war.ts', 'ECHOES_OPPONENTS', ECHOES_OPPONENTS],
    ] as const) {
        const source = readFileSync(new URL(path, import.meta.url), 'utf8');
        const delivered = packStaticCatalog(source, name, value);
        const code = ts.transpileModule(delivered.replace(PACKED_DATA_IMPORT, `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
        const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
        assert.deepEqual(module[name], value);
        if (name === 'hollowRifts') {
            for (const rift of hollowRifts) assert.deepEqual(module.hollowRiftById(rift.id), hollowRiftById(rift.id));
            assert.equal(module.hollowRiftById('missing'), null);
        }
        assert.equal(readFileSync(new URL(path, import.meta.url), 'utf8'), source);
    }
    assert.throws(() => packStaticCatalog('const other = [];', 'missing', []), /Missing static catalog/);
});

test('the installed 3D renderer initializes from byte-identical packed shaders', async () => {
    const entry = new URL(import.meta.resolve('three'));
    const { ShaderChunk, ShaderLib } = await import('three');
    assert.match(entry.pathname, /\/three\/build\/three\.module\.js$/);
    const source = readFileSync(entry, 'utf8');
    const code = packStaticCatalog(source, 'ShaderChunk', ShaderChunk)
        .replace(PACKED_DATA_IMPORT, `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`)
        .replaceAll("'./three.core.js'", JSON.stringify(new URL('./three.core.js', entry).href));
    const delivered = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    assert.deepEqual(delivered.ShaderChunk, ShaderChunk);
    assert.deepEqual(Object.keys(delivered.ShaderChunk), Object.keys(ShaderChunk));
    for (const [key, material] of Object.entries(ShaderLib)) {
        assert.equal(delivered.ShaderLib[key].vertexShader, material.vertexShader);
        assert.equal(delivered.ShaderLib[key].fragmentShader, material.fragmentShader);
    }
});
