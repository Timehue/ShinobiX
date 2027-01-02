import { setSectorReopen } from './sector-return';
export { clanWarLaunchOrigin } from './clan-war-launch-origin';

export const CLAN_WAR_ROUTE = 'clanWarChallenge.v1';
export type ClanWarRoute = {
    warId?: string;
    challengeId?: string;
    mode?: string;
    battleId?: string | null;
    fromPlayer?: string;
    fromPlayer2?: string | null;
    acceptedPlayer?: string | null;
    acceptedPlayer2?: string | null;
    campaignVersion?: number;
    returnScreen?: string;
    shrineSector?: number;
    shrineWindowIndex?: number;
};

// Keep the selected table usable in this tab if session storage fills up.
// The server still decides who can join and how the battle ends.
let temporary: string | null | undefined;
export function readClanWarRouteText(): string | null {
    if (temporary !== undefined) return temporary;
    try { return sessionStorage.getItem(CLAN_WAR_ROUTE); } catch { return null; }
}

export function readClanWarRoute(raw = readClanWarRouteText()): ClanWarRoute {
    try {
        const value = JSON.parse(raw ?? 'null');
        if (typeof value?.warId === 'string' && value.warId.trim()
            && typeof value.challengeId === 'string' && value.challengeId.trim()) return value;
    } catch { /* A damaged bookmark has no battle. */ }
    return {};
}

export function storeClanWarRoute(route: ClanWarRoute): void {
    const raw = JSON.stringify(route);
    try {
        sessionStorage.setItem(CLAN_WAR_ROUTE, raw);
        temporary = undefined;
    } catch { temporary = raw; }
}

export function clearClanWarRoute(raw: string): void {
    if (readClanWarRouteText() !== raw) return;
    try {
        sessionStorage.removeItem(CLAN_WAR_ROUTE);
        temporary = undefined;
    } catch { temporary = null; }
}

export function clanWarReturnTarget(route = readClanWarRoute()): 'clan' | 'worldMap' {
    return route.returnScreen === 'worldMap' ? 'worldMap' : 'clan';
}

export function prepareClanWarReturn(route = readClanWarRoute()): 'clan' | 'worldMap' {
    const target = clanWarReturnTarget(route);
    if (target === 'worldMap' && Number.isSafeInteger(route.shrineSector)) setSectorReopen(route.shrineSector!);
    try {
        if (target === 'clan') sessionStorage.setItem('clan.initialView', 'wars');
        else if (route.warId && Number.isSafeInteger(route.shrineWindowIndex)) {
            sessionStorage.setItem('clan.shrineReopen', JSON.stringify({ warId: route.warId, index: route.shrineWindowIndex }));
        }
    } catch { /* A missing panel hint must not change the destination. */ }
    return target;
}
