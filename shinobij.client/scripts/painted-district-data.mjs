import { readFileSync } from 'node:fs';
import { staticCatalogValue } from './pack-static-catalog.mjs';
import { packedDataExpression, packedWorldData, PACKED_DATA_IMPORT } from './packed-world-data.mjs';

const prefix = 'virtual:painted-district/';
const declaration = /export const (\w+): DistrictPainting = \{/;

const repaintId = '\0virtual:painted-district-repaints';

// Consecutive coordinates compress better than alternating positions, file
// versions and post lists. Keep values exact and retain the authored order,
// since each row's position supplies the image number on the map.
function repaintModule(repaints) {
    const sectors = [], x = [], y = [], widths = [], heights = [], versions = [], posts = [];
    for (const [id, sector] of Object.entries(repaints)) {
        if (!Array.isArray(sector) || sector.length !== 4 || !Array.isArray(sector[3])) {
            return packedWorldData(JSON.stringify(repaints));
        }
        const [ground, shadows, folder, pieces] = sector;
        sectors.push([id, ground, shadows, folder, posts.length, pieces.length]);
        for (const row of pieces) {
            if (!Array.isArray(row) || row.length < 5) return packedWorldData(JSON.stringify(repaints));
            x.push(row[0]); y.push(row[1]); widths.push(row[2]); heights.push(row[3]);
            versions.push(row[4]); posts.push(row.slice(5));
        }
    }
    const payload = packedDataExpression(JSON.stringify([sectors, x, y, widths, heights, versions, posts]));
    return `${PACKED_DATA_IMPORT}
        const [sectors, x, y, widths, heights, versions, posts] = ${payload};
        const pieces = posts.map((tail, i) => [x[i], y[i], widths[i], heights[i], versions[i], ...tail]);
        export default Object.fromEntries(sectors.map(([id, ground, shadows, folder, start, count]) =>
            [id, [ground, shadows, folder, pieces.slice(start, start + count)]]));`;
}

/** Keep literal landscape plans as compressed data. Stateful plans with runtime
 * dependencies keep their authored module, including its restoration selectors. */
export function paintedDistrictData(repaints = {}) {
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
        resolveId(id, importer) {
            if (id === './world-repaint-art.json' && importer?.replaceAll('\\', '/').endsWith('/src/lib/painted-districts.ts')
                && Object.keys(repaints).length) return repaintId;
            if (id.startsWith(prefix)) return '\0' + id;
        },
        load(id) {
            if (id === repaintId) return repaintModule(repaints);
            if (!id.startsWith('\0' + prefix)) return;
            const file = id.slice(prefix.length + 1);
            this.addWatchFile(file);
            const source = readFileSync(file, 'utf8');
            const plan = staticCatalogValue(source, declaration.exec(source)[1]);
            // The map replaces decorative scenery in repainted sectors on load.
            // Keep work sites and repairs in authored order, just as repainted()
            // does. Sectors without a replacement still need every original piece.
            if (repaints[plan.sector]) {
                plan.scenery = plan.scenery.filter(piece => piece.workState || piece.workPainting || piece.restoration);
            }
            return packedWorldData(JSON.stringify(plan));
        },
    };
}
