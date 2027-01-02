import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = randomBytes(32).toString('hex');

/*
 * The weekly free speedup and the lesson finish must agree even if the
 * save acknowledgement and the immediate recovery read are both lost.
 * A confirmed failure leaves the free use available for another attempt.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Reply = { status: number; body: Record<string, unknown> };

const PLAYER = 'speedupunconfirmed';

let kv: typeof import('../_storage.js').kv;
let speedup: Handler;
let logisticianKey: typeof import('./speedup.js').logisticianKey;
let token: string;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    const { issuePlayerToken } = await import('../_auth.js');
    token = String(issuePlayerToken(PLAYER));
    const mod = await import('./speedup.js');
    speedup = mod.default as unknown as Handler;
    logisticianKey = mod.logisticianKey;
});

after(async () => {
    await kv.del(`save:${PLAYER}`, logisticianKey(PLAYER, Date.now()));
});

async function seed() {
    await kv.del(logisticianKey(PLAYER, Date.now()));
    await kv.set(`save:${PLAYER}`, {
        character: { name: PLAYER, level: 50, ryo: 1_000, honorSeals: 40, village: 'Moonshadow Village',
            profession: 'vanguard', professionRank: 1, masterySpec: { 'seal-train-cost': 2, 'seal-speedup': 2, logistician: 1 } },
        activeJutsuTraining: { jutsuId: 'starter-nin-earth-1', endsAt: Date.now() + 30 * 60_000 },
        _saveVersion: 1,
    });
}

async function postSpeedup(fields: Record<string, unknown>): Promise<Reply> {
    const reply: Reply = { status: 200, body: {} };
    const res = {
        setHeader: () => res,
        status: (status: number) => { reply.status = status; return res; },
        json: (payload: Record<string, unknown>) => { reply.body = payload; return res; },
        end: () => res,
    };
    await speedup({ method: 'POST', body: { playerName: PLAYER, ...fields },
        headers: { 'content-type': 'application/json', 'x-player-name': PLAYER, 'x-player-token': token },
        socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    return reply;
}

const freeSpeedup = () => postSpeedup({ free: true });

type Store = {
    compareSet: (key: string, expected: unknown, value: unknown, options?: unknown) => Promise<boolean>;
    get: (key: string) => Promise<unknown>;
};

describe('jutsu speedup free claim and a save write that cannot be confirmed', { concurrency: false }, () => {
    it('a write that landed but cannot be read back keeps the weekly claim spent', async () => {
        await seed();
        const store = kv as unknown as Store;
        const originalSet = store.compareSet;
        const originalGet = store.get;
        let armed = true;
        let unreadable = false;
        // The write lands, its acknowledgement is lost, and the commit's own read-back fails once.
        store.compareSet = async (key, expected, value, options) => {
            const landed = await originalSet.call(kv, key, expected, value, options);
            if (armed && key === `save:${PLAYER}`) { armed = false; unreadable = true; throw new Error('ack lost'); }
            return landed;
        };
        store.get = async (key) => {
            if (unreadable && key === `save:${PLAYER}`) { unreadable = false; throw new Error('read-back down'); }
            return originalGet.call(kv, key);
        };
        try {
            assert.equal((await freeSpeedup()).status, 500);
        } finally {
            store.compareSet = originalSet;
            store.get = originalGet;
        }
        const stored = await kv.get<{ activeJutsuTraining: { endsAt: number } }>(`save:${PLAYER}`);
        assert.ok((stored?.activeJutsuTraining.endsAt ?? Infinity) <= Date.now(), 'the write did land: the lesson is finished');
        assert.ok(await kv.get(logisticianKey(PLAYER, Date.now())), 'the week\'s claim stays spent');

        // Give the player a fresh lesson: the free speedup must still be refused this week.
        const record = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
        await kv.set(`save:${PLAYER}`, { ...record, activeJutsuTraining: { jutsuId: 'starter-nin-earth-1', endsAt: Date.now() + 30 * 60_000 } });
        assert.equal((await freeSpeedup()).status, 409, 'no second free speedup');
    });

    it('a write that fails without landing hands the claim back', async () => {
        await seed();
        const store = kv as unknown as Store;
        const originalSet = store.compareSet;
        store.compareSet = async () => { throw new Error('socket hang up'); };
        try {
            assert.equal((await freeSpeedup()).status, 500);
        } finally { store.compareSet = originalSet; }
        assert.equal(await kv.get(logisticianKey(PLAYER, Date.now())), null, 'the free speedup is still this week\'s to use');
        assert.equal((await freeSpeedup()).status, 200);
    });
});

describe('Honor Seal speedup targets the displayed lesson and deadline', { concurrency: false }, () => {
    async function timedLesson() {
        await seed();
        const record = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
        assert.ok(record);
        const activeJutsuTraining = {
            jutsuId: "rain", serverToken: "second", label: "Rain", fromLevel: 8, toLevel: 9,
            ryoCost: 500, endsAt: Date.now() + 1_800_000, startedAt: Date.now(),
            next: { jutsuId: "wind", serverToken: "third", fromLevel: 6, toLevel: 7, durationMs: 1_800_000, label: "Wind", ryoCost: 250 },
        };
        const save = { ...record, activeJutsuTraining };
        await kv.set(`save:${PLAYER}`, save);
        return { save, target: { jutsuId: "rain", serverToken: "second", expectedEndsAt: activeJutsuTraining.endsAt } };
    }

    it('a promoted, replaced or already shortened lesson refuses a stale paid or weekly finish before spending', async () => {
        const { save, target } = await timedLesson();
        const replies = [
            await postSpeedup({ ...target, serverToken: "first", free: true }),
            await postSpeedup({ ...target, jutsuId: "mist", seals: 1 }),
            await postSpeedup({ ...target, expectedEndsAt: target.expectedEndsAt + 300_000, seals: 1 }),
            await postSpeedup({ ...target, seals: 1.25 }),
        ];
        assert.deepEqual(replies.map(reply => reply.status), [409, 409, 409, 400]);
        assert.deepEqual(await kv.get(`save:${PLAYER}`), save);
        assert.equal(await kv.get(logisticianKey(PLAYER, Date.now())), null);
    });

    it('two copies of the same request spend one Seal and return the committed character and queue', async () => {
        const { save, target } = await timedLesson();
        const body = { ...target, seals: 1 };
        const result = await postSpeedup(body);
        assert.equal(result.status, 200);
        const repeat = await postSpeedup(body);
        assert.equal(repeat.status, 409);
        const stored = await kv.get<{ character: { honorSeals: number }; activeJutsuTraining: unknown; _saveVersion: number }>(`save:${PLAYER}`);
        assert.ok(stored);
        assert.equal(stored.character.honorSeals, 39);
        assert.deepEqual(stored.activeJutsuTraining, { ...save.activeJutsuTraining, endsAt: target.expectedEndsAt - 300_000 });
        assert.deepEqual(result.body.character, stored.character);
        assert.deepEqual(result.body.activeJutsuTraining, stored.activeJutsuTraining);
        assert.equal(result.body._saveVersion, stored._saveVersion);
    });
});

it('a lost single-key reservation reply and a transient cleanup error do not consume the free finish', async (t) => {
    // Use a later minute than the preceding Seal purchases for this player.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 120_000 });
    await seed();
    const key = logisticianKey(PLAYER, Date.now());
    const original = await kv.get(`save:${PLAYER}`);
    const { compareSetMany, set, delIfEqual } = kv;
    let attempts = 0;
    kv.compareSetMany = undefined;
    kv.set = async (...args) => {
        const stored = await set.call(kv, ...args);
        if (args[0] === key) throw new Error('lost claim reply');
        return stored;
    };
    kv.delIfEqual = async (target, value) => {
        if (target === key && ++attempts === 1) throw new Error('transient failure');
        return delIfEqual.call(kv, target, value);
    };
    try {
        assert.equal((await freeSpeedup()).status, 500);
        assert.equal(attempts, 2);
        assert.equal(await kv.get(key), null);
        assert.deepEqual(await kv.get(`save:${PLAYER}`), original);
    } finally {
        Object.assign(kv, { compareSetMany, set, delIfEqual });
    }
    assert.equal((await freeSpeedup()).status, 200);
});

it('a rejected single-key save never releases a replacement weekly token', async (t) => {
    // Use a later minute than the preceding Seal purchases for this player.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 120_000 });
    await seed();
    const key = logisticianKey(PLAYER, Date.now());
    const save = `save:${PLAYER}`;
    const original = await kv.get(save);
    const { compareSetMany, compareSet } = kv;
    kv.compareSetMany = undefined;
    kv.compareSet = async (...args) => {
        if (args[0] !== save) return compareSet.call(kv, ...args);
        await kv.set(key, 'newer-use', { ex: 60 });
        return false;
    };
    try {
        const reply = await freeSpeedup();
        assert.equal(reply.status, 409);
        assert.equal(reply.body.retryable, true);
        assert.equal(await kv.get(key), 'newer-use');
        assert.deepEqual(await kv.get(save), original);
    } finally {
        Object.assign(kv, { compareSetMany, compareSet });
    }
});
