import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDurableSettlement, settlementTransactionId } from '../../_durable-settlement.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'seal-pool-handler-test-admin';
delete process.env.SESSION_SECRET;

type Handler = (req: never, res: never) => Promise<unknown>;
type ResponseOut = { statusCode: number; body: Record<string, unknown> | undefined };

let handler: Handler;
let kv: typeof import('../../_storage.js').kv;
const PLAYER = 'sealdonor';
const CLAN = 'Ashwind';
const SAVE_KEY = `save:${PLAYER}`;
const POOL_KEY = `clan-seal-pool:${CLAN.toLowerCase()}`;

before(async () => {
    ({ kv } = await import('../../_storage.js'));
    handler = (await import('./donate.js')).default as unknown as Handler;
});

beforeEach(async () => {
    await kv.set(SAVE_KEY, {
        character: { name: PLAYER, clan: CLAN, profession: 'vanguard', honorSeals: 100 },
        _saveVersion: 1,
    });
    await kv.set(POOL_KEY, { clanName: CLAN, balance: 0, log: [] });
    for (const key of await kv.keys('economy-settlement:*')) await kv.del(key);
});

after(() => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

function fakeReq(body: Record<string, unknown>) {
    return {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json', 'x-admin-password': process.env.ADMIN_PASSWORD! },
        socket: { remoteAddress: '127.0.0.1' },
    } as never;
}

function fakeRes() {
    const out: ResponseOut = { statusCode: 200, body: undefined };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function post(body: Record<string, unknown>): Promise<ResponseOut> {
    const { res, out } = fakeRes();
    await handler(fakeReq(body), res);
    return out;
}

async function donor() {
    return kv.get<{ character?: { honorSeals?: number; dailyDonatedSeals?: number } }>(SAVE_KEY);
}

async function pool() {
    return kv.get<{ balance?: number; log?: unknown[] }>(POOL_KEY);
}

describe('clan seal-pool donation settlement', { concurrency: false }, () => {
    it('debits and credits exactly once, including duplicate replay and conflicting reuse', { concurrency: false }, async () => {
        const first = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-replay-01' });
        assert.equal(first.statusCode, 200);
        assert.equal((await donor())?.character?.honorSeals, 90);
        assert.equal((await pool())?.balance, 10);

        const replay = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-replay-01' });
        assert.equal(replay.statusCode, 200);
        assert.equal((await donor())?.character?.honorSeals, 90);
        assert.equal((await pool())?.balance, 10);
        assert.equal((await pool())?.log?.length, 1);

        const conflict = await post({ playerName: PLAYER, amount: 11, requestId: 'seal-donate-replay-01' });
        assert.equal(conflict.statusCode, 409);
    });

    for (const interrupted of [false, true]) {
        it(`reports the current wallet and UTC allowance after a later save (${interrupted ? "resume" : "replay"})`, async t => {
            const request = { playerName: PLAYER, amount: 10, requestId: 'seal-later-balance-' + interrupted };
            if (interrupted) {
                const original = kv.set.bind(kv);
                const fault = t.mock.method(kv, 'set', async (...args: Parameters<typeof original>) => {
                    if (args[0] === POOL_KEY) throw new Error('pool interrupted');
                    return original(...args);
                });
                try { assert.equal((await post(request)).statusCode, 500); }
                finally { fault.mock.restore(); }
            } else {
                assert.equal((await post(request)).statusCode, 200);
            }
            const charged = await donor();
            assert.equal(charged?.character?.honorSeals, 90);
            const later = { ...charged, _saveVersion: 9, character: {
                ...charged?.character, honorSeals: 74, dailyDonationDate: '2001-01-01', dailyDonatedSeals: 10,
            } };
            await kv.set(SAVE_KEY, later);
            for (let retry = 0; retry < 2; retry++) {
                const result = await post(request);
                assert.equal(result.statusCode, 200);
                assert.equal(result.body?.donated, 10);
                assert.equal(result.body?.honorSealsRemaining, 74);
                assert.equal(result.body?.dailyDonatedToday, 0);
                assert.equal(result.body?.dailyCap, 37);
                assert.equal(result.body?._saveVersion, 9);
                assert.equal(result.body?.dailyDonationDate, new Date().toISOString().slice(0, 10));
                assert.deepEqual(await donor(), later, "a retry cannot consume a newer save");
                assert.equal((await pool())?.balance, 10);
                assert.equal((await pool())?.log?.length, 1);
            }
        });
    }

    it('retries after a pool write failure without losing the donor debit', { concurrency: false }, async () => {
        const originalSet = kv.set.bind(kv);
        let failPoolWrite = true;
        kv.set = async (key, value, options) => {
            if (failPoolWrite && key === POOL_KEY) throw new Error('injected pool write failure');
            return originalSet(key, value, options);
        };
        const failed = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-fault-01' });
        assert.equal(failed.statusCode, 500);
        assert.equal((await donor())?.character?.honorSeals, 90, 'donor debit is durable before the failed pool write');
        assert.equal((await pool())?.balance, 0, 'pool is unchanged at the injected boundary');
        assert.equal((await getDurableSettlement(
            settlementTransactionId('clan-seal-donate', 'seal-donate-fault-01'),
            { kv },
        ))?.state, 'reconciliation-required');

        failPoolWrite = false;
        const retry = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-fault-01' });
        kv.set = originalSet;
        assert.equal(retry.statusCode, 200);
        assert.equal((await donor())?.character?.honorSeals, 90);
        assert.equal((await pool())?.balance, 10);
        assert.equal((await pool())?.log?.length, 1);
    });

    /** Newer donations push this one's pool receipt out of the 100-entry list. */
    async function evictPoolReceipts(requestId: string) {
        const journal = await getDurableSettlement(settlementTransactionId('clan-seal-donate', requestId), { kv });
        const current = await kv.get<Record<string, unknown>>(POOL_KEY);
        await kv.set(POOL_KEY, {
            ...current,
            settlementReceipts: Array.from({ length: 100 }, (_, i) => ({
                transactionId: `clan-seal-donate-newer-${i}`, fingerprint: 'other', resource: 'honorSeals', amount: 1,
                appliedAt: Number(journal?.createdAt) + 1 + i,
            })),
        });
    }

    it('a retry never credits the pool twice when the earlier credit receipt was pushed out', { concurrency: false }, async () => {
        const originalSet = kv.set.bind(kv);
        let armed = true;
        kv.set = async (key, value, options) => {
            if (armed && key.startsWith('economy-settlement:clan-seal-donate-') && (value as { state?: string } | null)?.state === 'completed') {
                armed = false;
                throw new Error('injected: completion lost');
            }
            return originalSet(key, value, options);
        };
        try {
            assert.equal((await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-evict-01' })).statusCode, 500);
        } finally {
            kv.set = originalSet;
        }
        assert.equal((await pool())?.balance, 10, 'the pool credit landed before the completion was lost');
        await evictPoolReceipts('seal-donate-evict-01');

        const retry = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-evict-01' });
        assert.equal(retry.statusCode, 409);
        assert.equal(retry.body?.reconcile, true);
        assert.equal((await pool())?.balance, 10, 'not credited a second time');
        assert.equal((await donor())?.character?.honorSeals, 90);
    });

    it('a journal at credit-applied finishes without crediting again, even with its receipt gone', { concurrency: false }, async () => {
        assert.equal((await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-credited-1' })).statusCode, 200);
        const key = `economy-settlement:${settlementTransactionId('clan-seal-donate', 'seal-donate-credited-1')}`;
        await kv.set(key, { ...(await kv.get<Record<string, unknown>>(key)), state: 'credit-applied', result: undefined });
        await evictPoolReceipts('seal-donate-credited-1');

        const retry = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-credited-1' });
        assert.equal(retry.statusCode, 200, JSON.stringify(retry.body));
        assert.equal((await pool())?.balance, 10);
        assert.equal((await donor())?.character?.honorSeals, 90);
    });

    it('a malformed JSON body is a 400, not a rejected handler', { concurrency: false }, async () => {
        const { res, out } = fakeRes();
        const req = { ...(fakeReq({}) as unknown as Record<string, unknown>), body: '{"playerName": "sealdonor", ' } as never;
        await handler(req, res);
        assert.equal(out.statusCode, 400);
        assert.equal((await donor())?.character?.honorSeals, 100);
        assert.equal((await pool())?.balance, 0);
    });

    it('a busy pool is a retryable answer and moves nothing', { concurrency: false }, async () => {
        await kv.set(`lock:${POOL_KEY}`, 'held-by-another-request', { nx: true, ex: 5 });
        try {
            const busy = await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-busy-001' });
            assert.equal(busy.statusCode, 503, 'a 409 would release the client-retained id (economyIntentSettled)');
            assert.equal(busy.body?.retryable, true);
        } finally {
            await kv.del(`lock:${POOL_KEY}`);
        }
        assert.equal((await donor())?.character?.honorSeals, 100);
        assert.equal((await pool())?.balance, 0);
        assert.equal((await post({ playerName: PLAYER, amount: 10, requestId: 'seal-donate-busy-001' })).statusCode, 200);
    });
});
