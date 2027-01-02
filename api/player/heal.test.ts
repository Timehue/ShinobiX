import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'heal-handler-test-session-secret-32-bytes';

type Handler = (req: never, res: never) => Promise<unknown>;
type ResponseOut = { statusCode: number; body?: Record<string, unknown> };
let handler: Handler;
let kv: typeof import('../_storage.js').kv;
let onlineStore: typeof import('../_realtime/online-store.js').onlineStore;
let token = '';
let healerToken = '';
let admissionAt = 0;
const PLAYER = 'hospitalpayer';
const SAVE_KEY = `save:${PLAYER}`;
const HEALER = 'receiptmedic';
const TARGET = 'receiptpatient';

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ onlineStore } = await import('../_realtime/online-store.js'));
    const auth = await import('../_auth.js');
    token = auth.issuePlayerToken(PLAYER)!;
    healerToken = auth.issuePlayerToken(HEALER)!;
    handler = (await import('./heal.js')).default as unknown as Handler;
});

beforeEach(async () => {
    onlineStore.remove(TARGET);
    admissionAt = Date.now();
    await kv.set(SAVE_KEY, {
        _saveVersion: 1,
        character: {
            name: PLAYER,
            level: 100,
            profession: 'vanguard',
            ryo: 10_000,
            hp: 1,
            maxHp: 100,
            chakra: 1,
            maxChakra: 100,
            stamina: 1,
            maxStamina: 100,
            hospitalized: true,
            hospitalizedAt: admissionAt,
            hospitalizedUntil: Date.now() + 60_000,
        },
    });
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

function request() {
    return {
        method: 'POST',
        body: { targetName: PLAYER, paySkip: true, hospitalizedAt: admissionAt },
        headers: { 'content-type': 'application/json', 'x-player-token': token },
        socket: { remoteAddress: '127.0.0.1' },
    } as never;
}

function response() {
    const out: ResponseOut = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

test('concurrent paid discharge debits exactly once', { concurrency: false }, async () => {
    const a = response();
    const b = response();
    await Promise.all([handler(request(), a.res), handler(request(), b.res)]);
    assert.deepEqual([a.out.statusCode, b.out.statusCode].sort(), [200, 200]);
    const charges = [Number(a.out.body?.chargedRyo ?? 0), Number(b.out.body?.chargedRyo ?? 0)].sort((x, y) => x - y);
    assert.deepEqual(charges, [0, 2_500]);
    const stored = await kv.get<{ character?: { ryo?: number; hospitalized?: boolean } }>(SAVE_KEY);
    assert.equal(stored?.character?.ryo, 7_500);
    assert.equal(stored?.character?.hospitalized, false);
    assert.equal(a.out.body?._saveVersion, 2);
    assert.equal(b.out.body?._saveVersion, 2);
    for (const result of [a.out.body, b.out.body]) {
        const character = result?.character as { ryo?: number; hospitalized?: boolean };
        assert.equal(character.ryo, 7_500);
        assert.equal(character.hospitalized, false);
    }
});

test('low-level paid discharge charges the level-scaled amount', { concurrency: false }, async () => {
    const save = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
    await kv.set(SAVE_KEY, {
        ...save,
        character: { ...(save.character as Record<string, unknown>), level: 3, ryo: 100 },
    });

    const result = response();
    await handler(request(), result.res);

    assert.equal(result.out.statusCode, 200);
    assert.equal(result.out.body?.chargedRyo, 75);
    const stored = await kv.get<{ character?: { ryo?: number } }>(SAVE_KEY);
    assert.equal(stored?.character?.ryo, 25);
});

test('a delayed discharge cannot charge or clear a later admission', { concurrency: false }, async () => {
    const first = response();
    await handler(request(), first.res);
    assert.equal(first.out.body?.chargedRyo, 2500);
    const discharged = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
    const nextAdmission = {
        ...discharged, _saveVersion: 3,
        character: { ...(discharged.character as Record<string, unknown>), hp: 0, hospitalized: true, hospitalizedAt: admissionAt + 1, hospitalizedUntil: Date.now() + 60_000 },
    };
    await kv.set(SAVE_KEY, nextAdmission);
    const delayed = response();
    await handler(request(), delayed.res);
    assert.equal(delayed.out.statusCode, 409);
    assert.equal(delayed.out.body?.reason, 'hospital-admission-changed');
    assert.deepEqual(await kv.get(SAVE_KEY), nextAdmission, 'neither payment nor treatment touches the new stay');
});

test('missing admission proof asks an older client to refresh without charging', { concurrency: false }, async () => {
    const original = await kv.get(SAVE_KEY);
    const req = request() as unknown as { body: Record<string, unknown> };
    delete req.body.hospitalizedAt;
    const out = response();
    await handler(req as never, out.res);
    assert.equal(out.out.statusCode, 409);
    assert.match(String(out.out.body?.error), /Refresh/);
    assert.deepEqual(await kv.get(SAVE_KEY), original);
});

test('insufficient funds and a failed save write do not debit or discharge', { concurrency: false }, async () => {
    const save = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
    const poor = { ...save, character: { ...(save.character as Record<string, unknown>), ryo: 100 } };
    await kv.set(SAVE_KEY, poor);
    const refused = response();
    await handler(request(), refused.res);
    assert.equal(refused.out.statusCode, 402);
    assert.deepEqual(await kv.get(SAVE_KEY), poor);

    await kv.set(SAVE_KEY, save);
    // The discharge commits with an exact compare-and-set; this one fails
    // without committing (its read-back finds the save unchanged).
    const originalCompareSet = kv.compareSet;
    kv.compareSet = (async (key: string, ...args: unknown[]) => {
        if (key === SAVE_KEY) throw new Error('injected recovery write failure');
        return (originalCompareSet as Function).call(kv, key, ...args);
    }) as typeof kv.compareSet;
    try {
        const failed = response();
        await handler(request(), failed.res);
        assert.equal(failed.out.statusCode, 500);
        assert.deepEqual(await kv.get(SAVE_KEY), save);
    } finally { kv.compareSet = originalCompareSet; }
    const retry = response();
    await handler(request(), retry.res);
    assert.equal(retry.out.body?.chargedRyo, 2500);
});

test('a lost discharge response can be retried without another charge or healing write', { concurrency: false }, async () => {
    await handler(request(), response().res); // response never reaches the browser
    const committed = await kv.get(SAVE_KEY);
    const retry = response();
    await handler(request(), retry.res);
    assert.equal(retry.out.statusCode, 200);
    assert.equal(retry.out.body?.alreadyDischarged, true);
    assert.equal(retry.out.body?.chargedRyo, 0);
    assert.deepEqual(await kv.get(SAVE_KEY), committed);
});

test('free and healer discharge also reject a previous admission stamp', { concurrency: false }, async () => {
    const save = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
    for (const profession of ['vanguard', 'healer']) {
        const current = { ...save, character: { ...(save.character as Record<string, unknown>), profession, hospitalizedAt: admissionAt + 1, hospitalizedUntil: Date.now() - 1 } };
        await kv.set(SAVE_KEY, current);
        const req = request() as unknown as { body: Record<string, unknown> };
        req.body.paySkip = false;
        const out = response();
        await handler(req as never, out.res);
        assert.equal(out.out.statusCode, 409);
        assert.deepEqual(await kv.get(SAVE_KEY), current);
    }
});

test('an explicitly observed legacy zero stamp can discharge a legacy stay', { concurrency: false }, async () => {
    const save = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
    const character: Record<string, unknown> = { ...(save.character as Record<string, unknown>), hospitalizedUntil: Date.now() - 1 };
    delete character.hospitalizedAt;
    await kv.set(SAVE_KEY, { ...save, character });
    const req = request() as unknown as { body: Record<string, unknown> };
    req.body.hospitalizedAt = 0;
    const out = response();
    await handler(req as never, out.res);
    assert.equal(out.out.statusCode, 200);
    assert.equal(out.out.body?.chargedRyo, 0);
});

test('self top-up returns the version that was actually persisted', { concurrency: false }, async () => {
    await kv.set(SAVE_KEY, {
        _saveVersion: 7,
        character: {
            name: PLAYER,
            profession: 'healer',
            ryo: 10_000,
            hp: 10,
            maxHp: 100,
            chakra: 10,
            maxChakra: 100,
            stamina: 10,
            maxStamina: 100,
            hospitalized: false,
        },
    });
    const req = request() as unknown as { body: Record<string, unknown> };
    req.body = { targetName: PLAYER, topUp: true };
    const out = response();
    await handler(req as never, out.res);
    assert.equal(out.out.statusCode, 200);
    assert.equal(out.out.body?._saveVersion, 8);
    const stored = await kv.get<Record<string, unknown>>(SAVE_KEY);
    assert.equal(stored?._saveVersion, 8);
});

test('active-battle rejection does not reserve the target heal cooldown', { concurrency: false }, async () => {
    await kv.set(`save:${HEALER}`, {
        _saveVersion: 1,
        character: { name: HEALER, profession: 'healer', professionXp: 0, village: 'Ember Village', chakra: 100 },
    });
    await kv.set(`save:${TARGET}`, {
        _saveVersion: 1,
        character: {
            name: TARGET,
            village: 'Ember Village',
            hp: 20,
            maxHp: 100,
            chakra: 5,
            maxChakra: 80,
            stamina: 5,
            maxStamina: 70,
            hospitalized: true,
            hospitalizedAt: Date.now(),
            hospitalizedUntil: Date.now() + 60_000,
        },
    });
    onlineStore.upsert({ name: TARGET, sector: 1 } as never);
    onlineStore.setInBattle(TARGET, true); // server-owned (F01): what a fight host sets at start
    const req = {
        method: 'POST',
        body: { healerName: HEALER, targetName: TARGET, requestId: 'heal_active_battle_0001' },
        headers: { 'content-type': 'application/json', 'x-player-token': healerToken },
        socket: { remoteAddress: '127.0.0.1' },
    } as never;
    const out = response();
    await handler(req, out.res);
    assert.equal(out.out.statusCode, 409);
    assert.equal(await kv.get(`heal:lastHealedAt:${TARGET}`), null);
});

test('cross-player heal request is receipt-backed and idempotent', { concurrency: false }, async () => {
    await kv.set(`save:${HEALER}`, {
        _saveVersion: 1,
        character: {
            name: HEALER,
            profession: 'healer',
            professionXp: 0,
            professionRank: 1,
            village: 'Ember Village',
            chakra: 100,
        },
    });
    await kv.set(`save:${TARGET}`, {
        _saveVersion: 1,
        character: {
            name: TARGET,
            profession: 'vanguard',
            village: 'Ember Village',
            hp: 20,
            maxHp: 100,
            chakra: 5,
            maxChakra: 80,
            stamina: 5,
            maxStamina: 70,
            hospitalized: true,
            hospitalizedAt: Date.now(),
            hospitalizedUntil: Date.now() + 60_000,
        },
    });
    const req = {
        method: 'POST',
        body: { healerName: HEALER, targetName: TARGET, requestId: 'heal_receipt_test_000001' },
        headers: { 'content-type': 'application/json', 'x-player-token': healerToken },
        socket: { remoteAddress: '127.0.0.1' },
    } as never;

    const first = response();
    const replay = response();
    await handler(req, first.res);
    await handler(req, replay.res);
    assert.equal(first.out.statusCode, 200);
    assert.equal(replay.out.statusCode, 200);
    assert.equal(replay.out.body?.replayed, true);

    const healer = await kv.get<{ character: { chakra: number; professionXp: number; serverSettlementReceipts: unknown[] } }>(`save:${HEALER}`);
    const target = await kv.get<{ character: { hp: number; hospitalized: boolean; serverSettlementReceipts: unknown[] } }>(`save:${TARGET}`);
    assert.equal(healer?.character.chakra, 80);
    // 80% restored x HEALER_HEAL_XP_MULT 2 = 160, x 1.5 raid assist = 240.
    assert.equal(healer?.character.professionXp, 240);
    assert.equal(healer?.character.serverSettlementReceipts.length, 1);
    assert.equal(target?.character.hp, 100);
    assert.equal(target?.character.hospitalized, false);
    assert.equal(target?.character.serverSettlementReceipts.length, 1);
    const storedHealer = await kv.get<{ _saveVersion: number }>(`save:${HEALER}`);
    assert.equal(replay.out.body?._saveVersion, storedHealer?._saveVersion);
});

/** A hospitalized patient missing 80 HP: a rank-1 heal costs 20 chakra and pays 240 XP (raid assist). */
async function seedPatient(hospitalizedAt = Date.now()): Promise<void> {
    await kv.del(`heal:lastHealedAt:${TARGET}`); // the per-target cooldown an earlier heal left
    await kv.set(`save:${TARGET}`, {
        _saveVersion: 1,
        character: {
            name: TARGET, profession: 'vanguard', village: 'Ember Village',
            hp: 20, maxHp: 100, chakra: 5, maxChakra: 80, stamina: 5, maxStamina: 70,
            hospitalized: true, hospitalizedAt, hospitalizedUntil: Date.now() + 60_000,
        },
    });
}

function crossHealRequest(requestId: string) {
    return {
        method: 'POST',
        body: { healerName: HEALER, targetName: TARGET, requestId },
        headers: { 'content-type': 'application/json', 'x-player-token': healerToken },
        socket: { remoteAddress: '127.0.0.1' },
    } as never;
}

test('a cross-player heal keeps the healer\'s idle recovery and pays from the recovered chakra', { concurrency: false }, async () => {
    // The raw healer write fenced the regeneration cursor: every point of HP,
    // chakra and stamina the healer had recovered since their last save was
    // gone the moment they healed someone.
    const at = Date.now() - 30_000;
    await kv.set(`save:${HEALER}`, {
        _saveVersion: 1, _saveAt: at, _regenAt: at,
        character: {
            name: HEALER, profession: 'healer', professionXp: 0, professionRank: 1, village: 'Ember Village',
            hp: 10, maxHp: 100, chakra: 40, maxChakra: 100, stamina: 0, maxStamina: 100,
        },
    });
    await seedPatient();
    const out = response();
    await handler(crossHealRequest('heal_regen_test_0000001'), out.res);
    assert.equal(out.out.statusCode, 200, JSON.stringify(out.out.body));
    const healer = (await kv.get<{ character: Record<string, number> }>(`save:${HEALER}`))!.character;
    assert.ok(healer.hp >= 40, `hp ${healer.hp} lost the idle recovery`);
    assert.ok(healer.stamina >= 30, `stamina ${healer.stamina} lost the idle recovery`);
    assert.ok(healer.chakra >= 50, `chakra ${healer.chakra}: the 20-chakra cost comes out of the recovered pool`);
    assert.equal(healer.professionXp, 240);
});

test('heal XP is doubled before the rank and assist bonuses (2026-10 rebalance, HEALER_HEAL_XP_MULT)', { concurrency: false }, async () => {
    // Hospitalized 11 minutes ago: outside the 10-minute raid-assist window, so
    // the rank-1 heal pays the doubled base alone, 80% restored x 2 = 160 (was 80).
    await kv.set(`save:${HEALER}`, {
        _saveVersion: 1,
        character: { name: HEALER, profession: 'healer', professionXp: 0, professionRank: 1, village: 'Ember Village', chakra: 100 },
    });
    await seedPatient(Date.now() - 11 * 60_000);
    const out = response();
    await handler(crossHealRequest('heal_doubled_xp_000001'), out.res);
    assert.equal(out.out.statusCode, 200, JSON.stringify(out.out.body));
    assert.equal((await kv.get<{ character: { professionXp: number } }>(`save:${HEALER}`))?.character.professionXp, 160);
});

test('a target outside the hospital who recovered to full by settlement costs the healer nothing', { concurrency: false }, async () => {
    // A rank-10 Healer may heal an injured player anywhere. The stored save
    // still says 70/100, but 30 s of idle recovery has filled it: the heal
    // would cost chakra and mend nothing.
    await kv.set(`save:${HEALER}`, {
        _saveVersion: 1,
        character: { name: HEALER, profession: 'healer', professionXp: 10_000_000, village: 'Ember Village', chakra: 100, maxChakra: 100 },
    });
    await kv.del(`heal:lastHealedAt:${TARGET}`);
    const at = Date.now() - 30_000;
    await kv.set(`save:${TARGET}`, {
        _saveVersion: 1, _saveAt: at, _regenAt: at,
        character: { name: TARGET, profession: 'vanguard', village: 'Ember Village', hp: 70, maxHp: 100, chakra: 5, maxChakra: 80, stamina: 5, maxStamina: 70 },
    });
    const out = response();
    await handler(crossHealRequest('heal_full_target_000001'), out.res);
    assert.equal(out.out.statusCode, 409, JSON.stringify(out.out.body));
    assert.match(String(out.out.body?.error), /Target state changed/);
    assert.equal((await kv.get<{ character: { chakra: number } }>(`save:${HEALER}`))?.character.chakra, 100, 'no chakra was spent');
});

test('a heal whose target write fails after the healer paid resumes on retry without charging twice', { concurrency: false }, async () => {
    await kv.set(`save:${HEALER}`, {
        _saveVersion: 1,
        character: { name: HEALER, profession: 'healer', professionXp: 0, professionRank: 1, village: 'Ember Village', chakra: 100 },
    });
    await seedPatient();
    const requestId = 'heal_partial_test_000001';
    // Saves commit through mutatePlayerSaves' compare-and-set; the healer
    // commits first, then the patient's write fails once.
    const original = kv.compareSet;
    let failPatientOnce = true;
    kv.compareSet = async (key, expected, value, options) => {
        if (failPatientOnce && key === `save:${TARGET}`) { failPatientOnce = false; throw new Error('patient-write-down'); }
        return original.call(kv, key, expected, value, options);
    };
    const failed = response();
    try {
        await handler(crossHealRequest(requestId), failed.res);
    } finally {
        kv.compareSet = original;
    }
    assert.equal(failed.out.statusCode, 500, JSON.stringify(failed.out.body));
    const { crossHealTransaction } = await import('./_cross-heal-settlement.js');
    const { getDurableSettlement } = await import('../_durable-settlement.js');
    const { transactionId } = crossHealTransaction(requestId, HEALER, TARGET);
    assert.equal((await getDurableSettlement(transactionId, { kv }))?.state, 'reconciliation-required');
    assert.equal((await kv.get<{ character: { chakra: number } }>(`save:${HEALER}`))?.character.chakra, 80, 'the healer paid');
    assert.equal((await kv.get<{ character: { hospitalized: boolean } }>(`save:${TARGET}`))?.character.hospitalized, true);

    const resumed = response();
    await handler(crossHealRequest(requestId), resumed.res);
    assert.equal(resumed.out.statusCode, 200, JSON.stringify(resumed.out.body));
    assert.equal(resumed.out.body?.replayed, true);
    const healer = await kv.get<{ character: { chakra: number; professionXp: number } }>(`save:${HEALER}`);
    const target = await kv.get<{ character: { hp: number; hospitalized: boolean } }>(`save:${TARGET}`);
    assert.equal(healer?.character.chakra, 80, 'charged once');
    assert.equal(healer?.character.professionXp, 240, 'XP paid once');
    assert.equal(target?.character.hp, 100);
    assert.equal(target?.character.hospitalized, false);
    assert.equal((await getDurableSettlement(transactionId, { kv }))?.state, 'completed');
});

test('a field heal charges and rewards only HP still missing after idle recovery', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const healerKey = `save:${HEALER}`;
    const targetKey = `save:${TARGET}`;
    await kv.set(healerKey, {
        _saveVersion: 1,
        character: { name: HEALER, profession: 'healer', professionXp: 10_000_000, village: 'Ember Village', chakra: 100, maxChakra: 100 },
    });
    await kv.del(`heal:lastHealedAt:${TARGET}`);
    const at = Date.now() - 30_000;
    await kv.set(targetKey, {
        _saveVersion: 1, _saveAt: at, _regenAt: at,
        character: { name: TARGET, profession: 'vanguard', village: 'Ember Village', hp: 20, maxHp: 100, chakra: 5, maxChakra: 80, stamina: 5, maxStamina: 70 },
    });
    const id = 'heal_partial_regen_00001';
    const first = response();
    await handler(crossHealRequest(id), first.res);
    assert.equal(first.out.statusCode, 200, JSON.stringify(first.out.body));
    // Idle recovery mended 30 of the original 80 missing HP. At rank ten
    // the remaining 50 cost ceil(50 x .25) and earn 50 x 2 x 1.5 XP.
    assert.equal(first.out.body?.chakraCost, 13);
    assert.equal(first.out.body?.xpGained, 150);
    assert.equal((await kv.get<{ character: { chakra: number } }>(healerKey))?.character.chakra, 87);
    assert.equal((await kv.get<{ character: { hp: number } }>(targetKey))?.character.hp, 100);
    const { crossHealTransaction } = await import('./_cross-heal-settlement.js');
    const { getDurableSettlement } = await import('../_durable-settlement.js');
    const { transactionId } = crossHealTransaction(id, HEALER, TARGET);
    assert.equal((await getDurableSettlement(transactionId, { kv }))?.amount, 13);
    const retry = response();
    await handler(crossHealRequest(id), retry.res);
    assert.equal(retry.out.body?.replayed, true);
    assert.equal(retry.out.body?.chakraCost, 13);
    assert.equal(retry.out.body?.xpGained, 150);
    assert.equal((await kv.get<{ character: { chakra: number } }>(healerKey))?.character.chakra, 87);
});

for (const event of ['battle', 'readmission', 'replacement'] as const) {
    test(`a late ${event} cannot leave a stale healer payment or erase a newer cooldown`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
        const key = `heal:lastHealedAt:${TARGET}`;
        const healer = { _saveVersion: 1, character: { name: HEALER, profession: 'healer', professionXp: 0,
            village: 'Ember Village', chakra: event === 'replacement' ? 0 : 100 } };
        await kv.set(`save:${HEALER}`, healer);
        await seedPatient(Date.now() - 5_000);
        const targetKey = `save:${TARGET}`;
        const previous = await kv.get<{ character: Record<string, unknown> }>(targetKey);
        assert.ok(previous);
        const expected = event === 'readmission'
            ? { ...previous, _saveVersion: 2, character: { ...previous.character, hospitalizedAt: Date.now() } }
            : previous;
        const newer = { at: Date.now(), by: 'secondmedic', transactionId: 'newer-treatment' };
        const { set, get } = kv;
        kv.set = async (...args) => {
            const result = await set.call(kv, ...args);
            if (args[0] === key && result) {
                if (event === 'battle') {
                    onlineStore.upsert({ name: TARGET, sector: 1 } as never);
                    onlineStore.setInBattle(TARGET, true);
                }
                if (event === 'readmission') await set.call(kv, targetKey, expected);
            }
            return result;
        };
        if (event === 'replacement') {
            kv.get = (async (target: string) => {
                const value = await get.call(kv, target);
                if (target === key && value) await set.call(kv, key, newer);
                return value;
            }) as typeof kv.get;
        }
        const reply = response();
        try {
            await handler(crossHealRequest(`heal_late_${event}_00001`), reply.res);
        } finally {
            Object.assign(kv, { set, get });
            onlineStore.remove(TARGET);
        }
        assert.equal(reply.out.statusCode, event === 'replacement' ? 400 : 409, JSON.stringify(reply.out.body));
        assert.deepEqual(await kv.get(key), event === 'replacement' ? newer : null);
        assert.deepEqual(await kv.get(targetKey), expected);
        assert.deepEqual(await kv.get(`save:${HEALER}`), healer);
    });
}

for (const backend of ['transactional', 'single-key'] as const) {
    test(`self-treatment spends its cooldown only with a saved recovery (${backend})`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
        const key = `heal:self:${PLAYER}`;
        await kv.del(key);
        const seed = { _saveVersion: 1, character: { name: PLAYER, profession: 'healer', hp: 10, maxHp: 100 } };
        await kv.set(SAVE_KEY, seed);
        const treat = async () => {
            const req = request() as unknown as { body: Record<string, unknown> };
            req.body = { targetName: PLAYER, topUp: true };
            const reply = response();
            await handler(req as never, reply.res);
            return reply.out;
        };
        const { compareSetMany, compareSet, get } = kv;
        if (backend === 'single-key') kv.compareSetMany = undefined;
        let landed = false;
        let loseRead = false;
        kv.compareSet = async (...args) => {
            if (args[0] !== SAVE_KEY) return compareSet.call(kv, ...args);
            if (!landed) throw new Error('save unavailable');
            loseRead = await compareSet.call(kv, ...args);
            throw new Error('lost treatment acknowledgement');
        };
        kv.get = (async (target: string) => {
            if (target === SAVE_KEY && loseRead) {
                loseRead = false;
                throw new Error('read-back failed');
            }
            return get.call(kv, target);
        }) as typeof kv.get;
        try {
            assert.equal((await treat()).statusCode, 500);
            assert.deepEqual(await kv.get(SAVE_KEY), seed);
            assert.equal(await kv.get(key), null, 'no cooldown for a failed save');
            landed = true;
            assert.equal((await treat()).statusCode, 500);
        } finally {
            Object.assign(kv, { compareSetMany, compareSet, get });
        }
        assert.equal((await kv.get<typeof seed>(SAVE_KEY))?.character.hp, 100);
        assert.equal((await kv.get<{ at: number }>(key))?.at, Date.now());
        await kv.set(SAVE_KEY, { ...seed, _saveVersion: 3 });
        assert.equal((await treat()).statusCode, 429);
        await kv.del(key);
    });
}

test('a top-up after full idle recovery does not consume a treatment', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const key = `heal:self:${PLAYER}`;
    await kv.del(key);
    const save = { _saveVersion: 5, _regenAt: Date.now() - 30_000,
        character: { name: PLAYER, profession: 'healer', hp: 95, maxHp: 100 } };
    await kv.set(SAVE_KEY, save);
    const req = request() as unknown as { body: Record<string, unknown> };
    req.body = { targetName: PLAYER, topUp: true };
    const reply = response();
    await handler(req as never, reply.res);
    assert.equal(reply.out.statusCode, 400);
    assert.match(String(reply.out.body?.error), /full HP/);
    assert.equal(await kv.get(key), null);
    assert.deepEqual(await kv.get(SAVE_KEY), save);
});

test('a field heal interrupted after payment waits out battle and resumes at the original price', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const healer = `save:${HEALER}`;
    const patient = `save:${TARGET}`;
    await kv.del(`heal:lastHealedAt:${TARGET}`);
    // Daily profession missions open at level 13. Start with an eligible
    // healer and no carried progress from the other treatment fixtures.
    await kv.del(`missions:daily:${HEALER}`);
    await kv.set(healer, {
        _saveVersion: 1, character: { name: HEALER, level: 60, profession: 'healer', professionRank: 10, professionXp: 10_000_000,
            village: 'Ember Village', chakra: 100, maxChakra: 100 },
    });
    const at = Date.now() - 30_000;
    const original = { _saveVersion: 1, _saveAt: at, _regenAt: at,
        character: { name: TARGET, village: 'Ember Village', hp: 20, maxHp: 100 } };
    await kv.set(patient, original);
    const retry = async () => {
        const result = response();
        await handler(crossHealRequest('heal_battle_retry_00001'), result.res);
        return result.out;
    };
    const { compareSet } = kv;
    kv.compareSet = async (...args) => {
        if (args[0] === patient) throw new Error('interrupted patient write');
        return compareSet.call(kv, ...args);
    };
    try {
        assert.equal((await retry()).statusCode, 500);
    } finally {
        kv.compareSet = compareSet;
    }
    const paid = await kv.get<{ character: { chakra: number } }>(healer);
    assert.equal(paid?.character.chakra, 87);
    onlineStore.upsert({ name: TARGET, sector: 1 } as never);
    onlineStore.setInBattle(TARGET, true);
    try {
        assert.equal((await retry()).statusCode, 409, 'no recovery during the fight');
        assert.deepEqual(await kv.get(patient), original);
        assert.deepEqual(await kv.get(healer), paid);
    } finally {
        onlineStore.remove(TARGET);
    }
    t.mock.timers.tick(10_000);
    const resumed = await retry();
    assert.equal(resumed.statusCode, 200);
    assert.equal(resumed.body?.replayed, true);
    assert.equal(resumed.body?.chakraCost, 13);
    assert.equal(resumed.body?.xpGained, 150);
    assert.deepEqual(await kv.get(healer), paid);
    assert.equal((await kv.get<typeof original>(patient))?.character.hp, 100);
    const { crossHealTransaction } = await import('./_cross-heal-settlement.js');
    const { transactionId } = crossHealTransaction('heal_battle_retry_00001', HEALER, TARGET);
    const reported = async () => {
        const daily = await kv.get<{ eventReceipts?: { id: string; kind: string }[] }>(`missions:daily:${HEALER}`);
        return (daily?.eventReceipts ?? []).filter(event => event.id === transactionId).map(event => event.kind).sort();
    };
    const events = ['healer-heal-count', 'healer-heal-unique'];
    assert.deepEqual(await reported(), events, 'the delivered treatment counts for both mission types');
    assert.equal((await retry()).statusCode, 200);
    assert.deepEqual(await reported(), events, 'a repeated receipt adds nothing');
    const board = await kv.get<{ missions: { progress: number }[] }>(`missions:daily:${HEALER}`);
    assert.ok(board?.missions.length);
    assert.ok(board.missions.every(m => m.progress === 1), 'each assigned heal mission advances once');
});

for (const interrupted of [false, true]) {
    test(`a ${interrupted ? 'paid but interrupted' : 'completed'} heal cannot discharge a later patient admission`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
        const key = `save:${TARGET}`;
        const signal = `heal-signal:${TARGET}`;
        const id = interrupted ? 'heal_ward_retry_00001' : 'heal_ward_repeat_00001';
        await kv.set(`save:${HEALER}`, {
            _saveVersion: 1, character: { name: HEALER, profession: 'healer', professionXp: 0,
                village: 'Ember Village', chakra: 100, maxChakra: 100 },
        });
        await seedPatient();
        const { compareSet } = kv;
        if (interrupted) kv.compareSet = async (...args) => {
            if (args[0] === key) throw new Error('interrupted hospital write');
            return compareSet.call(kv, ...args);
        };
        try {
            const first = response();
            await handler(crossHealRequest(id), first.res);
            assert.equal(first.out.statusCode, interrupted ? 500 : 200);
        } finally {
            kv.compareSet = compareSet;
        }
        const paid = await kv.get(`save:${HEALER}`);
        await kv.del(signal);
        t.mock.timers.tick(10_000);
        await seedPatient();
        const later = await kv.get(key);
        const repeated = response();
        await handler(crossHealRequest(id), repeated.res);
        assert.equal(repeated.out.statusCode, interrupted ? 409 : 200);
        assert.equal(await kv.get(signal), null, 'an earlier discharge must not trigger a new notification');
        assert.deepEqual(await kv.get(key), later);
        if (interrupted) {
            // The paid treatment belongs to the earlier stay and can never be
            // delivered, so the healer gets it back instead of staying charged.
            const healer = (await kv.get<{ character: Record<string, unknown> }>(`save:${HEALER}`))!.character;
            assert.equal(healer.chakra, 100);
            assert.equal(healer.professionXp, 0);
            const { crossHealTransaction } = await import('./_cross-heal-settlement.js');
            const { getDurableSettlement } = await import('../_durable-settlement.js');
            const { transactionId } = crossHealTransaction(id, HEALER, TARGET);
            assert.equal((await getDurableSettlement(transactionId, { kv }))?.state, 'refunded');
        } else {
            assert.deepEqual(await kv.get(`save:${HEALER}`), paid);
        }
    });
}

for (const journalFails of [false, true]) {
    test(`a paid heal the patient no longer needs is refunded once from the healer's receipt (journal write ${journalFails ? 'fails once' : 'succeeds'})`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
        const healerKey = `save:${HEALER}`;
        const patientKey = `save:${TARGET}`;
        const cooldownKey = `heal:lastHealedAt:${TARGET}`;
        const id = `heal_refund_stay_${journalFails ? 'journal' : 'plain'}_0001`;
        const { professionRankForXp } = await import('../missions/_progress.js');
        const { crossHealTransaction } = await import('./_cross-heal-settlement.js');
        const { durableSettlementKey, getDurableSettlement } = await import('../_durable-settlement.js');
        const { transactionId } = crossHealTransaction(id, HEALER, TARGET);
        const patientToken = (await import('../_auth.js')).issuePlayerToken(TARGET)!;
        // Headroom on both numbers, so a second refund would show.
        const startRank = professionRankForXp('healer', 1_000);
        await kv.set(healerKey, {
            _saveVersion: 1, character: { name: HEALER, profession: 'healer', professionXp: 1_000, professionRank: startRank,
                village: 'Ember Village', chakra: 100, maxChakra: 200 },
        });
        await kv.del(cooldownKey);
        const admittedAt = Date.now();
        await kv.set(patientKey, {
            _saveVersion: 1, character: { name: TARGET, profession: 'vanguard', village: 'Ember Village', level: 3, ryo: 1_000,
                hp: 20, maxHp: 100, hospitalized: true, hospitalizedAt: admittedAt, hospitalizedUntil: admittedAt + 60_000 },
        });
        const heal = async () => {
            const reply = response();
            await handler(crossHealRequest(id), reply.res);
            return reply.out;
        };
        const healerNow = async () => (await kv.get<{ character: Record<string, unknown> }>(healerKey))!.character;

        // The healer's write commits, the patient's does not.
        const { compareSet, set } = kv;
        kv.compareSet = async (...args) => {
            if (args[0] === patientKey) throw new Error('interrupted hospital write');
            return compareSet.call(kv, ...args);
        };
        try {
            assert.equal((await heal()).statusCode, 500);
        } finally {
            kv.compareSet = compareSet;
        }
        const paid = await healerNow();
        assert.equal(paid.chakra, 80, 'the healer paid');
        assert.ok(Number(paid.professionXp) > 1_000, 'and was credited');

        // The patient pays their own way out before the healer retries. The
        // clock stands still, so no idle recovery blurs the refunded amount.
        const discharge = response();
        await handler({
            method: 'POST',
            body: { targetName: TARGET, paySkip: true, hospitalizedAt: admittedAt },
            headers: { 'content-type': 'application/json', 'x-player-token': patientToken },
            socket: { remoteAddress: '127.0.0.1' },
        } as never, discharge.res);
        assert.equal(discharge.out.statusCode, 200, JSON.stringify(discharge.out.body));
        assert.equal(discharge.out.body?.chargedRyo, 75);
        const discharged = await kv.get(patientKey);

        if (journalFails) {
            let failed = false;
            kv.set = async (...args) => {
                if (!failed && args[0] === durableSettlementKey(transactionId) && (args[1] as { state?: string }).state === 'refunded') {
                    failed = true;
                    throw new Error('journal unavailable');
                }
                return set.call(kv, ...args);
            };
            try {
                assert.equal((await heal()).statusCode, 500);
            } finally {
                kv.set = set;
            }
            assert.equal((await healerNow()).chakra, 100, 'the refund is in the save before the journal closes');
        }

        const refused = await heal();
        assert.equal(refused.statusCode, 409, JSON.stringify(refused.body));
        assert.equal(refused.body?.refunded, true);
        assert.match(String(refused.body?.error), /chakra was returned/);
        const refunded = await healerNow();
        assert.equal(refunded.chakra, 100, 'exactly the chakra the receipt recorded comes back');
        assert.equal(refunded.professionXp, 1_000, 'the XP for a heal that never landed is taken back');
        assert.equal(refunded.professionRank, startRank);
        assert.equal((refunded.serverSettlementReceipts as unknown[]).length, 1, 'the receipt stays as the proof');
        assert.equal((await getDurableSettlement(transactionId, { kv }))?.state, 'refunded');
        assert.deepEqual(await kv.get(patientKey), discharged, 'the patient is not touched');
        assert.equal(await kv.get(cooldownKey), null, 'a cancelled heal holds no turn on the patient');

        const stored = await kv.get(healerKey);
        const again = await heal();
        assert.equal(again.statusCode, 409);
        assert.equal(again.body?.refunded, true);
        assert.deepEqual(await kv.get(healerKey), stored, 'a repeated retry refunds nothing more');
        assert.equal((await getDurableSettlement(transactionId, { kv }))?.state, 'refunded');
    });
}

test('a heal receipt the server never wrote earns no refund', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    // No paid write exists for this request: the healer holds no receipt, so a
    // changed stay is a plain refusal and no chakra or XP moves.
    const healerKey = `save:${HEALER}`;
    const healer = { _saveVersion: 1, character: { name: HEALER, profession: 'healer', professionXp: 1_000,
        village: 'Ember Village', chakra: 100, maxChakra: 200 } };
    await kv.set(healerKey, healer);
    await kv.del(`heal:lastHealedAt:${TARGET}`);
    const { settleCrossPlayerHeal, CrossHealSettlementError } = await import('./_cross-heal-settlement.js');
    await kv.set(`save:${TARGET}`, {
        _saveVersion: 1, character: { name: TARGET, village: 'Ember Village', hp: 100, maxHp: 100, hospitalized: false },
    });
    await assert.rejects(
        settleCrossPlayerHeal({
            requestId: 'heal_no_receipt_refund_01', actorName: HEALER, targetName: TARGET,
            core: { xpGained: 240, raidAssist: true, chakraCost: 20, targetHospitalized: true }, admissionAt: Date.now(),
        }),
        (error: unknown) => error instanceof CrossHealSettlementError && error.status === 409 && error.details.refunded !== true,
    );
    assert.deepEqual(await kv.get(healerKey), healer);
});

for (const hasNewerSignal of [false, true]) {
    test(`discharge retries a lost signal without overwriting a newer one (replacement ${hasNewerSignal})`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
        const signal = `heal-signal:${TARGET}`;
        const newer = { by: 'nextmedic', at: Date.now() + 10 };
        await kv.del(signal);
        await kv.set(`save:${HEALER}`, {
            _saveVersion: 1, character: { name: HEALER, profession: 'healer', professionXp: 0,
                village: 'Ember Village', chakra: 100, maxChakra: 100 },
        });
        await seedPatient();
        const { set } = kv;
        let tries = 0;
        kv.set = async (...args) => {
            if (args[0] === signal && ++tries === 1) {
                if (hasNewerSignal) await set.call(kv, signal, newer, { ex: 120 });
                throw new Error('signal unavailable');
            }
            return set.call(kv, ...args);
        };
        const result = response();
        try {
            await handler(crossHealRequest(`heal_signal_retry_${hasNewerSignal}`), result.res);
        } finally {
            kv.set = set;
        }
        assert.equal(result.out.statusCode, 200, JSON.stringify(result.out.body));
        assert.equal(tries, 2);
        assert.deepEqual(await kv.get(signal), hasNewerSignal ? newer : { by: HEALER, at: Date.now() });
    });
}
