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
