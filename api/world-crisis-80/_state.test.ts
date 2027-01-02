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
        'hall:*', 'chat:village:*', 'auth:reckoning-*', 'save:reckoning-*',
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

describe('The Hollow Gate Reckoning authority', () => {
    it('awakens once from the first legitimate 79 to 80 crossing', { concurrency: false }, async () => {
        await authorize('reckoning-first');
        await authorize('reckoning-second');
        assert.equal(await stateApi.observeWorldCrisis80LevelCrossing({
            playerName: 'reckoning-first', beforeLevel: 80, afterLevel: 80,
            character: { name: 'Existing Elder', village: 'Stormveil Village' },
        }), false);
        assert.equal(await stateApi.observeWorldCrisis80LevelCrossing({
            playerName: 'reckoning-first', beforeLevel: 79, afterLevel: 80,
            character: { name: 'First Witness', village: 'Stormveil Village' }, now: 8_000,
        }), true);
        assert.equal(await stateApi.observeWorldCrisis80LevelCrossing({
            playerName: 'reckoning-second', beforeLevel: 79, afterLevel: 80,
            character: { name: 'Second Witness', village: 'Ashen Leaf Village' }, now: 8_001,
        }), false);

        const projection = await stateApi.readWorldCrisis80Projection();
        assert.equal(projection.status, 'active');
        assert.equal(projection.awakenedBy, 'First Witness');
        const announcements = await kv.get<Array<{ type?: string; message?: string }>>('game:announcements');
        assert.equal(announcements?.filter((item) => item.type === 'world_crisis_80_awakened').length, 1);
        const awakening = announcements?.find((item) => item.type === 'world_crisis_80_awakened')?.message ?? '';
        assert.match(awakening, /triggered the public alarm/i);
        assert.match(awakening, /record keepers opened four regional reports already filed by Kite Harrow/i);
        assert.match(awakening, /same quartered claim from Hollow Gate/i);
        assert.match(awakening, /fight a three-person Collection Cell as a shinobi, or send three companions against a pursuit pack/i);
        assert.doesNotMatch(awakening, /field record reconciled|reconciled Harrow's four/i);

        await stateApi.applyWorldCrisis80AdminAction({ action: 'resolve', now: 9_000 });
        const resolvedAnnouncements = await kv.get<Array<{ type?: string; message?: string }>>('game:announcements');
        const resolution = resolvedAnnouncements?.find((item) => item.type === 'world_crisis_80_resolved')?.message ?? '';
        assert.match(resolution, /Defenders held the outskirts/i);
        assert.doesNotMatch(resolution, /Shinobi broke.*while companion packs/i);
    });

    it('keeps existing and credential-less saves out of server-first history', { concurrency: false }, async () => {
        await kv.set('auth:reckoning-guest', { guest: true });
        assert.equal(await stateApi.observeWorldCrisis80LevelCrossing({
            playerName: 'reckoning-guest', beforeLevel: 79, afterLevel: 80,
            character: { name: 'Temporary Witness', village: 'Moonshadow Village' },
        }), false);
        assert.equal((await stateApi.readWorldCrisis80Projection()).status, 'armed');
    });

    it('counts one contribution per proof and preserves the two defense paths', { concurrency: false }, async () => {
        await stateApi.applyWorldCrisis80AdminAction({ action: 'set-target', targetPerVillage: 20, now: 1_000 });
        await stateApi.applyWorldCrisis80AdminAction({ action: 'awaken-now', now: 1_001 });

        const shinobi = await stateApi.recordWorldCrisis80Defense({
            playerName: 'reckoning-defender', village: 'Stormveil Village',
            sourceId: 'hollow-gate-reckoning-v1:stormveil:triad', proofId: 'tower_run_proof_0001',
            path: 'shinobi', startedAt: 1_500, outcome: 'win', now: 2_000,
        });
        const replay = await stateApi.recordWorldCrisis80Defense({
            playerName: 'reckoning-defender', village: 'Stormveil Village',
            sourceId: 'hollow-gate-reckoning-v1:stormveil:triad', proofId: 'tower_run_proof_0001',
            path: 'shinobi', startedAt: 1_500, outcome: 'win', now: 2_001,
        });
        const companion = await stateApi.recordWorldCrisis80Defense({
            playerName: 'reckoning-defender', village: 'Stormveil Village',
            sourceId: 'hollow-gate-reckoning-v1:stormveil:pets', proofId: 'showdown_proof_0002',
            path: 'companion', startedAt: 1_500, outcome: 'win', now: 2_002,
        });
        assert.equal(shinobi.villages['Stormveil Village'].shinobiDefenses, 1);
        assert.equal(replay.villages['Stormveil Village'].defenses, 1);
        assert.equal(companion.villages['Stormveil Village'].defenses, 2);
        assert.equal(companion.villages['Stormveil Village'].companionDefenses, 1);
        assert.deepEqual(companion.topDefenders[0] && {
            wins: companion.topDefenders[0].wins,
            shinobiWins: companion.topDefenders[0].shinobiWins,
            companionWins: companion.topDefenders[0].companionWins,
        }, { wins: 2, shinobiWins: 1, companionWins: 1 });
    });
});

it('rejects stale overrides and records the revision actually changed', { concurrency: false }, async () => {
    const before = await stateApi.readWorldCrisis80Projection();
    const expected = { expectedRevision: before.revision, expectedRunId: before.runId };
    const updated = await stateApi.applyWorldCrisis80AdminAction({
        action: 'set-target', targetPerVillage: 80, ...expected,
    });
    assert.equal(updated.targetPerVillage, 80);
    for (const stale of [expected, { expectedRevision: updated.revision, expectedRunId: 'other-run' }]) {
        await assert.rejects(stateApi.applyWorldCrisis80AdminAction({
            action: 'awaken-now', ...stale,
        }), /changed/i);
    }
    const current = await stateApi.readWorldCrisis80Projection();
    assert.equal(current.status, 'armed');
    assert.equal(current.revision, updated.revision);
    const audit = await kv.get<{ before: { revision: number }; after: { revision: number } }[]>('audit:legacy');
    assert.ok(audit);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].before.revision, before.revision);
    assert.equal(audit[0].after.revision, updated.revision);
});

it('applies only one of two simultaneous edits to the same crisis view', { concurrency: false }, async () => {
    const before = await stateApi.readWorldCrisis80Projection();
    const results = await Promise.allSettled([85, 95].map(targetPerVillage =>
        stateApi.applyWorldCrisis80AdminAction({
            action: 'set-target', targetPerVillage, expectedRunId: before.runId, expectedRevision: before.revision,
        })));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const current = await stateApi.readWorldCrisis80Projection();
    assert.equal(current.revision, before.revision + 1);
    assert.ok([85, 95].includes(current.targetPerVillage));
});

it('can retry a refused village write without losing or repeating its defense', { concurrency: false }, async context => {
    const fight = {
        playerName: 'reckoning-halcyon', village: 'Stormveil Village', path: 'companion',
        sourceId: 'hollow-gate-reckoning-v1:stormveil:pets', proofId: 'showdown:proof_abort_99',
        outcome: 'win', startedAt: 3_500, now: 4_000,
    } as const;
    await stateApi.applyWorldCrisis80AdminAction({ action: 'awaken-now', now: 3_000 });
    const key = stateApi.WORLD_CRISIS_80_STATE_KEY;
    let refused = false;
    function failOnce(k: string) {
        if (k === key && !refused) {
            refused = true;
            throw new Error('defense interrupted');
        }
    }
    const set = kv.set.bind(kv);
    const cas = kv.compareSet.bind(kv);
    context.mock.method(kv, 'set', async (...args: Parameters<typeof set>) => {
        failOnce(args[0]);
        return set(...args);
    });
    context.mock.method(kv, 'compareSet', async (...args: Parameters<typeof cas>) => {
        failOnce(args[0]);
        return cas(...args);
    });
    await assert.rejects(stateApi.recordWorldCrisis80Defense(fight), /defense interrupted/);
    assert.equal((await stateApi.readWorldCrisis80Projection()).totalDefenses, 0);
    const recovered = await stateApi.recordWorldCrisis80Defense(fight);
    assert.equal(recovered.totalCompanionDefenses, 1);
    assert.equal(recovered.topDefenders[0].wins, 1);
    const replay = await stateApi.recordWorldCrisis80Defense(fight);
    assert.equal(replay.totalCompanionDefenses, 1);
    assert.equal(replay.revision, recovered.revision);
    assert.equal((await kv.get<{ runId: string }>(`${key}:proof:${fight.proofId}`))?.runId, recovered.runId);
});

it('projects only the twelve public leaders and keeps defense receipts out of the response', () => {
    const state = stateApi.newWorldCrisis80State(1_000);
    state.appliedProofIds = ['internal_receipt'];
    for (let index = 0; index < 15; index++) {
        state.contributors['witness' + index] = {
            player: 'witness' + index, village: 'Stormveil Village', wins: index + 1, lastAt: 1_200, shinobiWins: index + 1, companionWins: 0,
        };
    }
    const result = stateApi.projectWorldCrisis80State(state);
    assert.equal(result.topDefenders.length, 12);
    assert.equal(result.topDefenders[0].player, 'witness14');
    assert.equal(Object.hasOwn(result, 'contributors'), false);
    assert.equal(Object.hasOwn(result, 'appliedProofIds'), false);
    assert.doesNotMatch(JSON.stringify(result), /internal_receipt|"witness0"/);
    assert.equal(Object.keys(state.contributors).length, 15);
    assert.deepEqual(state.appliedProofIds, ['internal_receipt']);
});

for (const atomic of [true, false]) {
    it(`losing a defense write acknowledgement preserves one credited win (batch support ${atomic})`, { concurrency: false }, async context => {
        const fight = {
            playerName: 'reckoning-cedar', village: 'Stormveil Village', path: 'shinobi',
            sourceId: 'hollow-gate-reckoning-v1:stormveil:triad', proofId: 'tower:proof_no_reply_100',
            outcome: 'win', startedAt: 5_200, now: 6_000,
        } as const;
        await stateApi.applyWorldCrisis80AdminAction({ action: 'awaken-now', now: 5_000 });
        const key = stateApi.WORLD_CRISIS_80_STATE_KEY;
        const descriptor = Object.getOwnPropertyDescriptor(kv, 'compareSetMany');
        assert.ok(descriptor);
        if (!atomic) kv.compareSetMany = undefined;
        const cas = kv.compareSet.bind(kv);
        let lost = false;
        context.mock.method(kv, 'compareSet', async (...args: Parameters<typeof cas>) => {
            const written = await cas(...args);
            if (written && args[0] === key && !lost) {
                lost = true;
                throw new Error('defense acknowledgement lost');
            }
            return written;
        });
        try {
            await stateApi.readWorldCrisis80ProjectionCached();
            await assert.rejects(stateApi.recordWorldCrisis80Defense(fight), /defense acknowledgement lost/);
            const updated = await stateApi.readWorldCrisis80ProjectionCached();
            assert.equal(updated.totalShinobiDefenses, 1);
            const replay = await stateApi.recordWorldCrisis80Defense(fight);
            assert.equal(replay.totalShinobiDefenses, 1);
            assert.equal(replay.revision, updated.revision);
            assert.deepEqual(replay.topDefenders.map(d => d.wins), [1]);
        } finally {
            Object.defineProperty(kv, 'compareSetMany', descriptor);
        }
    });
}
