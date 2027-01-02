import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'raid-authority-integration-test-secret';

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const FIELD_MISSION = 'fetch-d-supply-trail';
let raidStartDailyResetDelay: typeof import('./raid-start.js').raidStartDailyResetDelay;
let MAX_RAID_STARTS_PER_DAY: typeof import('./raid-start.js').MAX_RAID_STARTS_PER_DAY;
let utcDateKey: typeof import('./_progress.js').utcDateKey;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let onlineStore: typeof import('../_realtime/online-store.js').onlineStore;
let raidStart: Handler;
let reportRaid: Handler;
let settleRaidProgression: typeof import('./_raid-progression.js').settleRaidProgression;
let settleMissionOutpostRaid: typeof import('./_raid-progression.js').settleMissionOutpostRaid;
let settleRaidTerritoryDamage: typeof import('./_raid-territory.js').settleRaidTerritoryDamage;
let raidTerritoryProofKey: typeof import('./_raid-territory.js').raidTerritoryProofKey;
let sealedWorldRaidAttacker: typeof import('../pvp/session.js').sealedWorldRaidAttacker;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ onlineStore } = await import('../_realtime/online-store.js'));
    ({ settleRaidProgression } = await import('./_raid-progression.js'));
    ({ settleMissionOutpostRaid } = await import('./_raid-progression.js'));
    ({ settleRaidTerritoryDamage, raidTerritoryProofKey } = await import('./_raid-territory.js'));
    ({ sealedWorldRaidAttacker } = await import('../pvp/session.js'));
    const raidStartModule = await import('./raid-start.js');
    raidStart = raidStartModule.default as unknown as Handler;
    raidStartDailyResetDelay = raidStartModule.raidStartDailyResetDelay;
    MAX_RAID_STARTS_PER_DAY = raidStartModule.MAX_RAID_STARTS_PER_DAY;
    ({ utcDateKey } = await import('./_progress.js'));
    reportRaid = (await import('./report-raid.js')).default as unknown as Handler;
});

beforeEach(async () => {
    for (const pattern of [
        'save:raidauth*',
        'save:raidattack*',
        'save:raiddefender*',
        'raid-start-request:raidauth*',
        'raid-start-count:raidauth*',
        'raid-start-daily:raidauth*',
        'raid-token:raidauth*',
        'raid-report-*:*',
        'raid-territory-proof:*',
        'pvp:raidbattle*',
        'world:territory:18',
        'world-boss-event:*',
        'legacy:stats:raidauth*',
        'missions:progress:raidauth*',
        'ratelimit:*raidauth*',
        'ratelimit:*raidattack*',
        'ratelimit:*raiddefender*',
        'lock:*raidauth*',
        'lock:*raidattack*',
        'lock:*raiddefender*',
    ]) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) {
        if (player.name.startsWith('raidauth') || player.name.startsWith('raidattack') || player.name.startsWith('raiddefender')) {
            onlineStore.remove(player.name);
        }
    }
});

after(() => {
    delete process.env.SESSION_SECRET;
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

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

async function post(handler: Handler, playerName: string, body: Record<string, unknown>): Promise<Out> {
    const output = response();
    await handler({
        method: 'POST',
        body: { playerName, ...body },
        headers: {
            'content-type': 'application/json',
            'x-player-token': issuePlayerToken(playerName) ?? '',
        },
        socket: { remoteAddress: `127.3.0.${playerName.length}` },
    } as never, output.res);
    return output.out;
}

async function seed(playerName: string, character: Record<string, unknown> = {}, record: Record<string, unknown> = {}) {
    await kv.set(`save:${playerName}`, {
        _saveVersion: 1,
        currentSector: 18,
        acceptedMissionIds: [],
        missionProgress: {},
        ...record,
        character: {
            name: playerName,
            level: 20,
            rankTitle: 'Genin',
            profession: 'healer',
            professionRank: 1,
            professionXp: 0,
            village: 'Leaf',
            clan: 'LeafClan',
            hp: 100,
            maxHp: 100,
            stamina: 100,
            maxStamina: 100,
            ryo: 0,
            inventory: [],
            ...character,
        },
    });
}

describe('sealed raid authority', () => {
    it('computes the next reset from UTC midnight', () => {
        assert.equal(raidStartDailyResetDelay(Date.UTC(2026, 8, 24, 23, 59, 59, 500)), 500);
    });

    it('rejects Sunscar as a field raid destination', async () => {
        const player = 'raidauthsunscar';
        await seed(player);
        const out = await post(raidStart, player, { requestId: 'sunscarraidrequest01', sector: 54 });
        assert.equal(out.statusCode, 400);
        assert.equal(out.body?.error, 'Invalid raid sector.');
    });

    it('seals a village-themed, attacker-level AI when no defender is queued', async () => {
        const player = 'raidauthvillagefallback';
        await seed(player, { level: 31, village: 'Stormveil Village', clan: 'Stormveil Clan' });
        await onlineStore.upsert({ name: player, sector: 18, character: { name: player, hp: 100, maxHp: 100 } });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Ashen Leaf Village',
            ownerClan: 'Ashen Leaf Clan',
            hp: 20_000,
        });

        const started = await post(raidStart, player, { requestId: 'raidvillagefallback01', sector: 18 });
        assert.equal(started.statusCode, 200);
        assert.equal(started.body?.source, 'field-raid');
        assert.equal(started.body?.opponentId, 'story-ai-ashen-leaf-village-25');
        const token = await kv.get<Record<string, unknown>>(`raid-token:${player}:${started.body?.token}`);
        assert.equal(token?.aiId, 'story-ai-ashen-leaf-village-25');
        assert.deepEqual(token?.scaling, { level: 31 });
    });

    describe('a village with a guard on its roster', () => {
        const guard = 'raiddefenderposted';
        async function postRaid(player: string) {
            await seed(player, { level: 31, village: 'Stormveil Village', clan: 'Stormveil Clan' });
            await seed(guard, { village: 'Ashen Leaf Village', clan: 'Ashen Leaf Clan' });
            onlineStore.upsert({ name: player, sector: 18, character: { name: player, hp: 100, maxHp: 100 } });
            await kv.set('world:territory:18', { sector: 18, ownerVillage: 'Ashen Leaf Village', ownerClan: 'Ashen Leaf Clan', hp: 20_000 });
            await kv.set(`guard:${guard}`, { name: guard, village: 'Ashen Leaf Village', level: 20, lastSeen: Date.now() }, { ex: 300 });
        }
        beforeEach(async () => { await kv.del(`guard:${guard}`); });
        after(async () => { await kv.del(`guard:${guard}`); });

        it('falls back to the garrison when that guard is offline', async () => {
            const player = 'raidauthguardoffline';
            await postRaid(player);
            const started = await post(raidStart, player, { requestId: 'raidguardofflinerequest1', sector: 18 });
            assert.equal(started.statusCode, 200);
            assert.equal(started.body?.source, 'field-raid');
        });

        it('falls back to the garrison when that guard is somewhere else', async () => {
            const player = 'raidauthguardaway';
            await postRaid(player);
            onlineStore.upsert({ name: guard, sector: 0, character: { name: guard, hp: 100, maxHp: 100 } });
            const started = await post(raidStart, player, { requestId: 'raidguardawayrequest0001', sector: 18 });
            assert.equal(started.statusCode, 200);
            assert.equal(started.body?.source, 'field-raid');
        });

        it('still sends the raider to the guard who is standing in the sector', async () => {
            const player = 'raidauthguardhere';
            await postRaid(player);
            onlineStore.upsert({ name: guard, sector: 18, character: { name: guard, hp: 100, maxHp: 100 } });
            const started = await post(raidStart, player, { requestId: 'raidguardhererequest0001', sector: 18 });
            assert.equal(started.statusCode, 409);
            assert.match(String(started.body?.error), /no server-authorized raid target/);
        });

        for (const [kind, extra] of [
            ['unconscious', { hp: 0, hospitalized: true }],
            ['shielded', { pvpShieldUntil: Date.now() + 600_000 }],
        ] as const) {
            it(`allows the garrison when an in-sector guard is ${kind}`, async () => {
                const player = `raidauthguard${kind}`;
                await postRaid(player);
                await seed(guard, { village: 'Ashen Leaf Village', clan: 'Ashen Leaf Clan', ...extra });
                onlineStore.upsert({ name: guard, sector: 18, character: { name: guard, hp: 100, maxHp: 100 } });
                const started = await post(raidStart, player, { requestId: `raidguard${kind}request1`, sector: 18 });
                assert.equal(started.statusCode, 200);
                assert.equal(started.body?.source, 'field-raid');
            });
        }

        it('allows the garrison while the in-sector guard waits for a boss team without an active fight', async () => {
            const player = 'raidauthguardbossqueue';
            await postRaid(player);
            onlineStore.upsert({ name: guard, sector: 18, character: { name: guard, hp: 100, maxHp: 100 } });
            const now = Date.now();
            await kv.set('world-boss-event:active', 'raid-guard-queue');
            await kv.set('world-boss-event:raid-guard-queue', { eventId: 'raid-guard-queue', bossId: 'hollow-beast', status: 'roaming', hp: 100, hpMax: 100,
                startedAt: now - 1000, roamEndsAt: now + 60_000, endsAt: now + 120_000, endedAt: null });
            await kv.set('world-boss-event:raid-guard-queue:queue', { tickets: [{ slug: guard }], activeMatchIds: [], updatedAt: now });
            const started = await post(raidStart, player, { requestId: 'raidguardbossqueuerequest1', sector: 18 });
            assert.equal(started.statusCode, 200);
            assert.equal(started.body?.source, 'field-raid');
        });
    });

    it('routes field raid objectives through village garrisons, not wilderness mission outposts', async () => {
        const player = 'raidauthmissiontarget';
        await seed(player, {
            level: 1,
            serverFieldMissionRuns: {
                [FIELD_MISSION]: { missionId: FIELD_MISSION, runId: 'fieldrunmissiontarget01', acceptedAt: Date.now() - 1_000 },
            },
        }, { acceptedMissionIds: [FIELD_MISSION] });
        onlineStore.upsert({ name: player, sector: 18, character: { name: player, hp: 100, maxHp: 100 } });

        const legacyOutpost = await post(raidStart, player, {
            requestId: 'missionwrongsectorrequest01', missionId: FIELD_MISSION, sector: 18,
            aiId: 'builtin-ai-academy-sparring',
        });
        assert.equal(legacyOutpost.statusCode, 409);
        assert.equal(legacyOutpost.body?.reason, 'village-raid-required');

        assert.equal(await kv.get(`raid-start-count:${player}:${utcDateKey()}`), null);
    });

    it('a legacy wilderness outpost proof does not stamp village raid progress', async () => {
        const player = 'raidauthmissiononly';
        const acceptedAt = Date.now() - 1_000;
        await seed(player, {
            level: 1,
            profession: 'vanguard',
            professionRank: 10,
            professionXp: 123,
            ryo: 77,
            honorSeals: 4,
            serverFieldMissionRuns: {
                [FIELD_MISSION]: { missionId: FIELD_MISSION, runId: 'fieldrunmissiononly001', acceptedAt },
            },
        }, { acceptedMissionIds: [FIELD_MISSION] });
        await kv.set('world:territory:18', {
            sector: 18, ownerVillage: 'Mist', ownerClan: 'MistClan', hp: 20_000,
            guards: [], controlScore: 0, terrainBuffStat: 'bukijutsuOffense', warSupply: 0, updatedAt: Date.now(),
        });
        const { missionProgressReceiptKey } = await import('./_mission-progress-receipt.js');
        const first = await settleMissionOutpostRaid({
            playerName: player, missionId: FIELD_MISSION, proofId: 'mission-outpost-proof-0001', proofAt: Date.now(), sector: 18,
        });
        const replay = await settleMissionOutpostRaid({
            playerName: player, missionId: FIELD_MISSION, proofId: 'mission-outpost-proof-0001', proofAt: Date.now(), sector: 18,
        });
        const receipt = await kv.get<Record<string, unknown>>(missionProgressReceiptKey(player, FIELD_MISSION));
        const save = await kv.get<Record<string, unknown>>(`save:${player}`);
        const territory = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.deepEqual(first.fetchMissionsCredited, []);
        assert.deepEqual(replay.fetchMissionsCredited, []);
        assert.equal(receipt?.raidCount ?? 0, 0, 'a wilderness mission outpost is no longer valid raid evidence');
        assert.equal(first.xpAwarded, 0);
        assert.equal(first.bonusRyo, 0);
        assert.equal(first.bonusSeals, 0);
        assert.equal(first.territoryDamage, 0);
        assert.equal((save?.character as Record<string, unknown>)?.professionXp, 123);
        assert.equal((save?.character as Record<string, unknown>)?.ryo, 77);
        assert.equal((save?.character as Record<string, unknown>)?.honorSeals, 4);
        assert.equal(await kv.get(`legacy:stats:${player}`), null);
        assert.equal(territory?.hp, 20_000);
    });

    it('does not credit a replacement contract run from an older mission raid', async () => {
        const player = 'raidauthreplacedrun';
        await seed(player, {
            level: 1,
            serverFieldMissionRuns: {
                [FIELD_MISSION]: { missionId: FIELD_MISSION, runId: 'fieldrunreplacement01', acceptedAt: Date.now() - 1_000 },
            },
        }, { acceptedMissionIds: [FIELD_MISSION] });
        const settled = await settleMissionOutpostRaid({
            playerName: player, missionId: FIELD_MISSION, missionRunId: 'fieldrunprevious001',
            proofId: 'mission-outpost-old-proof-0001', proofAt: Date.now(), sector: 18,
        });
        const { missionProgressReceiptKey } = await import('./_mission-progress-receipt.js');
        assert.deepEqual(settled.fetchMissionsCredited, []);
        assert.equal(await kv.get(missionProgressReceiptKey(player, FIELD_MISSION)), null);
    });

    it('replays one launch before throttling and reconstructs its exact missing token', async () => {
        const player = 'raidauthlaunch';
        const acceptedAt = Date.now() - 1_000;
        await seed(player, {
            serverFieldMissionRuns: {
                [FIELD_MISSION]: { missionId: FIELD_MISSION, runId: 'fieldrunlaunch001', acceptedAt },
            },
        }, { acceptedMissionIds: [FIELD_MISSION] });
        onlineStore.upsert({ name: player, sector: 18, character: { name: player, hp: 100, maxHp: 100 } });

        const requestId = 'raidlaunchrequest01';
        const [first, concurrentReplay] = await Promise.all([
            post(raidStart, player, { requestId, sector: 18 }),
            post(raidStart, player, { requestId, sector: 18 }),
        ]);
        assert.equal(first.statusCode, 200);
        assert.equal(concurrentReplay.statusCode, 200);
        assert.equal(first.body?.token, concurrentReplay.body?.token);
        const token = String(first.body?.token);
        assert.match(token, /^[A-Za-z0-9]{16,96}$/);

        await kv.del(`raid-token:${player}:${token}`);
        const healed = await post(raidStart, player, { requestId, sector: 18 });
        assert.equal(healed.statusCode, 200);
        assert.equal(healed.body?.token, token);
        assert.equal(healed.body?.replayed, true);
        const restored = await kv.get<Record<string, unknown>>(`raid-token:${player}:${token}`);
        assert.equal(restored?.requestId, requestId);
        assert.equal(restored?.sector, 18);
    });

    it('returns the UTC reset deadline when the daily launch cap is reached', async (t) => {
        // The seeded counter's day and raid-start's own day both come from a
        // no-argument `new Date()`, and retryAfterMs counts down to the next
        // UTC midnight. A run that straddles midnight would seed a day the
        // handler no longer counts. Freeze Date (Date.now and new Date alike)
        // for the whole check.
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
        const player = 'raidauthdailycap';
        const acceptedAt = Date.now() - 1_000;
        await seed(player, {
            serverFieldMissionRuns: {
                [FIELD_MISSION]: { missionId: FIELD_MISSION, runId: 'fieldrundailycap001', acceptedAt },
            },
        }, { acceptedMissionIds: [FIELD_MISSION] });
        onlineStore.upsert({ name: player, sector: 18, character: { name: player, hp: 100, maxHp: 100 } });
        await kv.set(`raid-start-count:${player}:${utcDateKey()}`, MAX_RAID_STARTS_PER_DAY);

        const requestId = 'raid-daily-cap-request01';
        const capped = await post(raidStart, player, { requestId, sector: 18 });
        assert.equal(capped.statusCode, 200);
        assert.equal(capped.body?.reason, 'daily-mint-cap');
        assert.equal(capped.body?.token, null);
        assert.ok(Number(capped.body?.retryAfterMs) > 0);
        assert.ok(Math.abs(Number(capped.body?.retryAfterMs) - raidStartDailyResetDelay()) < 1_000);

        const replayed = await post(raidStart, player, { requestId, sector: 18 });
        assert.equal(replayed.statusCode, 200);
        assert.equal(replayed.body?.reason, 'daily-mint-cap');
        assert.equal(replayed.body?.retryAfterMs, capped.body?.retryAfterMs);
    });

    // The daily launch cap, end to end. Each case freezes Date and steps it past
    // the 30-second launch throttle between new launches, so only the daily cap
    // decides. Earlier launches are seeded through the legacy counter, which
    // the handler adds to its durable launch receipts.
    async function seedLaunchCapPlayer(player: string, launchedToday: number) {
        // Every case restarts the frozen clock, so throttle windows left by an
        // earlier case would read as still open.
        (await import('../_ratelimit.js')).__resetRateLimitsForTest();
        await seed(player, {
            serverFieldMissionRuns: {
                [FIELD_MISSION]: { missionId: FIELD_MISSION, runId: `fieldrun${player}`, acceptedAt: Date.now() - 1_000 },
            },
        }, { acceptedMissionIds: [FIELD_MISSION] });
        onlineStore.upsert({ name: player, sector: 18, character: { name: player, hp: 100, maxHp: 100 } });
        await kv.set(`raid-start-count:${player}:${utcDateKey()}`, launchedToday);
    }
    const launch = (player: string, requestId: string) => post(raidStart, player, { requestId, sector: 18 });
    const PAST_THROTTLE_MS = 31_000;

    it('allows 100 AI raid launches per UTC day', () => {
        assert.equal(MAX_RAID_STARTS_PER_DAY, 100);
    });

    it('allows the 100th launch, blocks the 101st, and never spends a slot on a retry', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-03T12:00:00.000Z') });
        const player = 'raidauthlaunchcap';
        await seedLaunchCapPlayer(player, 99);

        const hundredth = await launch(player, 'raid-cap-launch-100');
        assert.equal(hundredth.statusCode, 200);
        assert.equal(hundredth.body?.reason, undefined);
        assert.match(String(hundredth.body?.token), /^[A-Za-z0-9]{16,96}$/);

        // A lost response retried at the cap recovers the same launch.
        t.mock.timers.tick(PAST_THROTTLE_MS);
        const retried = await launch(player, 'raid-cap-launch-100');
        assert.equal(retried.statusCode, 200);
        assert.equal(retried.body?.token, hundredth.body?.token);
        assert.equal(retried.body?.replayed, true);

        t.mock.timers.tick(PAST_THROTTLE_MS);
        const hundredFirst = await launch(player, 'raid-cap-launch-101');
        assert.equal(hundredFirst.statusCode, 200);
        assert.equal(hundredFirst.body?.reason, 'daily-mint-cap');
        assert.equal(hundredFirst.body?.token, null);
    });

    it('a retry before the cap does not consume a slot', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-03T12:00:00.000Z') });
        const player = 'raidauthlaunchretry';
        await seedLaunchCapPlayer(player, 98);

        const ninetyNinth = await launch(player, 'raid-retry-launch-099');
        assert.ok(ninetyNinth.body?.token);
        for (let attempt = 0; attempt < 3; attempt++) {
            t.mock.timers.tick(PAST_THROTTLE_MS);
            const retried = await launch(player, 'raid-retry-launch-099');
            assert.equal(retried.body?.token, ninetyNinth.body?.token);
        }
        // Three retries later, the 100th launch is still available.
        t.mock.timers.tick(PAST_THROTTLE_MS);
        const hundredth = await launch(player, 'raid-retry-launch-100');
        assert.equal(hundredth.body?.reason, undefined);
        assert.ok(hundredth.body?.token);
        assert.notEqual(hundredth.body?.token, ninetyNinth.body?.token);
    });

    it('counts a lost or expired launch toward the day', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-03T12:00:00.000Z') });
        const player = 'raidauthlaunchspent';
        await seedLaunchCapPlayer(player, 98);

        const lost = await launch(player, 'raid-spent-launch-lost');
        const lostToken = String(lost.body?.token);
        const tokenKey = `raid-token:${player}:${lostToken}`;
        const tokenRecord = await kv.get<Record<string, unknown>>(tokenKey);
        await kv.set(tokenKey, { ...tokenRecord, status: 'settled' });
        const lostReplay = await launch(player, 'raid-spent-launch-lost');
        assert.equal(lostReplay.statusCode, 409);
        assert.equal(lostReplay.body?.reason, 'raid-launch-spent');

        t.mock.timers.tick(PAST_THROTTLE_MS);
        const expiring = await launch(player, 'raid-spent-launch-expired');
        assert.ok(expiring.body?.token);
        // Past the 5-minute token lifetime, unused.
        t.mock.timers.tick(6 * 60_000);
        const expiredReplay = await launch(player, 'raid-spent-launch-expired');
        assert.equal(expiredReplay.statusCode, 409);
        assert.equal(expiredReplay.body?.reason, 'raid-launch-expired');

        const next = await launch(player, 'raid-spent-launch-next');
        assert.equal(next.body?.reason, 'daily-mint-cap');
        assert.equal(next.body?.token, null);
    });

    it('resets the launch count at midnight UTC', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-03T23:58:00.000Z') });
        const player = 'raidauthlaunchreset';
        await seedLaunchCapPlayer(player, 99);

        // The 100th launch lands as a durable receipt dated 2026-11-03.
        const lastOfDay = await launch(player, 'raid-reset-launch-day1');
        assert.ok(lastOfDay.body?.token);
        t.mock.timers.tick(PAST_THROTTLE_MS);
        const capped = await launch(player, 'raid-reset-launch-capped');
        assert.equal(capped.body?.reason, 'daily-mint-cap');
        const resetAt = Date.parse('2026-11-04T00:00:00.000Z');
        assert.equal(capped.body?.retryAfterMs, resetAt - Date.now());

        // Just before midnight it is still the old day.
        t.mock.timers.tick(resetAt - PAST_THROTTLE_MS - Date.now());
        const stillCapped = await launch(player, 'raid-reset-launch-2359');
        assert.equal(stillCapped.body?.reason, 'daily-mint-cap');

        // At midnight the old receipt is still stored but no longer counts.
        t.mock.timers.tick(PAST_THROTTLE_MS);
        const firstOfDay = await launch(player, 'raid-reset-launch-day2');
        assert.equal(firstOfDay.statusCode, 200);
        assert.equal(firstOfDay.body?.reason, undefined);
        assert.ok(firstOfDay.body?.token);
        assert.ok(await kv.get(`raid-start-request:${player}:raid-reset-launch-day1`));
    });

    it('binds PvP raid credit to the sealed creator side, not fighter ordering', async () => {
        const attacker = 'raidattackertwo';
        const defender = 'raiddefenderone';
        await seed(attacker);
        await seed(defender, { village: 'Mist', clan: 'MistClan' });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 20_000,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
        });
        const base = {
            p1: { name: defender, character: {} },
            p2: { name: attacker, character: {} },
            status: 'done',
            joined: { p1: true, p2: true },
            rewardAuthority: 'world',
            worldAttacker: { side: 'p2', name: attacker },
            baseRewards: true,
            rewardSector: 18,
            createdAt: Date.now(),
            // persistedSession stamps endedAt when a row goes terminal; these
            // rows are written straight to kv, so they supply their own.
            endedAt: Date.now(),
        };
        // The seal now carries the attacker's village and clan alongside side and
        // name. These fighters have empty characters, so both read empty here;
        // what this case proves is unchanged — the attacker resolves from the
        // sealed side, not from fighter ordering.
        assert.deepEqual(sealedWorldRaidAttacker(base as never),
            { side: 'p2', name: attacker, village: '', clan: '' });
        // Identity does propagate when the fighter snapshot carries it, which is
        // what the home-defense multiplier and territory checks read downstream.
        assert.deepEqual(
            sealedWorldRaidAttacker({
                ...base,
                p2: { name: attacker, character: { village: 'Leaf', clan: 'LeafClan' } },
            } as never),
            { side: 'p2', name: attacker, village: 'Leaf', clan: 'LeafClan' },
        );
        // And a worldAttacker claim contradicting the sealed fighter is refused
        // outright rather than quietly resolved to the fighter's own values.
        assert.equal(
            sealedWorldRaidAttacker({
                ...base,
                p2: { name: attacker, character: { village: 'Leaf', clan: 'LeafClan' } },
                worldAttacker: { side: 'p2', name: attacker, village: 'Mist' },
            } as never),
            null,
        );

        await kv.set('pvp:raidbattleattackerwin', { ...base, battleId: 'raidbattleattackerwin', winner: 'p2' });
        const won = await post(reportRaid, attacker, { battleId: 'raidbattleattackerwin' });
        assert.equal(won.statusCode, 200);
        assert.equal(won.body?.ok, true);
        assert.equal(won.body?.battleId, 'raidbattleattackerwin');

        await kv.set('pvp:raidbattledefenderwin', { ...base, battleId: 'raidbattledefenderwin', winner: 'p1' });
        const defended = await post(reportRaid, defender, { battleId: 'raidbattledefenderwin' });
        assert.equal(defended.statusCode, 409);
        assert.match(String(defended.body?.error), /sealed raid attacker/);
    });

    it('acknowledges a Death\'s Gate win without field-raid credit, even after the live row expires', async () => {
        const player = 'raidauthdeathsgate';
        const opponent = 'raiddefenderdeathsgate';
        const battleId = 'raidbattledeathsgate';
        const now = Date.now();
        await seed(player);
        await seed(opponent);
        const session = {
            battleId,
            p1: { name: player, character: {} },
            p2: { name: opponent, character: {} },
            status: 'done',
            winner: 'p1',
            joined: { p1: true, p2: true },
            rewardAuthority: 'world',
            baseRewards: true,
            worldAttacker: { side: 'p1', name: player },
            rewardSector: 99,
            createdAt: now - 60_000,
            endedAt: now - 1_000,
        };
        await kv.set(`pvp:${battleId}`, session);
        const first = await post(reportRaid, player, { battleId });
        assert.equal(first.statusCode, 200, JSON.stringify(first.body));
        assert.deepEqual(first.body?.fetchMissionsCredited, []);
        assert.equal(first.body?.reason, 'non-field-raid-sector');
        const save = await kv.get<Record<string, any>>(`save:${player}`);
        assert.equal(save?.character.raidProgressionSettlements, undefined);

        const { sealPvpRewardRecoverySnapshot } = await import('../pvp/_reward-recovery.js');
        await sealPvpRewardRecoverySnapshot(kv, battleId, session as never);
        await kv.del(`pvp:${battleId}`);
        const replay = await post(reportRaid, player, { battleId });
        assert.equal(replay.statusCode, 200, JSON.stringify(replay.body));
        assert.deepEqual(replay.body?.fetchMissionsCredited, []);
    });

    it('never damages self-controlled territory and returns the post-Legacy save projection', async () => {
        const player = 'raidauthselfterritory';
        await seed(player);
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Leaf',
            ownerClan: 'LeafClan',
            hp: 20_000,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
        });
        const direct = await settleRaidTerritoryDamage({
            playerName: player,
            proofId: 'selfterritoryproof01',
            sector: 18,
        });
        assert.equal(direct.amount, 0);
        const territory = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.equal(territory?.hp, 20_000);

        const progressed = await settleRaidProgression({
            playerName: player,
            proofId: 'raidprogressionsnapshot01',
            proofAt: Date.now(),
            sector: 18,
        });
        const latest = await kv.get<Record<string, unknown>>(`save:${player}`);
        assert.equal(progressed._saveVersion, latest?._saveVersion);
        assert.deepEqual(progressed.character, latest?.character);
        assert.equal(progressed.settlement.territoryDamage, 0);
        const replay = await settleRaidProgression({
            playerName: player,
            proofId: 'raidprogressionsnapshot01',
            proofAt: Date.now(),
            sector: 18,
        });
        assert.equal(replay.replayed, true);
        const receipts = (await kv.get<Record<string, unknown>>('world:territory:18'))?.serverRaidDamageReceipts as unknown[];
        assert.equal(receipts.length, 2, 'one direct proof plus one raid proof; replay adds none');
    });

    it('replays the original amount after more than 160 cross-player sector receipts evict its audit row', async () => {
        const original = 'raidauthevictoriginal';
        await seed(original, { village: 'Leaf', clan: 'LeafClan' });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 20_000,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
        });
        const proofId = 'raid-territory-evicted-original-proof';
        const first = await settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 });
        assert.equal(first.amount, 250);
        assert.equal(first.replayed, false);

        for (let index = 0; index < 161; index += 1) {
            const player = `raidauthcrowd${index}`;
            await seed(player, { village: 'Mist', clan: 'MistClan' });
            const settled = await settleRaidTerritoryDamage({
                playerName: player,
                proofId: `raid-territory-crowd-proof-${index}`,
                sector: 18,
            });
            assert.equal(settled.amount, 0);
        }
        const beforeReplay = await kv.get<Record<string, unknown>>('world:territory:18');
        const audit = beforeReplay?.serverRaidDamageReceipts as Array<Record<string, unknown>>;
        assert.equal(audit.some((entry) => entry.proofId === proofId), false, 'bounded sector audit evicted the original proof');
        assert.equal(beforeReplay?.hp, 19_750);

        const replay = await settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 });
        assert.equal(replay.proofId, proofId);
        assert.equal(replay.playerName, original);
        assert.equal(replay.amount, 250);
        assert.equal(replay.sector, 18);
        assert.equal(replay.hpAfter, 19_750);
        assert.equal(replay.destroyed, false);
        assert.equal(replay.replayed, true);
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.hp, 19_750, 'durable proof prevents a second hit');
    });

    it('helps a crash-pinned HP mutation forward before 161 later raids can evict and replay it', async () => {
        const original = 'raidauthcrashoriginal';
        await seed(original, { village: 'Leaf', clan: 'LeafClan' });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 20_000,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
        });
        const proofId = 'raid-territory-crash-pinned-proof';
        const proofKey = raidTerritoryProofKey(proofId);
        const originalSet = kv.set.bind(kv);
        let failedTerminalWrite = false;
        kv.set = (async (key: string, value: unknown, options?: { ex?: number; nx?: boolean }) => {
            if (!failedTerminalWrite && key === proofKey) {
                failedTerminalWrite = true;
                throw new Error('simulated-process-death-before-terminal-proof');
            }
            return originalSet(key, value, options);
        }) as typeof kv.set;
        try {
            await assert.rejects(
                settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 }),
                /simulated-process-death-before-terminal-proof/,
            );
        } finally {
            kv.set = originalSet as typeof kv.set;
        }

        assert.equal(failedTerminalWrite, true);
        const crashed = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.equal(crashed?.hp, 19_750, 'HP and the pending proof commit in the same territory row');
        assert.equal(
            (crashed?.serverRaidDamagePending as Record<string, unknown>)?.proofId,
            proofId,
            'the unfinalized result remains pinned outside the bounded audit ring',
        );
        assert.equal(await kv.get(proofKey), null);

        for (let index = 0; index < 161; index += 1) {
            const player = `raidauthcrashcrowd${index}`;
            await seed(player, { village: 'Mist', clan: 'MistClan' });
            const settled = await settleRaidTerritoryDamage({
                playerName: player,
                proofId: `raid-territory-crash-crowd-${index}`,
                sector: 18,
            });
            assert.equal(settled.amount, 0);
        }

        const afterCrowd = await kv.get<Record<string, unknown>>('world:territory:18');
        const audit = afterCrowd?.serverRaidDamageReceipts as Array<Record<string, unknown>>;
        assert.equal(audit.some((entry) => entry.proofId === proofId), false, 'later receipts evict only after help-forward');
        assert.equal(Object.prototype.hasOwnProperty.call(afterCrowd ?? {}, 'serverRaidDamagePending'), false);
        assert.equal((await kv.get<Record<string, unknown>>(proofKey))?.proofId, proofId);
        assert.equal(afterCrowd?.hp, 19_750);

        const replay = await settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 });
        assert.equal(replay.proofId, proofId);
        assert.equal(replay.playerName, original);
        assert.equal(replay.amount, 250);
        assert.equal(replay.hpAfter, 19_750);
        assert.equal(replay.replayed, true);
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.hp, 19_750);
    });

    it('recovers a committed terminal-proof write whose acknowledgement is lost', async () => {
        const player = 'raidauthlostproofack';
        await seed(player, { village: 'Leaf', clan: 'LeafClan' });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 20_000,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
        });
        const proofId = 'raid-territory-lost-terminal-ack-proof';
        const proofKey = raidTerritoryProofKey(proofId);
        const originalSet = kv.set.bind(kv);
        let lostAck = false;
        kv.set = (async (key: string, value: unknown, options?: { ex?: number; nx?: boolean }) => {
            const result = await originalSet(key, value, options);
            if (!lostAck && key === proofKey) {
                lostAck = true;
                throw new Error('simulated-committed-terminal-ack-loss');
            }
            return result;
        }) as typeof kv.set;
        let first: Awaited<ReturnType<typeof settleRaidTerritoryDamage>>;
        try {
            first = await settleRaidTerritoryDamage({ playerName: player, proofId, sector: 18 });
        } finally {
            kv.set = originalSet as typeof kv.set;
        }

        assert.equal(lostAck, true);
        assert.equal(first!.proofId, proofId);
        assert.equal(first!.playerName, player);
        assert.equal(first!.amount, 250);
        assert.equal(first!.hpAfter, 19_750);
        assert.equal(first!.replayed, false);
        const territory = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.equal(territory?.hp, 19_750);
        assert.equal(Object.prototype.hasOwnProperty.call(territory ?? {}, 'serverRaidDamagePending'), false);
        assert.equal((await kv.get<Record<string, unknown>>(proofKey))?.proofId, proofId);
        const replay = await settleRaidTerritoryDamage({ playerName: player, proofId, sector: 18 });
        assert.equal(replay.replayed, true);
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.hp, 19_750);
    });

    it('pins and help-forwards a rolling-upgrade audit receipt before backfilling its terminal key', async () => {
        const original = 'raidauthrollingproof';
        const helper = 'raidauthrollinghelper';
        await seed(original, { village: 'Leaf', clan: 'LeafClan' });
        await seed(helper, { village: 'Mist', clan: 'MistClan' });
        const proofId = 'raid-territory-rolling-upgrade-proof';
        const legacyReceipt = {
            proofId,
            playerName: original,
            amount: 250,
            hpAfter: 19_750,
            destroyed: false,
            at: Date.now() - 1_000,
        };
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 19_750,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
            serverRaidDamageReceipts: [legacyReceipt],
        });

        const proofKey = raidTerritoryProofKey(proofId);
        const originalSet = kv.set.bind(kv);
        let failedTerminalWrite = false;
        kv.set = (async (key: string, value: unknown, options?: { ex?: number; nx?: boolean }) => {
            if (!failedTerminalWrite && key === proofKey) {
                failedTerminalWrite = true;
                throw new Error('simulated-rolling-backfill-crash');
            }
            return originalSet(key, value, options);
        }) as typeof kv.set;
        try {
            await assert.rejects(
                settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 }),
                /simulated-rolling-backfill-crash/,
            );
        } finally {
            kv.set = originalSet as typeof kv.set;
        }
        assert.equal(
            ((await kv.get<Record<string, unknown>>('world:territory:18'))?.serverRaidDamagePending as Record<string, unknown>)?.proofId,
            proofId,
        );

        const helped = await settleRaidTerritoryDamage({
            playerName: helper,
            proofId: 'raid-territory-rolling-helper-proof',
            sector: 18,
        });
        assert.equal(helped.amount, 0);
        const replay = await settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 });
        assert.equal(replay.proofId, proofId);
        assert.equal(replay.playerName, original);
        assert.equal(replay.amount, 250);
        assert.equal(replay.hpAfter, 19_750);
        assert.equal(replay.replayed, true);
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.hp, 19_750);
    });

    it('preserves a zero-damage self-owned result after audit eviction and an ownership change', async () => {
        const original = 'raidauthzeroowner';
        await seed(original, { village: 'Leaf', clan: 'LeafClan' });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Leaf',
            ownerClan: 'LeafClan',
            hp: 20_000,
            guards: [],
            controlScore: 0,
            terrainBuffStat: 'bukijutsuOffense',
            warSupply: 0,
            updatedAt: Date.now(),
        });
        const proofId = 'raid-territory-zero-owner-proof';
        const first = await settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 });
        assert.equal(first.amount, 0);

        const changed = await kv.get<Record<string, unknown>>('world:territory:18');
        await kv.set('world:territory:18', { ...changed, ownerVillage: 'Mist', ownerClan: 'MistClan', hp: 20_000 });
        for (let index = 0; index < 161; index += 1) {
            const player = `raidauthzerocrowd${index}`;
            await seed(player, { village: 'Mist', clan: 'MistClan' });
            await settleRaidTerritoryDamage({
                playerName: player,
                proofId: `raid-territory-zero-crowd-${index}`,
                sector: 18,
            });
        }
        const beforeReplay = await kv.get<Record<string, unknown>>('world:territory:18');
        const audit = beforeReplay?.serverRaidDamageReceipts as Array<Record<string, unknown>>;
        assert.equal(audit.some((entry) => entry.proofId === proofId), false);
        const replay = await settleRaidTerritoryDamage({ playerName: original, proofId, sector: 18 });
        assert.equal(replay.amount, 0);
        assert.equal(replay.replayed, true);
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.hp, 20_000, 'old self-owned proof cannot damage the new owner');
    });

    it('uses sealed target identity after the fighter switches clan and records target replacement as exact zero', async () => {
        const player = 'raidauthsealedswitch';
        await seed(player, { village: 'Leaf', clan: 'LeafClan' });
        const observedAt = Date.now() - 2_000;
        const evidence = {
            version: 1 as const,
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            raidDamage: 250,
            observedAt,
        };
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 20_000,
            guards: [],
            updatedAt: observedAt,
        });
        await seed(player, { village: 'Mist', clan: 'MistClan' });
        const applied = await settleRaidTerritoryDamage({
            playerName: player,
            proofId: 'sealed-switch-applied-proof',
            sector: 18,
            eventAt: observedAt + 1_000,
            evidence,
        });
        assert.equal(applied.amount, 250, 'current save identity cannot suppress sealed attacker damage');

        const changed = await kv.get<Record<string, unknown>>('world:territory:18');
        await kv.set('world:territory:18', {
            ...changed,
            ownerVillage: 'Cloud',
            ownerClan: 'CloudClan',
            hp: 20_000,
        });
        const superseded = await settleRaidTerritoryDamage({
            playerName: player,
            proofId: 'sealed-switch-superseded-proof',
            sector: 18,
            eventAt: observedAt + 1_500,
            evidence,
        });
        assert.equal(superseded.amount, 0);
        assert.equal(superseded.destroyed, false);
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.hp, 20_000);
    });

    it('opens a fixed breach at zero HP instead of instantly erasing clan ownership', async () => {
        const player = 'raidauthbreach';
        await seed(player, { village: 'Leaf', clan: 'LeafClan' });
        const observedAt = Date.now() - 1_000;
        const evidence = {
            version: 1 as const,
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            raidDamage: 250,
            observedAt,
        };
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 200,
            guards: [],
            controlScore: 75_000,
            warSupply: 0,
            lastSupplyAt: observedAt,
            updatedAt: observedAt,
        });
        const first = await settleRaidTerritoryDamage({
            playerName: player,
            proofId: 'raid-territory-breach-first',
            sector: 18,
            eventAt: observedAt + 500,
            evidence,
        });
        assert.equal(first.amount, 250);
        assert.equal(first.hpAfter, 0);
        assert.equal(first.destroyed, false);
        const breached = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.equal(breached?.ownerClan, 'MistClan');
        assert.equal(breached?.hp, 0);
        assert.ok(Number(breached?.breachedAt) > 0);
        const deadline = breached?.breachEndsAt;

        const second = await settleRaidTerritoryDamage({
            playerName: player,
            proofId: 'raid-territory-breach-second',
            sector: 18,
            eventAt: observedAt + 700,
            evidence,
        });
        assert.equal(second.amount, 0, 'a zero-HP breach cannot absorb wasted raid damage');
        assert.equal((await kv.get<Record<string, unknown>>('world:territory:18'))?.breachEndsAt, deadline);
    });

    it('rejects a stale territory holder without erasing a concurrent row update, then retries exactly', async () => {
        const player = 'raidauthstaleholder';
        await seed(player, { village: 'Leaf', clan: 'LeafClan' });
        await kv.set('world:territory:18', {
            sector: 18,
            ownerVillage: 'Mist',
            ownerClan: 'MistClan',
            hp: 20_000,
            guards: [],
            warSupply: 1,
            updatedAt: Date.now(),
        });
        const originalCompareSet = kv.compareSet.bind(kv);
        let raced = false;
        kv.compareSet = (async (key: string, expected: unknown, value: unknown, options?: { ex?: number }) => {
            if (!raced && key === 'world:territory:18') {
                raced = true;
                const current = await kv.get<Record<string, unknown>>(key);
                assert.ok(current);
                assert.equal(await originalCompareSet(key, current, { ...current, warSupply: 77 }), true);
            }
            return originalCompareSet(key, expected, value, options);
        }) as typeof kv.compareSet;
        try {
            await assert.rejects(
                settleRaidTerritoryDamage({ playerName: player, proofId: 'stale-holder-proof', sector: 18 }),
                /row-conflict/,
            );
        } finally {
            kv.compareSet = originalCompareSet as typeof kv.compareSet;
        }
        const conflicted = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.equal(conflicted?.hp, 20_000);
        assert.equal(conflicted?.warSupply, 77);
        const retried = await settleRaidTerritoryDamage({
            playerName: player,
            proofId: 'stale-holder-proof',
            sector: 18,
        });
        assert.equal(retried.amount, 250);
        const settled = await kv.get<Record<string, unknown>>('world:territory:18');
        assert.equal(settled?.hp, 19_750);
        assert.equal(settled?.warSupply, 77);
    });
});
