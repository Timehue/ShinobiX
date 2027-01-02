import { PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME } from './packed-world-data.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { CHRONICLE_LEGACY_SOURCES } from '../../shared/legacy-card-sources';
import { CARAVAN_ENCOUNTERS, caravanEncounter } from '../src/lib/caravan-encounters';
import { hollowRifts, hollowRiftById } from '../src/data/hollow-rifts';
import { CARAVAN_EVENTS } from '../../shared/sunscar/caravan-events';
import { ECHOES_OPPONENTS } from '../src/data/echoes-of-war';
import { packStaticCatalog, packStaticCatalogLiteral } from './pack-static-catalog.mjs';

test('packed lazy catalogs preserve all content, identifiers, functions and future fields', async () => {
    for (const [path, name, value] of [
        ['../../shared/legacy-card-sources.ts', 'CHRONICLE_LEGACY_SOURCES', CHRONICLE_LEGACY_SOURCES],
        ['../src/data/hollow-rifts.ts', 'hollowRifts', hollowRifts],
        ['../src/lib/caravan-encounters.ts', 'CARAVAN_ENCOUNTERS', CARAVAN_ENCOUNTERS],
        ['../../shared/sunscar/caravan-events.ts', 'CARAVAN_EVENTS', CARAVAN_EVENTS],
        ['../src/data/echoes-of-war.ts', 'ECHOES_OPPONENTS', ECHOES_OPPONENTS],
    ] as const) {
        const source = readFileSync(new URL(path, import.meta.url), 'utf8');
        const delivered = packStaticCatalog(source, name, value);
        const code = ts.transpileModule(delivered.replace(PACKED_DATA_IMPORT, `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
        const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
        assert.deepEqual(module[name], value);
        if (name === 'CARAVAN_ENCOUNTERS') {
            for (const encounter of CARAVAN_ENCOUNTERS) assert.deepEqual(module.caravanEncounter(encounter.id), caravanEncounter(encounter.id));
            assert.throws(() => module.caravanEncounter('missing'), /unavailable/);
        }
        if (name === 'hollowRifts') {
            for (const rift of hollowRifts) assert.deepEqual(module.hollowRiftById(rift.id), hollowRiftById(rift.id));
            assert.equal(module.hollowRiftById('missing'), null);
        }
        assert.equal(readFileSync(new URL(path, import.meta.url), 'utf8'), source);
    }
    assert.throws(() => packStaticCatalog('const other = [];', 'missing', []), /Missing static catalog/);
});

// Evaluate only these declarations, keeping both the graphics and gameplay modules side-effect free.
async function catalogValues(path: string, code: string, names: readonly string[]) {
    const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
    const declarations = file.statements.filter(ts.isVariableStatement)
        .flatMap(statement => [...statement.declarationList.declarations]);
    const literals = names.map(name => declarations.find(d => d.name.getText(file) === name)!.initializer!.getText(file));
    const snippet = `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};
        export default [${literals.join(',')}];`;
    const js = ts.transpileModule(snippet, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    return (await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)).default;
}

test('packing lazy game catalogs and duel shaders preserves the original values and order', async () => {
    for (const [path, names] of [
        ['../src/generated/pet-warfront-lod-manifest.ts', ['modelRows']],
        ['../src/data/pet-config.ts', ['petPveGear', 'petCollars']],
        ['../src/data/pet-battle-gear.ts', ['petPvpGear', 'petConsumables']],
        ['../src/generated/story-content/manifest.ts', ['STORY_TRIGGER_GATES']],
        ['../src/components/underground/coast-cast.ts', ['units']],
        ['../src/lib/post-actions.ts', ['duties']],
        ['../src/lib/chronicle-techniques.ts', ['families']],
        ['../src/lib/chronicle-choreography.ts', ['signatures']],
        ['../src/lib/chronicle-effects.ts', ['chronicleGestures']],
        ['../src/lib/residence-motion.ts', ['clips']],
        ['../src/features/character-creator/characterCreatorCopy.ts', ['BLOODLINE_PRESENTATION']],
        ['../src/lib/chronicle-particles.ts', ['fragment']],
        ['../src/lib/chronicle-portrait.ts', ['vertex', 'fragment', 'mythicPortraits']],
        ['../../shared/sector-life-routines.ts', ['LIFE_ROAD_CREWS']],
        ['../../shared/coast-work.ts', ['COAST_JOBS']],
        ['../../shared/chronicle-duel.ts', ['STORY_BOSS_LORE']],
        ['../../shared/compact-world.ts', ['WORLD_LEADS']],
        ['../../shared/compact-hideouts.ts', ['COMPACT_HIDEOUTS']],
        ['../../shared/compact-case.ts', ['COMPACT_LEADS']],
    ] as const) {
        const source = readFileSync(new URL(path, import.meta.url), 'utf8');
        const packed = names.reduce<string>((code, name) => packStaticCatalogLiteral(code, name), source);
        assert.equal(JSON.stringify(await catalogValues(path, packed, names)), JSON.stringify(await catalogValues(path, source, names)), path);
    }
});

test('lazy story directions retain their cues, artwork and village endings', async () => {
    const original = await import('../src/lib/vn-storywide-direction');
    const names = ['SIDE_STORY_ENVIRONMENTS', 'STORYWIDE_CHARACTER_GENDERS', 'STORYWIDE_ENVIRONMENTS',
        'STORYWIDE_ENVIRONMENT_VARIANTS', 'MAJOR_STORY_DIRECTIONS'] as const;
    const source = readFileSync(new URL('../src/lib/vn-storywide-direction.ts', import.meta.url), 'utf8');
    const packed = names.reduce<string>((code, name) => packStaticCatalogLiteral(code, name), source);
    const decoded = await catalogValues('directions.ts', packed, names);
    assert.equal(Object.keys(original.MAJOR_STORY_DIRECTIONS).length, 58);
    assert.equal(JSON.stringify(decoded), JSON.stringify(names.map(name => original[name])));
});
