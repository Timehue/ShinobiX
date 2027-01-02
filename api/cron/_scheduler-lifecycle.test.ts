import { before, test } from 'node:test';
import assert from 'node:assert/strict';

// Use the same scheduler and lease adapter as a running server. All stores and
// clocks in this worker are local to these tests.
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.DISABLE_CLAN_BOSS = '1';
process.env.DISABLE_NPC_VILLAGE = '1';
process.env.DISABLE_SNAPSHOT_CRON = '1';
process.env.DISABLE_CURRENCY_LEDGER_SWEEP = '0';
process.env.AVATAR_MODEL_DISPATCH_ENABLED = '0';
process.env.AVATAR_MODEL_CLEANUP_ENABLED = '0';

let jobs: typeof import('./_scheduler.js');
let kv: typeof import('../_storage.js').kv;

before(async () => {
    const storage = await import('../_storage.js');
    assert.equal((await storage.storageLockFencingReady()).backend, 'memory-qa');
    kv = storage.kv;
    jobs = await import('./_scheduler.js');
});

test('starting twice schedules one set of jobs and shutdown clears every boot and interval timer', async t => {
    const { drainBackgroundWork } = await import('../_background-work.js');
    t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: Date.parse('2026-11-01T02:59:59Z') });
    const repeats = t.mock.method(globalThis, 'setInterval');
    const waits = t.mock.method(globalThis, 'setTimeout');
    const cancelRepeat = t.mock.method(globalThis, 'clearInterval');
    const cancelWait = t.mock.method(globalThis, 'clearTimeout');
    const scheduled = () => [repeats.mock.callCount(), waits.mock.callCount()];
    try {
        process.env.DISABLE_SCHEDULED_JOBS = '1';
        jobs.startSnapshotCron();
        assert.deepEqual(scheduled(), [0, 0]);

        process.env.DISABLE_SCHEDULED_JOBS = '0';
        jobs.startSnapshotCron();
        const count = scheduled();
        assert.ok(count[0] > 0 && count[1] > 0);
        assert.ok(waits.mock.calls.some(call => call.arguments[1] === 1000), 'the next daily pass is at 03:00 UTC');
        jobs.startSnapshotCron();
        assert.deepEqual(scheduled(), count);
        jobs.stopSnapshotCron();
        const cleared = new Set([
            ...cancelRepeat.mock.calls.map(call => call.arguments[0]),
            ...cancelWait.mock.calls.map(call => call.arguments[0]),
        ]);
        for (const call of [...repeats.mock.calls, ...waits.mock.calls]) {
            assert.ok(cleared.has(call.result), 'shutdown left a job scheduled');
        }
        jobs.startSnapshotCron();
        assert.deepEqual(scheduled(), count.map(n => n * 2), 'a stopped scheduler can restart');
    } finally {
        jobs.stopSnapshotCron();
        await drainBackgroundWork();
    }
});

test('the ledger tick retries discovery after a read failure and suppresses overlapping or early repeats', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-02T12:00:00Z') });
    const save = { _saveVersion: 3, character: { name: 'willow', createdAt: 1_700_000_000_000, ryo: 350, fateShards: 2 } };
    const lease = 'cron:lease:currency-ledger-sweep';
    await kv.set('save:willow', save);
    const original = kv.keys;
    const error = t.mock.method(console, 'error', () => undefined);
    let scans = 0;
    kv.keys = async pattern => {
        if (pattern === 'save:*' && ++scans === 1) throw new Error('simulated discovery outage');
        return original.call(kv, pattern);
    };
    try {
        await jobs.fireCurrencyLedgerSweep();
        assert.equal(await kv.get(lease), null, 'a failed pass must not consume the successful worker window');
        assert.match(String(error.mock.calls[0]?.arguments), /simulated discovery outage/);
        assert.equal(await kv.get('ledger:currency:willow'), null);

        await Promise.all([jobs.fireCurrencyLedgerSweep(), jobs.fireCurrencyLedgerSweep()]);
        assert.equal(scans, 2);
        const ledger = await kv.get<{ balances: unknown; saveVersion: number }>('ledger:currency:willow');
        assert.deepEqual(ledger?.balances, { ryo: 350, fateShards: 2 });
        assert.equal(ledger?.saveVersion, 3);
        assert.deepEqual(await kv.get('save:willow'), save);
        assert.ok(await kv.get(lease));

        await jobs.fireCurrencyLedgerSweep();
        assert.equal(scans, 2, 'another replica cannot repeat a successful pass');
        t.mock.timers.tick(10 * 60_000);
        await jobs.fireCurrencyLedgerSweep();
        assert.equal(scans, 3);
        assert.deepEqual(await kv.get('ledger:currency:willow'), ledger);
    } finally {
        kv.keys = original;
    }
});

test('the first minute clears abandoned battle markers but leaves a live fight alone across a restart', async t => {
    const { drainBackgroundWork } = await import('../_background-work.js');
    const { battleStateKey } = await import('../_realtime/battle-projection.js');
    const { editOpenCatacombsRuns, listOpenCatacombsRuns } = await import('../catacombs/_run.js');
    const now = Date.parse('2026-11-04T02:05:00Z');
    const old = { id: 'closed-cavern', endsAt: now - 1 };
    const later = { id: 'second-cavern', endsAt: now + 150_000 };
    const activeKey = battleStateKey('cedar');
    const active = { version: 1, kind: 'solo-pve', sessionId: 'open-spar', startedAt: now - 3600_000, expiresAt: now + 900_000 };
    const stale = ['solo-pve', 'pvp', 'hollow-gate', 'card-clash', 'pet-showdown', 'tower'].map((kind, i) => ({
        key: battleStateKey('cinder' + i),
        marker: { ...active, kind, sessionId: 'missing-' + i, expiresAt: now - 1 },
    }));
    const advance = async (ms: number) => {
        t.mock.timers.tick(ms);
        await drainBackgroundWork();
        await new Promise<void>(resolve => setImmediate(resolve));
        await drainBackgroundWork();
    };

    t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now });
    const options = {
        DISABLE_SCHEDULED_JOBS: '0', DISABLE_VILLAGE_WAR: '0', DISABLE_CURRENCY_LEDGER_SWEEP: '1',
        DISABLE_RANKED_SETTLEMENT_SWEEP: '1', DISABLE_SETTLEMENT_RECONCILIATION: '1',
    };
    const saved = new Map(Object.keys(options).map(name => [name, process.env[name]] as const));
    try {
        Object.assign(process.env, options);
        await editOpenCatacombsRuns(() => [old, later]);
        await kv.set(activeKey, active);
        for (const { key, marker } of stale) await kv.set(key, marker);

        jobs.startSnapshotCron();
        await advance(59_999);
        for (const { key, marker } of stale) assert.deepEqual(await kv.get(key), marker);
        assert.deepEqual(await listOpenCatacombsRuns(), [old, later]);
        await advance(1);
        for (const { key, marker } of stale) assert.equal(await kv.get(key), null, marker.kind);
        assert.deepEqual(await kv.get(activeKey), active);
        assert.deepEqual(await listOpenCatacombsRuns(), [later]);
        for (const job of ['catacombs-sweep', 'world-boss-settle-sweep', 'battle-lapse-sweep',
            'territory-lifecycle', 'clan-boss-party-sweep', 'sector-war-settle', 'coast-land-settle']) {
            assert.ok(await kv.get('cron:lease:' + job), job);
        }

        jobs.stopSnapshotCron();
        await advance(120_000);
        assert.deepEqual(await listOpenCatacombsRuns(), [later], 'a stopped scheduler cannot remove the newly expired run');
        jobs.startSnapshotCron();
        await advance(60_000);
        assert.deepEqual(await listOpenCatacombsRuns(), []);
        assert.deepEqual(await kv.get(activeKey), active);
    } finally {
        jobs.stopSnapshotCron();
        await drainBackgroundWork();
        for (const [name, value] of saved) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
});
