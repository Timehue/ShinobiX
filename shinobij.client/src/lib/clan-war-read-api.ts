import {clanWarViewerCache as viewerCache} from './clan-war-cache-state';
import {retryDynamicImport} from './lazyWithRetry';
import type {CwWar} from './clan-war-api';
export type {CwWar,CwChallenge,CwChallengeMode,CwChallengeResult} from './clan-war-api';

export const sharedClanWarCache:Record<string,CwWar>=viewerCache.cache;
export {onClanWarChange} from './clan-war-cache-state';

// An empty list is authoritative too. A failed read leaves the last projection alone.
const listReaders = new Set<(wars: CwWar[]) => void>();
export function onClanWarList(read: (wars: CwWar[]) => void) {
    listReaders.add(read);
    return () => { listReaders.delete(read); };
}

/** A missed poll must not unmount an occupied shrine or a live queue. */
export async function cwPollWars():Promise<CwWar[] | null> {
    const viewer=viewerCache.scope();
    try {
        const list=await retryDynamicImport(()=>import('./clan-war-list'));
        if (!viewerCache.current(viewer)) return [];
        const wars = await list.listClanWars(viewer);
        if (!viewerCache.current(viewer)) return [];
        if (wars) for (const read of listReaders) read(wars);
        return wars;
    }catch{return null;}
}
export async function cwListWars():Promise<CwWar[]> {
    return await cwPollWars() ?? [];
}
