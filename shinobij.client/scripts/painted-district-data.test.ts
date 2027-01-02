import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
// The packed modules are the authored plans; the registry may lay repaint art over them.
import { authoredDistrictPaintings as districtPaintings, districtPaintings as rendered, type DistrictPainting } from '../src/lib/painted-districts';
import { PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME } from './packed-world-data.mjs';
import { staticCatalogValue } from './pack-static-catalog.mjs';
import { paintedDistrictData } from './painted-district-data.mjs';

async function unpack(module: string): Promise<DistrictPainting> {
    const source = module.replace(PACKED_DATA_IMPORT,
        `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(PACKED_DATA_RUNTIME.href)};`);
    return (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).default;
}

test('packed district data preserves every authored coordinate, source, and border cut', async () => {
    const dir = path.resolve(import.meta.dirname, '../src/lib');
    const plugin = paintedDistrictData() as {
        transform(source: string, id: string): {code: string} | undefined;
        load(id: string): string;
        addWatchFile?(file: string): void;
    };
    plugin.addWatchFile = () => {};
    const repaints = JSON.parse(readFileSync(path.join(dir, 'world-repaint-art.json'), 'utf8'));
    const release = paintedDistrictData(repaints) as typeof plugin;
    release.addWatchFile = () => {};
    let packed = 0;
    let omitted = 0;
    for (const plan of districtPaintings) {
        const file = plan.ground.split('/').at(-2) + '.ts';
        if (!existsSync(path.join(dir, file))) continue;
        const id = path.join(dir, file).replaceAll('\\', '/');
        const source = readFileSync(id, 'utf8');
        const output = plugin.transform(source, id);
        if (!output) continue;
        const name = output.code.match(/default as (\w+)/)![1]!;
        const value = staticCatalogValue(source, name) as {sector: number};
        assert.deepEqual(value, districtPaintings.find(plan => plan.sector === value.sector), file);
        const virtual = '\0virtual:painted-district/' + id;
        const original = await unpack(plugin.load(virtual));
        assert.deepEqual(original, value, file);
        const published = await unpack(release.load(virtual));
        const active = rendered.find(district => district.sector === plan.sector)!;
        // The live map keeps the same object for every surviving authored piece.
        // This independent check catches any change to the renderer's selection.
        const retained = plan.scenery.filter(piece => active.scenery.includes(piece));
        assert.deepEqual(published, { ...plan, scenery: retained }, file);
        omitted += original.scenery.length - published.scenery.length;
        packed++;
    }
    assert.ok(omitted > 0, 'replaced pieces should stay out of the release');
    assert.ok(packed >= 20, 'the production landscape catalog must still use packed data');
});


test('the release repaint table round-trips every sector, anchor override and post in order', async () => {
    const file = path.resolve(import.meta.dirname, '../src/lib/world-repaint-art.json');
    const repaints = JSON.parse(readFileSync(file, 'utf8'));
    const plugin = paintedDistrictData(repaints) as {
        resolveId(id: string, importer: string): string | undefined;
        load(id: string): string;
    };
    const importer = path.join(path.dirname(file), 'painted-districts.ts');
    const id = plugin.resolveId('./world-repaint-art.json', importer);
    assert.ok(id);
    assert.equal(plugin.resolveId('./world-repaint-art.json', '/elsewhere/data.ts'), undefined);
    const code = plugin.load(id);
    assert.deepEqual(await unpack(code), repaints);
    const json = JSON.stringify(repaints);
    assert.ok(Buffer.byteLength(code) < Buffer.byteLength(json) * 0.6);
    assert.ok(gzipSync(code).length < gzipSync(json).length);

    // A new district may have no cutouts. Preserve precision beyond the
    // current grid and any extra post values, without affecting adjacent rows.
    const future = {
        1: ['art', null, '/', []],
        2: ['art', 'shade', '/', [[-0.00012, 7, 1.123456789, 4, 'key@0.77', 0.001, 0, 1], [1, 2, 3, 4, 'next']]],
    };
    const other = paintedDistrictData(future) as typeof plugin;
    assert.deepEqual(await unpack(other.load(id)), future);
});
