import { statSync } from 'node:fs';
import { join } from 'node:path';

// The walking engine is a dynamic import. Measure only its own chunk, the
// shared scene host, the view preference and their CSS. Never count their
// dependencies, which include ordinary world and character code.
export const MAX_VILLAGE_WALK_CODE = 184 * 1024;

export function villageWalkCodeBytes(dist, manifest) {
    const engine = manifest['src/lib/walkable-village.ts'];
    if (!engine) return 0;
    if (!engine.isDynamicEntry) throw new Error('Walking villages must load on demand');
    const files = new Set();
    for (const chunk of Object.values(manifest)) {
        if (chunk !== engine && chunk.name !== 'VillageScene' && chunk.name !== 'village-view') continue;
        files.add(chunk.file);
        for (const sheet of chunk.css ?? []) files.add(sheet);
    }
    let bytes = 0;
    for (const file of files) bytes += statSync(join(dist, file)).size;
    if (bytes > MAX_VILLAGE_WALK_CODE) throw new Error(`Village view code totals ${bytes} B, limit ${MAX_VILLAGE_WALK_CODE} B`);
    return bytes;
}
