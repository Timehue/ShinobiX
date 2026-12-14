import { resolve } from 'node:path';
import { build } from 'vite';
import worldMapQa from './vite.world-map-qa.config.mjs';

// Use the game registries for fitted models, portraits and jutsu frames.
// The isolated HTTP harness serves public/ and owns all gameplay endpoints.
export async function buildUndergroundQa() {
    const result = await build({
        ...worldMapQa,
        configFile: false,
        mode: 'test',
        logLevel: 'error',
        build: {
            write: false,
            copyPublicDir: false,
            cssCodeSplit: false,
            rolldownOptions: {
                input: resolve(worldMapQa.root, 'scripts/fixtures/underground-sector-qa.tsx'),
                output: {
                    entryFileNames: 'preview.js',
                    assetFileNames: asset => asset.names.some(name => name.endsWith('.css'))
                        ? 'preview.css' : 'assets/[name]-[hash][extname]',
                },
            },
        },
    });
    // A test run should leave only its chosen evidence, even if a browser fails.
    // Keeping the bundle private also lets two suites run without stale assets.
    const files = new Map();
    for (const { output } of [result].flat()) for (const file of output) {
        files.set('/' + file.fileName, Buffer.from(file.type === 'chunk' ? file.code : file.source));
    }
    return files;
}
