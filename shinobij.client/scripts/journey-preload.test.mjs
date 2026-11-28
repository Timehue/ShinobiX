import assert from 'node:assert/strict';
import test from 'node:test';
import {incrementalPreloads} from './journey-preload.ts';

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
