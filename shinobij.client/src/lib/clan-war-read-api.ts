import {clanWarViewerCache as viewerCache} from './clan-war-cache-state';
import {retryDynamicImport} from './lazyWithRetry';
import type {CwWar} from './clan-war-api';
export type {CwWar,CwChallenge,CwChallengeMode,CwChallengeResult} from './clan-war-api';

export const sharedClanWarCache:Record<string,CwWar>=viewerCache.cache;
export {onClanWarChange} from './clan-war-cache-state';

/** A missed poll must not unmount an occupied shrine or a live queue. */
export async function cwPollWars():Promise<CwWar[] | null> {
    const viewer=viewerCache.scope();
    try {
        const list=await retryDynamicImport(()=>import('./clan-war-list'));
        return viewerCache.current(viewer)?await list.listClanWars(viewer):[];
    }catch{return null;}
}
export async function cwListWars():Promise<CwWar[]> {
    return await cwPollWars() ?? [];
}
