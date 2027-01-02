import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'weekly-boss-recovery-test-secret-32-bytes';

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const PLAYER = 'weeklyrecoveryplayer';
const WEEK_KEY = 'recovery-test-week';
const STARTED_AT = 1_900_000_000_000;
const RUN_ID = 'weekly-recovery-existing-run';
const BOSS_KEY = 'game:weekly-boss-state';
const SAVE_KEY = `save:${PLAYER}`;
const ACTIVE_KEY = `weekly-boss-active:${STARTED_AT}:${encodeURIComponent(PLAYER)}`;
const RUN_KEY = `weekly-boss-run:${RUN_ID}`;
const SESSION_KEY = `solo-pve:${RUN_ID}`;

let kv: typeof import('./_storage.js').kv;
let handler: Handler;
let issuePlayerToken: (name: string) => string | null;

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

function request(method: 'GET' | 'POST', options: {
    query?: Record<string, string>;
    body?: Record<string, unknown>;
} = {}) {
    return {
        method,
        query: options.query ?? {},
        body: options.body ?? {},
        headers: { 'x-player-token': issuePlayerToken(PLAYER) ?? '' },
        socket: { remoteAddress: '127.0.0.81' },
    } as never;
}

async function invoke(req: never): Promise<Out> {
    const out = response();
    await handler(req, out.res);
    return out.out;
}

function bossState() {
    return {
        weekKey: WEEK_KEY,
        aiId: 'ashen-dragon',
        bossName: 'Ashen Dragon',
        hpMax: 100_000,
        hpRemaining: 100_000,
        scaleFactor: 1,
        damageByPlayer: {},
        attemptsByPlayer: { [PLAYER]: 2 },
        startedAt: STARTED_AT,
        expiresAt: Date.now() + 60 * 60_000,
    };
}

function playerSave() {
    return { _saveVersion: 7, character: { name: PLAYER, level: 50, stamina: 100, maxStamina: 100 } };
}

before(async () => {
    ({ kv } = await import('./_storage.js'));
    ({ issuePlayerToken } = await import('./_auth.js'));
    handler = (await import('./weekly-boss.js')).default as unknown as Handler;
});

beforeEach(async () => {
    await kv.del(BOSS_KEY, SAVE_KEY, ACTIVE_KEY, RUN_KEY, SESSION_KEY);
    await kv.set(BOSS_KEY, bossState());
    await kv.set(SAVE_KEY, playerSave());
});

after(async () => {
    await kv.del(BOSS_KEY, SAVE_KEY, ACTIVE_KEY, RUN_KEY, SESSION_KEY);
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

test('the read-only recovery probe cannot mint a run, reserve an attempt, or debit stamina', async () => {
    const beforeBoss = await kv.get(BOSS_KEY);
    const beforeSave = await kv.get(SAVE_KEY);

    const out = await invoke(request('GET', {
        query: { recoverFight: '1', weekKey: WEEK_KEY },
    }));

    assert.equal(out.statusCode, 404);
    assert.equal(out.body?.code, 'weekly-boss-recovery-not-found');
    assert.deepEqual(await kv.get(BOSS_KEY), beforeBoss);
    assert.deepEqual(await kv.get(SAVE_KEY), beforeSave);
    assert.equal(await kv.get(ACTIVE_KEY), null);
    assert.equal(await kv.get(RUN_KEY), null);
    assert.equal(await kv.get(SESSION_KEY), null);
});

test('settlement replay returns original damage and the saved character without another debit',async()=>{
    await kv.set(RUN_KEY,{runId:RUN_ID,playerName:PLAYER,weekKey:WEEK_KEY,aiId:'ashen-dragon',bossStartedAt:STARTED_AT,initialBossHp:100_000,createdAt:STARTED_AT+1,settledAt:Date.now(),settledDamage:17127});
    const beforeSave=await kv.get(SAVE_KEY);
    const beforeBoss=await kv.get(BOSS_KEY);
    const replay=await invoke(request('POST',{body:{kind:'logFight',runId:RUN_ID}}));
    assert.equal(replay.statusCode,200);
    assert.equal(replay.body?.dealt,17127);
    assert.equal(replay.body?.alreadySettled,true);
    assert.equal(replay.body?._saveVersion,7);
    assert.deepEqual(await kv.get(SAVE_KEY),beforeSave);
    assert.deepEqual(await kv.get(BOSS_KEY),beforeBoss);
});

test('legacy weekly settlement replays recover damage from the terminal receipt',async()=>{
    await kv.set(RUN_KEY,{runId:RUN_ID,playerName:PLAYER,weekKey:WEEK_KEY,aiId:'ashen-dragon',bossStartedAt:STARTED_AT,initialBossHp:100_000,createdAt:STARTED_AT+1,settledAt:Date.now()});
    await kv.set(SESSION_KEY,{runtime:'solo-pve',schemaVersion:1,version:1,sessionId:RUN_ID,ownerSlug:PLAYER,status:'done',terminalEvidence:{receipt:{rewards:{damage:4321}}}});
    const replay=await invoke(request('POST',{body:{kind:'logFight',runId:RUN_ID}}));
    assert.equal(replay.statusCode,200);
    assert.equal(replay.body?.dealt,4321);
});

test('resumeFight refuses a missing accepted run without falling through to creation', async () => {
    const beforeBoss = await kv.get(BOSS_KEY);
    const beforeSave = await kv.get(SAVE_KEY);

    const out = await invoke(request('POST', {
        body: { kind: 'resumeFight', weekKey: WEEK_KEY, runId: RUN_ID },
    }));

    assert.equal(out.statusCode, 404);
    assert.equal(out.body?.code, 'weekly-boss-recovery-not-found');
    assert.deepEqual(await kv.get(BOSS_KEY), beforeBoss);
    assert.deepEqual(await kv.get(SAVE_KEY), beforeSave);
    assert.equal(await kv.get(ACTIVE_KEY), null);
    assert.equal(await kv.get(RUN_KEY), null);
    assert.equal(await kv.get(SESSION_KEY), null);
});

test('the probe replays an owned ready run without changing its durable records', async () => {
    const run = {
        runId: RUN_ID,
        playerName: PLAYER,
        weekKey: WEEK_KEY,
        aiId: 'ashen-dragon',
        bossStartedAt: STARTED_AT,
        initialBossHp: 100_000,
        createdAt: STARTED_AT + 1,
        startState: 'ready',
    };
    const session = {
        runtime: 'solo-pve',
        schemaVersion: 1,
        sessionId: RUN_ID,
        ownerSlug: PLAYER,
        version: 1,
        status: 'active',
        encounter: {
            kind: 'weekly-boss',
            id: WEEK_KEY,
            sourceId: 'ashen-dragon',
            bindingId: RUN_ID,
            metadata: { weekKey: WEEK_KEY, bossStartedAt: STARTED_AT },
        },
    };
    await kv.set(ACTIVE_KEY, RUN_ID);
    await kv.set(RUN_KEY, run);
    await kv.set(SESSION_KEY, session);

    const beforeBoss = await kv.get(BOSS_KEY);
    const beforeSave = await kv.get(SAVE_KEY);
    const out = await invoke(request('GET', {
        query: { recoverFight: '1', weekKey: WEEK_KEY },
    }));

    assert.equal(out.statusCode, 200);
    assert.equal(out.body?.replayed, true);
    assert.equal(out.body?.runId, RUN_ID);
    assert.deepEqual(out.body?.session, session);
    assert.deepEqual(await kv.get(BOSS_KEY), beforeBoss);
    assert.deepEqual(await kv.get(SAVE_KEY), beforeSave);
    assert.deepEqual(await kv.get(RUN_KEY), run);
    assert.deepEqual(await kv.get(SESSION_KEY), session);
});

test('a prepared accepted run is discovered read-only, then finalized exactly once by resumeFight', async () => {
    const run = {
        runId: RUN_ID,
        playerName: PLAYER,
        weekKey: WEEK_KEY,
        aiId: 'ashen-dragon',
        bossStartedAt: STARTED_AT,
        initialBossHp: 100_000,
        createdAt: STARTED_AT + 1,
        startState: 'prepared',
    };
    const session = {
        runtime: 'solo-pve',
        schemaVersion: 1,
        sessionId: RUN_ID,
        ownerSlug: PLAYER,
        version: 1,
        status: 'active',
        player: { stamina: 100 },
        encounter: {
            kind: 'weekly-boss',
            id: WEEK_KEY,
            sourceId: 'ashen-dragon',
            bindingId: RUN_ID,
            metadata: { weekKey: WEEK_KEY, bossStartedAt: STARTED_AT },
        },
    };
    await kv.set(ACTIVE_KEY, RUN_ID);
    await kv.set(RUN_KEY, run);
    await kv.set(SESSION_KEY, session);

    const beforeBoss = await kv.get(BOSS_KEY);
    const beforeSave = await kv.get(SAVE_KEY);
    const probe = await invoke(request('GET', {
        query: { recoverFight: '1', weekKey: WEEK_KEY },
    }));
    assert.equal(probe.statusCode, 409);
    assert.equal(probe.body?.code, 'weekly-boss-recovery-needs-finalization');
    assert.equal(probe.body?.runId, RUN_ID);
    assert.deepEqual(await kv.get(BOSS_KEY), beforeBoss, 'discovery cannot reserve the pending attempt');
    assert.deepEqual(await kv.get(SAVE_KEY), beforeSave, 'discovery cannot debit the pending stamina');
    assert.deepEqual(await kv.get(RUN_KEY), run);
    assert.deepEqual(await kv.get(SESSION_KEY), session);

    const resumed = await invoke(request('POST', {
        body: { kind: 'resumeFight', weekKey: WEEK_KEY, runId: RUN_ID },
    }));
    assert.equal(resumed.statusCode, 200);
    assert.equal(resumed.body?.runId, RUN_ID);
    assert.equal((resumed.body?.character as Record<string, unknown>)?.stamina, 80);
    const storedBoss = await kv.get<{ attemptsByPlayer?: Record<string, number>; attemptRunReceipts?: Record<string, string> }>(BOSS_KEY);
    const storedSave = await kv.get<{ character?: Record<string, unknown> }>(SAVE_KEY);
    assert.equal(storedBoss?.attemptsByPlayer?.[PLAYER], 3);
    assert.equal(storedBoss?.attemptRunReceipts?.[RUN_ID], PLAYER);
    assert.equal(storedSave?.character?.stamina, 80);
    assert.equal((await kv.get<Record<string, unknown>>(RUN_KEY))?.startState, 'ready');
    assert.deepEqual(await kv.keys('weekly-boss-run:*'), [RUN_KEY], 'resume must not mint a replacement run ID');

    const afterFirstBoss = await kv.get(BOSS_KEY);
    const afterFirstSave = await kv.get(SAVE_KEY);
    const replay = await invoke(request('POST', {
        body: { kind: 'resumeFight', weekKey: WEEK_KEY, runId: RUN_ID },
    }));
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.body?.replayed, true);
    assert.deepEqual(await kv.get(BOSS_KEY), afterFirstBoss, 'resume replay cannot reserve another attempt');
    assert.deepEqual(await kv.get(SAVE_KEY), afterFirstSave, 'resume replay cannot debit stamina twice');
});

async function seedFinishedFight() {
    const { createSoloPveSession } = await import('./solo-pve/_session.js');
    const { damageCombatHealth } = await import('./combat-core/health.js');
    const { executeSoloPveAction } = await import('./solo-pve/_action-service.js');
    const fighter = { name: PLAYER, pos: 62, hp: 100, maxHp: 100, chakra: 100, maxChakra: 100,
        stamina: 100, maxStamina: 100, shield: 0, statuses: [], character: { level: 50, jutsu: [], pvpItems: [] } };
    const session = createSoloPveSession({ sessionId: RUN_ID, ownerSlug: PLAYER, now: Date.now(),
        player: fighter, enemy: { ...fighter, name: 'Boss', pos: 63 }, weeklyBossRoundBudget: 20,
        encounter: { kind: 'weekly-boss', id: WEEK_KEY, sourceId: 'ashen-dragon', bindingId: RUN_ID,
            metadata: { weekKey: WEEK_KEY, bossStartedAt: STARTED_AT } } });
    session.enemy = damageCombatHealth(session.enemy, 9_000_000);
    await kv.set(SESSION_KEY, session);
    await kv.set(RUN_KEY, { runId: RUN_ID, playerName: PLAYER, weekKey: WEEK_KEY, aiId: 'ashen-dragon',
        bossStartedAt: STARTED_AT, initialBossHp: 100, createdAt: Date.now(), startState: 'ready' });
    const ended = await executeSoloPveAction({ sessionId: RUN_ID, ownerSlug: PLAYER, expectedVersion: 1,
        moveToken: 'weekly-unlimited-abandon', action: { type: 'abandon' } });
    assert.equal(ended.status, 200);
}

test('settlement banks uncapped weekly damage once without exhausting the active event', async () => {
    await seedFinishedFight();
    const first = await invoke(request('POST', { body: { kind: 'logFight', runId: RUN_ID, damage: 1 } }));
    assert.equal(first.statusCode, 200, JSON.stringify(first.body));
    assert.equal(first.body?.dealt, 9_000_000, 'client damage and initial HP do not cap the sealed counter');
    assert.equal((first.body?.boss as Record<string, unknown>).healthMode, 'unlimited');
    const saved = await kv.get(SAVE_KEY);
    const replay = await invoke(request('POST', { body: { kind: 'logFight', runId: RUN_ID } }));
    assert.equal(replay.body?.dealt, 9_000_000);
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    const boss = await kv.get<{ damageByPlayer: Record<string, number>; attemptsByPlayer: Record<string, number> }>(BOSS_KEY);
    assert.equal(boss?.damageByPlayer[PLAYER], 9_000_000);
    assert.equal(boss?.attemptsByPlayer[PLAYER], 2);
    const feed = await kv.get<Array<{ type: string }>>('game:announcements');
    assert.ok(!feed?.some(post => post.type === 'weekly_boss_broken'));
});


const closeEvent = (details: Record<string, unknown> = {}) => kv.set(BOSS_KEY, {
    ...bossState(), expiresAt: Date.now() - 1_000, rewardsDistributed: true, ...details,
});
const submitResult = () => invoke(request('POST', { body: { kind: 'logFight', runId: RUN_ID } }));

test('a lost confirmation after despawn reads the paid result without adding damage or spending again', async () => {
    await seedFinishedFight();
    const first = await submitResult();
    assert.equal(first.statusCode, 200);
    const before = await kv.get<Record<string, unknown>>(BOSS_KEY);
    await closeEvent({ ...before, expiresAt: Date.now() - 1_000, rewardsDistributed: true });
    const saved = await kv.get(SAVE_KEY);
    const closed = await kv.get(BOSS_KEY);
    const result = await submitResult();
    assert.equal(result.statusCode, 200);
    assert.equal(result.body?.alreadySettled, true);
    assert.equal(result.body?.runId, RUN_ID);
    assert.equal(result.body?.dealt, first.body?.dealt);
    assert.equal(result.body?.closed, true);
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
});

test('a score already banked before despawn can finish its interrupted save once', async () => {
    await seedFinishedFight();
    await closeEvent({
        damageByPlayer: { [PLAYER]: 9_000_000 }, bankedRunDamage: { [RUN_ID]: 9_000_000 },
    });
    const closed = await kv.get(BOSS_KEY);
    const result = await submitResult();
    assert.equal(result.statusCode, 200);
    assert.equal(result.body?.dealt, 9_000_000);
    assert.equal(result.body?.closed, true);
    const saved = await kv.get(SAVE_KEY);
    assert.ok((await kv.get<{ settledAt?: number }>(RUN_KEY))?.settledAt);
    const again = await submitResult();
    assert.equal(again.body?.alreadySettled, true);
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
});

test('a new score after despawn stays closed and its reply contains only public boss information', async () => {
    await seedFinishedFight();
    await closeEvent({ bankedRunDamage: { unrelated: 12 }, attemptRunReceipts: { unrelated: PLAYER } });
    const closed = await kv.get(BOSS_KEY);
    const saved = await kv.get(SAVE_KEY);
    const result = await submitResult();
    assert.equal(result.statusCode, 409);
    assert.equal(result.body?.code, 'weekly-boss-score-expired');
    assert.equal(result.body?.runId, RUN_ID);
    const publicBoss = result.body?.boss as Record<string, unknown>;
    assert.equal(publicBoss.healthMode, 'unlimited');
    assert.equal(publicBoss.hpMax, null);
    assert.equal(publicBoss.bankedRunDamage, undefined);
    assert.equal(publicBoss.attemptRunReceipts, undefined);
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
});

test('the claim summary is readable once the automatic payout has finished', async () => {
    const entry = { name: PLAYER, dealt: 975, ryo: 110 };
    await closeEvent({ distributionSummary: [entry], creditedPlayers: [PLAYER] });
    const saved = await kv.get(SAVE_KEY);
    const reply = await invoke(request('POST', { body: { kind: 'claim', weekKey: WEEK_KEY } }));
    assert.equal(reply.statusCode, 200);
    assert.deepEqual(reply.body?.reward, entry);
    assert.equal((reply.body?.boss as Record<string, unknown>).healthMode, 'unlimited');
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
});

test('an already banked zero is final even when a later session reports a different number', async () => {
    await seedFinishedFight();
    await closeEvent({ bankedRunDamage: { [RUN_ID]: 0 } });
    const closed = await kv.get(BOSS_KEY);
    const result = await submitResult();
    assert.equal(result.statusCode, 200);
    assert.equal(result.body?.dealt, 0);
    assert.equal(result.body?.closed, true);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
    assert.equal((await submitResult()).body?.dealt, 0);
});

test('a different boss on the same week cannot be used to finish an interrupted save', async () => {
    await seedFinishedFight();
    await closeEvent({ aiId: 'different-boss', bankedRunDamage: { [RUN_ID]: 12 } });
    const saved = await kv.get(SAVE_KEY);
    const closed = await kv.get(BOSS_KEY);
    assert.equal((await submitResult()).statusCode, 409);
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
});

test('a closed boss cannot be started again even when the previous payout is complete', async () => {
    await closeEvent({ bankedRunDamage: { [RUN_ID]: 12 } });
    const closed = await kv.get(BOSS_KEY);
    const saved = await kv.get(SAVE_KEY);
    for (const kind of ['startFight', 'resumeFight']) {
        const reply = await invoke(request('POST', { body: { kind, weekKey: WEEK_KEY, runId: RUN_ID } }));
        assert.equal(reply.statusCode, 409);
        assert.equal((reply.body?.boss as Record<string, unknown>).bankedRunDamage, undefined);
    }
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
});

test('a reload after the event can discover a finished banked attempt without changing it', async () => {
    await seedFinishedFight();
    await kv.set(ACTIVE_KEY, RUN_ID);
    await closeEvent({ bankedRunDamage: { [RUN_ID]: 9_000_000 }, attemptsByPlayer: { [PLAYER]: 3 } });
    const keys = [SAVE_KEY, BOSS_KEY, ACTIVE_KEY, RUN_KEY, SESSION_KEY];
    const snapshot = () => Promise.all(keys.map(key => kv.get(key)));
    const before = await snapshot();
    const probe = () => invoke(request('GET', { query: { recoverFight: '1', weekKey: WEEK_KEY } }));
    const reply = await probe();
    assert.equal(reply.statusCode, 200);
    assert.equal(reply.body?.runId, RUN_ID);
    assert.equal((reply.body?.session as Record<string, unknown>).status, 'done');
    assert.deepEqual(await snapshot(), before);
    assert.equal((await submitResult()).statusCode, 200);
    assert.notEqual((await probe()).statusCode, 200);
});

test('the closed recovery probe cannot revive unbanked, live, prepared or mislabeled sessions', async () => {
    await seedFinishedFight();
    await kv.set(ACTIVE_KEY, RUN_ID);
    const completed = await kv.get<Record<string, unknown>>(SESSION_KEY);
    const run = await kv.get<Record<string, unknown>>(RUN_KEY);
    const saved = await kv.get(SAVE_KEY);
    await closeEvent();
    const probe = () => invoke(request('GET', { query: { recoverFight: '1', weekKey: WEEK_KEY } }));
    assert.equal((await probe()).statusCode, 409);
    await closeEvent({ bankedRunDamage: { [RUN_ID]: 0 } });
    const closed = await kv.get(BOSS_KEY);
    for (const change of [{ status: 'active' }, { ownerSlug: 'visitor' }, { sessionId: 'other' }, { terminalEvidence: null }]) {
        await kv.set(SESSION_KEY, { ...completed, ...change });
        assert.equal((await probe()).statusCode, 409);
    }
    await kv.set(SESSION_KEY, completed);
    await kv.set(RUN_KEY, { ...run, startState: 'prepared' });
    assert.equal((await probe()).body?.code, 'weekly-boss-recovery-stale');
    assert.deepEqual(await kv.get(SAVE_KEY), saved);
    assert.deepEqual(await kv.get(BOSS_KEY), closed);
});
