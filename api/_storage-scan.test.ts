import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { _makeMemoryKv, _pgKvForTest, closeStoragePool, type KvLike } from './_storage.js';
import { scanKv, scanKvValues } from './_storage-scan.js';

test('Postgres scans keys and values in one indexed query and never seeds the read cache', async (t) => {
    process.env.DATABASE_URL = 'postgresql://scan-test:scan-test@127.0.0.1/scan-test';
    t.after(closeStoragePool);
    const war = { id: 'a', villages: ['Stormveil Village', 'Frostfang Village'] };
    let selects = 0;
    t.mock.method(pg.Pool.prototype, 'query', async (sql: string, params: unknown[]) => {
        selects += 1;
        if (sql.startsWith('SELECT key, value FROM')) {
            assert.match(sql, /key LIKE \$1/);
            assert.match(sql, /expires_at IS NULL OR expires_at > now\(\)/);
            // `_` and `%` in a prefix are literal, `*` is the wildcard.
            assert.deepEqual(params, ['world:war:%']);
            return { rows: [{ key: 'world:war:a', value: war }, { key: 'world:war:b', value: null }] };
        }
        assert.match(sql, /^SELECT value, expires_at/);
        return { rows: [{ value: war, expires_at: null }] };
    });
    assert.deepEqual(await scanKv(_pgKvForTest, 'world:war:*'), [{ key: 'world:war:a', value: war }]);
    assert.equal(selects, 1, 'one round trip, not keys() then mget()');
    assert.deepEqual(await _pgKvForTest.get('world:war:a'), war);
    assert.equal(selects, 2, 'the scan did not fill the full-value cache');
});

test('other backends keep keys() + mget(), and a row deleted in between is left out', async (t) => {
    const store = _makeMemoryKv();
    await store.set('world:war:a', { id: 'a' });
    await store.set('world:war:b', { id: 'b' });
    await store.set('world:other', { id: 'x' });
    const keys = t.mock.method(store, 'keys');
    const mget = t.mock.method(store, 'mget', async (...wanted: string[]) =>
        wanted.map((key) => (key === 'world:war:b' ? null : { id: key.slice(-1) })));
    const rows = await scanKv(store, 'world:war:*');
    assert.deepEqual(rows.map((row) => row.key).sort(), ['world:war:a']);
    assert.equal(keys.mock.callCount(), 1);
    assert.equal(mget.mock.callCount(), 1);
});

test('an empty scan makes no value read', async () => {
    let mgets = 0;
    const store: Pick<KvLike, 'keys' | 'mget'> = {
        async keys() { return []; },
        async mget<T extends unknown[]>() { mgets += 1; return [] as (T[number] | null)[]; },
    };
    assert.deepEqual(await scanKvValues(store, 'world:war:*'), []);
    assert.equal(mgets, 0);
});
