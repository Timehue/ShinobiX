process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { kv } from '../_storage.js';
import type { SnapshotRunResult } from './snapshot-saves.js';
import {
    __resetSnapshotRecoveryBackoffForTest,
    noteSnapshotRunForBackoff,
    runBootSnapshotCatchUpCore,
    SNAPSHOT_RECOVERY_BACKOFF_MS,
    snapshotFailureSignature,
    stopSnapshotCron,
} from './_scheduler.js';

// One save that fails every pass used to re-arm a full scan every five minutes
// (~288 a day) and log only a count. Now the log names the keys, and the same
// failure set backs off 5 -> 15 -> 60 min (then the hourly recovery tick).

const MIN = 60_000;

beforeEach(async () => {
    stopSnapshotCron();
    __resetSnapshotRecoveryBackoffForTest();
    for (const key of await kv.keys('*')) await kv.del(key);
});
after(() => stopSnapshotCron());

function run(partial: Partial<SnapshotRunResult>): SnapshotRunResult {
    return {
        ok: false, emptyKeyspace: false, writeOutage: false, snapshotted: 1, skipped: 0, unchanged: 0, validPlayers: 2,
        failed: [], notPlayer: [], shared: { snapshotted: 0, unchanged: 0, skipped: 0, failed: [], processed: 0, total: 0, truncated: false },
        processed: 2, total: 2, elapsedMs: 5, truncated: false, ...partial,
    };
}

test('the same failure set backs off 5, 15, 60, 60 min; a new set starts over', () => {
    const delays = [1, 2, 3, 4].map(() => noteSnapshotRunForBackoff(run({ failed: ['save:b', 'save:a'] })).delayMs);
    assert.deepEqual(delays, [5 * MIN, 15 * MIN, 60 * MIN, 60 * MIN]);
    assert.equal(noteSnapshotRunForBackoff(run({ failed: ['save:a', 'save:b'] })).delayMs, 60 * MIN, 'order does not matter');
    assert.equal(noteSnapshotRunForBackoff(run({ failed: ['save:a', 'save:c'] })).delayMs, 5 * MIN, 'a changed set retries soon');
    assert.equal(noteSnapshotRunForBackoff(run({ ok: true })).delayMs, 5 * MIN);
    assert.equal(noteSnapshotRunForBackoff(run({ failed: ['save:a', 'save:c'] })).delayMs, 5 * MIN, 'a healthy run resets the streak');
    assert.deepEqual(SNAPSHOT_RECOVERY_BACKOFF_MS, [5 * MIN, 15 * MIN, 60 * MIN]);
});

test('transient problems are never treated as a repeat', () => {
    assert.equal(snapshotFailureSignature(run({ failed: ['save:a'], truncated: true })), null);
    assert.equal(snapshotFailureSignature(run({ failed: ['save:a'], writeOutage: true })), null);
    assert.equal(snapshotFailureSignature(run({ failed: [] })), null);
    for (let i = 0; i < 3; i += 1) {
        assert.equal(noteSnapshotRunForBackoff(run({ failed: ['save:a'], writeOutage: true })).delayMs, 5 * MIN);
    }
});

test('the recovery pass names the failing saves and backs off while they stay the same', async (t) => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error'] as const) {
        t.mock.method(console, level, (...args: unknown[]) => { lines.push(`${level} ${args.map(String).join(' ')}`); });
    }
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:broken', { _saveVersion: 3 });

    const retries: string[] = [];
    for (let i = 0; i < 3; i += 1) {
        lines.length = 0;
        stopSnapshotCron(); // drop the pending retry timer so each pass schedules its own
        await runBootSnapshotCatchUpCore();
        const retry = lines.find((l) => l.includes('snapshot recovery retry in'));
        assert.ok(retry, lines.join('\n'));
        assert.ok(retry.includes('save:broken'), retry);
        retries.push(retry.match(/retry in (\d+) min/)![1]!);
        // Later passes skip alice as recently backed up; the corrupt row is not
        // a failed write, so this is not a store outage.
        assert.ok(!lines.some((l) => l.includes('WRITE OUTAGE') || l.includes('snapshot store may be down')), lines.join('\n'));
    }
    assert.deepEqual(retries, ['5', '15', '60']);
    assert.ok(lines.some((l) => l.includes('the same 1 save(s) as the last 2 run(s)')), lines.join('\n'));
});
