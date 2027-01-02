import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

let kv: typeof import('../_storage.js').kv;
let stateApi: typeof import('./_state.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    stateApi = await import('./_state.js');
});

beforeEach(async () => {
    for (const pattern of [
        'world:crisis:*', 'lock:world:crisis:*', 'game:announcements*',
        'hall:*', 'chat:village:*', 'auth:crisis-*', 'save:crisis-*',
        'audit:legacy',
    ]) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
});

after(() => { delete process.env.SHINOBIX_QA_MEMORY_KV; });

async function authorize(player: string) {
    await kv.set(`auth:${player}`, { hash: 'hash', salt: 'salt' });
}

describe('The Fourfold Breach authority', () => {
    it('awakens exactly once from a legitimate committed level crossing', { concurrency: false }, async () => {
        await authorize('crisis-first');
        await authorize('crisis-second');

        assert.equal(await stateApi.observeWorldCrisisLevelCrossing({
            playerName: 'crisis-first', beforeLevel: 37, afterLevel: 37,
            character: { name: 'First Shinobi', village: 'Stormveil Village' },
        }), false, 'an existing over-threshold account must not awaken on login');
        assert.equal(await stateApi.observeWorldCrisisLevelCrossing({
            playerName: 'crisis-first', beforeLevel: 36, afterLevel: 37,
            character: { name: 'First Shinobi', village: 'Stormveil Village' }, now: 1_000,
        }), true);
        assert.equal(await stateApi.observeWorldCrisisLevelCrossing({
            playerName: 'crisis-second', beforeLevel: 36, afterLevel: 37,
            character: { name: 'Second Shinobi', village: 'Ashen Leaf Village' }, now: 1_001,
        }), false);

        const projection = await stateApi.readWorldCrisisProjection();
        assert.equal(projection.status, 'active');
        assert.equal(projection.awakenedBy, 'First Shinobi');
        assert.equal(projection.awakenedVillage, 'Stormveil Village');
        const announcements = await kv.get<Array<{ type?: string; receiptId?: string }>>('game:announcements');
        assert.equal(announcements?.filter((item) => item.type === 'world_crisis_awakened').length, 1);
        assert.equal(announcements?.[0]?.receiptId, `${projection.runId}:awakening`);
    });

    it('excludes credential-less guests from permanent server-first history', { concurrency: false }, async () => {
        await kv.set('auth:crisis-guest', { guest: true });
        assert.equal(await stateApi.observeWorldCrisisLevelCrossing({
            playerName: 'crisis-guest', beforeLevel: 36, afterLevel: 37,
            character: { name: 'Temporary Guest', village: 'Moonshadow Village' },
        }), false);
        assert.equal((await stateApi.readWorldCrisisProjection()).status, 'armed');
    });

    it('credits one defense per unique sealed proof and resolves only after every village holds', { concurrency: false }, async () => {
        await stateApi.applyWorldCrisisAdminAction({ action: 'set-target', targetPerVillage: 10, now: 1_000 });
        await stateApi.applyWorldCrisisAdminAction({ action: 'awaken-now', now: 1_001 });

        const first = await stateApi.recordWorldCrisisDefense({
            playerName: 'crisis-defender', village: 'Stormveil Village',
            sourceId: 'fourfold-breach-v1:stormveil', proofId: 'proof_token_0001', outcome: 'win', now: 2_000,
        });
        const replay = await stateApi.recordWorldCrisisDefense({
            playerName: 'crisis-defender', village: 'Stormveil Village',
            sourceId: 'fourfold-breach-v1:stormveil', proofId: 'proof_token_0001', outcome: 'win', now: 2_001,
        });
        assert.equal(first.villages['Stormveil Village'].defenses, 1);
        assert.equal(replay.villages['Stormveil Village'].defenses, 1, 'a report replay cannot double-contribute');

        const suffixes = new Map([
            ['Stormveil Village', 'stormveil'], ['Ashen Leaf Village', 'ashen-leaf'],
            ['Frostfang Village', 'frostfang'], ['Moonshadow Village', 'moonshadow'],
        ] as const);
        let proof = 10;
        for (const [village, suffix] of suffixes) {
            const already = village === 'Stormveil Village' ? 1 : 0;
            for (let count = already; count < 10; count += 1) {
                proof += 1;
                await stateApi.recordWorldCrisisDefense({
                    playerName: `crisis-${suffix}`, village,
                    sourceId: `fourfold-breach-v1:${suffix}`,
                    proofId: `proof_token_${proof.toString().padStart(4, '0')}`,
                    outcome: 'win', now: 3_000 + proof,
                });
            }
        }
        const resolved = await stateApi.readWorldCrisisProjection();
        assert.equal(resolved.status, 'resolved');
        assert.equal(resolved.globalProgressPercent, 100);
        assert.ok(Object.values(resolved.villages).every((village) => village.integrityPercent === 100));
        const announcements = await kv.get<Array<{ type?: string }>>('game:announcements');
        assert.equal(announcements?.filter((item) => item.type === 'world_crisis_resolved').length, 1);
    });
});

it('rejects stale overrides and records the revision actually changed', { concurrency: false }, async () => {
    const before = await stateApi.readWorldCrisisProjection();
    const expected = { expectedRevision: before.revision, expectedRunId: before.runId };
    const updated = await stateApi.applyWorldCrisisAdminAction({
        action: 'set-target', targetPerVillage: 37, ...expected,
    });
    assert.equal(updated.targetPerVillage, 37);
    for (const stale of [expected, { expectedRevision: updated.revision, expectedRunId: 'other-run' }]) {
        await assert.rejects(stateApi.applyWorldCrisisAdminAction({
            action: 'awaken-now', ...stale,
        }), /changed/i);
    }
    const current = await stateApi.readWorldCrisisProjection();
    assert.equal(current.status, 'armed');
    assert.equal(current.revision, updated.revision);
    const audit = await kv.get<{ before: { revision: number }; after: { revision: number } }[]>('audit:legacy');
    assert.ok(audit);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].before.revision, before.revision);
    assert.equal(audit[0].after.revision, updated.revision);
});

it('applies only one of two simultaneous edits to the same crisis view', { concurrency: false }, async () => {
    const before = await stateApi.readWorldCrisisProjection();
    const results = await Promise.allSettled([85, 95].map(targetPerVillage =>
        stateApi.applyWorldCrisisAdminAction({
            action: 'set-target', targetPerVillage, expectedRunId: before.runId, expectedRevision: before.revision,
        })));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const current = await stateApi.readWorldCrisisProjection();
    assert.equal(current.revision, before.revision + 1);
    assert.ok([85, 95].includes(current.targetPerVillage));
});

it('a second arrival at a secured village cannot inflate the leader board', { concurrency: false }, async () => {
    await stateApi.applyWorldCrisisAdminAction({ action: 'set-target', targetPerVillage: 10, now: 1_000 });
    await stateApi.applyWorldCrisisAdminAction({ action: 'awaken-now', now: 1_001 });
    for (let turn = 0; turn <= 10; turn++) {
        await stateApi.recordWorldCrisisDefense({
            playerName: 'crisis-lantern', village: 'Stormveil Village',
            sourceId: 'fourfold-breach-v1:stormveil', proofId: 'last_front_' + turn,
            outcome: 'win', now: 2_000 + turn,
        });
    }
    const current = await stateApi.readWorldCrisisProjection();
    assert.equal(current.totalDefenses, 10);
    assert.equal(current.topDefenders[0].wins, 10);
    assert.equal(current.status, 'active');
});

it('projects only the twelve public leaders and keeps defense receipts out of the response', () => {
    const state = stateApi.newWorldCrisisState(1_000);
    state.appliedProofIds = ['internal_receipt'];
    for (let index = 0; index < 15; index++) {
        state.contributors['witness' + index] = {
            player: 'witness' + index, village: 'Stormveil Village', wins: index + 1, lastAt: 1_200,
        };
    }
    const result = stateApi.projectWorldCrisisState(state);
    assert.equal(result.topDefenders.length, 12);
    assert.equal(result.topDefenders[0].player, 'witness14');
    assert.equal(Object.hasOwn(result, 'contributors'), false);
    assert.equal(Object.hasOwn(result, 'appliedProofIds'), false);
    assert.doesNotMatch(JSON.stringify(result), /internal_receipt|"witness0"/);
    assert.equal(Object.keys(state.contributors).length, 15);
    assert.deepEqual(state.appliedProofIds, ['internal_receipt']);
});
