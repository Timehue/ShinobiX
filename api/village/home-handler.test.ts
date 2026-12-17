import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

test('Home visits require authentication and town presence, ignore proposed payouts and bind one visit per player', async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'home-visit-handler-test-key-only-32-bytes';
    const { issuePlayerToken } = await import('../_auth.js');
    const { kv } = await import('../_storage.js');
    const { onlineStore } = await import('../_realtime/online-store.js');
    const handler = (await import('./home.js')).default as unknown as typeof import('./home.js').default;
    const name = 'baytree';
    const visit = randomUUID();
    await kv.set('save:' + name, { character: { name, village: 'Frostfang Village', level: 15 }, _saveVersion: 1 });
    async function post(body: Record<string, unknown>, signedIn = true) {
        let code = 0;
        const res = { setHeader() {}, status(n: number) { code = n; return res; }, json() {}, end() {} };
        await handler({ method: 'POST', body: { playerName: name, skill: 'hunter', hidden: false, visit, ...body },
            headers: signedIn ? { 'x-player-name': name, 'x-player-token': issuePlayerToken(name)! } : {}, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
        return code;
    }
    assert.equal(await post({ action: 'start' }, false), 401);
    assert.equal(await post({ action: 'start', playerName: 'reed' }), 401);
    assert.equal(await post({ action: 'start' }), 409);
    onlineStore.upsert({ name, sector: 0, character: null });
    assert.equal(await post({ action: 'start', skill: 'unknown' }), 400);
    assert.equal(await post({ action: 'start', xp: 9000, elapsed: 999999 }), 200);
    assert.equal(await post({ action: 'start', visit: randomUUID() }), 409);
    assert.equal(await post({ action: 'stop', visit: randomUUID() }), 409);
    assert.equal(await post({ action: 'pulse', xp: 9000, elapsed: 999999 }), 200);
    onlineStore.remove(name);
    assert.equal(await post({ action: 'pulse', hidden: true }), 503);
    assert.equal(await post({ action: 'wake' }), 503);
    onlineStore.upsert({ name, sector: 0, character: null });
    assert.equal(await post({ action: 'wake' }), 200);
    assert.equal(await post({ action: 'stop' }), 200);
    assert.equal(await post({ action: 'pulse' }), 409);
    // The live visit sits in its side row (_home-visit.ts); read it the way the busy checks do.
    const { liveResidence } = await import('./_home-visit.js');
    const save = await kv.get<{ character: Record<string, unknown> }>('save:' + name);
    const live = await liveResidence(name, save!.character);
    assert.equal(live?.guide, 0);
    assert.equal(live?.active, null);
    assert.equal(await post({ action: 'start' }), 200);
    onlineStore.setInBattle(name, true);
    assert.equal(await post({ action: 'pulse' }), 200);
    assert.equal(await post({ action: 'pulse' }), 409);
    await kv.del('save:' + name);
});
