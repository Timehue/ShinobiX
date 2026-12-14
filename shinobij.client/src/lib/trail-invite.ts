import type { RelayActivity } from '../../../shared/seal-relay';

// Only a successful room response for this exact run may link a combat
// request. An old invite in session storage is merely a reconnect hint.
const active = new Map<RelayActivity, { token: string; code: string }>();
export function markSharedTrail(activity: RelayActivity, token: string, code?: string) {
    if (code) active.set(activity, { token, code });
    else if (active.get(activity)?.token === token) active.delete(activity);
}
export function combatInvite(activity: RelayActivity, token?: string) {
    const seat = active.get(activity);
    return seat && seat.token === token ? seat.code : undefined;
}

const emblemKey = (name: string) => 'expedition-emblem.v1.' + name;
export function equippedEmblem(name: string) {
    try { return Number(localStorage.getItem(emblemKey(name)) ?? -1); } catch { return -1; }
}
export function wearEmblem(name: string, index: number) {
    try { localStorage.setItem(emblemKey(name), String(index)); } catch { /* Journal still works in this view. */ }
}

export function trailKey(activity: RelayActivity, player: string) {
    return 'seal-relay.v1.' + activity + '.' + player;
}

export function rememberTrail(activity: RelayActivity, player: string, code: string) {
    try {
        const key = trailKey(activity, player);
        if (code) sessionStorage.setItem(key, code);
        else sessionStorage.removeItem(key);
    } catch { /* The invitation can also be entered on the map. */ }
}
