/**
 * Which static files are content-hashed build output, and so safe to cache as
 * immutable for a year.
 *
 * The name test alone (`name-XXXXXXXX.ext` under assets/) cannot tell a Vite
 * hash from an artist's version suffix, because a Vite hash may contain `-`:
 * `kunai-steel-v3.webp`, `awakening-aura-altar-v1.webp` and
 * `training-garden-v1-portrait.webp` all read as hashed. Those are fixed-name
 * public files copied verbatim into dist/assets, and a repaint under the same
 * name would stay pinned at the edge and in browsers for a year.
 *
 * So a name that looks hashed must also be one Vite emitted: listed in the
 * build manifest (dist/.vite/manifest.json, `build.manifest: true`), or a
 * .js/.css file (only the build writes those under assets/, workers included,
 * and the manifest omits worker bundles). This only ever REMOVES immutability
 * from a file the old rule granted it to. Without a manifest the old rule
 * stands unchanged.
 */
import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const HASHED_ASSET_NAME_RE = /[\\/]assets[\\/].*-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/i;

type ManifestEntry = { file?: string; css?: string[]; assets?: string[] };

export function readEmittedAssets(staticDir: string): Set<string> | null {
    try {
        const manifest = JSON.parse(readFileSync(join(staticDir, '.vite', 'manifest.json'), 'utf8')) as Record<string, ManifestEntry>;
        const emitted = new Set<string>();
        for (const entry of Object.values(manifest)) {
            if (entry.file) emitted.add(entry.file);
            for (const file of entry.css ?? []) emitted.add(file);
            for (const file of entry.assets ?? []) emitted.add(file);
        }
        return emitted.size ? emitted : null;
    } catch {
        return null; // No manifest (a dev or hand-made dist): keep the name-only rule.
    }
}

export function createHashedAssetTest(staticDir: string, emitted: Set<string> | null = readEmittedAssets(staticDir)) {
    return (filePath: string): boolean => {
        if (!HASHED_ASSET_NAME_RE.test(filePath)) return false;
        if (!emitted || /\.(?:js|css)$/i.test(filePath)) return true;
        return emitted.has(relative(staticDir, filePath).split(sep).join('/'));
    };
}
