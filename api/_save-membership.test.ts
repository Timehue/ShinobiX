import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { _makeMemoryKv, type KvLike } from './_storage.js';
import { projectKvValue, type KvProjection } from './_storage-projection.js';
import { readSaveMembership } from './_save-membership.js';

/** A store that projects like Postgres does and counts full reads. */
function projectingStore(rows: Record<string, unknown>) {
    const calls = { get: 0, projected: 0 };
    const store: Pick<KvLike, 'get' | 'mget' | 'mgetProjected'> = {
        async get<T>(key: string) { calls.get += 1; return (rows[key] ?? null) as T | null; },
        async mget<T>(...keys: string[]) { return keys.map((key) => (rows[key] ?? null) as T | null); },
        async mgetProjected(keys: string[], projection: KvProjection) {
            calls.projected += 1;
            return keys.map((key) => projectKvValue(rows[key], projection));
        },
    };
    return { store, calls };
}

describe('readSaveMembership', () => {
    it('reads name, village and clan without transferring the rest of the save', async () => {
        const { store, calls } = projectingStore({
            'save:rin': { character: { name: 'Rin', village: 'Stormveil Village', clan: 'Ash', inventory: ['x'], level: 40 }, version: 9 },
        });
        assert.deepEqual(await readSaveMembership('rin', store), {
            character: { name: 'Rin', village: 'Stormveil Village', clan: 'Ash' },
        });
        assert.deepEqual(calls, { get: 0, projected: 1 });
    });

    it('a clanless player reads as before: clan absent, no full read', async () => {
        const { store, calls } = projectingStore({ 'save:kai': { character: { name: 'Kai', village: 'Frostfang Village' } } });
        const out = await readSaveMembership('kai', store);
        assert.equal(out?.character?.clan, undefined);
        assert.equal(out?.character?.village, 'Frostfang Village');
        assert.equal(calls.get, 0);
    });

    it('no row reads as null, like a full read', async () => {
        const { store } = projectingStore({});
        assert.equal(await readSaveMembership('ghost', store), null);
    });

    it('a save with no character falls back to the full read, so callers see what they saw before', async () => {
        const malformed = { version: 3, note: 'no character' };
        const { store, calls } = projectingStore({ 'save:odd': malformed });
        assert.deepEqual(await readSaveMembership('odd', store), malformed);
        assert.equal(calls.get, 1);
    });

    it('agrees with a full read on the memory store, which has no SQL projection', async () => {
        const store = _makeMemoryKv();
        await store.set('save:mei', { character: { name: 'Mei', village: 'Moonshadow Village', ryo: 500 } });
        const full = await store.get<{ character: Record<string, unknown> }>('save:mei');
        const read = await readSaveMembership('mei', store);
        assert.equal(read?.character?.village, full?.character.village);
        assert.equal(read?.character?.name, full?.character.name);
    });
});
