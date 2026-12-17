process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { kv } from '../_storage.js';
import { NPC_ACCOUNT_SLUGS } from '../../shared/npc-village-roster.js';
import {
    __resetSnapshotRenewalsForTest,
    formatKeySample,
    hasPlayerSaveShape,
    isPlayerSnapshotSaveKey,
    isSharedSnapshotSaveKey,
    runSnapshotSaves,
    SHARED_SNAPSHOT_PREFIX,
    SNAPSHOT_SUCCESS_KEY,
    type SnapshotSuccessMarker,
} from './snapshot-saves.js';

// Clan records (treasury included) and the admin content slots used to be
// skipped with a comment claiming a separate backup that never existed. And a
// `save:` row with no `character` failed every run, so the recovery retry ran
// a full scan every five minutes forever.

const NPC = NPC_ACCOUNT_SLUGS[0]!;

beforeEach(async () => {
    __resetSnapshotRenewalsForTest();
    for (const key of await kv.keys('*')) await kv.del(key);
});

function capture(t: import('node:test').TestContext) {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error'] as const) {
        t.mock.method(console, level, (...args: unknown[]) => { lines.push(`${level} ${args.map(String).join(' ')}`); });
    }
    return lines;
}

async function keysWith(prefix: string): Promise<string[]> {
    return (await kv.keys(`${prefix}*`)).sort();
}

test('shared rows are clan records and admin slots; probes, NPCs and players are not', () => {
    for (const key of ['save:clan-leaf', 'save:admin1', 'save:admin2', 'save:Admin 1', 'save:admin201']) {
        assert.equal(isSharedSnapshotSaveKey(key), true, key);
        assert.equal(isPlayerSnapshotSaveKey(key), false, key);
    }
    for (const key of ['save:alice', 'save:health-probe-1', `save:${NPC}`, 'save:', 'clan-leaf', 'world:clan-x']) {
        assert.equal(isSharedSnapshotSaveKey(key), false, key);
    }
    assert.equal(hasPlayerSaveShape({ character: null }), true);
    assert.equal(hasPlayerSaveShape({ _saveVersion: 2 }), true);
    assert.equal(hasPlayerSaveShape({ members: [] }), false);
});

test('clan and admin rows are backed up under their own prefix and never count toward player health', async (t) => {
    capture(t);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:bob', { character: { name: 'Bob', level: 7 } });
    await kv.set('save:clan-leaf', { name: 'Leaf', members: [{ name: 'alice' }], treasury: { ryo: 900 } });
    await kv.set('save:admin1', { customJutsu: [{ id: 'j1' }] });
    await kv.set('save:health-probe-9', { probe: true });
    await kv.set(`save:${NPC}`, { character: { name: 'Npc', level: 50 } });

    const result = await runSnapshotSaves(5_000);
    assert.equal(result.ok, true);
    assert.equal(result.validPlayers, 2, 'only the two players');
    assert.equal(result.snapshotted, 2);
    assert.deepEqual(result.failed, []);
    assert.equal(result.shared.snapshotted, 2);
    assert.deepEqual(result.shared.failed, []);

    const marker = await kv.get<SnapshotSuccessMarker>(SNAPSHOT_SUCCESS_KEY);
    assert.equal(marker?.total, 2, 'the health marker counts players only');

    const shared = await keysWith(SHARED_SNAPSHOT_PREFIX);
    assert.equal(shared.length, 2);
    assert.ok(shared.some((k) => k.startsWith(`${SHARED_SNAPSHOT_PREFIX}clan-leaf:`)));
    assert.ok(shared.some((k) => k.startsWith(`${SHARED_SNAPSHOT_PREFIX}admin1:`)));
    const clanCopy = await kv.get(shared.find((k) => k.includes('clan-leaf'))!);
    assert.deepEqual(clanCopy, { name: 'Leaf', members: [{ name: 'alice' }], treasury: { ryo: 900 } });

    const player = await keysWith('save-snapshot:');
    assert.equal(player.length, 2, 'the per-player prefix holds players only (admin list/restore stay player-only)');
    assert.ok(player.every((k) => /^save-snapshot:(alice|bob):\d+$/.test(k)), player.join(','));
});

test('an unchanged shared row renews its newest copy instead of writing another', async (t) => {
    capture(t);
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:clan-leaf', { name: 'Leaf', treasury: { ryo: 900 } });
    await runSnapshotSaves(5_000);
    now += 25 * 60 * 60 * 1000;
    const second = await runSnapshotSaves(5_000);
    assert.equal(second.shared.snapshotted, 0);
    assert.equal(second.shared.unchanged, 1);
    assert.equal((await keysWith(`${SHARED_SNAPSHOT_PREFIX}clan-leaf:`)).length, 1);

    now += 25 * 60 * 60 * 1000;
    await kv.set('save:clan-leaf', { name: 'Leaf', treasury: { ryo: 0 } });
    const third = await runSnapshotSaves(5_000);
    assert.equal(third.shared.snapshotted, 1, 'a changed treasury is captured');
    assert.equal((await keysWith(`${SHARED_SNAPSHOT_PREFIX}clan-leaf:`)).length, 2);
});

test('a shared-row write failure is reported but is not a player failure', async (t) => {
    const lines = capture(t);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:clan-leaf', { name: 'Leaf' });
    const set = kv.set.bind(kv);
    t.mock.method(kv, 'set', async (...args: Parameters<typeof kv.set>) => {
        if (String(args[0]).startsWith(SHARED_SNAPSHOT_PREFIX)) throw new Error('disk full');
        return set(...args);
    });
    const result = await runSnapshotSaves(5_000);
    assert.equal(result.ok, true, 'player backup health is unaffected');
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.shared.failed, ['save:clan-leaf']);
    assert.ok(lines.some((l) => l.startsWith('error') && l.includes('shared save row') && l.includes('save:clan-leaf')), lines.join('\n'));
});

test('a row with no player save shape is backed up and reported, and does not block completeness', async (t) => {
    const lines = capture(t);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:leftover', { someLegacyIndex: [1, 2, 3] });
    const result = await runSnapshotSaves(5_000);
    assert.equal(result.ok, true);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notPlayer, ['save:leftover']);
    assert.equal(result.shared.snapshotted, 1);
    assert.equal((await keysWith(`${SHARED_SNAPSHOT_PREFIX}leftover:`)).length, 1);
    assert.ok(lines.some((l) => l.startsWith('warn') && l.includes('save:leftover')), lines.join('\n'));
});

test('a damaged player save still fails the run, and the log names it', async (t) => {
    const lines = capture(t);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:broken', { _saveVersion: 9, _writeSeq: 3 });
    const result = await runSnapshotSaves(5_000);
    assert.equal(result.ok, false, 'never marked healthy while a real player save fails');
    assert.deepEqual(result.failed, ['save:broken']);
    assert.equal(await kv.get(SNAPSHOT_SUCCESS_KEY), null);
    assert.ok(lines.some((l) => l.startsWith('error') && l.includes('could not be backed up: save:broken')), lines.join('\n'));
});

test('a save deleted between the key scan and its read is not a failure', async (t) => {
    capture(t);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:gone', { character: { name: 'Gone', level: 1 } });
    const get = kv.get.bind(kv);
    t.mock.method(kv, 'get', async (...args: Parameters<typeof kv.get>) => (args[0] === 'save:gone' ? null : get(...args)));
    const result = await runSnapshotSaves(5_000);
    assert.equal(result.ok, true);
    assert.deepEqual(result.failed, []);
});

test('a player pass that uses up the whole budget does not starve the clan rows', async (t) => {
    capture(t);
    await kv.set('save:alice', { character: { name: 'Alice', level: 4 } });
    await kv.set('save:clan-leaf', { name: 'Leaf', treasury: { ryo: 900 } });
    // A budget already spent: the player pass stops before its first row.
    const result = await runSnapshotSaves(-1);
    assert.equal(result.truncated, true, 'the player pass ran out of time');
    assert.equal(result.shared.snapshotted, 1, 'the clan row still got its copy');
    assert.equal(result.shared.truncated, false);
    assert.equal((await keysWith(`${SHARED_SNAPSHOT_PREFIX}clan-leaf:`)).length, 1);
});

test('the failing-key sample is capped', () => {
    const keys = Array.from({ length: 23 }, (_, i) => `save:p${i}`);
    const sample = formatKeySample(keys);
    assert.ok(sample.startsWith('save:p0, save:p1'));
    assert.ok(sample.endsWith('save:p19 (+3 more)'), sample);
    assert.equal(formatKeySample(['save:a']), 'save:a');
});
