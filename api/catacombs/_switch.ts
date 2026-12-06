/**
 * The Catacombs' off switch, for the owner (api/admin/catacombs-operations.ts).
 *
 * It lives in the store, not in the environment, so closing the mode needs no
 * deploy. Closed means nobody forms, joins or readies a party and no run
 * starts. A run already open plays to its end and is paid, and the shop stays
 * open: both only spend or pay what was already earned.
 */
import { kv } from '../_storage.js';

export const CATACOMBS_SWITCH_KEY = 'catacombs:switch';
export const CATACOMBS_CLOSED_ERROR = { error: 'The Catacombs are closed for now.', errorCode: 'closed' } as const;

export type CatacombsSwitch = { closed: boolean; at: number };

/** True when the owner has closed the mode. A store that cannot be read counts as open: runs are bounded and paid by the server either way. */
export async function catacombsClosed(): Promise<boolean> {
    try { return (await kv.get<CatacombsSwitch>(CATACOMBS_SWITCH_KEY))?.closed === true; } catch { return false; }
}

export async function setCatacombsClosed(closed: boolean, now = Date.now()): Promise<CatacombsSwitch> {
    const next: CatacombsSwitch = { closed, at: now };
    if (closed) {
        if ((await kv.set(CATACOMBS_SWITCH_KEY, next)) === null) throw new Error('The Catacombs switch could not be saved.');
    } else await kv.del(CATACOMBS_SWITCH_KEY);
    return next;
}
