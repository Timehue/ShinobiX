import assert from 'node:assert/strict';
import test from 'node:test';
import { tournamentRequest, tournamentFightRequest } from './client';

const round = { eventId: 'cup', matchId: 'final', battleId: 'board', playerId: 'rain', mode: 'ranked' as const };
const roster = ['rain', 'snow'].map((slug, i) => ({
    slug, displayName: slug, actorId: slug, teamId: i ? 'violet' : 'amber',
}));
const binding = { kind: 'tournament', eventId: round.eventId, bracketMatchId: round.matchId };
const match = {
    matchId: round.battleId, binding, status: 'done', version: 4, roster,
    viewer: { actorId: 'rain', teamId: 'amber' },
    combat: {
        runId: round.battleId, status: 'done', actors: roster.map(m => ({ id: m.actorId })),
        map: {}, objectiveState: {}, turnQueue: [], log: [],
    },
    settlement: { acknowledgements: ['rain'] },
};
const reply = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

test('an incomplete tournament poll or another event cannot replace the board', async t => {
    const board = { event: null, serverNow: 100, playerId: 'rain' };
    let data: unknown;
    t.mock.method(globalThis, 'fetch', async () => reply(data));
    for (data of [null, {}, { ...board, serverNow: null }, { ...board, event: { id: 'cup' } }]) {
        await assert.rejects(tournamentRequest(), /confirm/i);
    }
    data = board;
    assert.deepEqual(await tournamentRequest(), board);
    await assert.rejects(tournamentRequest({ action: 'join', eventId: 'cup' }), /confirm/i);
});

test('a tournament board must belong to this event, round, player and combat session', async t => {
    let data: unknown;
    t.mock.method(globalThis, 'fetch', async () => reply(data));
    for (const wrong of [
        { ...match, roster: [{ ...roster[0], ready: 'false' }, roster[1]] },
        { ...match, binding: { ...binding, eventId: 'older' } },
        { ...match, binding: { ...binding, bracketMatchId: 'semifinal' } },
        { ...match, binding: { kind: 'public-queue' } },
        { ...match, viewer: { actorId: 'snow', teamId: 'violet' } },
        { ...match, combat: { ...match.combat, runId: 'old' } },
        { ...match, combat: null },
    ]) {
        data = { match: wrong, script: null };
        await assert.rejects(tournamentFightRequest('battle', round), /confirm/i);
        data = { settled: true, match: wrong };
        await assert.rejects(tournamentFightRequest('settle', round), /confirm/i);
    }
    data = { match, script: null };
    assert.deepEqual(await tournamentFightRequest('battle', round), data);
});

test('an unacknowledged tournament result stays retryable and a replay can finish it', async t => {
    let data: unknown;
    const calls: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        calls.push(JSON.parse(String(init.body)));
        return reply(data);
    });
    for (data of [
        { settled: false, match },
        { settled: true, match: { ...match, settlement: { acknowledgements: ['snow'] } } },
        { settled: true, match: { ...match, status: 'active', combat: { ...match.combat, status: 'active' } } },
    ]) await assert.rejects(tournamentFightRequest('settle', round), /confirm/i);
    data = { settled: true, replayed: true, match, purse: { ryo: 80 } };
    assert.deepEqual(await tournamentFightRequest('settle', round), data);
    assert.deepEqual(calls, Array(4).fill({ action: 'settle', eventId: 'cup', matchId: 'final' }));
});

test('a Colosseum replay belongs to the selected round and has a final verdict', async t => {
    const view = { sessionId: 'pet-pvp:final', player: [{}], enemy: [{}] };
    const script = { initialState: view, finalState: { ...view, outcome: 'win', finished: true }, events: [{ t: 'end' }] };
    const petRound = { ...round, mode: 'pet' as const };
    let data: unknown = { script, match: null };
    t.mock.method(globalThis, 'fetch', async () => reply(data));
    assert.deepEqual(await tournamentFightRequest('battle', petRound), data);
    for (data of [
        { script: { ...script, finalState: view } },
        { script: { ...script, initialState: { ...view, sessionId: 'pet-pvp:other' } } },
        { match, script: null }, { match: null, script: null },
    ]) await assert.rejects(tournamentFightRequest('battle', petRound), /confirm/i);
});


test('only an unambiguous, confirmed entry can be displayed as champion', async t => {
    const member = (id: string, accepted = true) => ({ id, name: id, accepted });
    const pair = { id: 'first', members: [member('snow'), member('rain')] };
    const wait = { id: 'second', members: [member('mist'), member('cloud', false)] };
    const event = { id: 'cup', name: 'Pair Cup', mode: '2v2', status: 'complete', rounds: 1,
        signupEndsAt: 60, endsAt: 120, readySeconds: 20, maxEntries: 8, entries: [pair, wait], matches: [], champion: 'first' };
    const result = { playerId: 'rain', event, serverNow: 130 };
    let data: unknown = result;
    t.mock.method(globalThis, 'fetch', async () => reply(data));
    assert.deepEqual(await tournamentRequest(), result);
    for (const patch of [
        { status: 'live' }, { champion: 'missing' }, { champion: 'second' }, { entries: [pair, pair] },
        { entries: [{ ...pair, members: [member('snow')] }] },
    ]) {
        data = { ...result, event: { ...event, ...patch } };
        await assert.rejects(tournamentRequest(), /confirm/i);
    }
});
