import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = randomUUID();

let kv: typeof import('../_storage.js').kv;
let issue: typeof import('../_auth.js').issuePlayerToken;
let blocks: typeof import('./blocks.js').default;
let rules: typeof import('./_blocks.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken: issue } = await import('../_auth.js'));
    rules = await import('./_blocks.js');
    const route = (await import('./blocks.js')).default;
    blocks = typeof route === 'function' ? route : route.default;
});

async function change(name: string, body: unknown) {
    const result = { status: 200, body: {} as { blocked?: string[]; target?: string; requested?: string; error?: string } };
    const res = {
        setHeader: () => res, end: () => res,
        status(code: number) { result.status = code; return res; },
        json(data: typeof result.body) { result.body = data; return res; },
    };
    await blocks({
        method: 'POST', query: {}, body,
        headers: { 'x-player-name': name, 'x-player-token': issue(name)! },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return result;
}

test('two requests for the last block slot cannot remove an existing block', async () => {
    const owner = 'cedar';
    const existing = Array.from({ length: rules.MAX_BLOCKED_PLAYERS - 1 }, (_, i) => 'guest' + i);
    await kv.set(rules.blockListKey(owner), existing);
    const names = ['amber', 'maple'];
    for (const name of names) await kv.set('save:' + name, { character: { name } });
    const sends = await Promise.all(names.map(target => change(owner, { target, blocked: true })));
    assert.deepEqual(sends.map(reply => reply.status).sort(), [200, 409]);
    const winner = names[sends.findIndex(reply => reply.status === 200)];
    const other = names.find(name => name !== winner)!;
    assert.match(sends.find(reply => reply.status === 409)!.body.error!, /unblock/i);
    assert.deepEqual(await rules.blockedPlayersFor(owner), [winner, ...existing]);
    assert.equal((await change(owner, { target: winner, blocked: true })).status, 200);
    assert.equal((await change(owner, { target: winner, blocked: false })).status, 200);
    assert.equal((await change(owner, { target: other, blocked: true })).status, 200);
    assert.deepEqual(await rules.blockedPlayersFor(owner), [other, ...existing]);
});

test('confirm the resolved player and refuse a missing or malformed unblock choice', async () => {
    const owner = 'breeze';
    await kv.set('save:willow', { character: { name: 'Willow', accountName: 'Silver Finch' } });
    await kv.set('account-name:silverfinch', 'willow');
    const result = await change(owner, { target: 'Silver Finch', blocked: true });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, target: 'willow', requested: 'silverfinch', blocked: ['willow'] });
    for (const blocked of [undefined, null, 0, 'false']) {
        assert.equal((await change(owner, { target: 'Willow', blocked })).status, 400);
    }
    assert.deepEqual(await rules.blockedPlayersFor(owner), ['willow']);
});
