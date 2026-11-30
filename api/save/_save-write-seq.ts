/*
 * The player-save write counter (full-game audit P5, phase 2).
 *
 * `_writeSeq` is a top-level field of the save document that goes up by one on
 * EVERY committed write, whoever made it (commitPlayerSaveRecord stamps it;
 * no caller has to remember). It is what a save compare-and-set matches on.
 *
 * It is not `_saveVersion`. That stamp is the owner's open client's contract:
 * it moves only when the client must refetch, so the idle-recovery settle and
 * the slim migration deliberately leave it alone (see unversionedSettledRecord).
 * Two different documents can therefore carry the same `_saveVersion`, which
 * is why the version cannot be the compare key. The counter has no such
 * exception, and the client never reads or sends it.
 *
 * A save written before this existed has no counter: that reads as 0, and its
 * first write adopts 1.
 */
export const SAVE_WRITE_SEQ_FIELD = '_writeSeq';

/**
 * The fields a counter compare-and-set matches. The counter alone identifies a
 * write once every running process stamps it. `_saveVersion` and `_saveAt` ride
 * along for the minutes of a deploy when an older build can still commit a
 * write that carries the stored counter forward unchanged: every write that
 * build makes moves one of the two.
 */
export const SAVE_WRITE_MATCH_FIELDS: readonly string[] = [SAVE_WRITE_SEQ_FIELD, '_saveVersion', '_saveAt'];

/** The counter a stored or intended save carries; 0 when absent or not a usable counter. */
export function saveWriteSeq(record: unknown): number {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return 0;
    const raw = (record as Record<string, unknown>)[SAVE_WRITE_SEQ_FIELD];
    return typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
}

/**
 * The counter the next write carries: one above every record given. A restore
 * passes the live save and the backup, so the restored row is newer than both
 * and no writer holding either can match it.
 */
export function nextSaveWriteSeq(...records: unknown[]): number {
    const max = records.reduce<number>((current, record) => Math.max(current, saveWriteSeq(record)), 0);
    if (max >= Number.MAX_SAFE_INTEGER) throw new RangeError('Save write counter space exhausted.');
    return max + 1;
}

/**
 * Make `record` carry exactly the counter `stored` has (none when it has none).
 * For a writer that builds its record from client input: the counter is the
 * server's, so whatever the request body said about it is discarded.
 */
export function carryStoredSaveWriteSeq<T extends Record<string, unknown>>(record: T, stored: unknown): T {
    const seq = saveWriteSeq(stored);
    if (seq > 0) (record as Record<string, unknown>)[SAVE_WRITE_SEQ_FIELD] = seq;
    else delete (record as Record<string, unknown>)[SAVE_WRITE_SEQ_FIELD];
    return record;
}
