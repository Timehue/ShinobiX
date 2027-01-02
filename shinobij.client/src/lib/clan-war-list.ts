import {clanWarViewerCache as viewerCache} from './clan-war-cache-state';
import type {CwWar} from './clan-war-api';

// Reject the entire snapshot before notifying any readers. A half-updated list
// can open or close a battle even when the rest of the reply is unusable.
export function validWar(war: CwWar | undefined): war is CwWar {
    if (!war || typeof war.id !== "string" || !war.id.trim() || !Number.isFinite(war.updatedAt)
        || !Array.isArray(war.clans) || war.clans.length !== 2 || !war.clans.every(name => typeof name === "string" && name.trim())
        || !war.hp || typeof war.hp !== "object" || !Array.isArray(war.pendingChallenges) || !Array.isArray(war.completedChallenges)
        || [...war.pendingChallenges, ...war.completedChallenges].some(ch => !ch?.id || !ch.status)) return false;
    const view = war.campaignView;
    return view === undefined || !!(view?.instanceId && view.normal && view.scores
        && Array.isArray(view.queue) && view.queue.every(entry => Array.isArray(entry?.players))
        && Array.isArray(view.matches) && Array.isArray(view.shrines) && Array.isArray(view.eligibleMembers)
        && Array.isArray(view.eligibleRosters) && Array.isArray(view.contributions));
}

// A poll started before a declaration cannot see the new campaign. Its
// subscribers should read the same fresh state as the declaring screen.
let revision = 0;
export function invalidateWarList(viewer: number) {
    if (inFlight?.viewer === viewer) {
        revision++;
        inFlight = null;
    }
}

// Coalesce simultaneous pollers only for the same captured viewer.
let inFlight:{viewer:number;promise:Promise<CwWar[] | null>}|null=null;
export async function listClanWars(viewer:number):Promise<CwWar[] | null> {
    if(inFlight?.viewer===viewer)return inFlight.promise;
    const started = revision;
    const promise=(async()=>{
        try {
            const response=await fetch('/api/clan/war/list',{signal:AbortSignal.timeout(12_000)});
            if(!response.ok)return null;
            const data=await response.json() as {ok?:boolean;wars?:CwWar[]};
            if(!viewerCache.current(viewer))return [];
            if (started !== revision) return listClanWars(viewer);
            if (data?.ok === false || !Array.isArray(data?.wars) || !data.wars.every(validWar)) return null;
            return data.wars.map(war=>viewerCache.accept(war,viewer)!);
        }catch{return null;}
    })();
    inFlight={viewer,promise};
    try{return await promise;}
    finally{if(inFlight?.promise===promise)inFlight=null;}
}
