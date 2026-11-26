// Count delivered image files across two production builds, including duplicate
// copies. An asset with a new URL and identical bytes belongs to the shared set.
import { createHash } from 'node:crypto';
import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

async function imageInventory(dist) {
    await access(join(dist, '.vite', 'manifest.json'));
    const entries = await readdir(dist, {recursive: true});
    const images = entries.filter(name => /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(name));
    const content = new Map();
    for (let offset = 0; offset < images.length; offset += 16) {
        await Promise.all(images.slice(offset, offset + 16).map(async name => {
            const bytes = await readFile(join(dist, name));
            const digest = createHash('sha256').update(bytes).digest('hex');
            const before = content.get(digest);
            content.set(digest, {bytes: bytes.length, copies: (before?.copies ?? 0) + 1});
        }));
    }
    return content;
}

const [baselineDir, candidateDir] = process.argv.slice(2);
if (!baselineDir || !candidateDir) throw new Error('Pass the baseline dist directory and the candidate dist directory.');
const [baseline, candidate] = await Promise.all([imageInventory(baselineDir), imageInventory(candidateDir)]);
const totals = {shared: {files: 0, bytes: 0}, added: {files: 0, bytes: 0}, removed: {files: 0, bytes: 0}};
for (const digest of new Set([...baseline.keys(), ...candidate.keys()])) {
    const before = baseline.get(digest);
    const after = candidate.get(digest);
    const previous = before?.copies ?? 0;
    const current = after?.copies ?? 0;
    const shared = Math.min(previous, current);
    const size = (before ?? after).bytes;
    for (const [group, copies] of Object.entries({shared, added: current - shared, removed: previous - shared})) {
        totals[group].files += copies;
        totals[group].bytes += copies * size;
    }
}
console.table(totals);
console.log('Net emitted image bytes:', totals.added.bytes - totals.removed.bytes);
