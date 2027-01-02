import { towerPlayerSlug, withTowerRequestDeadline, type TowerSession } from './towers-api';

type Room = {
    id: string; version: number; host: string; invited: string[]; status: 'forming' | 'launching' | 'active';
    members: Array<{ slug: string; displayName: string; ready: boolean }>;
    runId?: string;
};
export type PracticeView = {
    me: string; spawnId: string; party: Room | null;
    invitations: { id: string; host: string; memberCount: number }[];
};

const missing = 'Could not confirm the practice room. Check the room and try again.';
const label = (s: unknown) => typeof s === 'string' && !!s.trim();

function validRoom(room: Room, me: string) {
    if (!label(room?.id) || !Number.isSafeInteger(room.version) || room.version < 1
        || !Array.isArray(room.invited) || !room.invited.every(label)
        || !Array.isArray(room.members) || room.members.length < 1 || room.members.length > 3
        || !room.members.every(m => label(m?.slug) && label(m.displayName) && typeof m.ready === 'boolean')) return false;
    const seats = new Set(room.members.map(m => m.slug));
    if (!seats.has(me) || !seats.has(room.host) || seats.size !== room.members.length) return false;
    if (room.status === 'active') return label(room.runId) && seats.size > 1;
    return (room.status === 'forming' || room.status === 'launching') && room.runId == null;
}

/** Use the same participant and spawn checks on reads and changes. A response
 * for a previous event must not replace the current room or open a fight. */
export function weeklyPracticeRoom(player: string, spawnId: string, cancel: AbortSignal, change?: {
    action: string; target?: string; partyId?: string; version?: number;
}) {
    return withTowerRequestDeadline(async signal => {
        const response = await fetch('/api/weekly-boss-party', change ? {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...change, spawnId, requestId: crypto.randomUUID() }),
        } : { signal });
        const data = await response.json().catch(() => null) as (PracticeView & { error?: string }) | null;
        if (!response.ok || data?.error) throw new Error(typeof data?.error === 'string' && data.error || missing);
        if (!data || data.me !== towerPlayerSlug(player)) throw new Error(missing);
        if (data.spawnId !== spawnId) throw new Error('The weekly boss changed. Refresh the tracker.');
        if ((data.party !== null && !validRoom(data.party, data.me))
            || !Array.isArray(data.invitations) || !data.invitations.every(invite =>
                label(invite?.id) && label(invite.host) && Number.isInteger(invite.memberCount)
                && invite.memberCount >= 1 && invite.memberCount <= 3)
            || new Set(data.invitations.map(invite => invite.id)).size !== data.invitations.length) throw new Error(missing);
        return data;
    }, cancel);
}

export function practiceFight(fight: TowerSession): TowerSession {
    if (fight.towerId !== 'weekly-practice') throw new Error(missing);
    return fight;
}
