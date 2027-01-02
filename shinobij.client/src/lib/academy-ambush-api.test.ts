import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { leaveAcademyAmbush, startAcademyAmbush, turnAcademyAmbush } from './academy-ambush-api';

const pet = { id: 'buddy', name: 'Quill', hp: 66, maxHp: 74, moves: [{ name: 'Pounce' }], statuses: [] };
const state = { sessionId: 'first', format: '1v1', round: 3, finished: false, outcome: null,
    player: [pet], enemy: [{ ...pet, id: 'academy-ambush-first', name: 'Crystal Bear' }] };
const save = { character: { name: 'River', academyAmbushCleared: true }, _saveVersion: 6 };

test('only a playable ambush or a confirmed clear can leave the charge card', async t => {
    let data: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(data));
    for (data of [{}, { ok: true }, { ok: true, state: null }, { ok: false, state },
        { ok: true, state: { ...state, enemy: [] } }, { ok: true, state: { ...state, player: [pet, pet] } },
        { ok: true, state: { ...state, format: '3v3' } }, { ok: true, state, ...save },
        { ok: true, state: { ...state, finished: true, outcome: 'win' } }]) {
        assert.ok('error' in await startAcademyAmbush('River'), JSON.stringify(data));
    }
    data = { ok: true, state };
    assert.deepEqual(await startAcademyAmbush('River'), data);
    data = { ok: true, state: { ...state, finished: true, outcome: 'win' }, ...save };
    assert.deepEqual(await startAcademyAmbush('River'), data);
});

test('turns require the same fight and a resolved round, including a replay without effects', async t => {
    let data: unknown;
    let status = 200;
    const requests: { sessionId: string; expectedRound: number }[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return Response.json(data, { status });
    });
    const turn = () => turnAcademyAmbush('River', [], 2, 'first');
    const reply = { ok: true, state, events: [] };
    for (data of [{ ...reply, state: { ...state, sessionId: 'second' } }, { ...reply, state: { ...state, round: 2 } },
        { ...reply, events: [{ t: 'action', targets: null }] }, { ...reply, events: null }]) {
        assert.ok('error' in await turn());
    }
    data = reply;
    assert.deepEqual(await turn(), reply);
    data = { ...reply, state: { ...state, finished: true, outcome: 'win' }, ...save };
    assert.deepEqual(await turn(), data);
    assert.ok(requests.every(r => r.sessionId === 'first' && r.expectedRound === 2));
    status = 404;
    data = { error: 'No ambush fight found.' };
    assert.deepEqual(await turn(), { error: 'No ambush fight found.', expired: true });
});

test('walking away only applies a confirmed clear for this player', async t => {
    let data: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(data));
    const reply = { ok: true, state: null, ...save };
    for (data of [{ ok: true, state: null }, { ...reply, character: { name: 'Dawn', academyAmbushCleared: true } },
        { ...reply, character: { name: 'River' } }, { ...reply, _saveVersion: 0 }, { ...reply, state }]) {
        assert.ok('error' in await leaveAcademyAmbush('River', 'first'));
    }
    data = reply;
    assert.deepEqual(await leaveAcademyAmbush('River', 'first'), data);
});

test('a stalled ambush read releases the player to retry or walk away', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(globalThis, 'fetch', (_url: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
    }));
    const request = startAcademyAmbush('River');
    t.mock.timers.tick(20_000);
    assert.ok('error' in await request);
});
