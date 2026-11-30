import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'currency-ledger-gate-admin-test';
delete process.env.SESSION_SECRET;

/*
 * The fail-closed currency-ledger gate, end to end (step 4 of
 * docs/runbooks/currency-ledger-cutover.md). With the gate forced on, a money
 * write on a `divergent` account must be a CLEAN refusal through the writers
 * players actually reach: nothing written, the decision's onConflict undo run
 * (never onUnconfirmedWrite), and the retryable version-conflict error the
 * handlers already answer. And a held account must be releasable by an
 * operator without a deploy.
 */

type Json = Record<string, unknown>;
type Handler = (req: never, res: never) => Promise<unknown>;

let kv: typeof import('../_storage.js').kv;
let mutatePlayerSave: typeof import('./_mutate-player-save.js').mutatePlayerSave;
let commitMod: typeof import('./_commit-player-save.js');
let ledgerMod: typeof import('../_currency-ledger.js');
let sweep: typeof import('../cron/_currency-ledger-sweep.js');
let projected: typeof import('./_projected-write.js');
let economy: Handler;
let PET_BREEDING_MIGRATION_VERSION: number;

const PREFIX = 'ledgergateqa';
const BORN = 1_700_000_000_000;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ mutatePlayerSave } = await import('./_mutate-player-save.js'));
    commitMod = await import('./_commit-player-save.js');
    ledgerMod = await import('../_currency-ledger.js');
    sweep = await import('../cron/_currency-ledger-sweep.js');
    projected = await import('./_projected-write.js');
    economy = (await import('../admin/economy.js')).default as unknown as Handler;
    ({ PET_BREEDING_MIGRATION_VERSION } = await import('../pet/_owned-pet.js'));
});

afterEach(() => commitMod._setCurrencyLedgerGateForTests(null));

after(async () => {
    for (const key of await kv.keys(`*${PREFIX}*`)) await kv.del(key);
    delete process.env.ADMIN_PASSWORD;
});

function character(name: string, ryo: number): Json {
    // Full vitals and a stamped pet migration: no settle before the callback changes anything.
    return {
        name, createdAt: BORN, level: 12,
        petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION, pets: [],
        hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        ryo,
    };
}

/** A save whose ledger row shares its version but not its balances: `divergent`. */
async function seedDivergent(name: string): Promise<{ save: Json; ledger: Json }> {
    const save = { _saveVersion: 7, _saveAt: Date.now(), character: character(name, 1_000) };
    const ledger = ledgerMod.buildCurrencyLedgerRow(name, { ...save, character: character(name, 400) }, null) as unknown as Json;
    await kv.set(`save:${name}`, save);
    await kv.set(`ledger:currency:${name}`, ledger);
    assert.equal(ledgerMod.classifyCurrencyLedger(save, ledger), 'divergent');
    return { save, ledger };
}

function fakeRes() {
    const out: { statusCode: number; body: Json | undefined } = { statusCode: 200, body: undefined };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Json) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function adminPost(body: Json, opts: { admin?: boolean } = {}) {
    const { res, out } = fakeRes();
    await economy({
        method: 'POST', body, query: {},
        headers: opts.admin === false ? {} : { 'x-admin-password': process.env.ADMIN_PASSWORD! },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res);
    return out;
}

describe('the enforced currency-ledger gate', { concurrency: false }, () => {
    it('is report-only in the shipped build', () => {
        assert.equal(commitMod.CURRENCY_LEDGER_GATE_ENFORCED, false, 'the owner decides when step 4 ships');
        assert.equal(commitMod.currencyLedgerGateEnforced({}), false);
    });

    it('refuses a mutatePlayerSave money write cleanly: onConflict runs, nothing is written, the error is the retryable conflict', async () => {
        const name = `${PREFIX}refused`;
        const { save, ledger } = await seedDivergent(name);
        commitMod._setCurrencyLedgerGateForTests(true);
        const undo: string[] = [];
        await assert.rejects(
            mutatePlayerSave(name, ({ character: c }) => ({
                ok: true, value: null, character: { ...c, ryo: 1_250 },
                onConflict: () => { undo.push('conflict'); },
                onUnconfirmedWrite: () => { undo.push('unconfirmed'); },
            })),
            (error: unknown) => projected.isPlayerSaveVersionConflict(error),
        );
        assert.deepEqual(undo, ['conflict'], 'a definite refusal is a lost compare-and-set, never an unconfirmed write');
        assert.deepEqual(await kv.get(`save:${name}`), save);
        assert.deepEqual(await kv.get(`ledger:currency:${name}`), ledger);
    });

    it('lets a currency-neutral mutation through on the same held account', async () => {
        const name = `${PREFIX}neutral`;
        await seedDivergent(name);
        commitMod._setCurrencyLedgerGateForTests(true);
        const out = await mutatePlayerSave(name, ({ character: c }) => ({ ok: true, value: null, character: { ...c, level: 13 } }));
        assert.equal(out.ok, true);
        assert.equal(((await kv.get<Json>(`save:${name}`))?.character as Json).level, 13);
    });

    it('answers a handler retry loop with the retryable conflict, not a 500', async () => {
        const name = `${PREFIX}retry`;
        await seedDivergent(name);
        commitMod._setCurrencyLedgerGateForTests(true);
        let runs = 0;
        await assert.rejects(
            projected.retryOnSaveVersionConflict(() => {
                runs += 1;
                return mutatePlayerSave(name, ({ character: c }) => ({ ok: true, value: null, character: { ...c, ryo: 1 } }));
            }),
            (error: unknown) => projected.isPlayerSaveVersionConflict(error),
        );
        assert.equal(runs, 2, 'retried once, then the caller sends SAVE_VERSION_CONFLICT_REPLY');
        assert.equal(projected.SAVE_VERSION_CONFLICT_REPLY.retryable, true);
    });

    it('the sweep and `npm run ledger:repair` hold the row while enforced', async () => {
        const name = `${PREFIX}held`;
        const { ledger } = await seedDivergent(name);
        commitMod._setCurrencyLedgerGateForTests(true);
        assert.deepEqual(await sweep.reconcileCurrencyLedger(name), { name, status: 'divergent', action: 'held' });
        assert.deepEqual(await kv.get(`ledger:currency:${name}`), ledger);
    });
});

describe('the operator release of a held account (POST /api/admin/economy)', { concurrency: false }, () => {
    it('requires full admin, a POST and a canonical player name', async () => {
        assert.equal((await adminPost({ action: 'inspect-currency-ledger', name: 'x' }, { admin: false })).statusCode, 403);
        assert.equal((await adminPost({ action: 'repair-currency-ledger', name: '' })).statusCode, 400);
        assert.equal((await adminPost({ action: 'repair-currency-ledger', name: 'clan-anything' })).statusCode, 400);
        const { res, out } = fakeRes();
        await economy({ method: 'GET', body: { action: 'repair-currency-ledger', name: 'x' }, query: {},
            headers: { 'x-admin-password': process.env.ADMIN_PASSWORD! }, socket: { remoteAddress: '127.0.0.1' } } as never, res);
        assert.equal(out.statusCode, 405, 'a repair never runs from a GET');
    });

    it('inspect is read-only and names the disagreeing fields', async () => {
        const name = `${PREFIX}inspect`;
        const { save, ledger } = await seedDivergent(name);
        const out = await adminPost({ action: 'inspect-currency-ledger', name });
        assert.equal(out.statusCode, 200);
        assert.deepEqual(out.body?.ledger, {
            name, status: 'divergent', saveVersion: 7, ledgerVersion: 7,
            mismatched: [{ field: 'ryo', save: 1_000, ledger: 400 }],
        });
        assert.deepEqual(await kv.get(`save:${name}`), save);
        assert.deepEqual(await kv.get(`ledger:currency:${name}`), ledger);
    });

    it('repair rebuilds the row from the save with the gate on, never touches the save, and unblocks money writes', async () => {
        const name = `${PREFIX}repair`;
        const { save } = await seedDivergent(name);
        commitMod._setCurrencyLedgerGateForTests(true);
        const out = await adminPost({ action: 'repair-currency-ledger', name });
        assert.equal(out.statusCode, 200);
        assert.deepEqual(out.body?.outcome, { name, status: 'divergent', action: 'written' });
        assert.equal((out.body?.after as Json).status, 'match');
        assert.deepEqual(await kv.get(`save:${name}`), save, 'the save is the truth and is never written');
        assert.deepEqual((await kv.get<Json>(`ledger:currency:${name}`))?.balances, { ryo: 1_000 });

        const paid = await mutatePlayerSave(name, ({ character: c }) => ({ ok: true, value: null, character: { ...c, ryo: 1_250 } }));
        assert.equal(paid.ok, true, 'the released account moves money again');
        assert.deepEqual((await kv.get<Json>(`ledger:currency:${name}`))?.balances, { ryo: 1_250 });
    });

    it('a repair of an account that already agrees writes nothing', async () => {
        const name = `${PREFIX}clean`;
        await kv.set(`save:${name}`, { _saveVersion: 2, character: character(name, 10) });
        await kv.set(`ledger:currency:${name}`, ledgerMod.buildCurrencyLedgerRow(name, { _saveVersion: 2, character: character(name, 10) }, null));
        const before = await kv.get(`ledger:currency:${name}`);
        const out = await adminPost({ action: 'repair-currency-ledger', name });
        assert.deepEqual(out.body?.outcome, { name, status: 'match', action: 'none' });
        assert.deepEqual(await kv.get(`ledger:currency:${name}`), before);
    });
});
