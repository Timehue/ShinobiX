import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { riteWorker } from './rite-worker.ts';

const client = fileURLToPath(new URL('../src/lib/pet-rite-worker-client.ts', import.meta.url));
const worker = fileURLToPath(new URL('../src/workers/pet-rite.worker.ts', import.meta.url));
const source = readFileSync(client, 'utf8');
const context = {
    emitFile(chunk) {
        assert.deepEqual(chunk, { type: 'chunk', name: 'pet-rite.worker', id: worker });
        return 'replay';
    },
    getFileName(id) {
        assert.equal(id, 'replay');
        return 'entry.js';
    },
    error(reason) { throw Error(reason); },
};
function chunk(id, imports = [], dynamicImports = []) {
    return { type: 'chunk', modules: { [id]: {} }, imports, dynamicImports };
}

test('the Rite keeps a native module worker with a build-resolved URL', () => {
    const plugin = riteWorker();
    assert.equal(plugin.apply, 'build');
    assert.equal(plugin.transform.call(context, source, worker), undefined);
    const { code } = plugin.transform.call(context, source, client);
    assert.match(code, /new Worker\(import\.meta\.ROLLUP_FILE_URL_replay, \{ type: "module" \}\)/);
    assert.doesNotMatch(code, /new URL\([^)]*pet-rite\.worker/);
    assert.throws(() => plugin.transform.call(context, '', client), /worker URL/);
});

test('the complete worker graph must stay separate from screen code', () => {
    const plugin = riteWorker();
    plugin.transform.call(context, source, client);
    const modules = {
        'entry.js': chunk(worker, ['clash.js']),
        'clash.js': chunk('/src/lib/pet-warfront-rite.ts', ['gear.js']),
        'gear.js': chunk('/src/data/pet-battle-gear.ts', ['clash.js']),
    };
    const verify = () => plugin.generateBundle.call(context, {}, modules);
    verify();
    modules['gear.js'].dynamicImports.push('app.js');
    assert.throws(verify, /Missing Warfront/);
    for (const file of ['/src/components/PetWarfrontRite.tsx', '/node_modules/react/index.js', 'C:\\game\\src\\authFetch.ts']) {
        modules['app.js'] = chunk(file);
        assert.throws(verify, /Unexpected UI dependency/);
    }
    plugin.buildStart();
    verify();
});
