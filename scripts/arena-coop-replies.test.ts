import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_POOL, newLobby, publicView, resolveMatch } from '../api/arena/_lobby-core';
import { readLobbyReply } from '../shinobij.client/src/lib/arena-coop-reply';
import { normalizeCoopWarfrontMatch } from '../shinobij.client/src/lib/pet-coop-warfront';

const code = 'FJ92';
const host = 'icybrook';
const pair = AI_POOL.slice(0, 2);
const petIds = pair.map(pet => pet.id);
function view(started: boolean) {
    const room = newLobby(code, host, 1000);
    Object.assign(room.slots[0], { pets: pair, ready: true });
    if (started) {
        room.state = 'running';
        room.match = resolveMatch(room, 31);
    }
    return { ...publicView(room, host), invited: [], yourPetIds: petIds };
}
const poll = (lobby: unknown) => readLobbyReply({ lobby }, 'Icy Brook', 'poll', { code });

test('the co-op picker only adopts its own room, seat and acknowledged pair', () => {
    const room = view(false);
    assert.equal(poll(room).lobby, room);
    assert.equal(readLobbyReply({ lobby: room }, host, 'pets', { code, petIds }).lobby, room);
    assert.throws(() => readLobbyReply({ lobby: room }, host, 'pets', { code, petIds: [...petIds].reverse() }));
    assert.throws(() => readLobbyReply({ lobby: room }, host, 'start', { code, petIds }));
    assert.throws(() => readLobbyReply({ lobby: room }, 'Guest', 'poll', { code }));
    for (const value of [null, {}, { code: 'FG89' }, { you: { team: 'red', slot: 0 } },
        { host: 'guest' }, { yourPetIds: [] }, { invited: [null] }, { seats: room.seats.slice(0, 3) },
        { seats: room.seats.map(s => ({ ...s, isYou: true })) },
        { seats: room.seats.map(s => ({ ...s, slot: 0 })) },
        { seats: room.seats.map(s => ({ ...s, name: host, isYou: true })) },
        { state: 'running' }, { match: view(true).match }]) {
        assert.throws(() => poll(value === null || !Object.keys(value).length ? value : { ...room, ...value }), /arena response/);
    }
});

test('co-op accepts complete AI-filled and legacy teams and rejects a partial replay before replacing the lobby', () => {
    const room = view(true);
    const match = room.match!;
    const slot = match.red[0];
    assert.equal(readLobbyReply({ lobby: room }, host, 'start', { code, petIds }).lobby, room);
    assert.throws(() => poll({ ...room, yourPetIds: [...petIds].reverse() }));
    for (const changes of [{ seed: -1 }, { seed: 2.4 }, { red: null }, { blue: [] }, { red: match.red.slice(1) },
        ...[null, {}, { role: 'test', pet: slot.pet }, ...[{ id: null }, { level: '3' }, { hp: 0 }, { attack: Infinity },
            { jutsus: [null] }, { jutsus: [{}] }, { jutsus: {} }].map(fields =>
            ({ ...slot, pet: { ...slot.pet, ...fields } }))].map(broken => ({ red: [broken, ...match.red.slice(1)] }))]) {
        assert.throws(() => poll({ ...room, match: { ...match, ...changes } }), /arena response/);
    }
    delete slot.pet.role;
    delete slot.pet.jutsus;
    const normalized = normalizeCoopWarfrontMatch(poll(room).lobby!.match!);
    assert.deepEqual(normalized.red[0].pet.jutsus, []);
    assert.equal(normalized.red[0].pet.role, slot.role);
});

test('co-op invitation replies cannot clear an inbox with a truncated success', () => {
    const invite = { room: code, host, id: 'invite' };
    for (const action of ['decline', 'invitations']) {
        for (const data of [undefined, {}, { invitations: [null] }, { invitations: [{ ...invite, room: {} }] }]) {
            assert.throws(() => readLobbyReply(data, host, action, {}));
        }
        assert.deepEqual(readLobbyReply({ invitations: [invite] }, host, action, {}).invitations, [invite]);
    }
    assert.equal(readLobbyReply({ ok: true }, host, 'leave', {}).ok, true);
});
