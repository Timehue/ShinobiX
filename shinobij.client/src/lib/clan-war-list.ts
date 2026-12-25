import {clanWarViewerCache as viewerCache} from './clan-war-cache-state';
import type {CwWar} from './clan-war-api';

// Coalesce simultaneous pollers only for the same captured viewer.
let inFlight:{viewer:number;promise:Promise<CwWar[] | null>}|null=null;
export async function listClanWars(viewer:number):Promise<CwWar[] | null> {
    if(inFlight?.viewer===viewer)return inFlight.promise;
    const promise=(async()=>{
        try {
            const response=await fetch('/api/clan/war/list',{signal:AbortSignal.timeout(12_000)});
            if(!response.ok)return null;
            const data=await response.json() as {wars?:CwWar[]};
            if(!viewerCache.current(viewer))return [];
            return Array.isArray(data.wars) ? data.wars.map(war=>viewerCache.accept(war,viewer)!) : null;
        }catch{return null;}
    })();
    inFlight={viewer,promise};
    try{return await promise;}
    finally{if(inFlight?.promise===promise)inFlight=null;}
}
