import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'jutsu-ryo-handler-test';
delete process.env.SESSION_SECRET;

type ResponseOut = { statusCode: number; body: Record<string, unknown> | undefined };
type Handler = (req: never, res: never) => Promise<unknown>;

const PLAYER = 'jutsuflowtester';
const SAVE_KEY = `save:${PLAYER}`;
const ACTIVE_TOKEN = 'active-training-token';
const JUTSU_ID = 'starter-nin-earth-1';

let handler: Handler;
let kv: typeof import('../_storage.js').kv;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    handler = (await import('./jutsu-ryo.js')).default as unknown as Handler;
});

beforeEach(async () => {
    await kv.set(SAVE_KEY, {
        character: {
            name: PLAYER,
            level: 30,
            ryo: 50_000,
            village: 'Emberfall',
            jutsuMastery: [{ jutsuId: JUTSU_ID, level: 8, xp: 0 }],
        },
        activeJutsuTraining: {
            serverToken: ACTIVE_TOKEN,
            jutsuId: JUTSU_ID,
            label: 'Stone Needle Volley',
            fromLevel: 8,
            toLevel: 9,
            ryoCost: 6_500,
            startedAt: 1,
            endsAt: 2,
        },
        _saveVersion: 1,
    });
});

after(async () => {
    await kv.del(SAVE_KEY);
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

async function mutate(body: Record<string, unknown>) {
    const { res, out } = fakeRes();
    await handler(fakeReq({ playerName: PLAYER, ...body }), res);
    return out;
}

function masteryLevel(character: unknown, jutsuId: string): number | undefined {
    const rows = (character as { jutsuMastery?: Array<{ jutsuId: string; level: number }> })?.jutsuMastery ?? [];
    return rows.find((row) => row.jutsuId === jutsuId)?.level;
}

describe('jutsu ryo training handler lifecycle', () => {
    it('recognizes and freely learns all 45 new catalog entries through the real handler', async () => {
        const { JUTSU_CATALOG } = await import('../pvp/_jutsu-catalog.js');
        const additions = Object.values(JUTSU_CATALOG).filter(j =>
            /^starter-(?:nin|gen|tai|buki)-[a-z]+-[56]$/.test(j.id) || j.id.startsWith('starter-any-'));
        assert.equal(additions.length, 45);
        const initial = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
        await kv.set(SAVE_KEY, { ...initial, activeJutsuTraining: null,
            character: { ...(initial.character as object), elements: ['Earth', 'Wind', 'Lightning', 'Fire', 'Water'] } });
        for (const [index, jutsu] of additions.entries()) {
            const result = await mutate({ action: 'start', jutsuId: jutsu.id, label: jutsu.name,
                requestId: `global-audit-learn-${index}` });
            assert.equal(result.statusCode, 200, `${jutsu.id}: ${JSON.stringify(result.body)}`);
            assert.equal(masteryLevel(result.body?.character, jutsu.id), 1);
            assert.equal(result.body?.cost, 0);
            assert.equal(result.body?.activeJutsuTraining, null);
        }
        const reloaded = await kv.get<Record<string, unknown>>(SAVE_KEY);
        for (const jutsu of additions) assert.equal(masteryLevel(reloaded?.character, jutsu.id), 1);
    });

    it('learns a new global attack and shared elemental utility through queued lessons', async () => {
        const initial = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
        await kv.set(SAVE_KEY, { ...initial, activeJutsuTraining: null,
            character: { ...(initial.character as object), element: 'Wind', elements: ['Wind'], specialty: 'Bukijutsu' } });
        const attackId = 'starter-buki-wind-5';
        const utilityId = 'starter-any-wind-1';
        for (const [index, jutsuId] of [attackId, utilityId].entries()) {
            const learned = await mutate({ action: 'start', jutsuId, requestId: `global-expansion-learn-${index}` });
            assert.equal(learned.statusCode, 200, JSON.stringify(learned.body));
            assert.equal(masteryLevel(learned.body?.character, jutsuId), 1);
            assert.equal(learned.body?.cost, 0, 'the first level keeps the existing free-learning behavior');
            assert.equal(learned.body?.activeJutsuTraining, null);
        }
        const start = await mutate({ action: 'start', jutsuId: attackId, requestId: 'global-expansion-start-001' });
        assert.equal(start.statusCode, 200, JSON.stringify(start.body));
        const active = start.body?.activeJutsuTraining as { serverToken: string; jutsuId: string };
        assert.equal(active.jutsuId, attackId);
        const queue = await mutate({ action: 'queue', jutsuId: utilityId, serverToken: active.serverToken, requestId: 'global-expansion-queue-001' });
        assert.equal(queue.statusCode, 200, JSON.stringify(queue.body));
        for (const [index, jutsuId] of [attackId, utilityId].entries()) {
            const saved = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
            const lesson = saved.activeJutsuTraining as { serverToken: string; jutsuId: string };
            assert.equal(lesson.jutsuId, jutsuId);
            await kv.set(SAVE_KEY, { ...saved, activeJutsuTraining: { ...lesson, endsAt: Date.now() - 1 } });
            const completed = await mutate({ action: 'complete', serverToken: lesson.serverToken, requestId: `global-expansion-complete-${index}` });
            assert.equal(completed.statusCode, 200, JSON.stringify(completed.body));
            assert.equal(masteryLevel(completed.body?.character, jutsuId), 2);
        }
        const reloaded = await kv.get<Record<string, unknown>>(SAVE_KEY);
        assert.equal(masteryLevel(reloaded?.character, attackId), 2);
        assert.equal(masteryLevel(reloaded?.character, utilityId), 2);
        assert.equal(reloaded?.activeJutsuTraining, null);
    });

    it('claims a completed legacy-shaped active session and clears the record', async () => {
        const out = await mutate({
            action: 'complete',
            requestId: 'claim-jutsu-level-001',
            serverToken: ACTIVE_TOKEN,
        });

        assert.equal(out.statusCode, 200, `expected 200, got ${out.statusCode} ${JSON.stringify(out.body)}`);
        assert.equal(masteryLevel(out.body?.character, JUTSU_ID), 9);
        assert.equal(out.body?.activeJutsuTraining, null);
        assert.equal(typeof out.body?._saveVersion, 'number');

        const saved = await kv.get<Record<string, unknown>>(SAVE_KEY);
        assert.equal(saved?.activeJutsuTraining, null);
        assert.equal(masteryLevel(saved?.character, JUTSU_ID), 9);
    });

    // The 2026-07 jutsu leases carry no serverToken at all, so token matching could
    // never admit them: `complete` AND `cancel` were both refused while the lease
    // kept blocking any new jutsu training — with the ryo already spent. Settlement
    // reads only the record's own sealed fields, so those two are safe to admit;
    // queue/advance/finish still need a real token because they mint the next one.
    it('settles a tokenless legacy jutsu lease, and still gates queue behind a real token', async () => {
        await kv.set(SAVE_KEY, {
            character: {
                name: PLAYER, level: 30, ryo: 50_000, village: 'Emberfall',
                jutsuMastery: [{ jutsuId: JUTSU_ID, level: 3, xp: 0 }],
            },
            activeJutsuTraining: {
                jutsuId: JUTSU_ID, label: 'Stone Needle Volley',
                fromLevel: 3, toLevel: 4, ryoCost: 4_000, startedAt: 1, endsAt: 2,
            },
            _saveVersion: 1,
        });

        const queued = await mutate({ action: 'queue', requestId: 'legacy-queue-001', jutsuId: JUTSU_ID });
        assert.equal(queued.statusCode, 409, `queue must still require a token, got ${JSON.stringify(queued.body)}`);
        assert.equal(queued.body?.error, 'invalid-or-legacy-jutsu-training');

        const out = await mutate({ action: 'complete', requestId: 'legacy-jutsu-claim-001' });
        assert.equal(out.statusCode, 200, `expected 200, got ${out.statusCode} ${JSON.stringify(out.body)}`);
        assert.equal(masteryLevel(out.body?.character, JUTSU_ID), 4);
        assert.equal(out.body?.activeJutsuTraining, null);

        const saved = await kv.get<Record<string, unknown>>(SAVE_KEY);
        assert.equal(saved?.activeJutsuTraining, null);

        // The cleared lease — not the token — is what stops a second settlement.
        const again = await mutate({ action: 'complete', requestId: 'legacy-jutsu-claim-002' });
        assert.equal(again.statusCode, 409, JSON.stringify(again.body));
        assert.equal(masteryLevel((await kv.get<Record<string, unknown>>(SAVE_KEY))?.character, JUTSU_ID), 4);
    });

    it('replays the same claim without double-granting or returning a server error', async () => {
        const request = {
            action: 'complete',
            requestId: 'claim-jutsu-level-002',
            serverToken: ACTIVE_TOKEN,
        };
        const first = await mutate(request);
        const replay = await mutate(request);

        assert.equal(first.statusCode, 200);
        assert.equal(replay.statusCode, 200, `expected replay 200, got ${replay.statusCode} ${JSON.stringify(replay.body)}`);
        assert.equal(masteryLevel(replay.body?.character, JUTSU_ID), 9);
        assert.equal(replay.body?.replayed, true);
        assert.equal(replay.body?._saveVersion, first.body?._saveVersion);
    });

    it('recognizes a retained completion even when a different lesson is active', async () => {
        const record = (await kv.get<{ character: Record<string, unknown>; activeJutsuTraining: unknown }>(SAVE_KEY))!;
        const receipts = Array.from({ length: 128 }, (_, i) => ({ requestId: `completed-lesson-${i}`, action: 'complete' }));
        const saved = { ...record, character: { ...record.character, redeemedJutsuTrainingActions: receipts } };
        await kv.set(SAVE_KEY, saved);
        const out = await mutate({ action: 'complete', requestId: receipts[0].requestId, serverToken: 'earlier-training-token' });
        assert.equal(out.statusCode, 200);
        assert.equal(out.body?.replayed, true);
        assert.equal(out.body?._saveVersion, 1);
        assert.deepEqual(out.body?.activeJutsuTraining, saved.activeJutsuTraining);
        assert.deepEqual(await kv.get(SAVE_KEY), saved);
    });

    it('reports save-lock contention as retryable instead of a generic 500', async () => {
        const lockKey = `lock:${SAVE_KEY}`;
        await kv.set(lockKey, 'another-writer', { ex: 5 });
        try {
            const out = await mutate({
                action: 'complete',
                requestId: 'claim-jutsu-level-003',
                serverToken: ACTIVE_TOKEN,
            });
            assert.equal(out.statusCode, 503, `expected 503, got ${out.statusCode} ${JSON.stringify(out.body)}`);
            assert.match(String(out.body?.error ?? ''), /save is being updated/i);
        } finally {
            await kv.del(lockKey);
        }
    });

    it('a stale free unlock or lesson quote cannot turn into a paid level', async () => {
        const initial = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
        await kv.set(SAVE_KEY, { ...initial, activeJutsuTraining: null,
            character: { ...(initial.character as object), jutsuMastery: [], element: 'Earth', elements: ['Earth'] } });
        const start = { action: 'start', jutsuId: JUTSU_ID, expectedFromLevel: 0, requestId: 'grass-unlock-0001' };
        const first = await mutate(start);
        assert.equal(first.statusCode, 200);
        assert.equal(first.body?.cost, 0);
        const retry = await mutate(start);
        assert.equal(retry.body?.replayed, true);
        const held = await kv.get(SAVE_KEY);
        const stale = await mutate({ ...start, requestId: 'grass-unlock-0002' });
        assert.equal(stale.statusCode, 409);
        assert.equal(stale.body?.error, 'lesson-changed');
        assert.deepEqual(await kv.get(SAVE_KEY), held);
        const paid = await mutate({ ...start, expectedFromLevel: 1, requestId: 'grass-unlock-0003' });
        assert.equal(paid.body?.cost, 3_000);
        assert.equal((paid.body?.character as { ryo: number }).ryo, 47_000);
    });

    it('a cancellation or quote from another tab cannot affect a replacement queue', async () => {
        const queue = { action: 'queue', jutsuId: JUTSU_ID, serverToken: ACTIVE_TOKEN, expectedFromLevel: 9 };
        const initial = await kv.get(SAVE_KEY);
        const wrong = await mutate({ ...queue, expectedFromLevel: 8, requestId: 'fern-queue-wrong' });
        assert.equal(wrong.statusCode, 409);
        assert.deepEqual(await kv.get(SAVE_KEY), initial);
        const first = await mutate({ ...queue, requestId: 'fern-queue-first' });
        assert.equal(first.statusCode, 200);
        const token = (first.body?.activeJutsuTraining as { next: { serverToken: string } }).next.serverToken;
        const cancel = { action: 'cancel-queue', serverToken: ACTIVE_TOKEN, queuedToken: token };
        assert.equal((await mutate({ ...cancel, requestId: 'fern-cancel-first' })).statusCode, 200);
        const next = await mutate({ ...queue, requestId: 'fern-queue-again' });
        assert.equal(next.statusCode, 200);
        const state = await kv.get(SAVE_KEY);
        for (const [index, input] of [cancel, { action: 'cancel', serverToken: ACTIVE_TOKEN, queuedToken: '' },
            { action: 'finish', serverToken: ACTIVE_TOKEN, queuedToken: '' }].entries()) {
            const stale = await mutate({ ...input, requestId: 'fern-stale-cancel-' + index });
            assert.equal(stale.statusCode, 409);
            assert.equal(stale.body?.error, 'lesson-changed');
            assert.deepEqual(await kv.get(SAVE_KEY), state);
        }
        const replacement = (next.body?.activeJutsuTraining as { next: { serverToken: string } }).next.serverToken;
        assert.notEqual(replacement, token);
        const removed = await mutate({ ...cancel, queuedToken: replacement, requestId: 'fern-cancel-current' });
        assert.equal(removed.statusCode, 200);
        assert.equal((removed.body?.character as { ryo: number }).ryo, 50_000);
    });
});

describe("Jutsu queue reservation time", () => {
    it("does not credit a newly purchased lesson with time before it was reserved", async t => {
        const now = Date.now();
        t.mock.timers.enable({ apis: ["Date"], now });
        const saved = await mutate({ action: "queue", serverToken: ACTIVE_TOKEN, jutsuId: JUTSU_ID, expectedFromLevel: 9, requestId: "late-queue-order" });
        assert.equal(saved.statusCode, 200);
        const held = saved.body?.activeJutsuTraining as { next: { serverToken: string; durationMs: number } };
        const promoted = await mutate({ action: "advance", serverToken: ACTIVE_TOKEN, requestId: "late-queue-promote" });
        assert.equal(promoted.statusCode, 200);
        assert.equal(masteryLevel(promoted.body?.character, JUTSU_ID), 9);
        const active = promoted.body?.activeJutsuTraining as { serverToken: string; startedAt: number; endsAt: number };
        assert.equal(active.serverToken, held.next.serverToken);
        assert.equal(active.startedAt, now);
        assert.equal(active.endsAt, now + held.next.durationMs);
        t.mock.timers.tick(held.next.durationMs);
        const completed = await mutate({ action: "advance", serverToken: active.serverToken, requestId: "late-queue-complete" });
        assert.equal(completed.statusCode, 200);
        assert.equal(completed.body?.activeJutsuTraining, null);
        assert.equal(masteryLevel(completed.body?.character, JUTSU_ID), 10);
    });

    it("keeps offline progress on a prepaid reservation and settles both levels exactly once", async t => {
        const now = Date.now();
        t.mock.timers.enable({ apis: ["Date"], now });
        const save = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
        await kv.set(SAVE_KEY, { ...save, activeJutsuTraining: { ...(save.activeJutsuTraining as object), startedAt: now, endsAt: now + 60000 } });
        const saved = await mutate({ action: "queue", serverToken: ACTIVE_TOKEN, jutsuId: JUTSU_ID, expectedFromLevel: 9, requestId: "early-queue-order" });
        assert.equal(saved.statusCode, 200);
        const held = saved.body?.activeJutsuTraining as { endsAt: number; next: { durationMs: number } };
        assert.equal(held.endsAt, now + 60000);
        t.mock.timers.tick(60000 + held.next.durationMs);
        const claim = { action: "advance", serverToken: ACTIVE_TOKEN, requestId: "early-queue-promote" };
        const result = await mutate(claim);
        assert.equal(result.statusCode, 200);
        assert.equal(result.body?.activeJutsuTraining, null);
        assert.equal(masteryLevel(result.body?.character, JUTSU_ID), 10);
        const beforeRetry = await kv.get(SAVE_KEY);
        assert.equal((await mutate(claim)).body?.replayed, true);
        assert.deepEqual(await kv.get(SAVE_KEY), beforeRetry);
    });

    for (const payWith of ["ryo", "honorSeals"]) {
        it(`a prepaid 30 to 31 lesson refunds the exact ${payWith} price, leaving the running lesson intact`, async () => {
            const save = (await kv.get<Record<string, unknown>>(SAVE_KEY))!;
            const character = { ...(save.character as object), level: 100, ryo: 100000, honorSeals: 200,
                jutsuMastery: [{ jutsuId: JUTSU_ID, level: 29, xp: 0 }] };
            const active = { ...(save.activeJutsuTraining as object), fromLevel: 29, toLevel: 30, endsAt: Date.now() + 1800000 };
            await kv.set(SAVE_KEY, { ...save, character, activeJutsuTraining: active });
            const order = { action: "queue", serverToken: ACTIVE_TOKEN, jutsuId: JUTSU_ID, expectedFromLevel: 30, payWith, requestId: "queue-premium-lesson" };
            const saved = await mutate(order);
            assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));
            const { next } = saved.body?.activeJutsuTraining as { next: { serverToken: string; ryoCost: number; sealCost?: number; currency: string } };
            assert.equal(next.currency, payWith);
            const paid = saved.body?.character as typeof character;
            assert.equal(paid.ryo, payWith === "ryo" ? 55000 : 100000);
            assert.equal(paid.honorSeals, payWith === "ryo" ? 200 : 200 - next.sealCost!);
            const refund = await mutate({ action: "cancel-queue", serverToken: ACTIVE_TOKEN, queuedToken: next.serverToken, requestId: "cancel-premium-lesson" });
            assert.equal(refund.statusCode, 200);
            const restored = refund.body?.character as typeof character;
            assert.equal(restored.ryo, 100000);
            assert.equal(restored.honorSeals, 200);
            assert.equal((refund.body?.activeJutsuTraining as { serverToken: string }).serverToken, ACTIVE_TOKEN);
        });
    }
});
