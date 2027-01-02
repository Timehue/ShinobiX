import assert from 'node:assert/strict';
import test from 'node:test';
import { readyWorldBossFight, type WorldBossEventClientState, type WorldBossSettlement } from './world-boss-event-api';
import { worldBossReceiptDetails, worldBossRaidResult, worldBossRewardLine } from './world-boss-raid-result';

test('clearing a team HP budget does not claim the roaming boss was defeated', () => {
    const result = worldBossRaidResult('squad', { bankedDamage: 28_000, hpRemaining: 547_545 });
    assert.equal(result.title, 'Boss driven back');
    assert.equal(result.objective, 'Raid damage contributed');
    assert.match(result.detail, /boss still has health remaining/);
    assert.doesNotMatch(worldBossRaidResult('squad').title, /defeated/);
});

test('both return paths can recover the same paid reward from a queue receipt', () => {
    assert.equal(worldBossRewardLine(undefined), '');
    assert.equal(worldBossRewardLine(null), '');
    const text = worldBossRewardLine({ ryo: 2500, statPoints: 3, boneCharms: 2, itemIds: ['weekly-boss-core', 'hunt-titan-bone'], gearDrop: 'sword' });
    assert.match(text, /2,500 Ryo/);
    assert.match(text, /weekly boss core/);
    assert.match(text, /weapon or armor/);
});

test('only a settled zero shared-health receipt announces world victory', () => {
    assert.equal(worldBossRaidResult('squad', { bankedDamage: 100, hpRemaining: 0 }).title, 'World boss defeated');
    assert.equal(worldBossRaidResult('enemy', { bankedDamage: 100, hpRemaining: 500 }).title, 'The raid has ended');
    assert.equal(worldBossRaidResult('enemy', { bankedDamage: 100, hpRemaining: 0 }).title, 'World boss defeated');
});

const binding = { eventId: 'storm-week', matchId: 'party-seven', matchHpAtStart: 15000 };
const session = {
    worldBossEvent: binding, runId: 'raid001', status: 'active', round: 1, floor: 9800,
    actors: [{ side: 'squad', ownerSlug: 'rei', name: 'Rei', hp: 10, maxHp: 10, id: 'sq-1', statuses: [] }],
    turnQueue: ['sq-1'], log: [], objectiveState: { kind: 'defeat-boss' },
    map: { width: 20, height: 14, blockedTiles: [], objectiveTiles: [], hazardTiles: [] },
};
function raidView(changes: Record<string, unknown> = {}): WorldBossEventClientState {
    return {
        event: { eventId: binding.eventId },
        queue: { waitingCount: 0, queued: false, match: {
            status: 'active', matchId: binding.matchId, runId: session.runId, session, ...changes,
        } },
    } as unknown as WorldBossEventClientState;
}

test('only a ready team board starts its own player, event, match and run', () => {
    assert.deepEqual(readyWorldBossFight(raidView(), 'Rei'), { session, runId: session.runId });
    assert.equal(readyWorldBossFight(raidView(), 'Mina'), null);
    for (const changes of [
        { status: 'preparing' }, { status: 'settled' }, { status: 'cancelled' }, { session: undefined },
        { matchId: 'party-six' }, { runId: 'raid002' }, { session: { ...session, map: null } },
        { session: { ...session, worldBossEvent: { ...binding, eventId: 'snow-week' } } },
        { session: { ...session, worldBossEvent: null } },
    ]) assert.equal(readyWorldBossFight(raidView(changes), 'Rei'), null, JSON.stringify(changes));
    // A terminal board that has not been settled yet can still reopen the result.
    assert.ok(readyWorldBossFight(raidView({ session: { ...session, status: 'done' } }), 'Rei'));
});

test('a contribution alone cannot show a paid reward and a prior raid cannot label this team', () => {
    const view = raidView({ status: 'settled' });
    const receipt: WorldBossSettlement = {
        eventId: binding.eventId, matchId: binding.matchId, runId: session.runId, settled: true,
        contribution: null, reward: null, bankedDamage: 0, hpRemaining: 30000, rewardSummary: 'Contribution recorded.',
    };
    const reward = { ryo: 2500, statPoints: 3, boneCharms: 2, itemIds: ['boss-core'] };
    assert.deepEqual(worldBossReceiptDetails(view, receipt), { title: 'Raid contribution', detail: receipt.rewardSummary });
    for (const change of [{ eventId: 'snow-week' }, { matchId: 'party-six' }, { runId: 'raid002' }]) {
        assert.equal(worldBossReceiptDetails(view, { ...receipt, reward, ...change }), null);
    }
    const paid = worldBossReceiptDetails(view, { ...receipt, reward });
    assert.equal(paid?.title, 'Raid reward secured');
    assert.match(paid!.detail, /2,500 Ryo/);
    assert.deepEqual(worldBossReceiptDetails(raidView({ status: 'settled', reward }), null), paid);
    assert.equal(worldBossReceiptDetails(raidView({ reward: { ryo: 2500 } }), null), null);
});
