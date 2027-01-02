import assert from 'node:assert/strict';
import test from 'node:test';
import { CARAVAN_CONTRACTS } from '../../../shared/sunscar/caravan-contracts';
import { requestCaravan } from './sunscar-caravan';

const contract = CARAVAN_CONTRACTS[0]!;
const move = { action: 'travel', runId: 'convoy-01', nodeId: 'ridge-1', requestId: 'travel-attempt-01', version: 1 };
function receipt() {
    const run = {
        id: move.runId, version: 2, status: 'travel', contract, weather: 'clear',
        map: [{ id: 'ridge-1', next: [] }], available: ['ridge-1'], log: [],
        visited: [], tools: { water: 1 }, discoveries: [], flags: [],
        lastAction: { requestId: move.requestId, fingerprint: JSON.stringify(['travel', move.nodeId, null]) },
    };
    const progress = { current: run };
    return {
        ok: true, character: { name: 'NightTrail', sunscarCaravan: structuredClone(progress) },
        _saveVersion: 17, progress, serverNow: 1_800_000_000_000, daily: { weather: 'clear', contracts: [contract] },
    };
}

test('an incomplete caravan reply cannot acknowledge a different stop or replace a newer route', async t => {
    const valid = receipt();
    let answer: unknown = valid;
    t.mock.method(globalThis, 'fetch', async () => Response.json(answer));
    for (const change of [
        { character: { ...valid.character, name: 'AnotherTraveler' } },
        { _saveVersion: null }, { progress: {} }, { daily: {} }, { serverNow: 'later' },
        { daily: { ...valid.daily, weather: 'unknown' } },
        { daily: { ...valid.daily, contracts: [null] } },
        { daily: { ...valid.daily, contracts: [{ ...contract, objective: null }] } },
        { progress: { current: { ...valid.progress.current, map: [null, ...valid.progress.current.map] } } },
        { progress: { current: { ...valid.progress.current, tools: null } } },
        { progress: { current: { ...valid.progress.current, log: [null] } } },
        { progress: { current: { ...valid.progress.current, version: 1 } } },
        { progress: { current: { ...valid.progress.current, available: ['missing'] } } },
    ]) {
        answer = { ...valid, ...change };
        await assert.rejects(requestCaravan('NightTrail', move), /confirm/);
    }
    answer = valid;
    for (const change of [{ runId: 'other' }, { requestId: 'other' }, { nodeId: 'other' }, { action: 'retire' }]) {
        await assert.rejects(requestCaravan('NightTrail', { ...move, ...change }), /confirm/);
    }
    assert.deepEqual(await requestCaravan('NightTrail', move), valid);
});

test('the caravan reopens only its own battle and waits for confirmed settlement before resuming travel', async t => {
    const sessionId = 'caravan-tower:convoy-01:ridge-1';
    const board = receipt();
    const run = { ...board.progress.current, status: 'combat', combat: { sessionId, settled: false } };
    const progress = { current: run };
    const data = { ...board, progress, character: { ...board.character, sunscarCaravan: progress } };
    let answer: unknown = data;
    t.mock.method(globalThis, 'fetch', async () => Response.json(answer));
    const open = { action: 'combat', runId: run.id };
    const finish = { action: 'combat-result', runId: run.id };
    await assert.rejects(requestCaravan('NightTrail', open), /confirm/);
    answer = { ...data, session: { actors: [], runId: 'unrelated' } };
    await assert.rejects(requestCaravan('NightTrail', open), /confirm/);
    answer = { ...data, session: { actors: [{ id: 'hero' }], runId: sessionId } };
    assert.deepEqual(await requestCaravan('NightTrail', open), answer);
    await assert.rejects(requestCaravan('NightTrail', finish), /confirm/);
    run.status = 'travel';
    run.combat.settled = true;
    answer = data;
    assert.deepEqual(await requestCaravan('NightTrail', finish), data);
});
