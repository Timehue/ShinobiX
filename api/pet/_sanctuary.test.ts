import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { _makeMemoryKv } from '../_storage.js';
import {
    getPetFromSanctuaryCore,
    listPetSanctuaryCore,
    PET_SANCTUARY_PAGE_SIZE,
    petSanctuaryItemKey,
    removePetFromSanctuaryCore,
    removePetFromSanctuaryGuardedCore,
    storePetInSanctuaryCore,
} from './_sanctuary.js';

const pet = (index: number, patch: Record<string, unknown> = {}) => ({
    id: `ember-fox:${index}`,
    templateId: 'starter-fire',
    name: `Ember Fox ${index}`,
    level: index + 1,
    element: index % 2 ? 'fire' : 'wind',
    rarity: index % 3 ? 'standard' : 'rare',
    origin: 'wild',
    trait: index % 2 ? 'Swift' : 'Loyal',
    ...patch,
});

describe('pet sanctuary storage', () => {
    it('stores a deterministic pet only once and preserves the complete owned-pet record', async () => {
        const store = _makeMemoryKv();
        const first = await storePetInSanctuaryCore(store, 'Raiko', pet(1, { paletteVariantId: 'chromatic' }), 'wild', 100);
        const replay = await storePetInSanctuaryCore(store, 'Raiko', pet(1, { paletteVariantId: 'chromatic' }), 'wild', 200);
        assert.equal(first.replayed, false);
        assert.equal(replay.replayed, true);
        assert.equal(replay.item.storedAt, 100);
        assert.equal(replay.item.pet.paletteVariantId, 'chromatic');
        assert.equal((await listPetSanctuaryCore(store, 'Raiko')).total, 1);
    });

    it('pages an uncapped collection newest-first without loading the entire sanctuary', async () => {
        const store = _makeMemoryKv();
        const count = PET_SANCTUARY_PAGE_SIZE * 3 + 5;
        for (let index = 0; index < count; index += 1) await storePetInSanctuaryCore(store, 'Sora', pet(index), 'roster', index);
        const first = await listPetSanctuaryCore(store, 'Sora', { limit: 17 });
        assert.equal(first.total, count);
        assert.equal(first.items.length, 17);
        assert.equal(first.items[0].pet.id, `ember-fox:${count - 1}`);
        assert.ok(first.nextCursor);
        const second = await listPetSanctuaryCore(store, 'Sora', { limit: 17, cursor: first.nextCursor ?? undefined });
        assert.equal(second.items.length, 17);
        assert.equal(second.items[0].pet.id, `ember-fox:${count - 18}`);
    });

    it('filters index metadata and can hide carried duplicates during retry recovery', async () => {
        const store = _makeMemoryKv();
        await storePetInSanctuaryCore(store, 'Kaede', pet(1, { nickname: 'Cinder' }), 'wild', 1);
        await storePetInSanctuaryCore(store, 'Kaede', pet(2), 'bred', 2);
        await storePetInSanctuaryCore(store, 'Kaede', pet(3), 'bred', 3);
        const fire = await listPetSanctuaryCore(store, 'Kaede', { element: 'fire', search: 'cinder' });
        assert.deepEqual(fire.items.map((item) => item.pet.id), ['ember-fox:1']);
        const excluded = await listPetSanctuaryCore(store, 'Kaede', { excludePetIds: ['ember-fox:3'] });
        assert.equal(excluded.total, 3);
        assert.deepEqual(excluded.items.map((item) => item.pet.id), ['ember-fox:2', 'ember-fox:1']);
    });

    it('removes a stored pet idempotently without disturbing its neighbors', async () => {
        const store = _makeMemoryKv();
        await storePetInSanctuaryCore(store, 'Raiko', pet(1), 'wild', 1);
        await storePetInSanctuaryCore(store, 'Raiko', pet(2), 'bred', 2);
        assert.equal((await removePetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'))?.pet.id, 'ember-fox:1');
        assert.equal(await removePetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'), null);
        assert.equal(await getPetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'), null);
        const listed = await listPetSanctuaryCore(store, 'Raiko');
        assert.equal(listed.total, 1);
        assert.deepEqual(listed.items.map((item) => item.pet.id), ['ember-fox:2']);
    });

    it('compacts empty tail pages so large released collections stay cheap to browse', async () => {
        const store = _makeMemoryKv();
        for (let index = 0; index <= PET_SANCTUARY_PAGE_SIZE; index += 1) await storePetInSanctuaryCore(store, 'Mira', pet(index), 'wild', index);
        await removePetFromSanctuaryCore(store, 'Mira', `ember-fox:${PET_SANCTUARY_PAGE_SIZE}`);
        const listed = await listPetSanctuaryCore(store, 'Mira', { limit: PET_SANCTUARY_PAGE_SIZE });
        assert.equal(listed.items.length, PET_SANCTUARY_PAGE_SIZE);
        assert.equal(listed.nextCursor, null);
    });

    it('searches extra words only for a caller that supplies them', async () => {
        const store = _makeMemoryKv();
        await storePetInSanctuaryCore(store, 'Kaede', pet(1), 'wild', 1);
        await storePetInSanctuaryCore(store, 'Kaede', pet(2), 'wild', 2);
        assert.equal((await listPetSanctuaryCore(store, 'Kaede', { search: 'sage' })).items.length, 0);
        const found = await listPetSanctuaryCore(store, 'Kaede', { search: 'sage', extraText: (entry) => entry.petId === 'ember-fox:2' ? 'Sage' : '' });
        assert.deepEqual(found.items.map((item) => item.pet.id), ['ember-fox:2']);
    });

    it('commits a guarded removal with its guard, or changes nothing at all', async () => {
        const store = _makeMemoryKv();
        await storePetInSanctuaryCore(store, 'Raiko', pet(1), 'wild', 1);
        await storePetInSanctuaryCore(store, 'Raiko', pet(2), 'wild', 2);
        await store.set('guard', { at: 1 });
        const guard = (at: number) => [{ op: 'cas' as const, key: 'guard', expected: { at }, value: { at: at + 1 } }];
        assert.equal(await removePetFromSanctuaryGuardedCore(store, 'Raiko', 'ember-fox:1', guard(9)), 'changed');
        assert.equal((await listPetSanctuaryCore(store, 'Raiko')).total, 2);
        assert.equal((await getPetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'))?.pet.id, 'ember-fox:1');
        assert.deepEqual(await store.get('guard'), { at: 1 });

        const removed = await removePetFromSanctuaryGuardedCore(store, 'Raiko', 'ember-fox:1', guard(1));
        assert.ok(removed && removed !== 'changed');
        assert.equal(removed.pet.id, 'ember-fox:1');
        assert.deepEqual(await store.get('guard'), { at: 2 });
        const listed = await listPetSanctuaryCore(store, 'Raiko');
        assert.equal(listed.total, 1);
        assert.deepEqual(listed.items.map((item) => item.pet.id), ['ember-fox:2']);
        assert.equal(await removePetFromSanctuaryGuardedCore(store, 'Raiko', 'ember-fox:1', guard(2)), null);
        assert.deepEqual(await store.get('guard'), { at: 2 }, 'a missing pet leaves the guard alone');
    });

    it('treats a damaged row as missing instead of failing', async () => {
        const store = _makeMemoryKv();
        await store.set(petSanctuaryItemKey('Raiko', 'ember-fox:1'), { schemaVersion: 1, page: 1 });
        assert.equal(await removePetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'), null);
        assert.equal(await removePetFromSanctuaryGuardedCore(store, 'Raiko', 'ember-fox:1', []), null);
    });
});
