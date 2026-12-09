import { readFileSync } from 'node:fs';
import { staticCatalogValue } from './pack-static-catalog.mjs';
import { packedWorldData } from './packed-world-data.mjs';

const prefix = 'virtual:painted-district/';
const declaration = /export const (\w+): DistrictPainting = \{/;

/** Keep literal landscape plans as compressed data. Stateful plans with runtime
 * dependencies keep their authored module, including its restoration selectors. */
export function paintedDistrictData() {
    return {
        name: 'painted-district-data',
        enforce: 'pre',
        apply: 'build',
        transform(source, id) {
            const file = id.replaceAll('\\', '/');
            if (!file.includes('/src/lib/') || !file.endsWith('.ts') || /^import (?!type )/m.test(source)) return;
            const match = declaration.exec(source);
            if (!match) return;
            return {code: 'export {default as ' + match[1] + '} from ' + JSON.stringify(prefix + file) + ';', map: null};
        },
        resolveId(id) {
            if (id.startsWith(prefix)) return '\0' + id;
        },
        load(id) {
            if (!id.startsWith('\0' + prefix)) return;
            const file = id.slice(prefix.length + 1);
            this.addWatchFile(file);
            const source = readFileSync(file, 'utf8');
            return packedWorldData(JSON.stringify(staticCatalogValue(source, declaration.exec(source)[1])));
        },
    };
}
