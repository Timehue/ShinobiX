import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createWeeklyBossSettlementCoordinator, weeklyBossAttemptMatches, weeklyBossReceiptMatches} from './weekly-boss-settlement';

test('completion and physical outcome share one request and its original damage receipt', async () => {
    const settle = createWeeklyBossSettlementCoordinator();
    let calls = 0;
    const request = async () => { calls++; return {dealt:17127}; };
    const [result, outcome] = await Promise.all([settle(request),settle(request)]);
    assert.deepEqual(result,{dealt:17127});
    assert.equal(result,outcome);
    assert.equal(calls,1);
    assert.deepEqual(await settle(request),result);
    assert.equal(calls,1);
});

test('a failed settlement can be retried without hiding the failure or duplicating parallel retries', async () => {
    const settle = createWeeklyBossSettlementCoordinator();
    let calls=0;
    const request=async()=>{if(++calls===1)throw new Error('offline');return {dealt:321};};
    await assert.rejects(settle(request),/offline/);
    const [a,b]=await Promise.all([settle(request),settle(request)]);
    assert.deepEqual(a,{dealt:321});assert.equal(a,b);assert.equal(calls,2);
});

test('a lost response does not permanently latch the retry button to a hung request',async()=>{
    const settle=createWeeklyBossSettlementCoordinator(5);
    await assert.rejects(settle(()=>new Promise(()=>{})),/timed out/);
    assert.deepEqual(await settle(async()=>({dealt:432})),{dealt:432});
});

test('a weekly boss attempt must match its player, reserved fight and spawn before the board opens', () => {
    const boss = { weekKey: 'week-a', startedAt: 20, aiId: 'summit' };
    const encounter = { kind: 'weekly-boss', bindingId: 'attempt-1', sourceId: 'summit', metadata: { weekKey: 'week-a', bossStartedAt: 20 } };
    const session = { encounter, runtime: 'solo-pve', sessionId: 'attempt-1', ownerSlug: 'pineleaf', status: 'active', player: {}, enemy: {} };
    const start = { ok: true, runId: 'attempt-1', session };
    for (const value of [start, { ...start, session: { ...session, status: 'done', terminalEvidence: { receipt: {} } } }]) {
        assert.equal(weeklyBossAttemptMatches(value, 'Pine Leaf', boss), true);
        assert.equal(weeklyBossAttemptMatches(value, 'Pine Leaf', boss, 'attempt-1'), true);
        assert.equal(weeklyBossAttemptMatches(value, 'Pine Leaf', boss, 'attempt-2'), false);
        assert.equal(weeklyBossAttemptMatches(value, 'Acorn', boss), false);
        assert.equal(weeklyBossAttemptMatches(value, 'Pine Leaf', { ...boss, startedAt: 21 }), false);
        assert.equal(weeklyBossAttemptMatches(value, 'Pine Leaf', { ...boss, weekKey: 'week-b' }), false);
    }
    for (const bad of [null, {}, { ...start, ok: false }, { ...start, runId: 'different' },
        { ...start, session: { ...session, status: 'done' } }, { ...start, session: { ...session, enemy: null } },
        { ...start, session: { ...session, encounter: { ...encounter, bindingId: 'wrong' } } }]) {
        assert.equal(weeklyBossAttemptMatches(bad, 'Pine Leaf', boss), false);
    }
});

test('weekly result receipts confirm only the right attempt, player and whole damage', () => {
    const receipt = { ok: true, runId: 'attempt-a', character: { name: 'Pine Leaf' }, dealt: 1245, closed: true };
    for (const good of [receipt, { ...receipt, dealt: 0 }, { ok: true, dealt: 1 }]) {
        assert.equal(weeklyBossReceiptMatches(good, 'attempt-a', 'Pine Leaf'), true);
    }
    for (const bad of [null, {}, { ...receipt, runId: 'attempt-b' }, { ...receipt, character: { name: 'Chestnut' } },
        { ...receipt, closed: 'false' }, { ...receipt, dealt: 2.5 }, { ...receipt, dealt: -1 }, { ...receipt, dealt: NaN }]) {
        assert.equal(weeklyBossReceiptMatches(bad, 'attempt-a', 'Pine Leaf'), false);
    }
});
