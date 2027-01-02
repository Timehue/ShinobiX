import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tacticsPreset } from '../../../shared/pet-tactics-roster';
import {
    concedeTacticsSession, createArenaSession, createTacticsSession, joinArenaSession, joinTacticsSession,
    lockTacticsLeads, lockTacticsOrders, tacticsView,
} from '../../../api/_pet-tactics/session';
import { chooseArenaPets, sealArenaTeam } from '../../../api/_pet-tactics/arena-showdown';
import { petSparInvitations, petTacticsRequest } from './pet-tactics-api';

const roomId = 'ab12cd34';
function preview() {
    const team = ['starter-fire', 'starter-water', 'starter-lightning', 'starter-earth'].map(id => tacticsPreset(id));
    const room = createTacticsSession(roomId, 'alice', team, 21, 1000);
    joinTacticsSession(room, 'bravo', team, 1050);
    return tacticsView(room, 'a', 1100);
}

test('recover distinguishes a missing session from a broken response to a room action', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ idle: true }));
    assert.equal(await petTacticsRequest('recover'), null);
    for (const action of ['create', 'join', 'poll', 'leads', 'orders', 'ack', 'concede']) {
        await assert.rejects(petTacticsRequest(action, { roomId }), /invalid battle state/, action);
    }
});

test('only the requested room and ranked receipt can update the current fight', async t => {
    const view = preview();
    const response = t.mock.method(globalThis, 'fetch', async () => Response.json(view));
    assert.deepEqual(await petTacticsRequest('join', { roomId }), JSON.parse(JSON.stringify(view)));
    await assert.rejects(petTacticsRequest('poll', { roomId: '87654321' }), /invalid battle state/);
    await assert.rejects(petTacticsRequest('poll', { roomId }, 'expected'), /invalid battle state/);
    const ranked = { matchToken: 'expected', ownRating: 1000, opponentRating: 950, settled: false };
    response.mock.mockImplementation(async () => Response.json({ ...view, ranked }));
    await assert.rejects(petTacticsRequest('poll', { roomId }, 'previous'), /invalid battle state/);
    assert.equal((await petTacticsRequest('poll', { roomId }, 'expected'))?.ranked?.matchToken, 'expected');
});

test('incomplete arena teams, clocks and round history never reach the console', async t => {
    const view = preview();
    const response = t.mock.method(globalThis, 'fetch', async () => Response.json(view));
    for (const change of [
        { ready: null }, { seat: 'observer' }, { phase: 'unknown' }, { round: -1 }, { deadline: 'soon' },
        { serverNow: null }, { revision: -1 }, { opponent: null }, { battle: {} }, { ownLeads: 'bad' },
        { invited: [null] }, { transcript: [null] }, { transcript: [{ round: 1, events: [] }] },
        { ranked: { matchToken: '' } }, { phase: 'finished', result: null },
    ]) {
        response.mock.mockImplementation(async () => Response.json({ ...view, ...change }));
        await assert.rejects(petTacticsRequest('poll', { roomId }), /invalid battle state/, JSON.stringify(change));
    }
});

test('a malformed invitation cannot take the player to an unknown room', async t => {
    const invite = { id: 'choice', host: 'alice', room: roomId };
    const response = t.mock.method(globalThis, 'fetch', async () => Response.json({ invitations: [invite] }));
    assert.deepEqual(await petSparInvitations(), [invite]);
    for (const item of [null, { ...invite, room: '' }, { ...invite, id: undefined }, { ...invite, host: 42 }]) {
        response.mock.mockImplementation(async () => Response.json({ invitations: [item] }));
        await assert.rejects(petSparInvitations('choice'), /invitations/);
    }
});


test('both seats can recover a real room before admission, between locks and after a turn', async t => {
    const ids = ['oak', 'ash', 'elm', 'yew'];
    const pets = ids.map(id => ({ id, name: id, element: 'Fire', role: 'assassin', rarity: 'rare', level: 42,
        hp: 900, attack: 140, defense: 90, speed: 110, jutsus: [{ name: 'Ember Bite', power: 90, kind: 'damage' }] }));
    const team = chooseArenaPets({ name: 'alice', level: 61, pets, activePetId: ids[0] }, ids);
    const builds = ['starter-fire', 'starter-water', 'starter-lightning', 'starter-earth'].map(id => tacticsPreset(id));
    const response = t.mock.method(globalThis, 'fetch', async () => Response.json({ idle: true }));
    for (const arena of [false, true]) {
        const room = arena ? createArenaSession(roomId, 'alice', sealArenaTeam(team, 'a'), 51, 1000)
            : createTacticsSession(roomId, 'alice', builds, 51, 1000);
        const readRoom = async () => {
            for (const seat of ['a', 'b'] as const) {
                if (!room.names[seat]) continue;
                const view = tacticsView(room, seat, 2000);
                response.mock.mockImplementation(async () => Response.json(view));
                assert.deepEqual(await petTacticsRequest('recover'), JSON.parse(JSON.stringify(view)));
            }
        };
        await readRoom();
        if (arena) joinArenaSession(room, 'bob', sealArenaTeam(team, 'b'), 1001);
        else joinTacticsSession(room, 'bob', builds, 1001);
        await readRoom();
        lockTacticsLeads(room, 'a', [1, 0], 1010);
        await readRoom();
        lockTacticsLeads(room, 'b', [2, 3], 1020);
        await readRoom();
        for (const seat of ['a', 'b'] as const) {
            const view = tacticsView(room, seat, 1030);
            const orders = arena ? view.battle.player.filter(p => !p.benched).map(p =>
                ({ kind: 'move', petId: p.id, moveIndex: 0, targetId: view.battle.enemy.find(target => !target.benched)!.id }))
                : view.own.filter(p => p.slot !== null).map(p => ({ kind: 'basic', actorId: p.id, targetSlot: 0 }));
            lockTacticsOrders(room, seat, 1, orders, 1040);
            await readRoom();
        }
        assert.equal(room.transcript.length + (room.arenaTranscript?.length ?? 0), 1);
        concedeTacticsSession(room, 'b');
        await readRoom();
    }
});

test('malformed leads, command sheets, locked orders and playback cannot strand a battle', async t => {
    const view = preview();
    const response = t.mock.method(globalThis, 'fetch', async () => Response.json(view));
    const actor = view.own[0];
    for (const change of [
        { ownLeads: [0, 4] }, { ownLeads: [2, 2] }, { ownLeads: [] }, { own: [] }, { enemy: [null] },
        { battle: { ...view.battle, sessionId: 'other' } }, { battle: { ...view.battle, round: 2 } },
        ...[{ speciesId: 'unknown' }, { moves: [null] }, { signature: null }, { stats: null },
            { conditions: null }, { slot: 4 }, { moves: [{ ...actor.moves[0], ranges: [null] }] }]
            .map(fields => ({ own: [{ ...actor, ...fields }, ...view.own.slice(1)] })),
    ]) {
        response.mock.mockImplementation(async () => Response.json({ ...view, ...change }));
        await assert.rejects(petTacticsRequest('poll', { roomId }), /invalid battle state/);
    }
    const builds = ['starter-fire', 'starter-water', 'starter-lightning', 'starter-earth'].map(id => tacticsPreset(id));
    const room = createTacticsSession(roomId, 'alice', builds, 31, 1000);
    joinTacticsSession(room, 'bob', builds, 1000);
    for (const seat of ['a', 'b'] as const) lockTacticsLeads(room, seat, [0, 1], 1100);
    const guard = (seat: string) => [0, 1].map(i => ({ kind: 'guard', actorId: `${seat}-${i}` }));
    lockTacticsOrders(room, 'a', 1, guard('a'), 1300);
    const locked = tacticsView(room, 'a', 1301);
    for (const ownOrders of [null, [null, null], guard('b'), [guard('a')[0], guard('a')[0]],
        [guard('a')[0], { actorId: 'a-1', kind: 'basic', targetSlot: 2 }]]) {
        response.mock.mockImplementation(async () => Response.json({ ...locked, ownOrders }));
        await assert.rejects(petTacticsRequest('orders', { roomId }), /invalid battle state/);
    }
    lockTacticsOrders(room, 'b', 1, guard('b'), 1500);
    const playback = tacticsView(room, 'b', 1501);
    const [turn] = playback.transcript;
    for (const fields of [{ notes: null }, { events: [null] }, { events: [{ t: 'action' }] },
        { round: 9 }, { initialState: turn.state }, { state: { ...turn.state, sessionId: 'other' } }]) {
        response.mock.mockImplementation(async () => Response.json({ ...playback, transcript: [{ ...turn, ...fields }] }));
        await assert.rejects(petTacticsRequest('poll', { roomId }), /invalid battle state/);
    }
});
