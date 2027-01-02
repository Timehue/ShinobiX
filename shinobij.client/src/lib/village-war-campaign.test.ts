import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setActivePlayer } from '../authFetch';
import { campaignRequest, currentVillageCampaign } from './village-war-campaign';

const name = 'Sage', warId = 'marsh', runId = 'garrison-4';
const saved = { character: { name, hp: 4 }, _saveVersion: 9 };
const battle = { runId, mode: 'combat', npc: true, status: 'done', ...saved, warResult: { scored: true, points: 15 } };

test('campaign battle reports require this run, confirmed points and the matching save', async t => {
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const report = () => campaignRequest(name, warId, 'resolve', { runId });
    for (reply of [null, {}, { ...battle, error: 'Still resolving' }, { ...battle, status: 'active' },
        { ...battle, mode: 'pet' }, { ...battle, runId: 'different' }, { ...battle, npc: false },
        { ...battle, warResult: undefined }, { ...battle, warResult: { points: 5, scored: false } },
        { ...battle, warResult: { points: -5, scored: false } }, { ...battle, character: { name: 'Pine' } },
        { ...battle, _saveVersion: undefined }, { ...battle, character: undefined }]) {
        await assert.rejects(report());
    }
    reply = battle;
    assert.deepEqual(await report(), battle);
    reply = { ...battle, warResult: { scored: false, points: 0 } };
    assert.deepEqual(await report(), reply);
});

test('a failed campaign command or a reply for another deployment cannot open a battle', async t => {
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [null, [], { ok: false }, { error: 'War ended' }]) {
        await assert.rejects(campaignRequest(name, warId, 'defend'));
    }
    for (reply of [{}, { ...battle, runId: 'other' }, { ...battle, status: 'waiting' }, { ...battle, mode: 'unknown' }]) {
        await assert.rejects(campaignRequest(name, warId, 'start', { runId }));
    }
    reply = { runId, mode: 'pet', npc: true, status: 'prepared' };
    assert.deepEqual(await campaignRequest(name, warId, 'start', { runId }), reply);
    reply = { ok: true };
    assert.deepEqual(await campaignRequest(name, warId, 'dequeue'), reply);
});

test('a stronghold replay needs a resolved winner and both sides', async t => {
    const session = { status: 'done', winner: 'p1', p1: { name }, p2: { name: 'Pine' }, seed: 0 };
    const good = { runId, mode: 'pet', npc: true, status: 'done', session };
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [{ ...good, runId: 'another' }, { ...good, session: null },
        { ...good, session: { ...session, p1: null } }, { ...good, session: { ...session, winner: 'unknown' } }]) {
        await assert.rejects(campaignRequest(name, warId, 'state', { runId }));
    }
    reply = good;
    assert.deepEqual(await campaignRequest(name, warId, 'state', { runId }), good);
});

test('logging out during discovery prevents a follow-up request even after signing back in', async t => {
    let calls = 0;
    setActivePlayer(name);
    t.after(() => setActivePlayer(null));
    t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        setActivePlayer(null);
        setActivePlayer(name);
        return Response.json({ wars: [{ id: warId, campaignVersion: 3, villages: ['Grove', 'Rain'] }] });
    });
    await assert.rejects(currentVillageCampaign(name, 'Grove'));
    assert.equal(calls, 1);
    await assert.rejects(campaignRequest(name, warId, 'view'));
    assert.equal(calls, 2);
});
