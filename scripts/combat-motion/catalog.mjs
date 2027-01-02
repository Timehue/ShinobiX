// Rebuild the cache keys after importing a batch. These are local URLs only.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const client = new URL('../../shinobij.client/', import.meta.url);
const directory = new URL('public/combat-motion/', client);
const keys = {};
let total = 0;
for (const path of (await readdir(directory)).sort()) {
    if (!/^[a-z0-9-]+\.webp$/.test(path)) throw Error('Unexpected combat asset: ' + path);
    const bytes = await readFile(new URL(path, directory));
    total += bytes.length;
    keys[path.slice(0, -5)] = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}
await writeFile(new URL('src/data/combat-motion.json', client), JSON.stringify(keys, null, 2) + '\n');
console.log(Object.keys(keys).length, 'combat sheets,', total, 'bytes');
