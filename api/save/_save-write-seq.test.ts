import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * The player-save write counter (`_writeSeq`, full-game audit P5 phase 2).
 *
 * Every commit through commitPlayerSaveRecord raises it, and a stored row that
 * carries one is replaced only by a writer whose base counter matches. These
 * pin: the stamp itself, a legacy save with no counter, the two writers that
 * leave `_saveVersion` alone, a restore, and writers racing from one base.
 * The same behaviour against a real Postgres is in
 * api/_storage-compare-set-many.pg-integration.test.ts.
 */

type Store = import('../_storage.js').KvLike;
type Rec = Record<string, unknown>;

let storage: typeof import('../_storage.js');
let commitMod: typeof import('./_commit-player-save.js');
let seq: typeof import('./_save-write-seq.js');

const SAVE = 'save:seqkeeper';
const character = (extra: Rec = {}): Rec => ({ name: 'Seqkeeper', createdAt: 1, ryo: 100, hp: 10, ...extra });

before(async () => {
    storage = await import('../_storage.js');
    commitMod = await import('./_commit-player-save.js');
    seq = await import('./_save-write-seq.js');
});

let store: Store;
beforeEach(() => { store = storage._makeMemoryKv(); });

const commit = (expected: Rec | null, intended: Rec, opts: Parameters<typeof commitMod.commitPlayerSaveRecord>[2] = {}, s: Store = store) =>
    commitMod.commitPlayerSaveRecord(s, { playerName: 'Seqkeeper', saveKey: SAVE, expected, intended }, opts);
const stored = () => store.get<Rec>(SAVE);

describe('the counter helpers', () => {
    test('a missing or unusable counter reads as 0', () => {
        for (const record of [null, undefined, 7, [], {}, { _writeSeq: '5' }, { _writeSeq: -1 }, { _writeSeq: 1.5 }, { _writeSeq: Number.NaN }]) {
            assert.equal(seq.saveWriteSeq(record), 0);
        }
        assert.equal(seq.saveWriteSeq({ _writeSeq: 12 }), 12);
    });

    test('the next counter is one above every record given', () => {
        assert.equal(seq.nextSaveWriteSeq(null, {}), 1);
        assert.equal(seq.nextSaveWriteSeq({ _writeSeq: 4 }, { _writeSeq: 9 }), 10);
        assert.equal(seq.nextSaveWriteSeq({ _writeSeq: 9 }, { _writeSeq: 4 }), 10);
        assert.throws(() => seq.nextSaveWriteSeq({ _writeSeq: Number.MAX_SAFE_INTEGER }), /exhausted/);
    });

    test('a record built from a request body carries the stored counter, never its own', () => {
        assert.deepEqual(seq.carryStoredSaveWriteSeq({ _writeSeq: 9_000_000_000_000_000, a: 1 }, { _writeSeq: 3 }), { _writeSeq: 3, a: 1 });
        assert.deepEqual(seq.carryStoredSaveWriteSeq({ _writeSeq: 77, a: 1 }, { a: 0 }), { a: 1 });
        assert.deepEqual(seq.carryStoredSaveWriteSeq({ _writeSeq: 77, a: 1 }, null), { a: 1 });
    });
});

describe('every commit raises the counter', () => {
    test('a new save starts at 1 and each write adds one, written into the caller\'s own record', async () => {
        const first: Rec = { _saveVersion: 1, character: character() };
        assert.equal(await commit(null, first), true);
        assert.equal(first._writeSeq, 1, 'the caller\'s record is what was stored');
        assert.deepEqual(await stored(), first);

        const second = { ...first, _saveVersion: 2, character: character({ hp: 20 }) };
        assert.equal(await commit(first, second), true);
        assert.equal((await stored())?._writeSeq, 2);
        // The committed record is a valid base for a chained write.
        const third = { ...second, _saveVersion: 3 };
        assert.equal(await commit(second, third), true);
        assert.equal((await stored())?._writeSeq, 3);
    });

    test('a legacy save with no counter keeps working and adopts 1 on its first write', async () => {
        const legacy = { _saveVersion: 40, _saveAt: 5, character: character() };
        await store.set(SAVE, legacy);
        const next = { ...legacy, _saveVersion: 41, character: character({ hp: 11 }) };
        assert.equal(await commit(legacy, next), true);
        assert.deepEqual(await stored(), { ...next, _writeSeq: 1 });
    });

    test('a legacy save is still matched on the whole document', async () => {
        const legacy = { _saveVersion: 40, character: character() };
        await store.set(SAVE, { _saveVersion: 40, character: character({ ryo: 999 }) });
        // Same version, no counter on either side: only the document tells them apart.
        assert.equal(await commit(legacy, { ...legacy, _saveVersion: 41 }), false);
        assert.equal(((await stored())?.character as Rec).ryo, 999);
    });

    test('a write that keeps `_saveVersion` still raises the counter, so the row it replaced cannot be matched again', async () => {
        // The shape of the two writers that deliberately publish no version:
        // the idle-recovery settle and the slim migration.
        const base = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, character: character() };
        await store.set(SAVE, base);
        const reader = structuredClone(base); // an autosave that read the row first

        const sameVersion = { ...base, character: character({ hp: 55 }) };
        assert.equal(await commit(base, sameVersion), true);
        const afterSettle = await stored();
        assert.equal(afterSettle?._saveVersion, 7, 'the client-facing version stands still');
        assert.equal(afterSettle?._writeSeq, 4);

        const stale = { ...reader, _saveVersion: 8, _saveAt: 200, character: character({ hp: 1 }) };
        assert.equal(await commit(reader, stale), false, 'the stale writer is refused');
        assert.deepEqual(await stored(), afterSettle);
    });

    test('a counter in the record being written can only raise the result', async () => {
        const base = { _saveVersion: 1, _writeSeq: 5, character: character() };
        await store.set(SAVE, base);
        const lower = { ...base, _writeSeq: 2, _saveVersion: 2 };
        assert.equal(await commit(base, lower), true);
        assert.equal((await stored())?._writeSeq, 6);
    });

    test('one object passed as both sides keeps its base counter for the compare', async () => {
        const base = { _saveVersion: 1, _writeSeq: 5, character: character() };
        await store.set(SAVE, structuredClone(base));
        assert.equal(await commit(base, base), true);
        assert.equal((await stored())?._writeSeq, 6);
    });
});

describe('the compare', () => {
    test('a counted row is matched on its counter fields; the document is not sent to the store', async () => {
        const base = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, character: character() };
        await store.set(SAVE, base);
        const seen: Array<{ options: unknown }> = [];
        const spy: Store = { ...store, compareSet: (key, expected, value, options) => { seen.push({ options }); return store.compareSet(key, expected, value, options); } };
        assert.equal(await commit(base, { ...base, _saveVersion: 8 }, {}, spy), true);
        assert.deepEqual(seen, [{ options: { matchFields: ['_writeSeq', '_saveVersion', '_saveAt'] } }]);
    });

    test('a moved counter, version or write time each refuses the write', async () => {
        const base = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, character: character() };
        for (const moved of [{ _writeSeq: 4 }, { _saveVersion: 8 }, { _saveAt: 101 }]) {
            await store.set(SAVE, { ...base, ...moved });
            assert.equal(await commit(base, { ...base, character: character({ hp: 2 }) }), false, JSON.stringify(moved));
            assert.deepEqual(await stored(), { ...base, ...moved });
        }
    });

    test('a currency write matches the save on its counter inside the ledger transaction', async () => {
        const base = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, character: character() };
        await store.set(SAVE, base);
        const ledgerKey = (await import('../_currency-ledger.js')).currencyLedgerKey('Seqkeeper');
        const spend = { ...base, _saveVersion: 8, character: character({ ryo: 40 }) };
        assert.equal(await commit(base, spend), true);
        assert.equal((await stored())?._writeSeq, 4);
        assert.equal((await store.get<{ balances: Rec }>(ledgerKey))?.balances.ryo, 40);

        // A second writer from the same base loses, and its ledger row with it.
        const other = { ...base, _saveVersion: 8, character: character({ ryo: 5 }) };
        assert.equal(await commit(base, other), false);
        assert.equal((await store.get<{ balances: Rec }>(ledgerKey))?.balances.ryo, 40);
    });

    test('an admin content slot keeps the whole-document match: its raw publisher does not raise the counter', async () => {
        const slot = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, creatorJutsus: ['a'] };
        // A raw write that changed content and none of the three match fields.
        await store.set('save:admin1', { ...slot, creatorJutsus: ['a', 'b'] });
        assert.equal(await commitMod.commitPlayerSaveRecord(store,
            { playerName: 'admin1', saveKey: 'save:admin1', expected: slot, intended: { ...slot, _saveVersion: 8 } }), false);
        assert.deepEqual((await store.get<Rec>('save:admin1'))?.creatorJutsus, ['a', 'b']);
    });

    test('with the counter compare off, the whole document is matched as before', async () => {
        const base = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, character: character() };
        await store.set(SAVE, { ...base, character: character({ ryo: 1 }) });
        assert.equal(await commit(base, { ...base, _saveVersion: 8 }, { counterCompare: false }), false);
    });

    test('a store that ignores matchFields compares the whole document, which is stricter', async () => {
        const base = { _saveVersion: 7, _saveAt: 100, _writeSeq: 3, character: character() };
        await store.set(SAVE, base);
        const plain: Store = { ...store, compareSet: (key, expected, value) => store.compareSet(key, expected, value), compareSetMany: undefined };
        assert.equal(await commit(base, { ...base, _saveVersion: 8 }, {}, plain), true);
        assert.equal((await stored())?._writeSeq, 4);
    });

    test('matchFields: absent on both sides is equal, null is not absent, and a bad request throws', async () => {
        await store.set('k', { a: 1, big: 'x'.repeat(100) });
        assert.equal(await store.compareSet('k', { a: 1 }, { a: 2 }, { matchFields: ['a', 'missing'] }), true);
        assert.equal(await store.compareSet('k', { a: 2, missing: null }, { a: 3 }, { matchFields: ['a', 'missing'] }), false);
        assert.equal(await store.compareSet('absent', { a: 1 }, { a: 2 }, { matchFields: ['a'] }), false, 'an absent row never matches');
        await store.set('scalar', 5);
        assert.equal(await store.compareSet('scalar', { a: 1 }, { a: 2 }, { matchFields: ['missing'] }), false, 'a non-object row never matches');
        await assert.rejects(store.compareSet('k', null, { a: 3 }, { matchFields: ['a'] }), /expected object/);
        await assert.rejects(store.compareSet('k', { a: 2 }, { a: 3 }, { matchFields: [] }), /at least one field/);
        assert.equal(await store.compareSetMany!([{ op: 'cas', key: 'k', expected: { a: 2 }, value: { a: 9 }, matchFields: ['a'] }]), true);
        assert.deepEqual(await store.get('k'), { a: 9 });
    });
});

describe('writers racing from one base', () => {
    test('exactly one of several concurrent writes commits, every round', async () => {
        let base: Rec = { _saveVersion: 1, _saveAt: 1, _writeSeq: 1, character: character() };
        await store.set(SAVE, base);
        for (let round = 0; round < 20; round++) {
            const attempts = Array.from({ length: 6 }, (_, writer) => ({ ...base, _saveAt: Number(base._saveAt) + 1, character: character({ hp: writer }) }));
            // The base is frozen per writer: each holds its own copy of the row it read.
            const results = await Promise.all(attempts.map((intended) => commit(structuredClone(base), intended)));
            assert.equal(results.filter(Boolean).length, 1, `round ${round}`);
            base = (await stored())!;
            assert.equal(base._writeSeq, round + 2);
        }
    });
});

describe('a restore', () => {
    const live0 = () => ({ _saveVersion: 9, _saveAt: 100, _writeSeq: 5, character: character({ ryo: 100 }) });

    test('lands above both the live row and the snapshot, so a stale autosave cannot overwrite it', async () => {
        const { restoreSnapshotUnderLock } = await import('../admin/save-snapshot.js');
        await store.set(SAVE, live0());
        const snapshot = live0();                 // the backup: the row as it was
        const autosaveRead = (await stored())!;   // an autosave reads the same row...

        // ...then a reward lands, and the admin rolls the save back to the snapshot.
        const reward = { ...live0(), _saveVersion: 10, _saveAt: 150, character: character({ ryo: 900 }) };
        assert.equal(await commit(live0(), reward), true);
        assert.equal((await stored())?._writeSeq, 6);
        await restoreSnapshotUnderLock({
            playerName: 'seqkeeper', saveKey: SAVE, snapshotKey: 'save-snapshot:seqkeeper:1', snapshot,
            store: store as Parameters<typeof restoreSnapshotUnderLock>[0]['store'],
            lock: <T>(_target: string, fn: () => Promise<T>) => fn(), now: () => 300,
        });
        const restored = (await stored())!;
        assert.equal(restored._writeSeq, 7, 'max(live 6, snapshot 5) + 1, never the snapshot\'s 5');
        assert.equal((restored.character as Rec).ryo, 100);

        // The autosave that read the pre-restore row now writes. It must lose.
        const stale = { ...autosaveRead, _saveVersion: 10, _saveAt: 400, character: character({ ryo: 1 }) };
        assert.equal(await commit(autosaveRead, stale), false);
        assert.deepEqual(await stored(), restored);
    });

    test('a snapshot from a later life of the account still lands above its own counter', async () => {
        const { restoreSnapshotUnderLock } = await import('../admin/save-snapshot.js');
        await store.set(SAVE, { _saveVersion: 2, _saveAt: 10, _writeSeq: 2, character: character() });
        await restoreSnapshotUnderLock({
            playerName: 'seqkeeper', saveKey: SAVE, snapshotKey: 'save-snapshot:seqkeeper:1',
            snapshot: { _saveVersion: 80, _saveAt: 5, _writeSeq: 400, character: character({ ryo: 7 }) },
            store: store as Parameters<typeof restoreSnapshotUnderLock>[0]['store'],
            lock: <T>(_target: string, fn: () => Promise<T>) => fn(), now: () => 300,
        });
        assert.equal((await stored())?._writeSeq, 401);
    });

    test('control: a row put back with its old counter IS matched by the stale autosave', async () => {
        // Why a restore must never write the backup's own counter. The row is
        // put back byte for byte, as a raw table restore would.
        await store.set(SAVE, live0());
        const autosaveRead = (await stored())!;
        assert.equal(await commit(live0(), { ...live0(), _saveVersion: 10, _saveAt: 150, character: character({ ryo: 900 }) }), true);
        await store.set(SAVE, live0());
        const stale = { ...autosaveRead, _saveVersion: 10, _saveAt: 400, character: character({ ryo: 1 }) };
        assert.equal(await commit(autosaveRead, stale), true, 'the hazard the raised counter removes');
    });
});

describe('the writers that publish no version', () => {
    test('the idle-recovery settle on an owner read raises the counter and leaves the version', async () => {
        const { kv } = storage;
        const { settleSaveRecordForRead } = await import('../_elapsed-state.js');
        const { PET_BREEDING_MIGRATION_VERSION } = await import('../pet/_owned-pet.js');
        const key = 'save:seqregenreader';
        const now = 1_000_000;
        await kv.set(key, {
            _saveVersion: 7, _saveAt: now - 60_000, _writeSeq: 12, worldGeoV: 2, currentSector: 40, currentBiome: 'central',
            character: { name: 'SeqRegenReader', petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION, relicRosterVersion: 1,
                hp: 0, maxHp: 100, chakra: 0, maxChakra: 100, stamina: 0, maxStamina: 100 },
        });
        try {
            const before = (await kv.get<Rec>(key))!;
            await settleSaveRecordForRead('SeqRegenReader', structuredClone(before), { persist: true, now });
            const after = (await kv.get<Rec>(key))!;
            assert.ok(Number((after.character as Rec).stamina) > 0, 'the settle was written');
            assert.equal(after._saveVersion, 7, 'no version is published for a projection');
            assert.equal(after._writeSeq, 13, 'the write is still counted');
            // A server writer that read the row before the settle cannot commit over it.
            const stale = { ...before, _saveVersion: 8, character: { ...(before.character as Rec), stamina: 0 } };
            assert.equal(await commitMod.commitPlayerSave(kv, key, before, stale), false);
            assert.deepEqual(await kv.get(key), after);
        } finally {
            await kv.del(key);
        }
    });
});
