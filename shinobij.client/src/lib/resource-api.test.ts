import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { resourceRequest } from './resource-api';
import { pendingEconomyIntent, readPendingEconomyIntent } from './economy-request-intent';

const originalFetch = globalThis.fetch;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
beforeEach(() => {
    const entries = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => { entries.set(key, value); },
        removeItem: (key: string) => { entries.delete(key); },
    } });
});
afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
});
const mining = { activity: 'mining', startedAt: 10, expiresAt: 60_010, template: 0 };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('status completes a lost admission with the same ID before the next attempt', async () => {
    const start = { action: 'start', playerName: 'reconnect-gatherer', nodeId: 'harbor-iron', mode: 'active' };
    const parts = ['start', start.playerName, start.nodeId, start.mode, undefined, undefined];
    const calls: Record<string, unknown>[] = [];
    globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body)); calls.push(body);
        if (calls.length === 1) return reply(503, { ok: false });
        const active = { ...mining, id: calls[0].requestId, nodeId: start.nodeId, mode: start.mode };
        return reply(200, { ok: true, _saveVersion: 2, character: { name: start.playerName, resourceGathering: { active } }, ...(body.action === 'start' ? { attempt: active } : {}) });
    };
    assert.equal((await resourceRequest(start)).ok, false);
    assert.equal(readPendingEconomyIntent('resource-gathering', parts)?.requestId, calls[0].requestId);
    const restored = await resourceRequest({ action: 'status', playerName: start.playerName });
    assert.equal(restored.attempt?.id, calls[0].requestId);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].requestId, calls[0].requestId);
    assert.equal(calls[0].miningGameVersion, 2);
    assert.equal(calls[1].miningGameVersion, 2, 'status recovery advertises supported formations before rendering the saved attempt');
    assert.equal(calls[2].miningGameVersion, 2, 'recovered admissions advertise the same supported formations');
    assert.equal(readPendingEconomyIntent('resource-gathering', parts), null);
    await resourceRequest(start);
    assert.notEqual(calls[3].requestId, calls[0].requestId);
});

test('status never replays a different device or previously settled admission', async () => {
    const parts = ['start', 'other-device-gatherer', 'harbor-iron', 'active', undefined, undefined];
    const pending = pendingEconomyIntent('resource-gathering', parts);
    let calls = 0;
    globalThis.fetch = async () => { calls++; return reply(200, { ok: true, _saveVersion: 2, character: { name: parts[1], resourceGathering: {
        active: { ...mining, id: crypto.randomUUID(), nodeId: 'harbor-iron', mode: 'active' },
    } } }); };
    assert.equal((await resourceRequest({ action: 'status', playerName: parts[1] })).ok, true);
    assert.equal(calls, 1);
    assert.equal(readPendingEconomyIntent('resource-gathering', parts)?.requestId, pending.requestId);
    pending.complete();
});

test('failed admission reconciliation keeps the restored attempt and retry identity', async () => {
    const parts = ['start', 'offline-gatherer', 'harbor-iron', 'relaxed', undefined, undefined];
    const pending = pendingEconomyIntent('resource-gathering', parts);
    let calls = 0;
    globalThis.fetch = async () => ++calls === 1
        ? reply(200, { ok: true, _saveVersion: 2, character: { name: parts[1], resourceGathering: { active: { ...mining, id: pending.requestId, nodeId: parts[2], mode: parts[3] } } } })
        : reply(503, { ok: false, error: 'Retry reconciliation.' });
    const restored = await resourceRequest({ action: 'status', playerName: parts[1] });
    assert.equal(restored.ok, true);
    assert.equal(restored.character?.resourceGathering?.active?.id, pending.requestId);
    assert.equal(calls, 2);
    assert.equal(readPendingEconomyIntent('resource-gathering', parts)?.requestId, pending.requestId);
    pending.complete();
});

test('a stalled request times out and retry keeps the same admission identity', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const start = { action: 'start', playerName: 'timeout-gatherer', nodeId: 'resource-1', mode: 'active' };
    const parts = ['start', start.playerName, start.nodeId, start.mode, undefined, undefined];
    const ids: unknown[] = [];
    let signal: AbortSignal | undefined;
    globalThis.fetch = async (_url, init) => {
        ids.push(JSON.parse(String(init?.body)).requestId);
        if (ids.length > 1) return reply(200, { ok: true, _saveVersion: 2, character: { name: start.playerName,
            resourceGathering: { active: { ...mining, id: ids[0], mode: start.mode, nodeId: start.nodeId } } } });
        signal = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    };
    const waiting = resourceRequest(start);
    assert.ok(signal, 'requests must be abortable instead of leaving controls busy indefinitely');
    t.mock.timers.tick(20_000);
    const timedOut = await waiting;
    assert.equal(timedOut.ok, false); assert.match(timedOut.error!, /timed out/i);
    assert.equal(signal.aborted, true);
    assert.equal(readPendingEconomyIntent('resource-gathering', parts)?.requestId, ids[0]);
    assert.equal((await resourceRequest(start)).ok, true);
    assert.equal(ids.length, 2); assert.equal(ids[1], ids[0]);
    assert.equal(readPendingEconomyIntent('resource-gathering', parts), null);
});

for (const action of ['start', 'refine'] as const) {
    test(action + ' keeps its id after a broken success, foreign save or unrelated output', async () => {
        const playerName = 'partial-' + action;
        const work = action === 'start'
            ? { action, playerName, nodeId: 'resource-13', mode: 'relaxed' }
            : { action, playerName, itemId: 'gather-iron-sand-fine', quantity: 1 };
        const ids: string[] = [];
        globalThis.fetch = async (_url, init) => {
            const { requestId } = JSON.parse(String(init?.body));
            ids.push(requestId);
            if (ids.length === 1) return reply(200, { ok: true });
            if (ids.length === 2) return reply(200, null);
            const active = { ...mining, id: ids.length === 4 ? 'another' : requestId, nodeId: work.nodeId, mode: work.mode };
            const character = { name: ids.length === 3 ? 'Other' : playerName,
                resourceGathering: action === 'start' ? { active } : {} };
            return reply(200, { ok: true, character, _saveVersion: 3, ...(action === 'start' ? { attempt: active } :
                { refined: { itemId: ids.length === 4 ? 'other' : 'gather-iron-sand', count: 2 } }) });
        };
        const results = [];
        for (let i = 0; i < 6; i++) results.push(await resourceRequest(work));
        assert.equal(new Set(ids.slice(0, 5)).size, 1);
        assert.notEqual(ids[5], ids[0]);
        assert.deepEqual(results.map(result => result.ok), [false, false, false, false, true, true]);
        assert.ok(results.slice(0, 4).every(result => !result.character), 'unverified output cannot reach the save coordinator');
    });
}

test('an already finished start releases the request only for its own receipt', async () => {
    const playerName = 'already-finished';
    const work = { action: 'start', playerName, nodeId: 'resource-13', mode: 'relaxed' };
    const ids: string[] = [];
    globalThis.fetch = async (_url, init) => {
        const { requestId } = JSON.parse(String(init?.body));
        ids.push(requestId);
        return reply(200, { ok: true, character: { name: playerName }, _saveVersion: 3,
            receipt: { id: ids.length === 1 ? 'another' : requestId, activity: 'mining', outcome: 'success', itemId: 'gather-iron-sand', xp: 10, performance: 0, toolBroke: false }, replayed: true });
    };
    assert.equal((await resourceRequest(work)).ok, false);
    assert.equal((await resourceRequest(work)).ok, true);
    assert.equal((await resourceRequest(work)).ok, true);
    assert.equal(ids[1], ids[0]);
    assert.notEqual(ids[2], ids[0]);
});

for (const action of ['resolve', 'cancel'] as const) {
    test(action + ' checks the gathered result before showing it or clearing attempt input', async () => {
        const request = { action, playerName: 'Gatherer', nodeId: 'resource-13', requestId: 'mining-attempt-123' };
        const receipt = { id: request.requestId, activity: 'mining', outcome: 'expired', xp: 0, performance: 0, toolBroke: false };
        const valid = { ok: true, _saveVersion: 3, character: { name: 'Gatherer' }, receipt };
        for (const data of [
            { ...valid, character: { name: 'Other' } },
            { ...valid, _saveVersion: 0 },
            { ...valid, receipt: null },
            { ...valid, receipt: { ...receipt, id: 'another' } },
            { ...valid, receipt: { ...receipt, activity: 'unknown' } },
            { ...valid, receipt: { ...receipt, outcome: 'almost' } },
            { ...valid, receipt: { ...receipt, outcome: 'success' } },
            { ...valid, receipt: { ...receipt, count: -5 } },
            { ...valid, error: 'Not finished.' },
        ]) {
            globalThis.fetch = async () => reply(200, data);
            const result = await resourceRequest(request);
            assert.equal(result.ok, false);
            assert.equal(result.character, undefined);
            assert.equal(result.unconfirmedAttemptId, request.requestId);
        }
        globalThis.fetch = async () => reply(200, valid);
        assert.deepEqual((await resourceRequest(request)).receipt, receipt);
        globalThis.fetch = async () => reply(503, { error: 'Check your connection.' });
        assert.equal((await resourceRequest(request)).error, 'Check your connection.');
    });
}

test('a foreign status cannot start a recovery or complete the pending attempt', async () => {
    const args = ['start', 'Brook', 'resource-13', 'relaxed', undefined, undefined];
    const pending = pendingEconomyIntent('resource-gathering', args);
    try {
        let calls = 0;
        globalThis.fetch = async () => {
            calls++;
            return reply(200, { ok: true, _saveVersion: 3, character: { name: 'Other', resourceGathering: {
                active: { id: pending.requestId, nodeId: 'resource-13', mode: 'relaxed', activity: 'mining', startedAt: 10, expiresAt: 100, template: 0 },
            } } });
        };
        assert.equal((await resourceRequest({ action: 'status', playerName: 'Brook' })).ok, false);
        assert.equal(calls, 1);
        assert.equal(readPendingEconomyIntent('resource-gathering', args)?.requestId, pending.requestId);
    } finally { pending.complete(); }
});

test('an equip reply must describe the requested tool and its slot', async () => {
    const request = { action: 'equip', playerName: 'Kaya', itemId: 'tool-basic-pickaxe' };
    let equipment: Record<string, string> = {};
    globalThis.fetch = async () => reply(200, { ok: true, character: { name: 'kaya', equipment }, _saveVersion: 7 });
    assert.equal((await resourceRequest(request)).ok, false);
    assert.equal((await resourceRequest({ ...request, unequip: true })).ok, true);
    equipment = { pickaxe: request.itemId };
    assert.equal((await resourceRequest(request)).ok, true);
    assert.equal((await resourceRequest({ ...request, unequip: true })).ok, false);
    globalThis.fetch = async () => reply(400, { error: { invalid: true } });
    assert.notEqual(typeof (await resourceRequest(request)).error, 'object');
});

test('a status receipt closes only the original pending start on this node', async () => {
    const args = ['start', 'Brook', 'resource-13', 'relaxed', undefined, undefined];
    const other = [...args]; other[3] = 'active';
    const chosen = pendingEconomyIntent('resource-gathering', args);
    const separate = pendingEconomyIntent('resource-gathering', other);
    const status = { action: 'status', playerName: 'Brook', nodeId: 'resource-13', requestId: chosen.requestId };
    try {
        let id = separate.requestId;
        globalThis.fetch = async () => reply(200, { ok: true, character: { name: 'brook' }, _saveVersion: 4,
            receipt: { id, activity: 'mining', outcome: 'expired', xp: 0, performance: 0, toolBroke: false } });
        assert.equal((await resourceRequest(status)).ok, false);
        assert.equal(readPendingEconomyIntent('resource-gathering', args)?.requestId, chosen.requestId);
        id = chosen.requestId;
        assert.equal((await resourceRequest(status)).ok, true);
        assert.equal(readPendingEconomyIntent('resource-gathering', args), null);
        assert.equal(readPendingEconomyIntent('resource-gathering', other)?.requestId, separate.requestId);
    } finally { chosen.complete(); separate.complete(); }
});


test('only confirmed crystal wins can supply a usable shard summary', async () => {
    const request = { action: 'status', playerName: 'Brook', nodeId: 'crystal-seam', requestId: 'crystal-attempt' };
    const receipt = { id: request.requestId, activity: 'mining', outcome: 'success', xp: 1,
        performance: 0.8, toolBroke: false, worldBossEventId: 'first-event', itemId: 'gather-stormglass-shard' };
    const summary = { harvested: false, heldHollowShards: 0, pointsPerShard: 40 };
    let shard: object = summary;
    globalThis.fetch = async () => reply(200, { ok: true, character: { name: 'Brook' }, _saveVersion: 9,
        nodeId: request.nodeId, receipt, worldBossHollowShard: shard });
    assert.equal((await resourceRequest(request)).ok, true);
    for (const invalid of [{ pointsPerShard: undefined }, { heldHollowShards: -1 }, { harvested: 'yes' }]) {
        shard = { ...summary, ...invalid };
        assert.equal((await resourceRequest(request)).ok, false);
    }
    shard = summary;
    receipt.worldBossEventId = '';
    assert.equal((await resourceRequest(request)).ok, false);
});
