import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'gauntlet-recovery-test-secret-at-least-32';
let kv: typeof import('../_storage.js').kv;
let handler: typeof import('./gauntlet.js').default;
let token: string;
let player = '';
before(async () => { ({ kv } = await import('../_storage.js')); handler = (await import('./gauntlet.js')).default as unknown as typeof handler; });
beforeEach(async () => {
    player = `gauntletrecover${Math.random().toString(36).slice(2, 10)}`;
    token = (await import('../_auth.js')).issuePlayerToken(player)!;
    await kv.set(`save:${player}`, { _saveVersion: 1, character: { name: player, level: 90, ryo: 1000, fateShards: 4, boneCharms: 3 } });
});
async function post(body: Record<string, unknown>) {
    const result = { status: 200, body: {} as Record<string, any> };
    const res = { setHeader() { return res; }, status(code: number) { result.status = code; return res; }, json(value: Record<string, any>) { result.body = value; return res; }, end() { return res; } };
    await handler({ method: 'POST', body, headers: { 'x-player-token': token }, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    return result;
}
test('a lost completed reply recovers its own saved receipt without paying again', async () => {
    const start = await post({ action: 'start', drawMode: 'reveal' }); assert.equal(start.status, 200);
    const sealKey = `petgauntlet:tok:${start.body.runToken}`;
    // Pin the rolls: a run sealed before 2026-12-17 carries one seed and no secret.
    await kv.set(sealKey, { ...(await kv.get<Record<string, unknown>>(sealKey)), secret: undefined, seed: 42 });
    const place = [{ row: 0, col: 0 }, { row: 2, col: 1 }, { row: 1, col: 2 }, { row: 0, col: 3 }, { row: 2, col: 4 }];
    // A legal draft and five real simulated battles end in a two-round clear.
    const transcript = [{ k: 'buy', i: 0 }, { k: 'buy', i: 0 }, { k: 'buy', i: 0 }, ...Array.from({ length: 5 }, () => ({ k: 'fight', place }))];
    const body = { action: 'report', runToken: start.body.runToken, transcript };
    const first = await post(body); assert.equal(first.status, 200);
    assert.equal(first.body.roundsCleared, 2);
    assert.equal(first.body.heartsLeft, 0);
    assert.equal(first.body.ryo, 500);
    assert.equal(first.body.character.ryo, 1500);
    assert.ok(first.body.character); assert.ok(first.body._saveVersion > 1);
    const saved = await kv.get<Record<string, unknown>>(`save:${player}`);
    assert.ok(saved);
    assert.equal(await kv.get(`petgauntlet:tok:${start.body.runToken}`), null);
    const retry = await post(body); assert.equal(retry.status, 200);
    assert.equal(retry.body.ryo, first.body.ryo);
    assert.equal(retry.body.score, null, 'old receipt does not invent a weekly score');
    assert.deepEqual(retry.body.character, first.body.character);
    assert.deepEqual(await kv.get(`save:${player}`), saved);
    const prior = first.body.character;
    const older = { ...saved, character: { ...prior, redeemedPetGauntletRuns: [null, ...prior.redeemedPetGauntletRuns] } };
    await kv.set(`save:${player}`, older);
    const recovered = await post(body);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.ryo, first.body.ryo);
    assert.deepEqual(await kv.get(`save:${player}`), older);
});
test('a leaderboard failure keeps an unpaid seal and the retry pays once', async () => {
    const start = await post({ action: 'start', drawMode: 'reveal' });
    const before = await kv.get(`save:${player}`);
    const body = { action: 'report', runToken: start.body.runToken, transcript: [] };
    const realSet = kv.set.bind(kv);
    kv.set = (async (key: string, ...args: unknown[]) => {
        if (key.startsWith('petgauntlet:lb:')) throw new Error('Controlled leaderboard outage');
        return (realSet as (...values: unknown[]) => Promise<unknown>)(key, ...args);
    }) as typeof kv.set;
    let failed: Awaited<ReturnType<typeof post>>;
    try { failed = await post(body); } finally { kv.set = realSet; }
    assert.equal(failed!.status, 500);
    assert.ok(await kv.get(`petgauntlet:tok:${start.body.runToken}`));
    assert.deepEqual(await kv.get(`save:${player}`), before, 'an unavailable leaderboard cannot strand a paid seal');
    const retry = await post(body); assert.equal(retry.status, 200);
    assert.equal(retry.body.score, 300);
    const paid = await kv.get(`save:${player}`);
    assert.equal((await post(body)).status, 200);
    assert.deepEqual(await kv.get(`save:${player}`), paid);
    assert.equal(await kv.get(`petgauntlet:tok:${start.body.runToken}`), null);
});
test('another player or a fabricated token cannot recover someone else’s reward', async () => {
    assert.equal((await post({ action: 'report', runToken: 'not-a-receipt', transcript: [] })).status, 409);
    await kv.set('petgauntlet:tok:foreign', { player: 'someoneelse' });
    assert.equal((await post({ action: 'report', runToken: 'foreign', transcript: [] })).status, 403);
});

test('a report and a later reroll cannot both succeed on different drafts', async () => {
    const start = await post({ action: 'start', drawMode: 'reveal' });
    const runToken = start.body.runToken;
    const realSet = kv.set.bind(kv);
    let notify!: () => void, resume!: () => void;
    const scoring = new Promise<void>(resolve => { notify = resolve; });
    const paused = new Promise<void>(resolve => { resume = resolve; });
    kv.set = (async (key: string, ...args: unknown[]) => {
        if (key.startsWith('petgauntlet:lb:')) {
            notify();
            await paused;
        }
        return (realSet as (...values: unknown[]) => Promise<unknown>)(key, ...args);
    }) as typeof kv.set;
    try {
        const reporting = post({ action: 'report', runToken, transcript: [] });
        await Promise.race([scoring, reporting.then(() => assert.fail('report skipped scoring'))]);
        // Start a second request outside the first request's lock context.
        const drawing = post({ action: 'draw', runToken, transcript: [{ k: 'reroll' }] });
        await new Promise<void>(resolve => setImmediate(resolve));
        resume();
        const [report, draw] = await Promise.all([reporting, drawing]);
        assert.equal(report.status, 200);
        assert.equal(draw.status, 409);
        assert.equal(draw.body.code, 'GAUNTLET_REPORT_EXPIRED');
        assert.equal(await kv.get(`petgauntlet:commit:${runToken}`), null);
    } finally {
        resume();
        kv.set = realSet;
    }
});

test('the save applies daily limits on the UTC day the reward is settled', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T23:59:59.999Z') });
    const start = await post({ action: 'start', drawMode: 'reveal' });
    const { runToken } = start.body;
    const sealKey = `petgauntlet:tok:${runToken}`;
    await kv.set(sealKey, { ...(await kv.get<Record<string, unknown>>(sealKey)), secret: undefined, seed: 42 });
    const place = [{ row: 0, col: 0 }, { row: 2, col: 1 }, { row: 1, col: 2 }, { row: 0, col: 3 }, { row: 2, col: 4 }];
    const transcript = [{ k: 'buy', i: 0 }, { k: 'buy', i: 0 }, { k: 'buy', i: 0 }, ...Array.from({ length: 5 }, () => ({ k: 'fight', place }))];
    const realSet = kv.set.bind(kv);
    kv.set = (async (key: string, ...args: unknown[]) => {
        if (key.startsWith('petgauntlet:lb:')) t.mock.timers.tick(1);
        return (realSet as (...values: unknown[]) => Promise<unknown>)(key, ...args);
    }) as typeof kv.set;
    try {
        const report = await post({ action: 'report', runToken, transcript });
        assert.equal(report.status, 200);
        assert.equal(report.body.ryo, 500);
        assert.equal(report.body.character.petGauntletRewardDate, '2026-12-27');
        assert.equal(report.body.character.petGauntletRewardCount, 1);
        assert.equal(report.body.character.petGauntletPremiumDate, '2026-12-27');
    } finally {
        kv.set = realSet;
    }
});

test('a lost payment acknowledgement cannot leave a paid run playable again', async () => {
    const start = await post({ action: 'start', drawMode: 'reveal' });
    const { runToken, weekKey } = start.body;
    const key = `petgauntlet:tok:${runToken}`;
    const transcript = [{ k: 'reroll' }];
    assert.equal((await post({ action: 'draw', runToken, transcript })).status, 200);
    const request = { action: 'report', runToken, transcript };
    const realCommit = kv.compareSetMany!.bind(kv);
    let closed = false;
    kv.compareSetMany = async operations => {
        const committed = await realCommit(operations);
        if (committed && operations.some(op => op.op === 'delete' && op.key === key)) {
            closed = true;
            throw new Error('Lost Gauntlet settlement acknowledgement');
        }
        return committed;
    };
    try {
        const lost = await post(request);
        assert.equal(lost.status, 200, 'the save read-back confirms the transaction');
        assert.equal(lost.body.character.redeemedPetGauntletRuns.length, 1);
    } finally {
        kv.compareSetMany = realCommit;
    }
    assert.ok(closed);
    const paid = await kv.get<Record<string, any>>(`save:${player}`);
    assert.ok(paid?.character.redeemedPetGauntletRuns.some((receipt: { token: string }) => receipt.token === runToken));
    assert.equal(await kv.get(key), null);
    const board = await kv.get(`petgauntlet:lb:${weekKey}`);
    assert.equal((await post({ action: 'start', drawMode: 'reveal', requestId: runToken })).status, 409);
    const draw = await post({ action: 'draw', runToken, transcript });
    assert.equal(draw.body.code, 'GAUNTLET_REPORT_EXPIRED');
    const recovered = await post(request);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.score, null);
    assert.equal(recovered.body._saveVersion, paid?._saveVersion);
    assert.deepEqual(await kv.get(`save:${player}`), paid);
    assert.deepEqual(await kv.get(`petgauntlet:lb:${weekKey}`), board);
});
