import { constants, deflateRawSync } from 'node:zlib';
import { digits } from './packed-data-runtime.mjs';
import { fileURLToPath } from 'node:url';

export const PACKED_DATA_RUNTIME = new URL('./packed-data-runtime.mjs', import.meta.url);
export const PACKED_DATA_IMPORT = `import { unpackWorldData as __unpackWorldData } from ${JSON.stringify(fileURLToPath(PACKED_DATA_RUNTIME).replace(/\\/g, '/'))};`;

/** Lossless, synchronous delivery for world geometry and static catalogs. */
export function packedDataExpression(source) {
    return packedExpression(Buffer.from(JSON.stringify(JSON.parse(source))), false);
}

/** Keep already-quantized tracks in their binary representation. */
export function packedBytesExpression(bytes) {
    return packedExpression(bytes, true);
}

function packedExpression(bytes, binary) {
    // Large scenery tables and short conversations favor different DEFLATE block sizes.
    let compressed = deflateRawSync(bytes, { level: 9 });
    for (const memLevel of [4, 5, 6]) {
        const candidate = deflateRawSync(bytes, { level: 9, memLevel });
        if (candidate.length < compressed.length) compressed = candidate;
    }
    // The short coordinate runs in the floor layouts compress better with filtered matching.
    const filtered = deflateRawSync(bytes, { level: 9, memLevel: 4, strategy: constants.Z_FILTERED });
    if (filtered.length < compressed.length) compressed = filtered;
    let packed = '';
    for (let i=0; i<compressed.length; i+=4) {
        let word=0, group='';
        for (let j=0; j<4; j++) word=word*256+(compressed[i+j] ?? 0);
        for (let j=0; j<5; j++) {
            group=digits[word%85]+group;
            word=Math.floor(word/85);
        }
        packed+=group.slice(0,Math.min(5,compressed.length-i+1));
    }
    // A table has no side effects. Unused exports should carry no payload.
    return `/* @__PURE__ */ __unpackWorldData(${JSON.stringify(packed)},${bytes.length}${binary ? ",true" : ""})`;
}

export function packedWorldData(source) {
    return `${PACKED_DATA_IMPORT}\nexport default ${packedDataExpression(source)};`;
}
