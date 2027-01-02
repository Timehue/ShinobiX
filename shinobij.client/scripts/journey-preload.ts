import type {Plugin} from 'vite';

/** A running module already has its entire static JS import graph. Its lazy
 * imports only need to preload dependencies outside that graph. */
export function incrementalPreloads():Plugin {
    const loadedByHost=new Map<string,Set<string>>();
    return {
        name:'incremental-module-preloads',
        apply:'build',
        config:()=>({build:{modulePreload:{resolveDependencies(_target,dependencies,{hostId,hostType}){
            const loaded=hostType==='js' ? loadedByHost.get(hostId) : undefined;
            return loaded ? dependencies.filter(file=>!loaded.has(file)) : dependencies;
        }}}}),
        generateBundle:{order:'pre',handler(_options,bundle){
            loadedByHost.clear();
            for(const chunk of Object.values(bundle)){
                if(chunk.type!=='chunk' || !chunk.dynamicImports.length)continue;
                const loaded=new Set<string>(), pending=[...chunk.imports];
                while(pending.length){
                    const file=pending.pop()!, dep=bundle[file];
                    if(loaded.has(file) || dep?.type!=='chunk')continue;
                    loaded.add(file);
                    pending.push(...dep.imports);
                }
                loadedByHost.set(chunk.fileName,loaded);
            }
        }},
    };
}

// Vite generates this lookup after rendering chunks. Compact only the known
// form containing plain asset paths. A runtime URL, a source map, or a change
// in the generated helper leaves Vite's output untouched.
const lookupStart = 'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=';
const lookupEnd = ')))=>i.map(i=>d[i]);';

export function compactPreloadPaths(): Plugin {
    return {
        name: 'compact-module-preload-paths',
        apply: 'build',
        // Changing emitted bytes must also invalidate immutable chunk URLs.
        augmentChunkHash(chunk) {
            if (chunk.dynamicImports.length) return 'compact-module-preload-paths-v1';
        },
        generateBundle: { order: 'post', handler(options, bundle) {
            if (options.sourcemap) return;
            for (const chunk of Object.values(bundle)) {
                if (chunk.type !== 'chunk' || !chunk.code.startsWith(lookupStart)) continue;
                const end = chunk.code.indexOf(lookupEnd);
                if (end < 0) continue;
                const table = chunk.code.slice(lookupStart.length, end);
                let paths: unknown;
                try { paths = JSON.parse(table); } catch { continue; }
                if (!Array.isArray(paths) || !paths.every(path =>
                    typeof path === 'string' && /^assets\/[\w.-]+\.(?:js|css)$/.test(path))) continue;
                // Expand once, on the first lazy import. Preserve the original
                // indices, duplicate references, extensions and loading order.
                const names = paths.map(path => path.slice('assets/'.length));
                const compact = JSON.stringify(names) + '.map(f=>"assets/"+f)';
                if (compact.length < table.length) chunk.code = lookupStart + compact + chunk.code.slice(end);
            }
        }},
    };
}
