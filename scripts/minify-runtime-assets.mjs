import { readFileSync, writeFileSync } from 'node:fs';
import { menuTextures, menuTextureForDelivery } from './runtime-menu-textures.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packChronicleRigs, minifyRuntimeHtmlComments, minifyRuntimeJson, minifyRuntimeSource } from './runtime-asset-minifier.mjs';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const clientRoot = join(repoRoot, 'shinobij.client');

for (const name of ['boot-watchdog.js', 'sw.js']) {
    const sourcePath = join(clientRoot, 'public', name);
    const outputPath = join(clientRoot, 'dist', name);
    const source = readFileSync(sourcePath, 'utf8');
    const minified = minifyRuntimeSource(source);
    const before = Buffer.byteLength(source);
    const after = Buffer.byteLength(minified);
    if (after >= before) {
        throw new Error(`${name} minification did not reduce the production asset (${before} -> ${after} bytes)`);
    }
    writeFileSync(outputPath, minified);
    console.log(`[runtime-assets] ${name}: ${before} -> ${after} bytes (-${before - after})`);
}

// The manifest has no content hash in its filename. Keep its complete parsed
// graph for route-size checks and benchmarks while removing delivery whitespace.
// Content-hashed JSON assets must be compacted before Vite assigns their names.
const manifestPath = join(clientRoot, 'dist', '.vite', 'manifest.json');
const manifest = readFileSync(manifestPath, 'utf8');
const compactManifest = minifyRuntimeJson(manifest);
writeFileSync(manifestPath, compactManifest);
console.log(`[runtime-assets] .vite/manifest.json: ${Buffer.byteLength(manifest)} -> ${Buffer.byteLength(compactManifest)} bytes`);

// This runs before prerender-legal copies the shell into all nine legal pages.
// Leave markup, CSS, external scripts, CSP and the readable source unchanged.
const indexPath = join(clientRoot, 'dist', 'index.html');
const index = readFileSync(indexPath, 'utf8');
const compactIndex = minifyRuntimeHtmlComments(index);
writeFileSync(indexPath, compactIndex);
console.log(`[runtime-assets] index.html: ${Buffer.byteLength(index)} -> ${Buffer.byteLength(compactIndex)} bytes`);

const rigPath = join('chronicle', 'motion', 'rigs.json');
const rigs = readFileSync(join(clientRoot, 'public', rigPath), 'utf8');
const packed = packChronicleRigs(rigs);
writeFileSync(join(clientRoot, 'dist', rigPath), packed);
console.log('[runtime-assets] Chronicle rigs:', Buffer.byteLength(rigs), '->', Buffer.byteLength(packed), 'bytes');

// Use the source tree every time so rebuilding never compresses a prior export.
// Only explicitly named public files participate. Hashed Vite assets are final.
let textureSavings = 0;
for (const { file, quality } of menuTextures) {
    const source = readFileSync(join(clientRoot, 'public', file));
    const output = await menuTextureForDelivery(source, quality);
    writeFileSync(join(clientRoot, 'dist', file), output);
    textureSavings += source.length - output.length;
}
console.log(`[runtime-assets] ${menuTextures.length} residence and inventory textures: saved ${textureSavings} bytes`);
