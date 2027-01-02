import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPetSanctuary, transferPetSanctuary } from './pet-sanctuary-api';

const playerName = 'Silver Moon';
const petId = 'pet-73';
const pet = { id: petId, name: 'Ember', rarity: 'rare' };
const item = { schemaVersion: 1, source: 'roster', pet, storedAt: 1234, page: 2 };
const list = { ok: true, items: [item], total: 28, carriedCount: 1, carriedCapacity: 5, nextCursor: '2:1' };

test('a Sanctuary page needs dated, distinct pets and a cursor that advances', async t => {
    let data: unknown = list;
    t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
        if (data === list) assert.ok(init.signal, 'the list has a deadline');
        const url = new URL(input, 'https://local.invalid');
        assert.equal(url.searchParams.get('search'), 'Ember');
        assert.equal(url.searchParams.get('playerName'), playerName);
        assert.equal(url.searchParams.get('cursor'), '2:0');
        return Response.json(data);
    });
    const load = () => fetchPetSanctuary(playerName, { search: ' Ember ' }, '2:0');
    for (data of [null, { ...list, ok: false }, { ...list, error: 'Offline' }, { ...list, total: -1 },
        { ...list, items: [item, item] }, { ...list, items: [{ ...item, storedAt: 1e19 }] },
        { ...list, items: [{ ...item, pet: {} }] }, { ...list, nextCursor: '2:0' }]) {
        await assert.rejects(load(), /Sanctuary|Offline/);
    }
    data = list;
    assert.deepEqual(await load(), list);
});

test('a transfer confirms this owner, pet, action, version and resulting location', async t => {
    const character = { name: playerName, pets: [] as (typeof pet)[] };
    const confirmed = { ok: true, action: 'release', replayed: false, character, pet, _saveVersion: 11 };
    let data: unknown;
    t.mock.method(globalThis, 'fetch', async (_input: string, init: RequestInit) => {
        assert.equal(init.method, 'POST');
        if (data === confirmed) assert.ok(init.signal, 'the transfer has a deadline');
        assert.equal(JSON.parse(String(init.body)).storedAt, item.storedAt);
        return Response.json(data);
    });
    const transfer = (action: 'release' | 'to-roster' | 'to-sanctuary') =>
        transferPetSanctuary({ playerName, petId, action, storedAt: item.storedAt });
    for (data of [null, { ...confirmed, ok: false }, { ...confirmed, action: 'to-sanctuary' },
        { ...confirmed, pet: { ...pet, id: 'other' } }, { ...confirmed, _saveVersion: 0 },
        { ...confirmed, character: { ...character, name: 'Other' } },
        { ...confirmed, character: { ...character, pets: [pet] } }]) {
        await assert.rejects(transfer('release'), /Sanctuary/);
    }
    data = confirmed;
    assert.deepEqual(await transfer('release'), confirmed);
    data = { ...confirmed, action: 'to-roster', replayed: true };
    await assert.rejects(transfer('to-roster'), /Sanctuary/);
    data = { ...confirmed, action: 'to-roster', replayed: true, character: { ...character, pets: [pet] } };
    assert.deepEqual(await transfer('to-roster'), data);
    data = { ...confirmed, action: 'to-sanctuary' };
    assert.deepEqual(await transfer('to-sanctuary'), data);
});

test('a refused release keeps the useful reason', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Refresh this arrival.' }, { status: 409 }));
    await assert.rejects(transferPetSanctuary({ playerName, petId, action: 'release' }), /Refresh this arrival/);
});
