import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'caravan-roundtrip-test-only';
delete process.env.ADMIN_PASSWORD;

test('a fresh board, departure, lost travel reply and retirement survive real dispatch serialization', async t => {
    const { kv } = await import('../api/_storage.js');
    const { issuePlayerToken } = await import('../api/_auth.js');
    const { default: dispatch } = await import('../api/festival/caravan.js');
    const { requestCaravan } = await import('../shinobij.client/src/lib/sunscar-caravan.js');
    const player = 'caravan-traveler';
    // A prior save may predate the version marker.
    await kv.set(`save:${player}`, { character: {
        name: player, level: 30, ryo: 10_000, hp: 350, maxHp: 1000, chakra: 35, maxChakra: 100,
        stamina: 45, maxStamina: 100, inventory: [], itemStacks: [], equipment: {}, pets: [],
    } });
    let disconnect = false;
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const { searchParams, pathname } = new URL(url, 'http://localhost');
        assert.equal(pathname, '/api/festival/caravan');
        const req = {
            method: init.method, query: Object.fromEntries(searchParams), body: JSON.parse(String(init.body ?? '{}')),
            headers: { 'x-player-name': player, 'x-player-token': issuePlayerToken(player) },
            socket: { remoteAddress: '127.0.0.91' },
        };
        let status = 200;
        let data: unknown;
        const res = {
            setHeader() { return this; },
            status(code: number) { status = code; return this; },
            json(value: unknown) { data = value; return this; },
            end() { return this; },
        };
        await dispatch(req as never, res as never);
        assert.equal(status, 200, JSON.stringify(data));
        if (disconnect) { disconnect = false; throw new Error('Lost dispatch reply'); }
        return Response.json(data, { status });
    });
    const board = await requestCaravan(player);
    assert.equal(board._saveVersion, 0);
    assert.equal(board.progress.current, null);
    const contractId = board.daily.contracts[0]!.id;
    const open = await requestCaravan(player, { action: 'depart', contractId, tools: ['water', 'repair', 'map'] });
    const run = open.progress.current!;
    const travel = { action: 'travel', requestId: randomUUID(), runId: run.id, version: run.version, nodeId: run.available[0] };
    disconnect = true;
    await assert.rejects(requestCaravan(player, travel), /Lost dispatch reply/);
    const resumed = await requestCaravan(player, travel);
    assert.equal(resumed._saveVersion, open._saveVersion + 1);
    assert.deepEqual(resumed.progress.current?.visited, [travel.nodeId]);
    assert.deepEqual((await requestCaravan(player)).progress, resumed.progress);
    const retired = await requestCaravan(player, { action: 'retire', requestId: randomUUID(), runId: run.id, version: resumed.progress.current!.version });
    assert.equal(retired.progress.current?.status, 'failed');
    assert.equal(retired.progress.history.length, 1);
    assert.deepEqual((await requestCaravan(player)).progress, retired.progress);
});
