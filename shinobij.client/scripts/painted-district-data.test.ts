import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
// The packed modules are the authored plans; the registry may lay repaint art over them.
import { authoredDistrictPaintings as districtPaintings } from '../src/lib/painted-districts';
import { staticCatalogValue } from './pack-static-catalog.mjs';
import { paintedDistrictData } from './painted-district-data.mjs';

test('packed district data preserves every authored coordinate, source, and border cut', () => {
    const dir = path.resolve(import.meta.dirname, '../src/lib');
    const plugin = paintedDistrictData() as {
        transform(source: string, id: string): {code: string} | undefined;
        load(id: string): string;
        addWatchFile?(file: string): void;
    };
    plugin.addWatchFile = () => {};
    let packed = 0;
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
        if (!packed) assert.match(plugin.load('\0virtual:painted-district/' + id), /__unpackWorldData\(/, file);
        packed++;
    }
    assert.ok(packed >= 20, 'the production landscape catalog must still use packed data');
});
