import { test } from 'node:test';
import assert from 'node:assert/strict';

// Use the installed REST client to build the requests. Only the transport
// is local to this test. Treat each comparison as an exact JSON value.
test('the REST adapter releases only the exact stored reservation', async () => {
    process.env.NODE_ENV = 'test';
    for (const name of ['SHINOBIX_QA_MEMORY_KV', 'DATABASE_URL', 'SUPABASE_POSTGRES_URL',
        'SUPABASE_DNS_BYPASS', 'SUPABASE_DNS_HOST', 'SUPABASE_HARDCODED_IP']) delete process.env[name];
    process.env.SUPABASE_URL = 'http://127.0.0.1:6601';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'local-reservation-test';

    const calls: { key: string | null; value: string | null }[] = [];
    const key = 'lock:training:route';
    const fetch = globalThis.fetch;
    let stored: unknown;
    let rejectRelease = false;
    globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        assert.equal(url.origin, process.env.SUPABASE_URL);
        if (url.pathname === '/rest/v1/rpc/kv_set_nx') {
            assert.equal(init?.method, 'POST');
            const { p_key, p_value } = JSON.parse(String(init?.body));
            assert.equal(p_key, key);
            const acquired = stored === undefined;
            if (acquired) stored = p_value;
            return Response.json(acquired);
        }
        assert.equal(url.pathname, '/rest/v1/kv_store');
        assert.equal(init?.method, 'DELETE');
        const match = { key: url.searchParams.get('key'), value: url.searchParams.get('value') };
        calls.push(match);
        if (rejectRelease) return Response.json({ message: 'write unavailable' }, { status: 400 });
        const same = match.key === 'eq.' + key && match.value === 'eq.' + JSON.stringify(stored);
        if (same) stored = undefined;
        return new Response(null, { status: 204, headers: { 'Content-Range': same ? '*/1' : '*/0' } });
    };
    try {
        const { kv } = await import('./_storage.js');
        const { withKvLock } = await import('./_lock.js');
        const values = ['first-owner', '17', 17, 'true', true, { at: 1000, by: 'healer' }, ['a', 'b'], 'a,b "c"'];
        for (const owner of values) {
            stored = owner;
            assert.equal(await kv.delIfEqual(key, owner), true);
            assert.equal(stored, undefined);
        }
        assert.deepEqual(calls, values.map(owner => ({ key: 'eq.' + key, value: 'eq.' + JSON.stringify(owner) })));
        stored = 17;
        assert.equal(await kv.delIfEqual(key, '17'), false);
        assert.equal(stored, 17);
        assert.equal(await kv.delIfEqual(key, undefined), false);
        assert.equal(await kv.delIfEqual(key, 17n), false);
        assert.equal(await kv.delIfEqual(key, NaN), false);
        assert.equal(calls.length, values.length + 1);
        rejectRelease = true;
        assert.equal(await kv.delIfEqual(key, 17), false);
        assert.equal(stored, 17);
        assert.equal(calls.length, values.length + 2);

        rejectRelease = false;
        stored = undefined;
        const opts = { maxAttempts: 1, failClosed: true };
        await withKvLock('training:route', async () => { assert.equal(typeof stored, 'string'); }, opts);
        assert.equal(stored, undefined, 'the next action can immediately acquire the same lock');
        await withKvLock('training:route', async () => { stored = 'replacement-owner'; }, opts);
        assert.equal(stored, 'replacement-owner', 'a late release cannot free a replacement lock');
    } finally {
        globalThis.fetch = fetch;
    }
});
