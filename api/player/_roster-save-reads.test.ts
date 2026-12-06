import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSaveProjectionMemo } from './_roster-save-reads.js';
import type { KvVersionedRow } from '../_storage-projection.js';

type Row = { version: string; value: Record<string, unknown> | null };

function fakeStore(rows: Map<string, Row>) {
    const env = { asked: [] as (string | null)[][], returnedValues: 0, fail: false };
    const store = {
        mget: async <T extends unknown[]>(...keys: string[]) => keys.map(key => rows.get(key)?.value ?? null) as T,
        mgetProjectedIfChanged: async (keys: string[], known: (string | null)[]): Promise<KvVersionedRow[]> => {
            env.asked.push(known);
            if (env.fail) throw new Error('query failed');
            return keys.map((key, i) => {
                const row = rows.get(key);
                if (!row) return null;
                if (row.version === known[i]) return { version: row.version };
                env.returnedValues += 1;
                return { version: row.version, value: row.value };
            });
        },
    };
    return { env, store };
}

const projection = { n: ['n'] };

test('only changed saves are returned by the second read, with the same result', async () => {
    const rows = new Map<string, Row>([['a', { version: '1', value: { n: 1 } }], ['b', { version: '1', value: null }]]);
    const { env, store } = fakeStore(rows);
    const read = createSaveProjectionMemo(projection);
    assert.deepEqual(await read(store, ['a', 'b', 'gone']), [{ n: 1 }, null, null]);
    assert.deepEqual(await read(store, ['a', 'b', 'gone']), [{ n: 1 }, null, null]);
    assert.deepEqual(env.asked, [[null, null, null], ['1', '1', null]]);
    assert.equal(env.returnedValues, 2);

    rows.set('a', { version: '2', value: { n: 2 } });
    rows.delete('b');
    assert.deepEqual(await read(store, ['a', 'b']), [{ n: 2 }, null]);
    await read(store, ['a', 'b']);
    assert.deepEqual(env.asked.at(-1), ['2', null], 'a deleted row is forgotten');
});

test('rows past the size bound are read again every time', async () => {
    const rows = new Map<string, Row>([['a', { version: '1', value: { n: 1 } }], ['b', { version: '1', value: { n: 'x'.repeat(100) } }]]);
    const { env, store } = fakeStore(rows);
    const read = createSaveProjectionMemo(projection, 50);
    await read(store, ['a', 'b']);
    await read(store, ['a', 'b']);
    assert.deepEqual(env.asked.at(-1), ['1', null]);
});

test('a failing versioned read falls back to reading everything', async (t) => {
    t.mock.method(console, 'warn', () => undefined);
    const rows = new Map<string, Row>([['a', { version: '1', value: { n: 1 } }]]);
    const { env, store } = fakeStore(rows);
    const read = createSaveProjectionMemo(projection);
    await read(store, ['a']);
    env.fail = true;
    assert.deepEqual(await read(store, ['a']), [{ n: 1 }]);
    env.fail = false;
    await read(store, ['a']);
    assert.deepEqual(env.asked.at(-1), ['1'], 'a passing failure does not discard what is held');
});

test('a store without the versioned read is read in full', async () => {
    const read = createSaveProjectionMemo(projection);
    const mget = async <T extends unknown[]>() => [{ n: 5, other: 1 }] as unknown as T;
    assert.deepEqual(await read({ mget }, ['a']), [{ n: 5 }]);
});
