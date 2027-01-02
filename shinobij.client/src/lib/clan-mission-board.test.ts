import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchClanMissionBoard, fetchClaimedClanMissions, postClanMissionClaim } from './player-api';

const weekKey = '2026-W39';
const listing = {
    ok: true, weekKey, claimed: ['mission', 'battle'], paidThisWeek: ['mission'],
    progressSinceClaim: { battle: 7, hush: 1 }, pending: ['donation'],
};

test('the goal board can distinguish paid, unfinished and awaiting new progress across releases', async t => {
    let reply: unknown = listing;
    t.mock.method(globalThis, 'fetch', () => Response.json(reply));
    const board = await fetchClanMissionBoard('Mist');
    assert.equal(board?.clan, 'Mist');
    assert.equal(board?.weekKey, weekKey);
    assert.equal(board?.progressSinceClaim.battle, 7);
    assert.deepEqual(board?.paidThisWeek, ['mission']);
    assert.deepEqual(board?.pending, ['donation']);
    assert.deepEqual(await fetchClaimedClanMissions('Mist'), ['mission', 'battle']);
    reply = { ok: true, claimed: ['battle'] };
    assert.deepEqual((await fetchClanMissionBoard('Mist'))?.paidThisWeek, ['battle']);
    for (const bad of [{}, { ...listing, pending: [true] }, { ...listing, progressSinceClaim: { hush: -1 } }]) {
        reply = bad;
        assert.equal(await fetchClanMissionBoard('Mist'), null);
    }
});

test('only a complete receipt for the displayed clan mission and the current member completes a claim', async t => {
    const receipt = {
        ok: true, missionKey: 'battle', weekKey, xp: 450, level: 2, treasury: { ryo: 2500 },
        claimed: ['mission', 'battle'], paidThisWeek: ['battle'], character: { name: 'Rill' }, _saveVersion: 5,
    };
    let payload: unknown = receipt;
    let sent: unknown;
    const alert = globalThis.alert;
    globalThis.alert = () => {};
    t.after(() => { if (typeof alert === 'function') globalThis.alert = alert; else Reflect.deleteProperty(globalThis, 'alert'); });
    t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
        sent = JSON.parse(String(init.body));
        return Response.json(payload);
    });
    const claim = () => postClanMissionClaim('Rill', 'Mist', 'battle', weekKey);
    assert.equal((await claim())?._saveVersion, 5);
    assert.deepEqual(sent, { playerName: 'Rill', clan: 'Mist', missionKey: 'battle', weekKey });
    for (const bad of [
        { missionKey: 'mission' }, { weekKey: '2026-W40' }, { xp: undefined }, { level: 0 }, { paidThisWeek: ['mission'] },
        { claimed: [] }, { character: { name: 'Rain' } }, { _saveVersion: 0 }, { _saveVersion: undefined },
    ]) {
        payload = { ...receipt, ...bad };
        assert.equal(await claim(), null);
    }
    payload = { ...receipt, character: undefined, _saveVersion: undefined };
    assert.equal((await claim())?.treasury.ryo, 2500);
});