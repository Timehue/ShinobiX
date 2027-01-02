import { staticCatalogValue } from './pack-static-catalog.mjs';
import { packedBytesExpression, packedDataExpression, PACKED_DATA_IMPORT } from './packed-world-data.mjs';

// Each attachment follows a small arc across the sixteen painted poses.
// Keep every original UV. A little-endian word relative to the first pose
// repeats far more often across animals than its absolute decimal position.
export function packWarfrontOrigins(source) {
    const mouths = staticCatalogValue(source, 'WARFRONT_CAST_UV');
    const parts = staticCatalogValue(source, 'WARFRONT_PART_UV');
    const poses = 16;
    const tracks = [];
    function addTrack(row) {
        if (row.length !== poses || !row.every(n => Number.isInteger(n) && n >= 0 && n <= 65535)) {
            throw new Error('Expected sixteen unsigned UV coordinates per attachment');
        }
        tracks.push(row);
    }

    const ids = Object.keys(mouths);
    const keys = Object.fromEntries(ids.map(id => {
        addTrack(mouths[id]);
        const sockets = Object.keys(parts[id] ?? {});
        for (const socket of sockets) addTrack(parts[id][socket]);
        return [id, sockets];
    }));
    if (Object.keys(parts).some(id => !Object.hasOwn(mouths, id))) throw new Error('Missing mouth track');

    // Keep the same instant of every animal together. Resting and
    // braced poses have long runs of identical offsets in this order.
    const bytes = Buffer.alloc(poses * tracks.length * 2);
    for (let i = 0; i < poses; ++i) {
        tracks.forEach((row, j) => {
            const delta = i === 0 ? row[i] : row[i] - row[0];
            bytes.writeUInt16LE(delta & 65535, 2 * (i * tracks.length + j));
        });
    }
    return `${PACKED_DATA_IMPORT}
        const bytes = ${packedBytesExpression(bytes)};
        const keys = ${packedDataExpression(JSON.stringify(keys))};
        let offset = 0;
        function word(i) {
            return bytes[i] | (bytes[i + 1] << 8);
        }
        function track() {
            const start = word(offset);
            const points = [start];
            for (let i = 1; i < ${poses}; ++i) {
                points.push((start + word(offset + i * ${tracks.length * 2})) & 65535);
            }
            offset += 2;
            return points;
        }
        export const WARFRONT_CAST_UV = {};
        export const WARFRONT_PART_UV = {};
        for (const [id, sockets] of Object.entries(keys)) {
            WARFRONT_CAST_UV[id] = track();
            if (sockets.length) WARFRONT_PART_UV[id] = Object.fromEntries(sockets.map(socket => [socket, track()]));
        }
    `;
}
