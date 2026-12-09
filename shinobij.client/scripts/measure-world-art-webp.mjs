// Measures every existing map painting with the production encoder. The
// inventory stays separate from the directories enabled for client delivery.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { worldArtWebp, preparedWorldWebp } from './world-art-webp.mjs';

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
sharp.concurrency(1);
sharp.cache(false);
const files = [];
await worldArtWebp(client, 'sector-map').generateBundle.call({
    emitFile({fileName, source}) {
        files.push({file: fileName, bytes: source.length});
        if (process.argv.includes('--prepare')) {
            const avif = fileName.slice(0, -'.webp'.length);
            const target = preparedWorldWebp(client, avif, readFileSync(path.join(client, 'public', avif)));
            mkdirSync(path.dirname(target), {recursive: true});
            writeFileSync(target, source);
        }
    },
});
files.sort((a, b) => a.file.localeCompare(b.file));
console.log(JSON.stringify({count: files.length, bytes: files.reduce((sum, f) => sum + f.bytes, 0), files}, null, 2));
