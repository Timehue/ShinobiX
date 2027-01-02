import assert from 'node:assert/strict';
import test from 'node:test';
import { startWildBattle, turnWildBattle, captureWildPet, forfeitWildBattle } from './wild-binding-api';

const sessionId = 'wild-cove-01';
const sealId = 'beast-seal-worn';
const pet = { id: 'cove', name: 'Cove', hp: 20, maxHp: 30, moves: [{ name: 'Bark' }], statuses: [] };
const state = { sessionId, format: '1v1', round: 2, finished: false, outcome: null,
    player: [pet], enemy: [{ ...pet, id: 'spruce', name: 'Spruce' }] };
const wild = { name: 'Spruce', rarity: 'standard', tutorial: false, hpPercent: 67, resolvePercent: 50,
    seals: [{ id: sealId, name: 'Worn Beast Seal', count: 2, chance: 10, available: true, opportunity: 'Low', power: 1 }] };
const active = { ok: true, state, wild };
const lost = { ok: true, state: { ...state, finished: true, outcome: 'loss' } };
const capture = { success: false, chance: 10, sealId, replayed: true, destination: null, pet: null };
const paid = { ...active, capture, character: { name: 'Bay' }, _saveVersion: 42 };

test('a wild battle opens only on its own playable state and usable seals', async t => {
    let reply: unknown = active;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const start = () => startWildBattle('Bay', sessionId, 'cove');
    assert.deepEqual(await start(), active);
    for (reply of [{}, { ...active, state: { ...state, sessionId: 'other' } }, { ...active, state: { ...state, player: [] } },
        { ...active, wild: null }, { ...active, wild: { ...wild, seals: [null] } }, { ...active, ok: false }]) {
        assert.ok('error' in await start());
    }
});

test('a lost or partial capture keeps the same throw available while a refusal releases the choice', async t => {
    let reply: unknown = paid;
    let status = 200;
    t.mock.method(globalThis, 'fetch', async () => {
        if (reply === null) throw Error('Connection closed');
        return Response.json(reply, { status });
    });
    const bind = () => captureWildPet('Bay', sessionId, sealId, 'throw-cove');
    assert.deepEqual(await bind(), paid);
    for (reply of [null, active, { ...paid, _saveVersion: undefined }, { ...paid, character: { name: 'Other' } },
        { ...paid, capture: { ...capture, success: 1 } }, { ...paid, capture: { ...capture, sealId: 'different' } }]) {
        const pending = await bind();
        assert.ok('error' in pending && pending.retryThrow);
    }
    reply = { error: 'Retry shortly.' };
    status = 503;
    const pending = await bind();
    assert.ok('error' in pending && pending.retryThrow);
    status = 409;
    const refused = await bind();
    assert.ok('error' in refused && !refused.retryThrow);
    assert.equal(refused.error, 'Retry shortly.');
});

test('a later action only confirms a recovered bind with the right owner, save and outcome', async t => {
    const result = { ...paid, state: { ...state, finished: true, outcome: 'win' }, events: [],
        capture: { ...capture, success: true, destination: 'sanctuary', pet: state.enemy[0] } };
    let reply: unknown = result;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (const resume of [() => startWildBattle('Bay', sessionId, 'cove'),
        () => turnWildBattle('Bay', sessionId, [], 2), () => forfeitWildBattle('Bay', sessionId)]) {
        reply = result;
        assert.deepEqual(await resume(), result);
        for (reply of [{ ...result, character: { name: 'Other' } }, { ...result, _saveVersion: undefined },
            { ...result, state: lost.state }, { ...result, capture: { ...result.capture, destination: 'unknown' } },
            { ...result, capture: { ...result.capture, pet: null } }]) {
            assert.ok('error' in await resume());
        }
    }
});

test('turns require valid events and forfeits require a finished battle, without a seal panel', async t => {
    let reply: unknown = { ...active, events: [] };
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const turn = () => turnWildBattle('Bay', sessionId, [{ kind: 'guard', petId: 'cove' }], 1);
    assert.deepEqual(await turn(), reply);
    reply = { ...active, events: [{ t: 'action' }] };
    assert.ok('error' in await turn());
    reply = active;
    assert.ok('error' in await forfeitWildBattle('Bay', sessionId));
    reply = lost;
    assert.deepEqual(await forfeitWildBattle('Bay', sessionId), lost);
});

test('temporary refusals keep the throw receipt and give the player a way to recover', async t => {
    let status = 408;
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Retry later.' }, { status }));
    for (status of [408, 401, 425, 429, 503]) {
        const pending = await captureWildPet('Bay', sessionId, sealId, 'same-throw');
        assert.ok('error' in pending && pending.retryThrow, String(status));
        assert.match(pending.error, /same seal/i);
    }
});

test('a busy server is quoted for a start, an order or a run, and a silent one gets the stock line', async t => {
    let reply: unknown = { error: 'The trail is busy. Try again.' };
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply, { status: 503 }));
    const asks = [() => startWildBattle('Bay', sessionId, 'cove'), () => turnWildBattle('Bay', sessionId, [], 2),
        () => forfeitWildBattle('Bay', sessionId)];
    for (const ask of asks) assert.deepEqual(await ask(), { error: 'The trail is busy. Try again.', uncertain: false });
    reply = {};
    for (const ask of asks) assert.deepEqual(await ask(), { error: 'The wild encounter could not be reached. Try again.', uncertain: false });
});

test('invalid odds, stock, and capture receipts cannot finalize a throw', async t => {
    const seal = wild.seals[0];
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (const patch of [
        { hpPercent: -1 }, { resolvePercent: 104 },
        { seals: [seal, seal] }, { seals: [{ ...seal, id: '' }] },
        { seals: [{ ...seal, count: -1 }] }, { seals: [{ ...seal, chance: 101 }] },
        { seals: [{ ...seal, chance: 0 }] }, { seals: [{ ...seal, count: 0 }] },
    ]) {
        reply = { ...paid, wild: { ...wild, ...patch } };
        const result = await captureWildPet('Bay', sessionId, sealId, 'same-throw');
        assert.ok('error' in result && result.retryThrow, JSON.stringify(patch));
    }
    for (const patch of [{ chance: -1 }, { pet }, { destination: 'roster' }, { replayed: 'yes' }]) {
        reply = { ...paid, capture: { ...capture, ...patch } };
        const result = await captureWildPet('Bay', sessionId, sealId, 'same-throw');
        assert.ok('error' in result && result.retryThrow, JSON.stringify(patch));
    }
    reply = { ...paid, wild: { ...wild, seals: [{ ...seal, count: 0, chance: 0, available: false }] } };
    assert.deepEqual(await captureWildPet('Bay', sessionId, sealId, 'same-throw'), reply);
});

test('a stalled wild battle request has a deadline and a lost throw remains recoverable', async t => {
    const signals: Array<AbortSignal | null | undefined> = [];
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
        signals.push(init?.signal);
        throw new DOMException('Deadline reached', 'TimeoutError');
    });
    await startWildBattle('Bay', sessionId, 'cove');
    await turnWildBattle('Bay', sessionId, [], 2);
    const result = await captureWildPet('Bay', sessionId, sealId, 'same-throw');
    assert.ok('error' in result && result.retryThrow);
    await forfeitWildBattle('Bay', sessionId, 'same-throw');
    assert.equal(signals.length, 4);
    assert.ok(signals.every(signal => signal instanceof AbortSignal));
});
