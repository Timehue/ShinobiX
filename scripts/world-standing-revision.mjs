import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export async function standingFigureRevision(directory) {
    const hash = createHash('sha256');
    const names = (await readdir(directory)).filter(name => name.endsWith('.webp')).sort();
    if (!names.length) throw Error('No standing figures in ' + directory);
    for (const name of names) {
        const bytes = await readFile(join(directory, name));
        hash.update(name + '\0').update(createHash('sha256').update(bytes).digest());
    }
    return hash.digest('hex').slice(0, 16);
}
