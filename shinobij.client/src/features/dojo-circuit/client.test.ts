import test from 'node:test';
import assert from 'node:assert/strict';
import { circuitPlayer, fetchCircuit } from './client';
import type { CircuitResponse } from '../../../../shared/dojo-circuit';

const board: CircuitResponse = {
    enabled: true, history: [], serverNow: 200,
    event: {
        id: 'spring', name: 'Spring Trials', startsAt: 100, endsAt: 400, createdAt: 70, featured: 'cards',
        entrants: [{ id: 'coral', name: 'Coral', village: 'Stormveil Village', joinedAt: 140,
            seals: [{ discipline: 'pets', earnedAt: 155 }] }],
    },
    attempt: { discipline: 'cards', openedAt: 160, verifiedVictory: { matchId: 'finish', startedAt: 171, finishedAt: 194 } },
};

test('the Circuit accepts active, archived and unscheduled boards and requires the requested archive', async t => {
    let data = board;
    t.mock.method(globalThis, 'fetch', async () => Response.json(data));
    assert.deepEqual(await fetchCircuit(), board);
    await assert.rejects(fetchCircuit(undefined, undefined, 'winter'), /incomplete/);
    data = { ...board, attempt: null, history: [{
        id: 'winter', name: 'Winter Trials', startsAt: 1, endsAt: 10, participants: 46, finishers: 2,
    }] };
    assert.deepEqual(await fetchCircuit(undefined, undefined, 'spring'), data);
    data = { ...data, event: null };
    assert.deepEqual(await fetchCircuit(), data);
});

test('a bad roster, history, seal or proof cannot replace the current trial or hide a pending victory', async t => {
    const event = board.event!;
    const entrant = event.entrants[0];
    let data: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(data));
    for (data of [
        null, {}, { ...board, history: [null] }, { ...board, event: undefined }, { ...board, event: null },
        { ...board, event: { ...event, entrants: [null] } },
        { ...board, event: { ...event, entrants: [{ ...entrant, seals: [{}] }] } },
        { ...board, event: { ...event, featured: 'missing' } },
        { ...board, attempt: { ...board.attempt, verifiedVictory: {} } },
        { ...board, attempt: { discipline: 'unknown', openedAt: 123 } },
        { ...board, attempt: undefined }, { ...board, message: {} },
    ]) await assert.rejects(fetchCircuit({ action: 'check' }), /incomplete/);
});

test('the Circuit returns a readable error on an interrupted response', async t => {
    let response = new Response('{"unfinished":');
    t.mock.method(globalThis, 'fetch', async () => response);
    await assert.rejects(fetchCircuit(), /incomplete/);
    response = new Response('Service unavailable', { status: 503 });
    await assert.rejects(fetchCircuit(), /could not be reached/);
    response = Response.json({ error: 'Trial changed.' }, { status: 409 });
    await assert.rejects(fetchCircuit(), /Trial changed/);
});

test('Circuit editor commands require the matching gathering, result and three distinct seals', async t => {
    const event = board.event!;
    const entrant = event.entrants[0];
    const seals = ['cards', 'pets', 'combat'].map(discipline => ({ discipline, earnedAt: 160 }));
    const finished = { ...event, endedAt: 186, entrants: [{ ...entrant, seals }] };
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const close = { action: 'end', eventId: event.id };
    const champion = { action: 'champion', eventId: event.id, championId: entrant.id };
    for (reply of [board, { ...board, event: null, attempt: null }, { ...board, event: { ...finished, id: 'new' } }]) {
        await assert.rejects(fetchCircuit(close), /incomplete/);
        await assert.rejects(fetchCircuit(champion), /incomplete/);
    }
    reply = { ...board, event: finished, attempt: null };
    assert.deepEqual(await fetchCircuit(close), reply);
    await assert.rejects(fetchCircuit(champion), /incomplete/);
    reply = { ...board, event: { ...finished, championId: 'coral' }, attempt: null };
    assert.deepEqual(await fetchCircuit(champion), reply);
    await assert.rejects(fetchCircuit({ ...champion, championId: 'someone-else' }), /incomplete/);
    for (const entrants of [[entrant], [{ ...entrant, seals: [seals[1], seals[1], seals[2]] }], [entrant, entrant]]) {
        reply = { ...board, event: { ...finished, entrants, championId: 'coral' } };
        await assert.rejects(fetchCircuit(champion), /incomplete/);
    }
    reply = { ...board, event: { ...event, endsAt: event.startsAt + 86_400_000 } };
    const schedule = { action: 'schedule', name: event.name, startsAt: event.startsAt, days: 1, featured: event.featured };
    assert.deepEqual(await fetchCircuit(schedule), reply);
    await assert.rejects(fetchCircuit({ ...schedule, days: 2 }), /incomplete/);
    await assert.rejects(fetchCircuit({ ...schedule, startsAt: 0 }), /incomplete/);
    await assert.rejects(fetchCircuit({ action: 'toggle', enabled: false }), /incomplete/);
    reply = { ...board, enabled: false };
    assert.deepEqual(await fetchCircuit({ action: 'toggle', enabled: false }), reply);
});

test('the Circuit passport uses the canonical account before an unambiguous display name', () => {
    const original = board.event!.entrants[0];
    const entrant = { ...original, id: 'bluecoral', name: 'Blue Coral' };
    const second = { ...original, id: 'other', name: 'BlueCoral' };
    const event = { ...board.event!, entrants: [second, entrant] };
    assert.equal(circuitPlayer(event, 'BlueCoral'), entrant);
    assert.equal(circuitPlayer(event, 'Blue Coral'), entrant);
    assert.equal(circuitPlayer(event, undefined), undefined);
    assert.equal(circuitPlayer(null, 'BlueCoral'), undefined);
    const legacy = { ...event, entrants: [{ ...original, id: 'older' }] };
    assert.equal(circuitPlayer(legacy, 'CORAL')?.id, 'older');
    assert.equal(circuitPlayer({ ...legacy, entrants: [...legacy.entrants, { ...original, id: 'other' }] }, 'Coral'), undefined);
});


test('the Circuit accepts real clock values and rejects dates that break the calendar', async t => {
    const event = board.event!;
    const entrant = event.entrants[0];
    const history = { id: 'winter', name: 'Winter', startsAt: 10, endsAt: 80, participants: 4, finishers: 1 };
    const impossible = 8_640_000_000_000_001;
    let data: unknown = { ...board, history: [history] };
    t.mock.method(globalThis, 'fetch', async () => Response.json(data));
    assert.deepEqual((await fetchCircuit()).history, [history]);
    // A host can cancel a scheduled event before its intended start.
    data = { ...board, history: [{ ...history, endsAt: 5 }] };
    assert.equal((await fetchCircuit()).history[0].endsAt, 5);
    for (data of [
        { ...board, serverNow: impossible },
        { ...board, history: [{ ...history, startsAt: impossible }] },
        { ...board, history: [{ ...history, endsAt: impossible }] },
        { ...board, history: [{ ...history, finishers: 5 }] },
        { ...board, history: [{ ...history, participants: 3.5 }] },
        { ...board, history: [history, history] },
        { ...board, event: { ...event, startsAt: -impossible } },
        { ...board, event: { ...event, endsAt: impossible } },
        { ...board, event: { ...event, endsAt: event.startsAt - 1 } },
        { ...board, event: { ...event, endedAt: impossible } },
        { ...board, event: { ...event, entrants: [{ ...entrant, seals: [{ discipline: 'cards', earnedAt: impossible }] }] } },
        { ...board, attempt: { ...board.attempt, openedAt: impossible } },
        { ...board, attempt: { ...board.attempt, verifiedVictory: { matchId: 'w', startedAt: 20, finishedAt: 10 } } },
    ]) await assert.rejects(fetchCircuit(), /incomplete/);
});
