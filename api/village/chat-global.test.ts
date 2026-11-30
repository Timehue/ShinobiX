import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

// The Tavern's Global room (owner request 2026-11-29): one transcript for every
// village, on the same endpoint and under the same rules as a village room.
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'village-chat-global-test-secret-32-bytes-long';

type Handler = (req: never, res: never) => Promise<unknown>;
type Line = { author?: string; text?: string };
let chat: Handler;
let issuePlayerToken: (name: string) => string | null;
let kv: typeof import('../_storage.js').kv;
let GLOBAL: string;

function response() {
    const out: { statusCode: number; body?: unknown } = { statusCode: 200 };
    const res = { setHeader: () => res, status: (code: number) => { out.statusCode = code; return res; }, json: (body: unknown) => { out.body = body; return res; }, end: () => res };
    return { res: res as never, out };
}
function request(player: string, method: string, body: Record<string, unknown>, village: string) {
    return { method, body, query: { village }, headers: { 'content-type': 'application/json', 'x-player-token': issuePlayerToken(player)! },
        socket: { remoteAddress: '127.0.0.1' } } as never;
}
async function call(player: string, method: string, village: string, body: Record<string, unknown> = {}) {
    const r = response();
    await chat(request(player, method, body, village), r.res);
    return r.out;
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    chat = (await import('./chat.js')).default as unknown as Handler;
    ({ GLOBAL_CHAT_ROOM: GLOBAL } = await import('../../shared/chat-push.js'));
    await kv.set('save:frostglobal', { _saveVersion: 1, character: { name: 'frostglobal', village: 'Frostfang Village', level: 12 } });
    await kv.set('save:moonglobal', { _saveVersion: 1, character: { name: 'moonglobal', village: 'Moonshadow Village', level: 30 } });
});
after(() => { delete process.env.SHINOBIX_QA_MEMORY_KV; delete process.env.SESSION_SECRET; });

test('players from different villages read and post in one Global room', async () => {
    assert.equal((await call('frostglobal', 'POST', GLOBAL, { author: 'frostglobal', text: 'hello from frostfang' })).statusCode, 200);
    assert.equal((await call('moonglobal', 'POST', GLOBAL, { author: 'moonglobal', text: 'moonshadow here' })).statusCode, 200);
    const read = await call('frostglobal', 'GET', GLOBAL);
    assert.equal(read.statusCode, 200);
    assert.deepEqual((read.body as Line[]).map((line) => line.author), ['frostglobal', 'moonglobal']);
    // The title fields are still derived from the save, never the body.
    assert.equal((read.body as Array<{ level?: number }>)[1].level, 30);
});

test('a village room stays members-only beside it', async () => {
    assert.equal((await call('moonglobal', 'GET', 'Frostfang Village')).statusCode, 403);
    assert.equal((await call('moonglobal', 'POST', 'Frostfang Village', { author: 'moonglobal', text: 'let me in' })).statusCode, 403);
});

test('a silenced player can read Global but not post in it', async () => {
    const silenceKey = 'mod:silence:frostglobal'; // api/admin/moderation.ts SILENCE_KEY_PREFIX
    await kv.set(silenceKey, { until: Date.now() + 60_000, reason: 'test' });
    try {
        assert.equal((await call('frostglobal', 'GET', GLOBAL)).statusCode, 200);
        const refused = await call('frostglobal', 'POST', GLOBAL, { author: 'frostglobal', text: 'still talking' });
        assert.equal(refused.statusCode, 403, JSON.stringify(refused.body));
    } finally { await kv.del(silenceKey); }
});

test('Global keeps a longer tail than a village room', async () => {
    const { __resetRateLimitsForTest } = await import('../_ratelimit.js');
    for (let i = 0; i < 60; i++) {
        // The 20/min post limit is not under test here.
        if (i % 15 === 0) { __resetRateLimitsForTest(); for (const key of await kv.keys('*village-chat-post*')) await kv.del(key); }
        assert.equal((await call('moonglobal', 'POST', GLOBAL, { author: 'moonglobal', text: `line ${i}` })).statusCode, 200);
    }
    const lines = (await call('moonglobal', 'GET', GLOBAL)).body as Line[];
    assert.equal(lines.length, 50);
    assert.equal(lines[lines.length - 1].text, 'line 59');
});
