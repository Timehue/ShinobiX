import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

test('a login rebuilds the roster and announces the new revision; the hinted delta carries the change', async t => {
    const { kv } = await import('../_storage.js');
    const { __clearProcCache } = await import('../_proc-cache.js');
    const { __resetRosterDeltaForTests } = await import('./_roster-delta.js');
    const hint = await import('../_realtime/roster-hint.js');
    const handler = (await import('./roster.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    __clearProcCache(); __resetRosterDeltaForTests(); hint.__resetRosterHintForTests(() => 0);
    t.after(() => { __clearProcCache(); hint.__resetRosterHintForTests(); });
    const sent: Array<{ event: string; payload: { rev: string } }> = [];
    hint.setRosterHintBroadcast((event, payload) => sent.push({ event, payload: payload as { rev: string } }));

    const now = Date.now();
    await kv.hset('player:registry', { hintaki: { name: 'Hint Aki', level: 3, lastSeen: now } });
    await kv.set('save:hintaki', { character: { name: 'Hint Aki', level: 3, village: 'Stormveil Village', specialty: 'Ninjutsu' } });
    const get = async (query: Record<string, string>) => {
        let body: { rev: string; delta?: true; players: Array<{ name: string; level: number; character?: { level?: number } }> } | undefined;
        const res = { setHeader() {}, status() { return this; }, json(v: typeof body) { body = v; }, end() {} };
        await handler({ method: 'GET', query, headers: {} } as never, res as never);
        return body!;
    };
    const first = await get({});
    assert.equal(first.players[0]?.character?.level, 3);
    assert.equal(sent.length, 0, 'the first build after boot sends no hint');

    await kv.set('save:hintaki', { character: { name: 'Hint Aki', level: 4, village: 'Stormveil Village', specialty: 'Ninjutsu' } });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    hint.requestRosterRebuild();
    t.mock.timers.tick(hint.MIN_REBUILD_GAP_MS);
    t.mock.timers.reset();
    for (let i = 0; i < 200 && !sent.length; i++) await new Promise(r => setImmediate(r));

    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.event, 'roster:rev');
    assert.notEqual(sent[0]!.payload.rev, first.rev);
    const delta = await get({ since: first.rev, to: sent[0]!.payload.rev });
    assert.equal(delta.rev, sent[0]!.payload.rev);
    assert.ok(delta.delta);
    // The row's top-level level is the registry's; the public character is the save's.
    assert.deepEqual(delta.players.map(p => p.character?.level), [4]);
});

test('a cached roster read is not a build: it does not push the next early rebuild back', async t => {
    const { kv } = await import('../_storage.js');
    const { __clearProcCache } = await import('../_proc-cache.js');
    const { __resetRosterDeltaForTests } = await import('./_roster-delta.js');
    const hint = await import('../_realtime/roster-hint.js');
    const handler = (await import('./roster.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    let clock = 0;
    __clearProcCache(); __resetRosterDeltaForTests(); hint.__resetRosterHintForTests(() => clock);
    t.after(() => { __clearProcCache(); hint.__resetRosterHintForTests(); });
    const sent: unknown[] = [];
    hint.setRosterHintBroadcast((_event, payload) => sent.push(payload));
    const get = () => handler({ method: 'GET', query: {}, headers: {} } as never,
        { setHeader() {}, status() { return this; }, json() {}, end() {} } as never);

    await kv.hset('player:registry', { hintbo: { name: 'Hint Bo', level: 3, lastSeen: Date.now() } });
    await kv.set('save:hintbo', { character: { name: 'Hint Bo', level: 3, village: 'Stormveil Village', specialty: 'Ninjutsu' } });
    await get(); // the build, at clock 0
    clock = hint.MIN_REBUILD_GAP_MS + 10_000;
    await get(); // served from the process cache, long after the build

    await kv.set('save:hintbo', { character: { name: 'Hint Bo', level: 4, village: 'Stormveil Village', specialty: 'Ninjutsu' } });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    hint.requestRosterRebuild();
    // The gap since the BUILD has passed, so only the debounce is left.
    t.mock.timers.tick(hint.REBUILD_DEBOUNCE_MS);
    t.mock.timers.reset();
    for (let i = 0; i < 200 && !sent.length; i++) await new Promise(r => setImmediate(r));
    assert.equal(sent.length, 1, 'the rebuild ran after the debounce, not a further 30 s');
});
