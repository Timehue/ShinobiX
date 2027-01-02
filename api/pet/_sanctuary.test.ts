import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { _makeMemoryKv } from '../_storage.js';
import {
    getPetFromSanctuaryCore,
    listPetSanctuaryCore,
    PET_SANCTUARY_PAGE_SIZE,
    petSanctuaryItemKey,
    petSanctuaryMetaKey,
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

    const full = PET_SANCTUARY_PAGE_SIZE;
    for (const [deposits, releases] of [[full, 0], [full + 1, 0], [full + 1, 1], [2 * full - 1, 0], [2 * full + 3, 2]]) {
        for (const operation of ['retry', 'withdraw', 'deposit another'] as const) {
            it(`counts an interrupted legacy deposit after ${deposits} stores and ${releases} releases on ${operation}`, async () => {
                const store = _makeMemoryKv();
                const owner = 'Kiri';
                for (let i = 0; i < deposits; i++) {
                    await storePetInSanctuaryCore(store, owner, pet(i), 'roster', i);
                }
                for (let i = 0; i < releases; i++) {
                    assert.ok(await removePetFromSanctuaryCore(store, owner, pet(i).id));
                }
                const metaKey = petSanctuaryMetaKey(owner);
                const before = await store.get(metaKey);
                const interrupted = pet(deposits);
                await storePetInSanctuaryCore(store, owner, interrupted, 'wild', 100);
                // Simulate an older three-write deposit that stopped after item and page.
                await store.set(metaKey, before);

                if (operation === 'withdraw') {
                    assert.ok(await removePetFromSanctuaryCore(store, owner, interrupted.id));
                } else if (operation === 'retry') {
                    const repeat = await storePetInSanctuaryCore(store, owner, interrupted, 'wild', 200);
                    assert.equal(repeat.replayed, true);
                    assert.equal(repeat.item.storedAt, 100);
                } else {
                    await storePetInSanctuaryCore(store, owner, pet(deposits + 1), 'roster', 200);
                }

                const count = deposits - releases + (operation === 'withdraw' ? 0 : operation === 'retry' ? 1 : 2);
                const ids = new Set<unknown>();
                let cursor: string | undefined;
                do {
                    const page = await listPetSanctuaryCore(store, owner, { cursor, limit: 15 });
                    assert.equal(page.total, count);
                    for (const { pet: stored } of page.items) {
                        assert.ok(!ids.has(stored.id));
                        ids.add(stored.id);
                    }
                    cursor = page.nextCursor ?? undefined;
                } while (cursor);
                assert.equal(ids.size, count);
                assert.equal(ids.has(interrupted.id), operation !== 'withdraw');
                const after = pet(deposits + 2);
                await storePetInSanctuaryCore(store, owner, after, 'wild', 300);
                assert.equal((await listPetSanctuaryCore(store, owner)).total, count + 1);
            });
        }
    }

    it('keeps exact totals through sparse pages, full tails, replays and reuse', async () => {
        const store = _makeMemoryKv();
        const owner = 'Yui';
        const ids: number[] = [];
        let seed = 61;
        let deposits = 0;
        const check = async () => {
            const listed = await listPetSanctuaryCore(store, owner, { limit: 1 });
            assert.equal(listed.total, ids.length);
        };
        for (let step = 0; step < 520; step++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            if (ids.length && (step >= 400 || (step >= 80 && seed % 10 < 5))) {
                const [removed] = ids.splice((seed >>> 8) % ids.length, 1);
                assert.ok(await removePetFromSanctuaryCore(store, owner, pet(removed).id));
            } else {
                const incoming = pet(deposits);
                ids.push(deposits++);
                await storePetInSanctuaryCore(store, owner, incoming, 'wild', step);
                const repeat = await storePetInSanctuaryCore(store, owner, incoming, 'wild', step);
                assert.equal(repeat.replayed, true);
            }
            await check();
        }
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

    it('keeps the pet, list, and count together on interrupted standalone writes', async () => {
        const store = _makeMemoryKv();
        const interrupted = { ...store, compareSetMany: async () => false };
        await assert.rejects(storePetInSanctuaryCore(interrupted, 'Raiko', pet(1), 'wild', 1));
        assert.equal((await listPetSanctuaryCore(store, 'Raiko')).total, 0);
        assert.equal(await getPetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'), null);
        await storePetInSanctuaryCore(store, 'Raiko', pet(1), 'wild', 1);
        const before = await listPetSanctuaryCore(store, 'Raiko');
        await assert.rejects(removePetFromSanctuaryCore(interrupted, 'Raiko', 'ember-fox:1'));
        assert.deepEqual(await listPetSanctuaryCore(store, 'Raiko'), before);
        assert.equal((await removePetFromSanctuaryCore(store, 'Raiko', 'ember-fox:1'))?.pet.id, 'ember-fox:1');
        assert.equal((await listPetSanctuaryCore(store, 'Raiko')).total, 0);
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
