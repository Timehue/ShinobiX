import { fileURLToPath } from 'node:url';
import { petMeasurementOrder } from './packed-data-runtime.mjs';
import { replaceCatalogInitializer, staticCatalogValue } from './pack-static-catalog.mjs';
import { PACKED_DATA_IMPORT, PACKED_DATA_RUNTIME, packedBytesExpression, packedDataExpression } from './packed-world-data.mjs';

const runtime = JSON.stringify(fileURLToPath(PACKED_DATA_RUNTIME).replace(/\\/g, '/'));

// Avoid embedding the entire roster in each module. A partial table,
// a new id format or a custom order always keeps its original key list.
function measurementOrderExpression(ids) {
    const counts = new Map();
    const starters = [];
    for (const id of ids) {
        const group = /^([a-z]+)-\d+$/.exec(id)?.[1];
        if (group) counts.set(group, (counts.get(group) ?? 0) + 1);
        else if (/^starter-[a-z]+$/.test(id)) starters.push(id);
    }
    const groups = [...counts];
    for (const sorted of [false, true]) {
        const order = petMeasurementOrder(groups, starters, sorted);
        if (ids.length === order.length && ids.every((id, i) => id === order[i])) {
            return `petMeasurementOrder(${JSON.stringify(groups)}, ${JSON.stringify(starters)}, ${sorted})`;
        }
    }
    return packedDataExpression(JSON.stringify(ids));
}

// Each generated table lists the same companions in the same order.
// Share that order once per module, including optional rows (flying
// animals have no field contact). Zero length denotes an absent row.
export function packPetMeasurements(source, names, scale = 1) {
    const tables = names.map(name => staticCatalogValue(source, name));
    const ids = Object.keys(tables[0]);
    const words = [];
    for (const [index, table] of tables.entries()) {
        const keys = Object.keys(table);
        const order = ids.filter(id => Object.hasOwn(table, id));
        if (keys.length !== order.length || keys.some((key, i) => key !== order[i])) {
            throw new Error('Unexpected companion order in ' + names[index]);
        }
    }
    for (const id of ids) {
        for (const table of tables) {
            if (!Object.hasOwn(table, id)) {
                words.push(0);
                continue;
            }
            const row = table[id];
            if (!Array.isArray(row) || !row.length || row.length > 65535) throw new Error('Invalid measurements for ' + id);
            words.push(row.length);
            for (const value of row) {
                const word = Math.round(value * scale);
                if (!Number.isFinite(value) || word < 0 || word > 65535 || !Object.is(word / scale, value)) {
                    throw new Error('Measurement cannot be represented exactly for ' + id);
                }
                words.push(word);
            }
        }
    }
    // High bytes repeat across adjacent measurements. Keep them together
    // for compression and decode explicitly on either byte order.
    const bytes = Buffer.alloc(2 * words.length);
    words.forEach((word, i) => {
        bytes[i] = word & 255;
        bytes[i + words.length] = word >>> 8;
    });
    const unpack = `import { petMeasurementOrder, unpackPetMeasurements } from ${runtime};
        const measurements = /* @__PURE__ */ unpackPetMeasurements(
            ${packedBytesExpression(bytes)}, ${measurementOrderExpression(ids)}, ${names.length}, ${scale}
        );`;
    const module = names.reduce((text, name, i) =>
        replaceCatalogInitializer(text, name, 'measurements[' + i + ']'), source);
    return [PACKED_DATA_IMPORT, unpack, module].join('\n');
}

// Each pet has two meshes and eight measurements per mesh. Store the
// same index across all species together so repeated values compress well.
// Zero encodes -1, the marker for an absent anatomical landmark.
export function packCastSockets(source) {
    const name = 'PET_CAST_SOCKETS';
    const rows = staticCatalogValue(source, name);
    const ids = Object.keys(rows);
    const bytes = Buffer.alloc(ids.length * 2 * 8 * 2);
    ids.forEach((id, index) => {
        const pair = rows[id];
        if (!Array.isArray(pair) || pair.length !== 2 || pair.some(skin => !Array.isArray(skin) || skin.length !== 8)) {
            throw new Error('Expected two sets of eight cast measurements for ' + id);
        }
        pair.flat().forEach((value, channel) => {
            if (!Number.isInteger(value) || Object.is(value, -0) || value < -1 || value > 65534) {
                throw new Error('Invalid cast measurement for ' + id);
            }
            bytes.writeUInt16LE(value + 1, (channel * ids.length + index) * 2);
        });
    });
    const expression = `/* @__PURE__ */ (() => {
        const bytes = ${packedBytesExpression(bytes)};
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const ids = ${measurementOrderExpression(ids)};
        return Object.fromEntries(ids.map((id, i) => {
            const skin = start => Array.from({ length: 8 }, (_, j) =>
                view.getUint16(2 * ((start + j) * ids.length + i), true) - 1);
            return [id, [skin(0), skin(8)]];
        }));
    })();`;
    const orderImport = `import { petMeasurementOrder } from ${runtime};`;
    return [PACKED_DATA_IMPORT, orderImport, replaceCatalogInitializer(source, name, expression)].join('\n');
}
