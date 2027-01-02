import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'legacy-controls-test';
delete process.env.SESSION_SECRET;
let kv: typeof import('../_storage.js').kv;
let handler: typeof import('./legacy.js').default;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    handler = (await import('./legacy.js')).default as unknown as typeof handler;
});
beforeEach(() => { process.env.ENABLE_LEGACY = '1'; });

async function call(action: string, fields: Record<string, unknown> = {}, signed = true) {
    const result = { status: 200, body: {} as Record<string, unknown> };
    const res = {
        setHeader() {}, status(code: number) { result.status = code; return this; },
        json(data: Record<string, unknown>) { result.body = data; return this; }, end() { return this; },
    };
    await handler({
        method: 'POST', body: { action, ...fields }, headers: signed ? { 'x-admin-password': process.env.ADMIN_PASSWORD! } : {},
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return result;
}

const overlayKey = 'shared:legacy-defs';
const eraId = 'mythic-legacies', metric = 'missions';
const reason = 'Reviewed correction';
test('staff can inspect and revoke during rollback but cannot change gameplay', async () => {
    delete process.env.ENABLE_LEGACY;
    assert.equal((await call('definitions', {}, false)).status, 401);
    assert.equal((await call('definitions')).body.enabled, false);
    assert.equal((await call('set-overlay', { overlay: {} })).status, 404);
    const player = 'northsong';
    await kv.set('save:' + player, { character: { name: player, customTitle: 'Silver Bell', fateShards: 12 } });
    assert.equal((await call('view', { player })).body.customTitle, 'Silver Bell');
    const revoke = { player, expectedTitle: 'Silver Bell', reason };
    const result = await call('title-revoke', revoke);
    assert.deepEqual(result.body, { ok: true, previous: 'Silver Bell', refunded: 10 });
    assert.equal((await call('title-revoke', revoke)).body.ok, false);
    const save = await kv.get<{ character: { customTitle: string; fateShards: number } }>('save:' + player);
    assert.equal(save?.character.customTitle, '');
    assert.equal(save?.character.fateShards, 22);
});
test('an old custom-title log entry cannot revoke or refund a newer title', async () => {
    const player = 'tidecraft';
    const save = { character: { name: player, customTitle: 'Moon Leaf', fateShards: 4 } };
    await kv.set('save:' + player, save);
    const result = await call('title-revoke', { player, expectedTitle: 'Old Leaf', reason });
    assert.equal(result.status, 409);
    assert.deepEqual(await kv.get('save:' + player), save);
});
test('inspector scores use the same recorded story lane as Sage offers', async () => {
    const player = 'glasswing';
    await kv.set('save:' + player, { character: { name: player, level: 100, village: 'Stormveil' } });
    await kv.set('story:' + player, { lanes: { good: 1, neutral: 5, bad: 0 } });
    await kv.set('legacy:stats:' + player, {
        firstClears: 1, missionCompletions: 600, pveKills: 3000, warContribution: 200000,
        eventCompletions: 10, tilesExplored: 2000, bootstrappedAt: 10, updatedAt: 11,
    });
    const { body } = await call('view', { player });
    const eligible = body.eligible as Array<{ legacyId: string; score: number }>;
    assert.equal(eligible.find(e => e.legacyId === 'first-flame')?.score, 1.05);
});
test('an emergency correction cannot overwrite a later stage of the inspected Legacy', async () => {
    const player = 'snowbell';
    const legacy = { legacyId: 'first-flame', acceptedAt: 3200, stage: 2, titles: [] };
    const save = { character: { name: player, level: 80, legacy } };
    await kv.set('save:' + player, save);
    const seal = { legacyId: legacy.legacyId, ts: 3200 };
    await kv.set('legacy:accepted:' + player, seal);
    const correction = { player, legacyId: null, reason, expectedSeal: legacy.legacyId };
    const stale = await call('emergency-change', { ...correction, expectedLegacy: { ...legacy, stage: 1 } });
    assert.equal(stale.status, 409);
    assert.deepEqual(await kv.get('save:' + player), save);
    assert.deepEqual(await kv.get('legacy:accepted:' + player), seal);
    const applied = await call('emergency-change', { ...correction, expectedLegacy: legacy });
    assert.equal(applied.status, 200);
    assert.equal(applied.body.current, null);
    assert.equal(await kv.get('legacy:accepted:' + player), null);
});
test('only an explicit integer zero waives an Era requirement', async () => {
    const state = { overrides: { [eraId]: { status: 'locked', milestoneOverrides: { missions: 377 } } } };
    await kv.set('game:era-state', state);
    const change = { eraId, metric, expectedRequired: 377 };
    for (const required of [null, undefined, ' ', 'NaN', false, [], 0.5, -1, 1e18]) {
        assert.equal((await call('era-set-milestone', { ...change, required })).status, 400, String(required));
    }
    assert.equal((await call('era-set-milestone', { ...change, expectedRequired: 310, required: 0 })).status, 409);
    assert.equal((await call('era-set-status', { eraId, expectedStatus: 'unlocked', status: 'milestone_active' })).status, 409);
    assert.deepEqual(await kv.get('game:era-state'), state);
    assert.equal((await call('era-set-milestone', { ...change, required: 0 })).status, 200);
    assert.deepEqual(await kv.get('game:era-state'), { overrides: { [eraId]: { status: 'locked', milestoneOverrides: { missions: 0 } } } });
});
test('invalid tuning cannot waive requirements, break the roster or silently clear all settings', async () => {
    const before = { disabled: ['gate-opener'] };
    await kv.set(overlayKey, before);
    for (const overlay of [null, undefined, [], { disabled: {} }, { disabled: ['unknown'] }, { threshold: {} },
        { sage: { baseChance: 1.2 } }, { sage: { dailyRollCap: 1.7 } }, { sage: { pityPerDay: -1 } },
        { sage: { declineCooldownDays: '' } }, { thresholds: { 'first-flame': { unknown: 1 } } },
        { thresholds: { 'first-flame': { firstClears: null } } }]) {
        assert.equal((await call('set-overlay', { overlay })).status, 400, JSON.stringify(overlay));
        assert.deepEqual(await kv.get(overlayKey), before);
    }
    const overlay = { thresholds: { 'first-flame': { firstClears: 0 } }, sage: { baseChance: 0, dailyRollCap: 5 } };
    assert.equal((await call('set-overlay', { overlay, expectedOverlay: {} })).status, 409);
    assert.deepEqual(await kv.get(overlayKey), before);
    assert.equal((await call('set-overlay', { overlay, expectedOverlay: before })).status, 200);
    assert.deepEqual((await call('get-overlay')).body.overlay, overlay);
    assert.equal((await call('set-overlay', { overlay: {}, expectedOverlay: overlay })).status, 200);
});
test('tuning errors cannot turn missing reads or failed writes into success', async t => {
    const state = { sage: { guaranteeDays: 4 } };
    await kv.set(overlayKey, state);
    const get = kv.get.bind(kv);
    const brokenRead = t.mock.method(kv, 'get', async (key: string) => {
        if (key === overlayKey) throw new Error('injected legacy read fault');
        return get(key);
    });
    assert.equal((await call('get-overlay')).status, 500);
    assert.equal((await call('set-overlay', { overlay: {} })).status, 500);
    brokenRead.mock.restore();
    const set = kv.set.bind(kv);
    const brokenWrite = t.mock.method(kv, 'set', async (key: string, value: unknown, options?: Parameters<typeof kv.set>[2]) =>
        key === overlayKey ? null : set(key, value, options));
    assert.equal((await call('set-overlay', { overlay: {} })).status, 500);
    brokenWrite.mock.restore();
    assert.deepEqual(await kv.get(overlayKey), state);
});
test('the Hall keeps the reviewed entry unless a matching correction commits', async t => {
    const entry = { id: 17, ts: 7200, status: 'hidden', title: 'Windward', player: 'searoad' };
    await kv.set('hall:entries', [entry]);
    const correction = { entryId: 17, status: 'revoked', reason, expectedStatus: 'hidden', correctionNote: 'Duplicate' };
    assert.equal((await call('hall-correct', { ...correction, entryId: 17.5 })).status, 400);
    assert.equal((await call('hall-correct', { ...correction, expectedStatus: 'active' })).status, 409);
    const set = kv.set.bind(kv);
    const brokenWrite = t.mock.method(kv, 'set', async (key: string, value: unknown, options?: Parameters<typeof kv.set>[2]) =>
        key === 'hall:entries' ? null : set(key, value, options));
    assert.equal((await call('hall-correct', correction)).status, 500);
    brokenWrite.mock.restore();
    assert.deepEqual(await kv.get('hall:entries'), [entry]);
    const updated = { ...entry, status: 'revoked', correctionNote: 'Duplicate' };
    assert.deepEqual((await call('hall-correct', correction)).body.entry, updated);
    assert.deepEqual(await kv.get('hall:entries'), [updated]);
});
test('clearing an older suspicion row cannot remove a new review', async () => {
    const player = 'nightglass';
    const suspect = { player, ts: 8100, flags: 4 };
    const stats = { recentWinTargets: ['mist'], suspicionFlags: 4, ringFlagAt: 8100, pveKills: 158 };
    await kv.set('legacy:stats:' + player, stats);
    await kv.set('legacy:suspects', [suspect]);
    const fields = { player, reason, expectedAt: 8000 };
    assert.equal((await call('clear-suspicion', fields)).status, 409);
    assert.deepEqual(await kv.get('legacy:stats:' + player), stats);
    assert.deepEqual(await kv.get('legacy:suspects'), [suspect]);
    assert.equal((await call('clear-suspicion', { ...fields, expectedAt: 8100 })).status, 200);
    assert.deepEqual(await kv.get('legacy:suspects'), []);
    assert.deepEqual(await kv.get('legacy:stats:' + player), { recentWinTargets: [], suspicionFlags: 0, ringFlagAt: 0, pveKills: 158 });
});

test('a force unlock checks the reviewed status under the world lock', async () => {
    const { ERA_DEFS } = await import('../_era-defs.js');
    const launchId = ERA_DEFS.find(def => def.initialStatus === 'unlocked')!.id;
    const fields = { eraId: launchId, reason };
    await kv.set('game:era-state', { overrides: {} });
    assert.equal((await call('era-force-unlock', { ...fields, expectedStatus: 'locked' })).status, 409);
    assert.deepEqual((await call('era-force-unlock', { ...fields, expectedStatus: 'unlocked' })).body, { ok: true, applied: false });
    assert.deepEqual(await kv.get('game:era-state'), { overrides: {} });
});
test('a failed staff Hall read is distinguished from an empty history', async t => {
    const get = kv.get.bind(kv);
    const brokenRead = t.mock.method(kv, 'get', async (key: string) => {
        if (key === 'hall:entries') throw new Error('injected Hall read fault');
        return get(key);
    });
    assert.equal((await call('hall-list')).status, 500);
    brokenRead.mock.restore();
    await kv.set('hall:entries', []);
    assert.deepEqual((await call('hall-list')).body, { entries: [] });
});
