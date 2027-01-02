import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * commitPlayerSaveRecord — the commit every player-save writer goes through
 * (P0-5). A write that moves currency commits the save and its ledger row in
 * one transaction, after classifying the stored row against the stored save;
 * a write that does not move currency is the same single compare-and-set as
 * before. These pin both paths, every classification, the races, and the two
 * emergency switches.
 */

type Store = import('../_storage.js').KvLike;
type Rec = Record<string, unknown>;

let storage: typeof import('../_storage.js');
let commitMod: typeof import('./_commit-player-save.js');
let ledgerMod: typeof import('../_currency-ledger.js');
let drainBackgroundWork: typeof import('../_background-work.js').drainBackgroundWork;

const SAVE = 'save:coinkeeper';
const LEDGER = 'ledger:currency:coinkeeper';
const BORN = 1_700_000_000_000;
const today = () => new Date().toISOString().slice(0, 10);

function saveRecord(version: number, balances: Rec = {}, extra: Rec = {}): Rec {
    return {
        _saveVersion: version,
        character: { name: 'Coinkeeper', createdAt: BORN, ryo: 1_000, bankRyo: 0, fateShards: 3, ...balances },
        ...extra,
    };
}

/** A store that records which primitives a commit used. */
function spied(store: Store) {
    const calls: string[] = [];
    const wrapped: Store = {
        ...store,
        get: (key) => { calls.push(`get:${key}`); return store.get(key); },
        compareSet: (key, expected, value, options) => { calls.push(`compareSet:${key}`); return store.compareSet(key, expected, value, options); },
        compareSetMany: (ops) => { calls.push(`compareSetMany:${ops.map((op) => op.key).join(',')}`); return store.compareSetMany!(ops); },
    };
    return { store: wrapped, calls };
}

async function counter(event: string): Promise<number> {
    await drainBackgroundWork();
    return Number(await storage.kv.get(`telemetry:currency-ledger:${event}:${today()}`)) || 0;
}

before(async () => {
    storage = await import('../_storage.js');
    commitMod = await import('./_commit-player-save.js');
    ledgerMod = await import('../_currency-ledger.js');
    ({ drainBackgroundWork } = await import('../_background-work.js'));
});

let store: Store;
beforeEach((context) => {
    // counter() keys every telemetry read by today(), a no-argument
    // `new Date()`, while the commit counts its event under the day from
    // Date.now() (recordCurrencyLedgerEvent). A run that straddles UTC
    // midnight between a test's two counter reads, or between the event and
    // the second read, would compare counts from two different days. Freeze
    // Date (Date.now and new Date alike) for each test. No test here needs
    // real elapsed time.
    if (!('mock' in context)) throw new Error('needs a per-test clock');
    context.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    store = storage._makeMemoryKv();
});
afterEach(() => {
    delete process.env.DISABLE_CURRENCY_LEDGER_ATOMIC;
    delete process.env.DISABLE_CURRENCY_LEDGER_GATE;
});

const commit = (s: Store, expected: Rec | null, intended: Rec, opts: Parameters<typeof commitMod.commitPlayerSaveRecord>[2] = {}) =>
    commitMod.commitPlayerSaveRecord(s, { playerName: 'Coinkeeper', saveKey: SAVE, expected, intended }, opts);

test('authority proofs publish with free or paid save changes and refuse the whole transaction on collision', async () => {
    for (const charged of [false, true]) {
        const before = saveRecord(charged ? 3 : 1);
        await store.set(SAVE, before);
        const next = saveRecord(charged ? 4 : 2, { ryo: charged ? 500 : 1000 });
        const proof = { key: `petgauntlet:tok:${charged}`, value: { player: 'coinkeeper', seed: 42 }, ex: 3600 };
        assert.equal(await commit(store, before, next, { atomicProof: proof }), true);
        assert.deepEqual(await store.get(proof.key), proof.value);
        assert.equal(await commit(store, next, saveRecord(charged ? 5 : 3, { ryo: 100 }), { atomicProof: proof }), false);
        assert.deepEqual(await store.get(SAVE), next);
    }
});

test('related authority rows commit atomically with save and ledger, including a failed subordinate guard',async()=>{
    for(const charged of [false,true]) {
        const before=saveRecord(charged?3:1),next=saveRecord(charged?4:2,{ryo:charged?500:1000});
        await store.set(SAVE,before);
        await store.set('avatar-model:revision:coinkeeper',0);
        const proof={key:'avatar-model:asset:fixture-'+charged,expected:null,value:{status:'revoked'},additionalOps:[
            {op:'cas' as const,key:'avatar-model:revision:coinkeeper',expected:1,value:2},
            {op:'cas' as const,key:'avatar-model:removal:fixture-'+charged,expected:null,value:{reason:'test'}}]};
        assert.equal(await commit(store,before,next,{atomicProof:proof}),false);
        assert.deepEqual(await store.get(SAVE),before);
        assert.equal(await store.get(proof.key),null);
        assert.equal(await store.get(proof.additionalOps[1].key),null);
        proof.additionalOps[0].expected=0;
        assert.equal(await commit(store,before,next,{atomicProof:proof}),true);
        assert.deepEqual(await store.get(SAVE),next);
        assert.equal(await store.get('avatar-model:revision:coinkeeper'),2);
        if(charged) assert.equal((await store.get<{balances:{ryo:number}}>(LEDGER))?.balances.ryo,500);
    }
});

test('additional authority cannot write another save, a currency ledger or a duplicate proof row',async()=>{
    const before=saveRecord(1),next=saveRecord(2);
    await store.set(SAVE,before);
    for(const key of ['save:somebody','ledger:currency:coinkeeper','authority:proof']) {
        await assert.rejects(commit(store,before,next,{atomicProof:{key:'authority:proof',expected:null,value:'one',
            additionalOps:[{op:'cas',key,expected:null,value:'two'}]}}),/Invalid additional|Duplicate player-save/);
        assert.deepEqual(await store.get(SAVE),before);
        assert.equal(await store.get('authority:proof'),null);
    }
});

test('rebasing one authority row never drops the other transaction guards',async()=>{
    const before=saveRecord(1),next=saveRecord(2);
    await store.set(SAVE,before);
    await store.set('authority:primary',{n:1});await store.set('authority:revision',2);
    const proof={key:'authority:primary',expected:{n:0},value:{n:1},
        rebase:(current:unknown)=>({n:Number((current as {n:number}).n)+1}),
        additionalOps:[{op:'assert' as const,key:'authority:revision',expected:1}]};
    assert.equal(await commit(store,before,next,{atomicProof:proof}),false);
    assert.deepEqual(await store.get(SAVE),before);
    assert.deepEqual(await store.get(proof.key),{n:1});
    await store.set('authority:revision',1);
    assert.equal(await commit(store,before,next,{atomicProof:proof}),true);
    assert.deepEqual(await store.get(proof.key),{n:2});
});

describe('fast path — currency did not move', () => {
    test('an existing claim record changes atomically with the save and currency ledger', async () => {
        const before = saveRecord(1);
        const next = saveRecord(2, { ryo: 1100 });
        const key = 'weekly-board:coinkeeper:w148';
        const baseline = { baseline: { fishingXp: 0 }, claimed: [] };
        const claimed = { ...baseline, claimed: ['wk-fishing-50'] };
        await store.set(SAVE, before);
        await store.set(key, baseline);
        const proof = { key, expected: baseline, value: claimed, ex: 3600 };
        assert.equal(await commit(store, before, next, { atomicProof: proof }), true);
        assert.deepEqual(await store.get(key), claimed);
        assert.deepEqual(await store.get(SAVE), next);
        assert.equal(await commit(store, next, saveRecord(3, { ryo: 1200 }), { atomicProof: proof }), false);
        assert.deepEqual(await store.get(SAVE), next);
        assert.deepEqual(await store.get(key), claimed);
    });
    test('one compare-and-set, no ledger read or write', async () => {
        const before = saveRecord(4);
        await store.set(SAVE, before);
        const { store: s, calls } = spied(store);
        const next = { ...saveRecord(5), character: { ...(before.character as Rec), level: 12 } };
        assert.equal(await commit(s, before, next), true);
        assert.deepEqual(calls, [`compareSet:${SAVE}`]);
        assert.equal(await store.get(LEDGER), null);
    });

    test('a stale expected is refused exactly as before', async () => {
        await store.set(SAVE, saveRecord(5));
        assert.equal(await commit(store, saveRecord(4), saveRecord(6)), false);
        assert.deepEqual(await store.get(SAVE), saveRecord(5));
    });
});

describe('money writes — save and ledger in one transaction', () => {
    test('a missing row is created from the balances being written', async () => {
        const createdBefore = await counter('ledger-created');
        const before = saveRecord(4);
        await store.set(SAVE, before);
        const { store: s, calls } = spied(store);
        const after = saveRecord(5, { ryo: 750 });
        assert.equal(await commit(s, before, after, { now: 99 }), true);
        assert.deepEqual(calls, [`get:${LEDGER}`, `compareSetMany:${SAVE},${LEDGER}`]);
        assert.deepEqual(await store.get(SAVE), after);
        assert.deepEqual(await store.get(LEDGER), {
            v: 2, name: 'coinkeeper', bornAt: BORN, saveVersion: 5, seq: 1,
            balances: { ryo: 750, bankRyo: 0, fateShards: 3 }, updatedAt: 99,
        });
        assert.equal(await counter('ledger-created'), createdBefore + 1);
    });

    test('a first save carrying starting currency creates both rows', async () => {
        const first = saveRecord(1, { ryo: 100 });
        assert.equal(await commit(store, null, first), true);
        assert.deepEqual(await store.get(SAVE), first);
        assert.equal((await store.get<Rec>(LEDGER))?.saveVersion, 1);
    });

    test('a v1 projection row is upgraded in place', async () => {
        const upgradedBefore = await counter('ledger-upgraded');
        const before = saveRecord(4);
        await store.set(SAVE, before);
        await store.set(LEDGER, { name: 'coinkeeper', saveVersion: 4, balances: { ryo: 1_000, bankRyo: 0, fateShards: 3 }, updatedAt: 1 });
        assert.equal(await commit(store, before, saveRecord(5, { ryo: 900 })), true);
        const row = await store.get<Rec>(LEDGER);
        assert.equal(row?.v, 2);
        assert.equal(row?.seq, 1);
        assert.deepEqual(row?.balances, { ryo: 900, bankRyo: 0, fateShards: 3 });
        assert.equal(await counter('ledger-upgraded'), upgradedBefore + 1);
    });

    test('consecutive money writes keep the ledger matched and counting', async () => {
        let current = saveRecord(4);
        await store.set(SAVE, current);
        for (const [version, ryo] of [[5, 900], [6, 800], [7, 1_200]] as const) {
            const next = saveRecord(version, { ryo });
            assert.equal(await commit(store, current, next), true);
            current = next;
        }
        const row = await store.get<Rec>(LEDGER);
        assert.equal(row?.seq, 3);
        assert.equal(ledgerMod.classifyCurrencyLedger(current, row), 'match');
    });

    test('a commit that loses its race counts nothing (only committed classifications are evidence)', async () => {
        const aheadBefore = await counter('ledger-ahead');
        // An unlocked caller read save v5; a locked writer then committed v6 and
        // its ledger. The caller now sees a ledger "ahead" of what it read.
        const stale = saveRecord(5);
        await store.set(SAVE, saveRecord(6, { ryo: 1_100 }));
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(6, { ryo: 1_100 }), null));
        assert.equal(await commit(store, stale, saveRecord(6, { ryo: 900 })), false);
        assert.equal(await counter('ledger-ahead'), aheadBefore, 'the losing classification was never acted on');
    });

    test('a moved save refuses the write and leaves the ledger untouched', async () => {
        const before = saveRecord(4);
        await store.set(SAVE, saveRecord(5, { ryo: 1 }));
        const { store: s, calls } = spied(store);
        assert.equal(await commit(s, before, saveRecord(5, { ryo: 500 })), false);
        assert.equal(await store.get(LEDGER), null, 'no ledger row without its save');
        assert.equal(calls.filter((c) => c.startsWith('compareSetMany')).length, 1, 'a moved save is not retried here');
    });

    test('a ledger row that alone moved under the held lock is re-read and the write retried once', async () => {
        const raceBefore = await counter('ledger-race');
        const before = saveRecord(4);
        await store.set(SAVE, before);
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', before, null));
        let moved = false;
        const racing: Store = {
            ...store,
            compareSetMany: async (ops) => {
                if (!moved) {
                    moved = true;
                    // An older process's best-effort projection lands first.
                    await store.set(LEDGER, { name: 'coinkeeper', saveVersion: 4, balances: { ryo: 1_000, bankRyo: 0, fateShards: 3 }, updatedAt: 2 });
                }
                return store.compareSetMany!(ops);
            },
        };
        assert.equal(await commit(racing, before, saveRecord(5, { ryo: 640 })), true);
        assert.deepEqual((await store.get<Rec>(LEDGER))?.balances, { ryo: 640, bankRyo: 0, fateShards: 3 });
        assert.equal(await counter('ledger-race'), raceBefore + 1);
    });

    test('a ledger that keeps moving gives up after the retry with nothing written', async () => {
        const before = saveRecord(4);
        await store.set(SAVE, before);
        const flapping: Store = {
            ...store,
            compareSetMany: async (ops) => {
                await store.set(LEDGER, { name: 'coinkeeper', saveVersion: 4, balances: {}, updatedAt: Math.random() });
                return store.compareSetMany!(ops);
            },
        };
        assert.equal(await commit(flapping, before, saveRecord(5, { ryo: 1 })), false);
        assert.deepEqual(await store.get(SAVE), before);
    });
});

describe('classification at commit time', () => {
    test('an orphan row from a deleted account of the same name is replaced', async () => {
        const orphanBefore = await counter('ledger-orphan');
        const before = saveRecord(2);
        await store.set(SAVE, before);
        await store.set(LEDGER, { ...ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(30, { ryo: 99_999 })), bornAt: 12 });
        assert.equal(await commit(store, before, saveRecord(3, { ryo: 10 })), true);
        const row = await store.get<Rec>(LEDGER);
        assert.equal(row?.bornAt, BORN);
        assert.equal(row?.seq, 1, 'the dead account\'s counter is not inherited');
        assert.deepEqual(row?.balances, { ryo: 10, bankRyo: 0, fateShards: 3 });
        assert.equal(await counter('ledger-orphan'), orphanBefore + 1);
    });

    test('a row ahead of a restored save loses to the save', async () => {
        const aheadBefore = await counter('ledger-ahead');
        const restored = saveRecord(5, { ryo: 300 });
        await store.set(SAVE, restored);
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(9, { ryo: 5 }), null));
        assert.equal(await commit(store, restored, saveRecord(6, { ryo: 250 })), true);
        assert.deepEqual((await store.get<Rec>(LEDGER))?.balances, { ryo: 250, bankRyo: 0, fateShards: 3 });
        assert.equal(await counter('ledger-ahead'), aheadBefore + 1);
    });

    test('a writer that moved currency without the helper is counted and the save wins', async () => {
        const laggingBefore = await counter('ledger-lagging-different');
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(4), null));
        const bypassed = saveRecord(5, { ryo: 4_000 }); // a raw writer paid 3,000 ryo
        await store.set(SAVE, bypassed);
        assert.equal(await commit(store, bypassed, saveRecord(6, { ryo: 3_900 })), true);
        assert.deepEqual((await store.get<Rec>(LEDGER))?.balances, { ryo: 3_900, bankRyo: 0, fateShards: 3 });
        assert.equal(await counter('ledger-lagging-different'), laggingBefore + 1);
    });

    test('report-only divergence is counted and logged, and the save wins', async () => {
        // The shipped value is pinned once, in _currency-ledger-gate.test.ts.
        const divergentBefore = await counter('ledger-divergent');
        const before = saveRecord(4, { ryo: 1_000 });
        await store.set(SAVE, before);
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(4, { ryo: 999 }), null));
        assert.equal(await commit(store, before, saveRecord(5, { ryo: 900 }), { gateEnforced: false }), true);
        assert.deepEqual((await store.get<Rec>(LEDGER))?.balances, { ryo: 900, bankRyo: 0, fateShards: 3 });
        assert.equal(await counter('ledger-divergent'), divergentBefore + 1);
    });

    test('once enforced, divergence refuses the money write as a definite "nothing written" and sends nothing', async () => {
        const divergentBefore = await counter('ledger-divergent');
        const before = saveRecord(4, { ryo: 1_000 });
        const ledger = ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(4, { ryo: 999 }), null);
        await store.set(SAVE, before);
        await store.set(LEDGER, ledger);
        const { store: s, calls } = spied(store);
        // false, not a throw: every caller answers false as a lost compare-and-set.
        assert.equal(await commit(s, before, saveRecord(5, { ryo: 900 }), { gateEnforced: true }), false);
        assert.equal(calls.some((c) => c.startsWith('compareSet')), false, 'no write is attempted');
        assert.deepEqual(await store.get(SAVE), before);
        assert.deepEqual(await store.get(LEDGER), ledger);
        assert.equal(await counter('ledger-divergent'), divergentBefore + 1);
    });

    test('once enforced, a currency-neutral write still commits on a divergent account', async () => {
        const before = saveRecord(4, { ryo: 1_000 });
        await store.set(SAVE, before);
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(4, { ryo: 999 }), null));
        assert.equal(await commit(store, before, saveRecord(5, { ryo: 1_000 }, { note: 'xp only' }), { gateEnforced: true }), true);
    });

    test('the test override reaches writers that pass no options, and null restores the shipped default', () => {
        commitMod._setCurrencyLedgerGateForTests(true);
        try {
            assert.equal(commitMod.currencyLedgerGateEnforced({}), true);
            assert.equal(commitMod.currencyLedgerGateEnforced({ DISABLE_CURRENCY_LEDGER_GATE: '1' }), false);
        } finally {
            commitMod._setCurrencyLedgerGateForTests(null);
        }
        assert.equal(commitMod.currencyLedgerGateEnforced({}), commitMod.CURRENCY_LEDGER_GATE_ENFORCED);
    });

    test('DISABLE_CURRENCY_LEDGER_GATE=1 lets the save win even when enforced', async () => {
        process.env.DISABLE_CURRENCY_LEDGER_GATE = '1';
        const before = saveRecord(4, { ryo: 1_000 });
        await store.set(SAVE, before);
        await store.set(LEDGER, ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(4, { ryo: 999 }), null));
        assert.equal(await commit(store, before, saveRecord(5, { ryo: 900 }), { gateEnforced: true }), true);
        assert.deepEqual(await store.get(SAVE), saveRecord(5, { ryo: 900 }, { _writeSeq: 1 }));
    });
});

describe('fallbacks', () => {
    test('DISABLE_CURRENCY_LEDGER_ATOMIC=1 commits the save alone, then projects best-effort', async () => {
        process.env.DISABLE_CURRENCY_LEDGER_ATOMIC = '1';
        const before = saveRecord(4);
        await store.set(SAVE, before);
        const { store: s, calls } = spied(store);
        assert.equal(await commit(s, before, saveRecord(5, { ryo: 10 })), true);
        assert.equal(calls.some((c) => c.startsWith('compareSetMany')), false);
        assert.equal(calls[0], `compareSet:${SAVE}`);
        const row = await store.get<Rec>(LEDGER);
        assert.equal(row?.v, 2, 'the best-effort projection writes the same row shape');
        assert.equal(ledgerMod.classifyCurrencyLedger(saveRecord(5, { ryo: 10 }), row), 'match');
    });

    test('DISABLE_CURRENCY_LEDGER_ATOMIC=1 still lands a payout proof with its save, or neither', async () => {
        process.env.DISABLE_CURRENCY_LEDGER_ATOMIC = '1';
        const before = saveRecord(4);
        await store.set(SAVE, before);
        const paid = saveRecord(5, { ryo: 250 });
        const proof = { key: 'sector:contract:receipt:coinkeeper:job-1', expected: null, value: { paid: 250 } };
        const { store: s, calls } = spied(store);
        assert.equal(await commit(s, before, paid, { atomicProof: proof }), true);
        assert.equal(calls.some((c) => c === `compareSetMany:${SAVE},${proof.key}`), true, 'the ledger row stays out of the transaction');
        assert.deepEqual(await store.get(proof.key), proof.value);
        assert.equal(ledgerMod.classifyCurrencyLedger(paid, await store.get<Rec>(LEDGER)), 'match');
        // The receipt now exists, so the same payout cannot commit a second time.
        const stored = await store.get<Rec>(SAVE);
        assert.equal(await commit(store, stored, saveRecord(6, { ryo: 500 }), { atomicProof: proof }), false);
        assert.deepEqual(await store.get(SAVE), stored);
    });

    test('a store without multi-key support (a test fake) gets the plain compare-and-set', async () => {
        const before = saveRecord(4);
        let stored: unknown = before;
        const fake = {
            get: async <T>() => stored as T,
            compareSet: async (_key: string, _expected: unknown, value: unknown) => { stored = value; return true; },
        };
        assert.equal(await commit(fake as unknown as Store, before, saveRecord(5, { ryo: 1 })), true);
        assert.deepEqual(stored, saveRecord(5, { ryo: 1 }, { _writeSeq: 1 }));
    });

    test('a transport error propagates unchanged so the caller\'s read-back decides', async () => {
        const before = saveRecord(4);
        await store.set(SAVE, before);
        const broken: Store = { ...store, compareSetMany: async () => { throw new Error('reply-lost'); } };
        await assert.rejects(commit(broken, before, saveRecord(5, { ryo: 1 })), /reply-lost/);
    });
});

describe('deploy overlap', () => {
    test('an old process\'s v1 projection between new commits never reads as divergence', async () => {
        const divergentBefore = await counter('ledger-divergent');
        let current = saveRecord(4);
        await store.set(SAVE, current);
        const v5 = saveRecord(5, { ryo: 900 });
        assert.equal(await commit(store, current, v5), true);
        current = v5;

        // The previous deploy, still draining, commits v6 its own way: a
        // plain save write followed by its v1 projection.
        const v6 = saveRecord(6, { ryo: 850 });
        await store.set(SAVE, v6);
        await store.set(LEDGER, { name: 'coinkeeper', saveVersion: 6, balances: { ryo: 850, bankRyo: 0, fateShards: 3 }, updatedAt: 3 });
        current = v6;

        const v7 = saveRecord(7, { ryo: 800 });
        assert.equal(await commit(store, current, v7), true);
        const row = await store.get<Rec>(LEDGER);
        assert.equal(row?.v, 2, 'the v1 row is upgraded, not trusted');
        assert.equal(ledgerMod.classifyCurrencyLedger(v7, row), 'match');
        assert.equal(await counter('ledger-divergent'), divergentBefore, 'no false divergence');
    });

    test('a v1 reader (the old code) still reads a v2 row', () => {
        const row = ledgerMod.buildCurrencyLedgerRow('coinkeeper', saveRecord(8, { ryo: 5 }), null);
        assert.deepEqual(ledgerMod.compareLedger(saveRecord(8, { ryo: 5 }), row), { status: 'match' });
        assert.deepEqual(ledgerMod.compareLedger(saveRecord(9, { ryo: 5 }), row).status, 'stale');
    });
});

test('a clan release can remove this player only from the saved clan and cannot replace a player save', async () => {
    const before = saveRecord(7, { clan: 'Reed Marsh' });
    const next = saveRecord(8, { clan: null });
    const key = 'save:clan-reedmarsh';
    const member = { name: 'Coinkeeper' };
    const roster = { name: 'Reed Marsh', members: [member] };
    const released = { ...roster, members: [] };
    const change = { key, expected: roster, value: released };
    await store.set(SAVE, before);
    await store.set(key, roster);
    for (const invalid of [
        { ...change, key: 'save:someoneelse' }, { ...change, key: 'save:clan-other' },
        { ...change, value: roster }, { ...change, value: { ...released, name: 'Other' } },
        { ...change, value: { ...released, character: { name: 'Other' } } },
    ]) await assert.rejects(commit(store, before, structuredClone(next), { clanRelease: invalid }), /Invalid clan/);
    await assert.rejects(commit(store, before, saveRecord(8, { clan: 'Other' }), { clanRelease: change }), /Invalid clan/);
    await assert.rejects(commit(store, before, structuredClone(next), { atomicProof: change }), /Invalid atomic/);
    assert.equal(await commit(store, before, structuredClone(next), {
        clanRelease: { ...change, expected: { ...roster, level: 3 } },
    }), false, 'a roster conflict prevents the player write');
    assert.deepEqual(await store.get(SAVE), before);
    assert.deepEqual(await store.get(key), roster);
    assert.equal(await commit(store, before, next, { clanRelease: change }), true);
    assert.deepEqual(await store.get(key), released);
    assert.deepEqual(await store.get(SAVE), next);
});

test('a job can be consumed only once and in the same commit as its payment', async () => {
    for (const paid of [false, true]) {
        const key = 'courier:coinkeeper';
        const expected = { id: 'outbound' };
        const proof = { key, expected, consume: true } as const;
        const before = saveRecord(paid ? 3 : 1);
        const next = saveRecord(paid ? 4 : 2, { ryo: paid ? 1_100 : 1_000 });
        await store.set(SAVE, before);
        await store.set(key, { id: 'newer' });
        assert.equal(await commit(store, before, next, { atomicProof: proof }), false);
        assert.deepEqual(await store.get(SAVE), before);
        assert.deepEqual(await store.get(key), { id: 'newer' });
        await store.set(key, expected);
        assert.equal(await commit(store, before, next, { atomicProof: proof }), true);
        assert.equal(await store.get(key), null);
        const stored = await store.get<Rec>(SAVE);
        assert.equal(await commit(store, stored, saveRecord(5, { ryo: 1_200 }), { atomicProof: proof }), false);
        assert.deepEqual(await store.get(SAVE), stored);
    }
});

test('the save-key writer commits the matching ledger and refuses an out-of-date caller', async () => {
    const before = saveRecord(1);
    const after = saveRecord(2, { ryo: 1_040 });
    await store.set(SAVE, before);
    assert.equal(commitMod.playerNameOfSaveKey(SAVE), 'coinkeeper');
    assert.equal(commitMod.playerNameOfSaveKey('coinkeeper'), 'coinkeeper');
    assert.equal(await commitMod.commitPlayerSave(store, SAVE, before, after), true);
    const ledger = await store.get<Rec>(LEDGER);
    assert.equal(ledgerMod.classifyCurrencyLedger(after, ledger), 'match');
    assert.equal(await commitMod.commitPlayerSave(store, SAVE, before, saveRecord(3, { ryo: 1_090 })), false);
    assert.deepEqual(await store.get(SAVE), after);
    assert.deepEqual(await store.get<Rec>(LEDGER), ledger);
});

test('an exact mission payment recovers a lost payment reply only from its own saved result', async () => {
    const expected = saveRecord(1);
    const intended = saveRecord(2, { ryo: 1_100 });
    await store.set(SAVE, expected);
    const commit = { playerName: 'Coinkeeper', saveKey: SAVE, expected, intended };
    const lost: Store = {
        ...store,
        compareSetMany: async ops => {
            await store.compareSetMany!(ops);
            throw new Error('payment-reply-lost');
        },
    };
    await commitMod.commitPlayerSaveExact(lost, commit);
    assert.deepEqual(await store.get(SAVE), intended);
    assert.equal(ledgerMod.classifyCurrencyLedger(intended, await store.get<Rec>(LEDGER)), 'match');
    const different = saveRecord(2, { ryo: 1_200 });
    await assert.rejects(commitMod.commitPlayerSaveExact(store, { ...commit, intended: different }), /kv-compare-set-unconfirmed/);
    await assert.rejects(commitMod.commitPlayerSaveExact({
        ...store, compareSetMany: async () => { throw new Error('payment-write-refused'); },
    }, { ...commit, expected: intended, intended: saveRecord(3, { ryo: 1_300 }) }), /payment-write-refused/);
    assert.deepEqual(await store.get(SAVE), intended);
});
