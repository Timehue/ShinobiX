import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, test, type TestContext } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = randomBytes(32).toString('hex');
delete process.env.ADMIN_PASSWORD;

/*
 * /api/village/claim-daily-agenda on the real handler and storage adapter, for
 * the two 2026-10 rebalance fixes it carries:
 *  - I-10: the agenda's "control" task counts the WAR sectors the village holds
 *    (api/_war-held-sectors.ts), not every territory row stamped with its name;
 *  - I-11: the claim assesses the day's occupation tax on the server, so a
 *    client that never calls /api/village/tax is still taxed.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { status: number; body?: Record<string, any> };

const PLAYER = 'agendaclaimer';
const SAVE_KEY = `save:${PLAYER}`;
const VILLAGE = 'Frostfang Village';

let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let resetRateLimits: () => void;
let handler: Handler;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ __resetRateLimitsForTest: resetRateLimits } = await import('../_ratelimit.js'));
    handler = (await import('./claim-daily-agenda.js')).default as unknown as Handler;
});

beforeEach(async () => {
    resetRateLimits();
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    // Another village holds a war sector, so the territory table reads as
    // seeded (an unseeded table falls back to every village's home baseline).
    await kv.set('world:territory:1', { ownerVillage: 'Stormveil Village' });
    await kv.set(SAVE_KEY, { _saveVersion: 1, character: { name: PLAYER, village: VILLAGE, level: 40, ryo: 1_000, bankRyo: 0, honorSeals: 0, boneCharms: 0 } });
});

after(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

function holdUtcDay(t: TestContext): void {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
}

async function claim(claimDate?: string): Promise<Out> {
    const out: Out = { status: 200 };
    const res = {
        setHeader: () => res,
        status: (status: number) => { out.status = status; return res; },
        json: (payload: Record<string, any>) => { out.body = payload; return res; },
        end: () => res,
    };
    await handler({
        method: 'POST',
        body: { playerName: PLAYER, village: VILLAGE, claimDate },
        headers: { 'x-player-name': PLAYER, 'x-player-token': issuePlayerToken(PLAYER) ?? '' },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return out;
}

describe('the agenda control task counts held WAR sectors only', { concurrency: false }, () => {
    test('a village holding no war sector rallies, whatever stray stamps it has', async (t) => {
        holdUtcDay(t);
        await kv.set('world:territory:42', { ownerVillage: VILLAGE }); // the Midlands: never a war sector
        // A rally is not free: a member who did nothing for the village today is refused.
        const refused = await claim();
        assert.equal(refused.status, 403, JSON.stringify(refused.body));
        assert.match(String(refused.body?.error), /Village Stores/);
        const afterRefusal = await kv.get<Record<string, any>>(SAVE_KEY);
        assert.equal(afterRefusal?.character.ryo, 1_000, 'a refused rally pays nothing');
        assert.notEqual(afterRefusal?.character.claimedVillageAgendaDate, new Date().toISOString().slice(0, 10), 'no day marker, so a later claim can still pay');
        // After a donation to the Village Stores today, the same claim pays.
        const today = new Date().toISOString().slice(0, 10);
        await kv.set(SAVE_KEY, { ...afterRefusal, character: { ...afterRefusal?.character, storesDonatedDate: today, rationsDonatedToday: 3 } });
        const out = await claim();
        assert.equal(out.status, 200, JSON.stringify(out.body));
        assert.ok((await kv.get<Record<string, any>>(SAVE_KEY))?.character.ryo > 1_000, 'the rally pays the daily reward');
    });

    test('a finished war-ground mission today also completes the rally', async (t) => {
        holdUtcDay(t);
        const today = new Date().toISOString().slice(0, 10);
        const record = await kv.get<Record<string, any>>(SAVE_KEY);
        await kv.set(SAVE_KEY, { ...record, character: { ...record?.character, villageWarMissionDate: today, villageWarMissionsCompleted: 1 } });
        const out = await claim();
        assert.equal(out.status, 200, JSON.stringify(out.body));
    });

    test('a held war sector completes it', async (t) => {
        holdUtcDay(t);
        await kv.set('world:territory:26', { ownerVillage: VILLAGE });
        const out = await claim();
        assert.equal(out.status, 200, JSON.stringify(out.body));
        assert.equal(out.body?.personalAlreadyClaimed, false);
        // The treasury half also counts the village's 15 contribution points, once a day.
        const villageKey = 'game:village-state:frostfangvillage';
        assert.equal((await kv.get<Record<string, any>>(villageKey))?.contributionPoints, 15);
        assert.equal((await claim()).body?.treasuryAlreadyClaimed, true);
        assert.equal((await kv.get<Record<string, any>>(villageKey))?.contributionPoints, 15);
    });

    test('a failed territory scan answers 503 and pays nothing', async (t) => {
        holdUtcDay(t);
        await kv.set('world:territory:26', { ownerVillage: VILLAGE });
        const keys = kv.keys.bind(kv);
        t.mock.method(kv, 'keys', async (pattern: string) => {
            if (pattern === 'world:territory:*') throw new Error('injected: territory scan failed');
            return keys(pattern);
        });
        const out = await claim();
        assert.equal(out.status, 503);
        assert.equal((await kv.get<Record<string, any>>(SAVE_KEY))?._saveVersion, 1, 'nothing was written');
    });
});

describe('the agenda claim assesses the occupation tax', { concurrency: false }, () => {
    test('a conqueror is taxed once by the claim, and the reply echoes the post-tax balances', async (t) => {
        holdUtcDay(t);
        for (const sector of [26, 27, 28, 29, 30, 31, 32, 33, 2]) await kv.set(`world:territory:${sector}`, { ownerVillage: VILLAGE });
        await kv.set('village:kage:frostfang-village', { seatedKage: 'frostkage' });
        await kv.set(SAVE_KEY, { _saveVersion: 1, character: { name: PLAYER, village: VILLAGE, level: 40, ryo: 500_000, bankRyo: 0, honorSeals: 0, boneCharms: 0 } });
        const out = await claim();
        assert.equal(out.status, 200, JSON.stringify(out.body));
        assert.equal(out.body?.villageTax?.applied, true);
        assert.equal(out.body?.villageTax?.taxed, 4_950);
        assert.equal(out.body?.villageTax?.ryo, 500_000 - 4_950);
        const saved = (await kv.get<Record<string, any>>(SAVE_KEY))!;
        assert.equal(saved.character.ryo, 500_000 - 4_950 + Number(out.body?.personal?.granted?.ryo ?? 0));
        assert.equal(saved.character.lastTaxDate, new Date().toISOString().slice(0, 10));
        // The same day again: nothing is assessed.
        resetRateLimits();
        const again = await claim();
        assert.equal(again.status, 200);
        assert.equal(again.body?.villageTax, undefined);
    });
});


describe('Daily Agenda claim at the edge of a day or a village change', () => {
    test('a transfer during the territory scan cancels the previous village’s claim', async t => {
        holdUtcDay(t);
        await kv.set('world:territory:26', { ownerVillage: VILLAGE });
        const keys = kv.keys.bind(kv);
        let moved = false;
        t.mock.method(kv, 'keys', async (pattern: string) => {
            if (!moved && pattern === 'world:territory:*') {
                moved = true;
                const save = await kv.get<Record<string, any>>(SAVE_KEY);
                await kv.set(SAVE_KEY, { ...save, character: { ...save!.character, village: 'Moonshadow Village' } });
            }
            return keys(pattern);
        });
        const out = await claim();
        assert.ok(moved);
        assert.equal(out.status, 409, JSON.stringify(out.body));
        const char = (await kv.get<Record<string, any>>(SAVE_KEY))!.character;
        assert.equal(char.ryo, 1000);
        assert.equal(char.claimedVillageAgendaDate, undefined);
        assert.equal(await kv.get('game:village-state:frostfangvillage'), null);
    });

    test('a UTC reset during the territory scan cannot consume either day', async t => {
        holdUtcDay(t);
        await kv.set('world:territory:26', { ownerVillage: VILLAGE });
        const keys = kv.keys.bind(kv);
        let moved = false;
        t.mock.method(kv, 'keys', async (pattern: string) => {
            if (!moved && pattern === 'world:territory:*') {
                moved = true;
                t.mock.timers.setTime(Date.now() + 86_400_000);
            }
            return keys(pattern);
        });
        const out = await claim();
        assert.ok(moved);
        assert.equal(out.status, 409, JSON.stringify(out.body));
        const char = (await kv.get<Record<string, any>>(SAVE_KEY))!.character;
        assert.equal(char.ryo, 1000);
        assert.equal(char.claimedVillageAgendaDate, undefined);
        assert.equal(await kv.get('game:village-state:frostfangvillage'), null);
    });
    test('a screen left open on a past day cannot claim today without refreshing first', async t => {
        holdUtcDay(t);
        await kv.set('world:territory:26', { ownerVillage: VILLAGE });
        const out = await claim('2001-01-01');
        assert.equal(out.status, 409);
        assert.equal((await kv.get<Record<string, any>>(SAVE_KEY))!.character.ryo, 1000);
    });
});

test('the Vanguard agenda receipt and audit show the 50 seals actually credited', async t => {
    holdUtcDay(t);
    await kv.set('world:territory:26', { ownerVillage: VILLAGE });
    const save = await kv.get<Record<string, any>>(SAVE_KEY);
    await kv.set(SAVE_KEY, { ...save, character: { ...save!.character, profession: 'vanguard' } });
    const first = await claim();
    assert.equal(first.status, 200);
    assert.equal(first.body?.granted.honorSeals, 50);
    assert.equal(first.body?.treasury.honorSeals, 50);
    assert.equal(first.body?.personal.granted.honorSeals, 8);
    assert.equal(first.body?.claimDate, new Date().toISOString().slice(0, 10));
    assert.equal(first.body?.playerName, PLAYER);
    assert.equal(first.body?.village, VILLAGE);
    const keys = await kv.keys('audit:village-agenda-claim:*');
    assert.equal((await kv.get<Record<string, any>>(keys[0]!))!.granted.honorSeals, 50);
    assert.equal((await claim()).body?.granted.honorSeals, 0);
});

test('moving after an agenda payout cannot pay a second village treasury', async t => {
    holdUtcDay(t);
    await kv.set('world:territory:26', { ownerVillage: VILLAGE });
    const save = await kv.get<Record<string, any>>(SAVE_KEY);
    const date = new Date().toISOString().slice(0, 10);
    await kv.set(SAVE_KEY, { ...save, character: { ...save!.character, claimedVillageAgendaDate: date } });
    await kv.set('game:village-state:stormveilvillage', { agendaClaimReceipts: [date + ':' + PLAYER], treasury: { ryo: 1500 } });
    const replay = await claim();
    assert.equal(replay.status, 200);
    assert.equal(replay.body?.alreadyClaimed, true);
    assert.equal(await kv.get('game:village-state:frostfangvillage'), null);
});


test('the shared agenda deposit and personal reward commit as one transaction when supported', async t => {
    holdUtcDay(t);
    await kv.set('world:territory:26', { ownerVillage: VILLAGE });
    const villageKey = 'game:village-state:frostfangvillage';
    const home = { contributionPoints: 16, treasury: { ryo: 80 }, notices: ['before'] };
    await kv.set(villageKey, home);
    assert.ok(kv.compareSetMany);
    const commit = kv.compareSetMany.bind(kv);
    let sawPair = false;
    const store = kv as Required<Pick<typeof kv, 'compareSetMany'>>;
    t.mock.method(store, 'compareSetMany', async (ops: Parameters<typeof commit>[0]) => {
        if (ops.some(op => op.key === SAVE_KEY) && ops.some(op => op.key === villageKey)) {
            sawPair = true;
            throw new Error('Interrupted before daily settlement');
        }
        return commit(ops);
    });
    const fail = await claim();
    assert.ok(sawPair);
    assert.equal(fail.status, 503);
    assert.deepEqual(await kv.get(villageKey), home);
    assert.equal((await kv.get<Record<string, any>>(SAVE_KEY))!.character.ryo, 1000);
    t.mock.restoreAll();
    const ok = await claim();
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const paid = await kv.get<typeof home>(villageKey);
    assert.deepEqual(paid?.notices, ['before']);
    assert.equal(paid?.contributionPoints, 16 + 15);
    assert.equal(paid?.treasury.ryo, 1580);
    assert.equal((await claim()).body?.alreadyClaimed, true);
    assert.deepEqual(await kv.get(villageKey), paid);
});


test('a legacy personal-only agenda receipt repairs the treasury once on a single-key store', async t => {
    holdUtcDay(t);
    const key = 'game:village-state:frostfangvillage';
    await kv.set('world:territory:26', { ownerVillage: VILLAGE });
    const previous = process.env.DISABLE_CURRENCY_LEDGER_ATOMIC;
    process.env.DISABLE_CURRENCY_LEDGER_ATOMIC = '1';
    t.after(() => {
        if (previous === undefined) delete process.env.DISABLE_CURRENCY_LEDGER_ATOMIC;
        else process.env.DISABLE_CURRENCY_LEDGER_ATOMIC = previous;
    });
    const cas = kv.compareSet.bind(kv);
    let delayed = true;
    t.mock.method(kv, 'compareSet', async (...args: Parameters<typeof cas>) => {
        if (args[0] === key && delayed) { delayed = false; return false; }
        return cas(...args);
    });
    assert.equal((await claim()).status, 503);
    assert.equal(await kv.get(key), null);
    const paid = await kv.get<Record<string, any>>(SAVE_KEY);
    assert.equal(paid?.character.ryo, 1750);
    const repaired = await claim();
    assert.equal(repaired.status, 200);
    assert.equal(repaired.body?.personalAlreadyClaimed, true);
    assert.equal(repaired.body?.treasuryAlreadyClaimed, false);
    assert.equal(repaired.body?.treasury.ryo, 1500);
    assert.equal((await claim()).body?.alreadyClaimed, true);
    assert.deepEqual(await kv.get(SAVE_KEY), paid);
    assert.equal((await kv.get<Record<string, any>>(key))?.contributionPoints, 15);
});
