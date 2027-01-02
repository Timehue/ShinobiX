import assert from 'node:assert/strict';
import test from 'node:test';
import { weeklyBossRewardConfirmed, weeklyBossStandings, weeklyBossExpiry, validWeeklyBossStatus } from './weekly-boss-reward-presentation';

test('an allocation is not a confirmed payout, including during partial distribution', () => {
    const allocated = { rewardsDistributed: false, distributionSummary: [{ name: 'Aya' }, { name: 'Rin' }] };
    assert.equal(weeklyBossRewardConfirmed(allocated, 'Aya'), false);
    const partial = { ...allocated, creditedPlayers: ['Rin'] };
    assert.equal(weeklyBossRewardConfirmed(partial, 'Aya'), false);
    assert.equal(weeklyBossRewardConfirmed(partial, ' rin '), true);
    assert.equal(weeklyBossRewardConfirmed({ ...partial, creditedPlayers: ['Aya', 'Rin'] }, 'Aya'), true);
});

test('a completed legacy distribution confirms only listed contributors', () => {
    const done = { rewardsDistributed: true, distributionSummary: [{ name: 'Aya' }] };
    assert.equal(weeklyBossRewardConfirmed(done, 'AYA'), true);
    assert.equal(weeklyBossRewardConfirmed(done, 'Ken'), false);
    assert.equal(weeklyBossRewardConfirmed({ rewardsDistributed: true }, 'Aya'), false);
    assert.equal(weeklyBossRewardConfirmed(done, ''), false);
});

test('public damage can include staff and old zeroes without taking a reward place', () => {
    const damage = Object.freeze({ admin: 5000, pending: 0, Tide: 20, Ash: 20, Bay: 350 });
    const standing = weeklyBossStandings(damage);
    assert.deepEqual(standing.top25, [['Bay', 350], ['Tide', 20], ['Ash', 20]]);
    assert.equal(standing.staffDamage, 5000);
    assert.deepEqual(weeklyBossStandings({ admin: 200 }).ranked, []);
    assert.deepEqual(weeklyBossStandings().top25, []);
});

test('the weekly countdown honors the server clock and the full legacy event window', () => {
    const hour = 3600000;
    const now = 50 * hour;
    assert.equal(weeklyBossExpiry({ startedAt: 2 * hour }, now) - now, 24 * hour);
    assert.equal(weeklyBossExpiry({ startedAt: hour, expiresAt: now }, now), now);
    assert.equal(weeklyBossExpiry({ startedAt: hour, expiresAt: 0 }, now), 0);
});

test('a quiet week is distinct from an unreadable weekly boss or damaged receipt', () => {
    const boss = { weekKey: 'week-a', aiId: 'summit', startedAt: 20, damageByPlayer: { pine: 5 } };
    for (const good of [null, boss, { ...boss, distributionSummary: [{ name: 'pine', ryo: 20 }], creditedPlayers: ['pine'] }]) {
        assert.equal(validWeeklyBossStatus(good), true);
    }
    for (const bad of [{}, undefined, { ...boss, rewardCaps: {} }, { ...boss, damageByPlayer: [] },
        { ...boss, creditedPlayers: [false] }, { ...boss, distributionSummary: [{}] }]) {
        assert.equal(validWeeklyBossStatus(bad), false);
    }
});

test('weekly reward rows follow the same account key as attempts for a spaced name', () => {
    assert.equal(weeklyBossRewardConfirmed({ creditedPlayers: ['redleaf-1'] }, 'Red Leaf-1'), true);
    assert.equal(weeklyBossRewardConfirmed({ rewardsDistributed: true, distributionSummary: [{ name: 'redleaf-1' }] }, 'Red Leaf-1'), true);
    assert.equal(weeklyBossRewardConfirmed({ creditedPlayers: ['redleaf_1'] }, 'Red Leaf-1'), false);
});

test('invalid counters and delivery flags cannot lock the tracker or announce a payout', () => {
    const boss = { weekKey: 'week-a', aiId: 'summit', startedAt: 20, damageByPlayer: { pine: 5 } };
    for (const attemptsByPlayer of [{ pine: 0 }, { pine: 3 }]) {
        assert.equal(validWeeklyBossStatus({ ...boss, attemptsByPlayer }), true);
    }
    for (const detail of [{ attemptsByPlayer: [3] }, { attemptsByPlayer: { pine: '3' } }, { attemptsByPlayer: { pine: -1 } },
        { damageByPlayer: { pine: -1 } }, { rewardsDistributed: 'false' }, { distributionSummary: [{ name: 'pine', ryo: -1 }] }]) {
        assert.equal(validWeeklyBossStatus({ ...boss, ...detail }), false);
    }
});
