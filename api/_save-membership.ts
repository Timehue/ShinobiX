import { kv, type KvLike } from './_storage.js';
import { readKvProjection } from './_storage-projection.js';

/** The character fields a membership check reads. */
export type SaveMembership = { character?: { name?: string; village?: string; clan?: string } };

const MEMBERSHIP_PROJECTION = {
    name: ['character', 'name'],
    village: ['character', 'village'],
    clan: ['character', 'clan'],
} as const;

/**
 * A player's name, village and clan, read from the same `save:<name>` row a
 * full `kv.get` would read, in one query, without transferring the rest of
 * the save. It is exactly as fresh as the full read (Postgres projects the
 * current row; `save:` rows are never served from the read cache), so it is
 * safe for the membership checks that gate a write.
 *
 * Never persist the result: it is a partial record. A row with none of these
 * fields (no character, or a malformed save) falls back to the full read, so
 * every caller sees exactly what it saw before.
 */
export async function readSaveMembership(
    name: string,
    store: Pick<KvLike, 'get' | 'mget' | 'mgetProjected'> = kv,
): Promise<SaveMembership | null> {
    const key = `save:${name}`;
    const [row] = await readKvProjection(store, [key], MEMBERSHIP_PROJECTION);
    if (!row) return null;
    if (!Object.hasOwn(row, 'name') && !Object.hasOwn(row, 'village') && !Object.hasOwn(row, 'clan')) {
        return store.get<SaveMembership>(key);
    }
    return { character: row as SaveMembership['character'] };
}
