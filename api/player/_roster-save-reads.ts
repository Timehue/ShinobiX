/**
 * The roster rebuild reads a slice of EVERY registered save, dormant accounts
 * included. This keeps each slice with its row version, so a later build
 * transfers and parses only the saves that changed.
 *
 * Only the raw stored slice is kept. Settlement, travel, locks and presence are
 * still worked out on every build. A backend without
 * `mgetProjectedIfChanged` (memory, REST) reads everything, as before.
 */
import type { KvLike } from '../_storage.js';
import { readKvProjection, type KvProjection, type KvVersionedRow } from '../_storage-projection.js';

type Value = Record<string, unknown> | null;
type Entry = { version: string; value: Value; size: number };
type Store = Pick<KvLike, 'mget' | 'mgetProjected' | 'mgetProjectedIfChanged'>;

/** Bound on retained JSON text. Rows past it are simply re-read on every build. */
const MAX_MEMO_CHARS = 64 * 1024 * 1024;

export function createSaveProjectionMemo(projection: KvProjection, maxChars = MAX_MEMO_CHARS) {
    let memo = new Map<string, Entry>();
    let warnedAt = 0;
    return async (store: Store, keys: string[]): Promise<Value[]> => {
        if (!keys.length) return [];
        if (!store.mgetProjectedIfChanged) return readKvProjection(store, keys, projection);
        // Captured before the await: an overlapping build may replace `memo`.
        const held = keys.map(key => memo.get(key));
        let rows: KvVersionedRow[];
        try {
            rows = await store.mgetProjectedIfChanged(keys, held.map(entry => entry?.version ?? null), projection);
        } catch (error) {
            // The roster must not depend on the shortcut. Read it all instead.
            // The memo stays: the database re-checks every held version next time.
            if (Date.now() - warnedAt >= 600_000) {
                warnedAt = Date.now();
                console.warn('[roster] versioned save read failed; reading every save', error);
            }
            return readKvProjection(store, keys, projection);
        }
        const next = new Map<string, Entry>();
        let total = 0;
        const values = keys.map((key, i) => {
            const row = rows[i];
            if (!row) return null;
            const entry = row.value !== undefined
                ? { version: row.version, value: row.value, size: JSON.stringify(row.value).length }
                : held[i]!;
            if (total + entry.size <= maxChars) {
                next.set(key, entry);
                total += entry.size;
            }
            return entry.value;
        });
        memo = next; // deleted, expired and unregistered accounts drop out here
        return values;
    };
}
