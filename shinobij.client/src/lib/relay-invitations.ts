import { DUNGEON_ELEMENTS, type DungeonElement } from '../../../shared/elemental-dungeons';

export type RelayInvitation = { id: string; host: string; room: string; detail?: string; element?: DungeonElement };

/** The server rechecks the room and door before spending the key. Only
 * recognize the precise door label so older notices remain selectable. */
export function readRelayInvitations(value: unknown): RelayInvitation[] | null {
    if (!Array.isArray(value)) return null;
    const result: RelayInvitation[] = [];
    for (const row of value) {
        if (typeof row?.id !== 'string' || !row.id.trim() || typeof row.host !== 'string' || !row.host.trim()
            || typeof row.room !== 'string' || !/^[a-f0-9]{12}$/.test(row.room)
            || (row.detail !== undefined && typeof row.detail !== 'string')
            || result.some(item => item.room === row.room || item.id === row.id)) return null;
        const { id, host, room, detail } = row;
        result.push({ id, host, room, detail, element: DUNGEON_ELEMENTS.find(e => detail === e + ' door') });
    }
    return result;
}
