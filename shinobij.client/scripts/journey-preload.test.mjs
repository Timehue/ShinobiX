import assert from 'node:assert/strict';
import test from 'node:test';
import {compactPreloadPaths, incrementalPreloads} from './journey-preload.ts';

test('lazy preloads retain new dependencies and styles for each importing chunk',()=>{
    const plugin=incrementalPreloads();
    const resolve=plugin.config().build.modulePreload.resolveDependencies;
    const chunk=(fileName,imports=[],dynamicImports=[])=>({type:'chunk',fileName,imports,dynamicImports});
    plugin.generateBundle.handler({},{
        host:chunk('host',['static'],['lazy']),
        static:chunk('static',['shared']),
        shared:chunk('shared',['static']),
        independent:chunk('independent',[],['lazy']),
        lazy:chunk('lazy',['shared','unique']),
        unique:chunk('unique'),
    });
    const dependencies=['lazy','shared','unique','theme.css'];
    assert.deepEqual(resolve('lazy',dependencies,{hostType:'js',hostId:'host'}),['lazy','unique','theme.css']);
    assert.deepEqual(resolve('lazy',dependencies,{hostType:'js',hostId:'independent'}),dependencies);
    assert.deepEqual(resolve('lazy',dependencies,{hostType:'html',hostId:'host'}),dependencies);
    plugin.generateBundle.handler({}, {});
    assert.deepEqual(resolve('lazy',dependencies,{hostType:'js',hostId:'host'}),dependencies);
});

const helper = table => 'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=' + table + ')))=>i.map(i=>d[i]);\n';
function emit(table, options = {}) {
    const chunk = { type: 'chunk', code: helper(table) + 'export default __vite__mapDeps;' };
    compactPreloadPaths().generateBundle.handler(options, { host: chunk });
    return chunk.code;
}

test('a compact lazy dependency table resolves the same assets on repeated calls', async () => {
    const paths = ['assets/c-qp_9.js', 'assets/s-3z.css', 'assets/entry-vendor-F.js', 'assets/c-qp_9.js', 'assets/landing-home-X.css'];
    const table = JSON.stringify(paths);
    const code = emit(table);
    assert.ok(code.length < helper(table).length + 'export default __vite__mapDeps;'.length);
    const { default: resolve } = await import('data:text/javascript,' + encodeURIComponent(code));
    for (const indices of [[0, 1], [4, 2, 3, 3, 1, 0], [], [2]]) {
        assert.deepEqual(resolve(indices), indices.map(i => paths[i]));
    }
});

test('preload packing preserves runtime URLs, small lookups, alternate bases and source maps', () => {
    const paths = Array.from({length: 10}, (_, i) => 'assets/c-' + i + '.js');
    for (const table of [
        JSON.stringify(paths.slice(0, 2)), JSON.stringify([...paths, 'static/a.js']),
        '[new URL("./view.js",import.meta.url)]', JSON.stringify([...paths, 'assets/root/theme.css']),
        JSON.stringify([...paths, 'assets/mode.js?x=1']), JSON.stringify([...paths, null]),
    ]) assert.equal(emit(table), helper(table) + 'export default __vite__mapDeps;');
    const table = JSON.stringify(paths);
    assert.equal(emit(table, { sourcemap: true }), helper(table) + 'export default __vite__mapDeps;');
});
