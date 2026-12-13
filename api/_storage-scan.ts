import type { KvLike } from './_storage.js';

export type KvScanRow<T> = { key: string; value: T };

/**
 * Every live row whose key matches `pattern` (`*` and `?` wildcards, as in
 * `kv.keys`), with its value. Rows with a null value are left out, which is
 * what every `keys()` + `mget()` caller did with a row deleted between the two
 * reads.
 *
 * On Postgres this is one query (`scanValues`). Other backends keep their
 * existing `keys()` + `mget()` routing, so tests that spy on those still see
 * them called.
 */
export async function scanKv<T = unknown>(
    store: Pick<KvLike, 'keys' | 'mget' | 'scanValues'>,
    pattern: string,
): Promise<Array<KvScanRow<T>>> {
    if (store.scanValues) {
        const rows = await store.scanValues(pattern);
        return rows.filter((row) => row.value != null) as Array<KvScanRow<T>>;
    }
    const keys = await store.keys(pattern);
    if (!keys.length) return [];
    const values = await store.mget<T[]>(...keys);
    const rows: Array<KvScanRow<T>> = [];
    keys.forEach((key, index) => {
        const value = values[index];
        if (value != null) rows.push({ key, value: value as T });
    });
    return rows;
}

/** Just the values of `scanKv`, in the same order. */
export async function scanKvValues<T = unknown>(
    store: Pick<KvLike, 'keys' | 'mget' | 'scanValues'>,
    pattern: string,
): Promise<T[]> {
    return (await scanKv<T>(store, pattern)).map((row) => row.value);
}
