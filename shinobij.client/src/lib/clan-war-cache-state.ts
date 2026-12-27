import {getSocketAuth} from '../authFetch';
import {createClanWarViewerCache} from './clan-war-viewer-cache';
import type {CwWar} from './clan-war-api';

// The queue, shrine and list can all be the first to learn about a fight.
// Notify the battle host immediately even if a later list poll is unchanged.
const listeners = new Set<() => void>();
export function onClanWarChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export const clanWarViewerCache = createClanWarViewerCache<CwWar>(() => getSocketAuth().name, (war, previous) => {
    if (!previous || war.endedAt !== previous.endedAt || war.warCrateId !== previous.warCrateId
        || JSON.stringify(war.pendingChallenges) !== JSON.stringify(previous.pendingChallenges)) {
        for (const notify of listeners) notify();
    }
});
