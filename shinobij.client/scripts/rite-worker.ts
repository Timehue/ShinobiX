import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';

const workerName = 'pet-rite.worker';
const workerUrl = /new URL\(\s*["']\.\.\/workers\/pet-rite\.worker\.ts["']\s*,\s*import\.meta\.url\s*\)/;

/** The formation screen already imports the simulation and the pet catalogs.
 * Emit the module worker in the same build so both contexts can cache the
 * same files. The worker still runs in its own thread, with its own state. */
export function riteWorker(): Plugin {
    let entry: string | undefined;
    return {
        name: 'rite-worker',
        apply: 'build',
        enforce: 'pre',
        buildStart() { entry = undefined; },
        transform(source, id) {
            if (!id.replaceAll('\\', '/').endsWith('/src/lib/pet-rite-worker-client.ts')) return;
            if (!workerUrl.test(source)) this.error('Expected a module worker URL for Warfront.');
            entry = this.emitFile({
                type: 'chunk', name: workerName,
                id: resolve(dirname(id), '../workers/pet-rite.worker.ts'),
            });
            return { code: source.replace(workerUrl, 'import.meta.ROLLUP_FILE_URL_' + entry), map: null };
        },
        generateBundle(_, bundle) {
            if (!entry) return;
            // A shared chunk can acquire new neighbors as the app changes.
            // Never send the screen, React or browser session code to a worker.
            const files = new Set([this.getFileName(entry)]);
            for (const file of files) {
                const chunk = bundle[file];
                if (chunk?.type !== 'chunk') this.error('Missing Warfront worker module: ' + file);
                for (const id of Object.keys(chunk.modules)) {
                    if (/\.tsx($|\?)|\/node_modules\/react(?:-dom)?\/|\/src\/authFetch\.ts$/.test(id.replaceAll('\\', '/'))) {
                        this.error('Unexpected UI dependency in the Warfront worker: ' + id);
                    }
                }
                for (const child of chunk.imports) files.add(child);
                for (const child of chunk.dynamicImports) files.add(child);
            }
        },
    };
}
