import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * Guard duty settles real time on the roster into clan objective points
 * (api/village-guard/_duty.ts): 1 point per 5 minutes served, from level 15,
 * and only between heartbeats that found the previous row still live.
 */
type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let duty: typeof import('./_duty.js');
let store: typeof import('../clan/_objective-store.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    duty = await import('./_duty.js');
    store = await import('../clan/_objective-store.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    store.evictClanObjectiveCache();
});

const NOW = Date.UTC(2026, 11, 2, 12);
async function seed(level = 20) {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'kaze', members: [{ name: 'kaze' }], level: 15, hallTier: 1 });
    await kv.set('save:kaze', { _saveVersion: 1, _saveAt: NOW, character: { name: 'kaze', clan: 'Azure', level } });
    return (await store.pickClanObjective('kaze', 'claim-new-ground', NOW)).run!;
}
const holdBar = async (runId: string) => (await kv.get<Json>(store.clanObjectivePointsKey(runId, 'kaze')))?.bars?.[2] ?? 0;

test('every 5 minutes on the wall adds one point to the Hold it bar', async () => {
    const run = await seed();
    let t = NOW;
    let previous: number | null = null;
    for (let i = 0; i < 6; i++) {
        await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: previous, now: t });
        previous = t;
        t += 4 * 60_000;
    }
    // Five live intervals of 4 minutes = 20 minutes served = 4 points.
    assert.equal(await holdBar(run.runId), 4);
});

test('a gap where the row expired counts nothing, and spamming re-queues adds no time', async () => {
    const run = await seed();
    // The previous heartbeat was 20 minutes ago: at most the row's 5 minutes count.
    await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: NOW - 20 * 60_000, now: NOW });
    assert.equal(await holdBar(run.runId), 1);
    for (let i = 1; i <= 30; i++) await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: NOW + (i - 1) * 1000, now: NOW + i * 1000 });
    assert.equal(await holdBar(run.runId), 1, '30 seconds of spam is 30 seconds, not a point');
    await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: null, now: NOW + 60 * 60_000 });
    assert.equal(await holdBar(run.runId), 1, 'no live previous row, nothing served');
});

test('each settled block pays 1 Clan Point (guardDuty source) once, up to the daily block cap', async () => {
    await seed();
    await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: NOW - 5 * 60_000, now: NOW });
    let save = await kv.get<Json>('save:kaze');
    assert.equal(save?.character?.clanPoints, 1);
    const day = new Date(NOW).toISOString().slice(0, 10);
    assert.equal(save?.character?.clanPointHistory?.[0]?.id, duty.guardDutyClanPointEventId('kaze', day, 1));
    assert.equal(save?.character?.clanPointHistory?.[0]?.source, 'guardDuty');
    // The ledger has already credited the day's last paying block: the next block pays no Clan Points.
    await kv.set(duty.guardDutyLedgerKey('kaze', day), { servedMs: duty.GUARD_DUTY_CLAN_POINT_BLOCKS_PER_DAY * duty.GUARD_DUTY_BLOCK_MS, credited: duty.GUARD_DUTY_CLAN_POINT_BLOCKS_PER_DAY });
    await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: NOW, now: NOW + 5 * 60_000 });
    save = await kv.get<Json>('save:kaze');
    assert.equal(save?.character?.clanPoints, 1, 'past the daily block cap, no more Clan Points');
});

test('parallel heartbeats swap the row atomically, so an interval is charged once', async () => {
    await seed();
    const old = Date.now() - 4 * 60_000;
    await kv.set(duty.guardRowKey('kaze'), { name: 'kaze', village: 'Leaf', level: 20, lastSeen: old }, { ex: 300 });
    const row = (now: number) => ({ name: 'kaze', village: 'Leaf', level: 20, lastSeen: now });
    const swaps = await Promise.all([duty.swapGuardRow('kaze', row), duty.swapGuardRow('kaze', row)]);
    const seen = swaps.map((swap) => swap.previousSeen).sort((a, b) => Number(a) - Number(b));
    assert.equal(seen[0], old, 'one heartbeat saw the old row');
    assert.ok(Number(seen[1]) > old, 'the other saw the first heartbeat, not the same old row');
    for (const swap of swaps) await duty.settleGuardDuty({ slug: 'kaze', level: 20, previousSeen: swap.previousSeen, now: swap.now });
    const day = new Date(swaps[0]!.now).toISOString().slice(0, 10);
    const ledger = await kv.get<Json>(duty.guardDutyLedgerKey('kaze', day));
    assert.ok(Number(ledger?.servedMs) < duty.GUARD_DUTY_BLOCK_MS, `4 minutes served once, not twice (got ${ledger?.servedMs})`);
});

test('leaving settles the last partial span and removes the row', async () => {
    await seed();
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    // 3 minutes already banked today, then 3 more minutes on the wall before leaving.
    await kv.set(duty.guardDutyLedgerKey('kaze', day), { servedMs: 3 * 60_000, credited: 0 });
    await kv.set(duty.guardRowKey('kaze'), { name: 'kaze', village: 'Leaf', level: 20, lastSeen: now - 3 * 60_000 }, { ex: 300 });
    const swap = await duty.swapGuardRow('kaze', null);
    assert.equal(swap.previousLevel, 20);
    await duty.settleGuardDuty({ slug: 'kaze', level: swap.previousLevel, previousSeen: swap.previousSeen, now: swap.now });
    assert.equal(await kv.get(duty.guardRowKey('kaze')), null);
    const ledger = await kv.get<Json>(duty.guardDutyLedgerKey('kaze', day));
    assert.equal(ledger?.credited, 1, '3 + 3 minutes completes a block');
    assert.equal((await kv.get<Json>('save:kaze'))?.character?.clanPoints, 1);
});

test('below level 15 guard duty earns nothing', async () => {
    const run = await seed(12);
    await duty.settleGuardDuty({ slug: 'kaze', level: 12, previousSeen: NOW - 5 * 60_000, now: NOW });
    assert.equal(await holdBar(run.runId), 0);
});
