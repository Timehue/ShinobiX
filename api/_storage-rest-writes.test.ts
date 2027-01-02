import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onKeyWritten } from './_kv-write-signal.js';

test('REST writes wake subscribers exactly once after confirmation', async (t) => {
    process.env.NODE_ENV = 'test';
    for (const name of ['SHINOBIX_QA_MEMORY_KV', 'DATABASE_URL', 'SUPABASE_POSTGRES_URL',
        'SUPABASE_DNS_BYPASS', 'SUPABASE_DNS_HOST', 'SUPABASE_HARDCODED_IP']) delete process.env[name];
    process.env.SUPABASE_URL = 'http://127.0.0.1:6601';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'local-write-test';

    const key = 'pvp:rest-session';
    const requests: string[] = [];
    let signals = 0;
    t.after(onKeyWritten(key, () => { signals++; }));
    let reply: () => Response = () => new Response(null, { status: 201 });
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        assert.equal(url.origin, process.env.SUPABASE_URL);
        requests.push(init?.method + ' ' + url.pathname);
        return reply();
    });
    const { kv } = await import('./_storage.js');
    await t.test('a read, an unrelated key and a rejected condition stay silent', async () => {
        await kv.set('other', 3);
        reply = () => Response.json([{ value: { turn: 1 }, expires_at: null }]);
        assert.deepEqual(await kv.get(key), { turn: 1 });
        reply = () => Response.json(false);
        assert.equal(await kv.set(key, 'a', { nx: true }), null);
        assert.equal(await kv.compareSet(key, 'a', 'b'), false);
        reply = () => new Response(null, { status: 204, headers: { 'Content-Range': '*/0' } });
        assert.equal(await kv.delIfEqual(key, 'a'), false);
        assert.equal(await kv.del(key), 0);
        assert.equal(signals, 0);
    });

    await t.test('individual writes, counters and bulk deletion signal the correct keys', async () => {
        reply = () => new Response(null, { status: 201 });
        await kv.set(key, 0);
        assert.equal(signals, 1);
        reply = () => Response.json(true);
        assert.equal(await kv.set(key, 1, { nx: true }), 'OK');
        assert.equal(await kv.compareSet(key, 1, 2), true);
        reply = () => Response.json(3);
        assert.equal(await kv.incr(key), 3);
        assert.equal(signals, 4);
        reply = () => new Response(null, { status: 204 });
        await kv.hset(key, { state: 'ready' });
        await kv.hdel(key, 'state');
        assert.equal(signals, 6);
        reply = () => new Response(null, { status: 204, headers: { 'Content-Range': '*/1' } });
        assert.equal(await kv.delIfEqual(key, 3), true);
        assert.equal(await kv.del(...Array.from({ length: 205 }, (_, i) => 'turn-' + i), key), 2);
        assert.equal(signals, 8);
    });

    for (const op of ['hset', 'hdel'] as const) {
        await t.test(op + ' never replays an ambiguous write as a whole row replacement', async () => {
            const start = requests.length;
            const before = signals;
            reply = () => requests.length === start + 1
                ? Response.json({ message: 'confirmation lost' }, { status: 400 })
                : Response.json([{ value: { turn: 9 }, expires_at: null }]);
            await assert.rejects(op === 'hset' ? kv.hset(key, { turn: 8 }) : kv.hdel(key, 'turn'), /confirmation lost/);
            assert.deepEqual(requests.slice(start), ['POST /rest/v1/rpc/kv_' + op]);
            assert.equal(signals, before);
        });
    }

    await t.test('only object fields are hash keys', async () => {
        reply = () => Response.json([{ value: ['not a field'], expires_at: null }]);
        assert.deepEqual(await kv.hkeys(key), []);
        reply = () => Response.json([{ value: { good: 'art', empty: '', removed: null }, expires_at: null }]);
        assert.deepEqual(await kv.hkeys(key, { nonEmptyStrings: true }), ['good']);
    });
});
