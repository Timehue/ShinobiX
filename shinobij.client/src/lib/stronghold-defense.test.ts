import { beforeEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyHeartbeatNotices } from './heartbeat-notices';
import { heartbeatNoticeAckFields, noteHeartbeatDelivery, resetNoticeAckState } from './notice-ack';
import type { StrongholdDefense, StrongholdDispatch } from './stronghold-defense';
import type { CampaignBattle, CampaignResponse } from './village-war-campaign';

beforeEach(resetNoticeAckState);

function fixture(mode: 'card' | 'pet') {
    const run: CampaignBattle = { runId: 'vwc-run', npc: false, mode, defending: true, status: mode === 'card' ? 'active' : 'done' };
    const notice = { kind: `village-war-${mode}-defense`, by: 'Rill', sector: 18, at: Date.now(), id: 'notice-1', campaignRunId: run.runId };
    const seats: StrongholdDefense[] = [], reports: string[] = [];
    const target: StrongholdDispatch = {
        name: 'Jun', village: 'Moonshadow Village', canOpen: () => true, open: d => seats.push(d),
        read: async () => ({ warId: 'current', response: { run } as CampaignResponse }),
    };
    const options = { accountKey: 'jun', commit: () => true, isCurrent: () => true, visible: () => true,
        showOther: (s: string) => reports.push(s) };
    function deliver(pendingNotices: unknown[] = [notice]) {
        noteHeartbeatDelivery({ pendingNotices });
        return applyHeartbeatNotices(pendingNotices, options, target);
    }
    return { seats, reports, run, notice, deliver, target, options };
}

for (const mode of ['card', 'pet'] as const) {
    it(`opens the assigned ${mode} fight once, preserving other heartbeat reports`, async () => {
        const { seats, reports, notice, deliver, run } = fixture(mode);
        assert.equal(await deliver([notice, { kind: 'merc-raid', by: 'Bandits', sector: 9, at: 1, id: 'raid' }]), 2);
        assert.deepEqual(seats, [{ owner: 'Jun', warId: 'current', run }]);
        assert.equal(reports.length, 1);
        assert.match(reports[0], /Bandits raided/);
        assert.doesNotMatch(reports[0], /stronghold/);
        assert.deepEqual(heartbeatNoticeAckFields().ackNotices, ['notice-1', 'raid']);
        assert.equal(await deliver(), 0);
        assert.equal(seats.length, 1);
    });
}

it('never enters an unrelated, stale, unverified or already completed card seat', async () => {
    const { seats, reports, notice, run, deliver } = fixture('card');
    const changes: Partial<CampaignBattle>[] = [{ runId: 'other' }, { mode: 'pet', status: 'done' },
        { npc: true }, { defending: false }, { defending: undefined }, { status: 'done' }];
    const original = { ...run };
    for (const [i, change] of changes.entries()) {
        Object.assign(run, original, change);
        assert.equal(await deliver([{ ...notice, id: 'notice-' + i }]), 1);
    }
    assert.equal(seats.length, 0);
    assert.equal(reports.length, changes.length);
});

it('leaves an old pet replay in the digest without an automatic transition', async () => {
    const { seats, reports, notice, target, deliver } = fixture('pet');
    notice.at -= 600_000;
    target.read = async () => { throw new Error('no lookup needed'); };
    assert.equal(await deliver(), 1);
    assert.match(reports[0], /pet stronghold in Sector 18/);
    assert.equal(seats.length, 0);
});

it('keeps hidden, busy and temporarily unreachable assignments for the next visible beat', async () => {
    const { seats, reports, deliver, target, options } = fixture('card');
    const read = target.read;
    options.visible = () => false;
    assert.equal(await deliver(), 0);
    assert.deepEqual(heartbeatNoticeAckFields().ackNotices, []);
    options.visible = () => true;
    target.canOpen = () => false;
    assert.equal(await deliver(), 0);
    assert.deepEqual(heartbeatNoticeAckFields().ackNotices, []);
    target.canOpen = () => true;
    target.read = async () => { throw new Error('offline'); };
    assert.equal(await deliver(), 0);
    assert.deepEqual(heartbeatNoticeAckFields().ackNotices, []);
    target.read = read;
    assert.equal(await deliver(), 1);
    assert.equal(seats.length, 1);
    assert.equal(reports.length, 0);
});

it('rechecks the account, tab and other fights after reading the server view', async () => {
    for (const state of ['retired', 'hidden', 'busy']) {
        const { seats, reports, deliver, target, options } = fixture('pet');
        const read = target.read!;
        let current = true, visible = true;
        options.isCurrent = () => current;
        options.visible = () => visible;
        target.read = async (...args) => {
            current = state !== 'retired';
            visible = state !== 'hidden';
            if (state === 'busy') target.canOpen = () => false;
            return read(...args);
        };
        assert.equal(await deliver(), 0);
        assert.deepEqual(heartbeatNoticeAckFields().ackNotices, []);
        assert.equal(seats.length + reports.length, 0);
    }
});
