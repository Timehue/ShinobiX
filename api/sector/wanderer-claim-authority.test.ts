import assert from 'node:assert/strict';
import { before, beforeEach, after, describe, it, mock } from 'node:test';
import type { KvCasOp } from '../_storage.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'wanderer-claim-authority-test-secret';

/*
 * The three sector-wanderer REWARD endpoints re-derive the roster themselves.
 *
 * They used to accept any id that merely LOOKED like `w-<sector>-<bucket>-<i>`,
 * so a client could keep a real id and forge the archetype / verb / level / name
 * that rides with it — and wanderer-service seals that claimed name into the
 * favor record the player later delivers. Each handler now enters through
 * `naturalWandererClaimOk` (api/sector/_wanderer-encounter.ts), which rejects an
 * id the current window does not roll AND any echoed field that disagrees with
 * the roll. Reward amounts, caps and cooldowns are untouched by that guard.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let onlineStore: typeof import('../_realtime/online-store.js').onlineStore;
let roster: typeof import('../../shared/wanderer-roster.js');
let questOffer: typeof import('../../shared/wanderer-quest-offer.js');
let economy: typeof import('../_economy.js');
let gift: Handler;
let quest: Handler;
let service: Handler;

/*
 * FIXED CLOCK, deliberately. The roster is a pure function of (sector, six-hour
 * bucket), and the handlers re-derive that bucket from their OWN clock read — so
 * picking a wanderer off the wall clock out here would make the suite a race
 * with the bucket boundary. Only Date is mocked; timers are untouched.
 */
// 18:00 UTC is a six-hour bucket start, which is also in-world midnight: this
// window rolls every wanderer type the tests below need (gift, quest, tracker,
// merchant, bandit) and has night ninjas out. The 12:00 window rolled no
// tracker or merchant.
const FIXED_NOW = Date.UTC(2026, 7, 22, 18, 0, 0);

before(async () => {
    mock.timers.enable({ apis: ['Date'], now: FIXED_NOW });
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ onlineStore } = await import('../_realtime/online-store.js'));
    roster = await import('../../shared/wanderer-roster.js');
    questOffer = await import('../../shared/wanderer-quest-offer.js');
    economy = await import('../_economy.js');
    gift = (await import('./wanderer-gift.js')).default as unknown as Handler;
    quest = (await import('./wanderer-quest.js')).default as unknown as Handler;
    service = (await import('./wanderer-service.js')).default as unknown as Handler;
});

beforeEach(async () => {
    for (const pattern of ['save:claimplayer*', 'ratelimit:*claimplayer*', 'lock:*', 'wanderer-*claimplayer*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) {
        if (player.name.startsWith('claimplayer')) onlineStore.remove(player.name);
    }
});

after(async () => {
    for (const player of onlineStore.list()) {
        if (player.name.startsWith('claimplayer')) onlineStore.remove(player.name);
    }
    mock.timers.reset();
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
        headers: { 'content-type': 'application/json', 'x-player-token': issuePlayerToken(playerName) ?? '' },
        socket: { remoteAddress: `127.4.0.${playerName.length}` },
    } as never, output.res);
    return output.out;
}

/** A wanderer the shared roll actually puts on the road in the CURRENT (frozen)
 *  window, read from the same function the server uses. Each endpoint pays
 *  only the wanderer type it serves, so callers name the verb they need. */
function liveWanderer(verb?: string) {
    const bucket = roster.wandererDayBucketFromMs(Date.now());
    for (let sector = 1; sector <= roster.WANDERER_SECTOR_COUNT; sector++) {
        for (const w of roster.rollWanderers(sector, bucket)) {
            if (!verb || w.verb === verb) return { w, sector };
        }
    }
    throw new Error(`no ${verb ?? ''} wanderer rolled in bucket ${bucket}`);
}

/** The frozen clock sits at in-world midnight, so night ninjas are out: one
 *  that stands in a sector right now, in the reserved night slot. */
function liveNightNinja() {
    const bucket = roster.wandererDayBucketFromMs(Date.now());
    for (let sector = 1; sector <= roster.WANDERER_SECTOR_COUNT; sector++) {
        const w = roster.nightWandererAt(sector, bucket, Date.now());
        if (w) return { w, sector };
    }
    throw new Error('no night ninja on the road at the frozen clock');
}

async function seedPlayer(playerName: string, sector: number, character: Record<string, unknown> = {}) {
    await kv.set(`save:${playerName}`, {
        _saveVersion: 1,
        currentSector: sector,
        character: {
            name: playerName, village: 'Leaf', level: 40, ryo: 5_000,
            hp: 40, maxHp: 100, chakra: 40, maxChakra: 100, stamina: 40, maxStamina: 100,
            fateShards: 0, boneCharms: 0, inventory: [], itemStacks: [], ...character,
        },
    });
    onlineStore.upsert({ name: playerName, sector, character: { name: playerName, hp: 100, maxHp: 100 } });
}

describe('sector wanderer reward endpoints verify the claimed NPC, not just the id shape', () => {
    it('recovers Legacy and era discovery failures without repaying, and counts each player on a shared wanderer', async t => {
        const previousFlag = process.env.ENABLE_LEGACY;
        process.env.ENABLE_LEGACY = '1';
        try {
            const { readEraContributions } = await import('../_era.js');
            const { w, sector } = liveWanderer('gift');
            const first = 'claimplayer-era-a', second = 'claimplayer-era-b';
            for (const player of [first, second]) {
                await seedPlayer(player, sector);
                await kv.set(`legacy:stats:${player}`, { updatedAt: Date.now() });
            }
            const body = { sector, wandererId: w.id, wandererArchetype: w.archetype, wandererVerb: w.verb, wandererLevel: w.level, wandererName: w.name };
            const originalCompareSet = kv.compareSet.bind(kv);
            const statsFailure = t.mock.method(kv, 'compareSet', async (key: string, expected: unknown, value: unknown, opts?: Parameters<typeof kv.compareSet>[3]) =>
                key === `legacy:stats:${first}` ? false : originalCompareSet(key, expected, value, opts));
            assert.equal((await post(gift, first, body)).statusCode, 503);
            const paid = await kv.get<any>(`save:${first}`);
            assert.ok(paid.character.ryo > 5000);
            assert.equal((await readEraContributions()).discoveries, 0);
            statsFailure.mock.restore();
            // The era receipt and its counter commit together through compareSetMany.
            type Many = (ops: readonly KvCasOp[]) => Promise<boolean>;
            const originalMany = kv.compareSetMany!.bind(kv) as Many;
            const eraFailure = t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
                if (ops.some((op) => op.key.startsWith('era:receipt:discoveries:'))) throw new Error('injected-wanderer-era-write-failure');
                return originalMany(ops);
            });
            assert.equal((await post(gift, first, body)).statusCode, 503);
            assert.equal((await readEraContributions()).discoveries, 0);
            eraFailure.mock.restore();
            assert.equal((await post(gift, first, body)).statusCode, 200);
            assert.equal((await readEraContributions()).discoveries, 1);
            assert.equal((await post(gift, second, body)).statusCode, 200);
            assert.equal((await readEraContributions()).discoveries, 2, 'a different player owns a different settlement receipt');
            assert.equal((await post(gift, first, body)).statusCode, 200);
            assert.equal((await readEraContributions()).discoveries, 2, 'replays cannot duplicate global credit');
            assert.equal((await kv.get<any>(`save:${first}`)).character.ryo, paid.character.ryo);
            assert.equal((await kv.get<any>(`legacy:stats:${first}`)).sectorDiscoveries, 1);
        } finally {
            if (previousFlag === undefined) delete process.env.ENABLE_LEGACY;
            else process.env.ENABLE_LEGACY = previousFlag;
        }
    });

    it('wanderer-gift refuses a forged archetype/verb/level and still pays a legitimate claim', async () => {
        const player = 'claimplayergift';
        const { w, sector } = liveWanderer('gift');
        await seedPlayer(player, sector);

        const forged = await post(gift, player, {
            sector, wandererId: w.id,
            wandererArchetype: w.archetype === 'bandit' ? 'pilgrim' : 'bandit',
            wandererVerb: w.verb === 'gift' ? 'gamble' : 'gift',
            wandererLevel: w.level + 40,
        });
        assert.equal(forged.statusCode, 200);
        assert.equal(forged.body?.ok, false);
        assert.equal(forged.body?.reason, 'invalid-wanderer');
        const untouched = await kv.get<{ character: Record<string, unknown> }>(`save:${player}`);
        assert.equal(untouched?.character.ryo, 5_000, 'a forged claim pays nothing');

        const honest = await post(gift, player, {
            sector, wandererId: w.id,
            wandererArchetype: w.archetype, wandererVerb: w.verb, wandererLevel: w.level, wandererName: w.name,
        });
        assert.equal(honest.statusCode, 200);
        assert.equal(honest.body?.ok, true, JSON.stringify(honest.body));
        assert.ok((honest.body?.gift as { ryo: number }).ryo > 0);
    });

    it('wanderer-quest refuses a forged claim on accept and still accepts an honest one', async () => {
        const player = 'claimplayerquest';
        const { w, sector } = liveWanderer('quest');
        await seedPlayer(player, sector);
        // The fixture has no pets and no starter cards, so both locks apply.
        const offered = questOffer.questIdForWanderer(w.id, questOffer.lockedQuestMetrics({}));

        const forged = await post(quest, player, {
            action: 'accept', questId: offered, sector, wandererId: w.id,
            wandererName: `${w.name} the Impostor`,
        });
        assert.equal(forged.statusCode, 200);
        assert.equal(forged.body?.ok, false);
        assert.equal(forged.body?.reason, 'invalid-wanderer');
        assert.equal(await kv.get(`wanderer-quest:${player}`), null, 'nothing was sealed');

        const honest = await post(quest, player, {
            action: 'accept', questId: offered, sector, wandererId: w.id,
            wandererArchetype: w.archetype, wandererVerb: w.verb, wandererLevel: w.level, wandererName: w.name,
        });
        assert.equal(honest.statusCode, 200);
        assert.equal(honest.body?.ok, true, JSON.stringify(honest.body));
        assert.equal(honest.body?.id, offered);
    });

    it('the Record House clerk can only settle an earned, sealed errand once at the desk', async () => {
        const player = 'claimplayerclerk';
        const { id: wandererId, sector } = questOffer.ROAD_CLERK;
        const request = { action: 'claim', sector, wandererId };
        await seedPlayer(player, sector, { totalAiKills: 3 });
        assert.equal((await post(quest, player, { ...request, action: 'accept', questId: 'wq-cull' })).body?.ok, false);
        assert.equal((await post(quest, player, request)).body?.ok, false);
        const seal = { id: 'wq-cull', at: FIXED_NOW - 1000, baseline: 1 };
        await kv.set(`wanderer-quest:${player}`, seal);
        assert.equal((await post(quest, player, request)).body?.reason, 'incomplete');
        const record = await kv.get<{ character: Record<string, unknown> }>(`save:${player}`);
        assert.ok(record);
        record.character.totalAiKills = 4;
        record.character.redeemedWandererQuests = [null];
        await kv.set(`save:${player}`, record);
        assert.equal((await post(quest, player, { ...request, sector: 11 })).body?.reason, 'invalid-wanderer');
        const result = await post(quest, player, request);
        assert.equal(result.body?.ok, true, JSON.stringify(result.body));
        const total = Number(result.body?.totalRyo);
        assert.ok(total > 5_000);
        await post(quest, player, request);
        const after = await kv.get<typeof record>(`save:${player}`);
        assert.equal(after?.character.ryo, total);
        assert.equal(after?.character.activeWandererQuest, null);
    });

    it('a failed abandon cannot erase the only copy of a pre-migration errand', async t => {
        const player = 'claimplayerold';
        const seal = { id: 'wq-cull', at: FIXED_NOW - 1000, baseline: 1 };
        await seedPlayer(player, 12, { activeWandererQuest: { id: seal.id, baseline: seal.baseline, target: 3 } });
        await kv.set('wanderer-quest:' + player, seal);
        const fail = () => { throw new Error('simulated unavailable save'); };
        t.mock.method(kv, 'compareSet', fail);
        t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', fail);
        const result = await post(quest, player, { action: 'abandon', sector: 12 });
        assert.equal(result.statusCode, 500);
        assert.deepEqual(await kv.get('wanderer-quest:' + player), seal);
    });

    it('an unavailable era counter leaves the full errand claimable and a retry settles all three rewards once', async t => {
        const previous = process.env.ENABLE_LEGACY;
        process.env.ENABLE_LEGACY = '1';
        t.after(() => { if (previous === undefined) delete process.env.ENABLE_LEGACY; else process.env.ENABLE_LEGACY = previous; });
        const { readEraContributions } = await import('../_era.js');
        const before = (await readEraContributions()).discoveries;
        const player = 'claimplayerretry';
        const { id: wandererId, sector } = questOffer.ROAD_CLERK;
        const seal = { id: 'wq-cull', at: FIXED_NOW - 1000, baseline: 1 };
        const request = { action: 'claim', sector, wandererId, expectedQuest: { id: seal.id, baseline: seal.baseline } };
        await seedPlayer(player, sector, { totalAiKills: 4, activeWandererQuest: request.expectedQuest });
        await kv.set('wanderer-quest:' + player, seal);
        await kv.set('legacy:stats:' + player, { updatedAt: Date.now() });
        const original = kv.compareSetMany!.bind(kv);
        const failure = t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', async (ops: readonly KvCasOp[]) =>
            ops.some(op => op.key.startsWith('era:receipt:discoveries:')) ? false : original(ops));
        assert.equal((await post(quest, player, request)).statusCode, 503);
        const failed = await kv.get<{ character: Record<string, unknown> }>('save:' + player);
        assert.equal(failed?.character.ryo, 5_000);
        assert.deepEqual(failed?.character.activeWandererQuest, request.expectedQuest);
        assert.deepEqual(await kv.get('wanderer-quest:' + player), seal);
        assert.equal((await readEraContributions()).discoveries, before);
        assert.equal((await kv.get<Record<string, unknown>>('legacy:stats:' + player))?.wandererQuests ?? 0, 0);
        failure.mock.restore();
        const retry = await post(quest, player, request);
        assert.equal(retry.body?.ok, true, JSON.stringify(retry.body));
        const saved = await kv.get<{ character: Record<string, unknown> }>('save:' + player);
        assert.ok(Number(saved?.character.ryo) > 5_000);
        assert.equal(retry.body?.totalRyo, saved?.character.ryo);
        await post(quest, player, request);
        assert.equal((await readEraContributions()).discoveries, before + 1);
        assert.equal((await kv.get<Record<string, unknown>>('legacy:stats:' + player))?.wandererQuests, 1);
        assert.deepEqual(await kv.get('save:' + player), saved);
    });

    it('refuses delayed claim and abandon actions targeting a previous errand', async () => {
        const player = 'claimplayerlate';
        const { id: wandererId, sector } = questOffer.ROAD_CLERK;
        const seal = { id: 'wq-cull', at: FIXED_NOW - 1000, baseline: 1 };
        await seedPlayer(player, sector, { totalAiKills: 4, activeWandererQuest: { ...seal, target: 3 } });
        await kv.set('wanderer-quest:' + player, seal);
        const save = await kv.get('save:' + player);
        for (const action of ['abandon', 'claim']) {
            const postAt = action === 'claim' ? { sector, wandererId } : { sector };
            const out = await post(quest, player, { action, ...postAt, expectedQuest: { id: seal.id, baseline: 0 } });
            assert.equal(out.body?.reason, 'changed');
        }
        assert.deepEqual(await kv.get('save:' + player), save);
        assert.deepEqual(await kv.get('wanderer-quest:' + player), seal);
    });

    it('wanderer-quest accepts only the errand the sage offers (I-13)', async () => {
        const player = 'claimplayerpick';
        const { w, sector } = liveWanderer('quest');
        await seedPlayer(player, sector);
        const offered = questOffer.questIdForWanderer(w.id, questOffer.lockedQuestMetrics({}));
        const other = questOffer.WANDERER_QUEST_OFFER_POOL.find((q) => q.id !== offered && q.metric === 'totalAiKills')!.id;

        const picked = await post(quest, player, { action: 'accept', questId: other, sector, wandererId: w.id });
        assert.deepEqual(picked.body, { ok: false, reason: 'invalid-quest' }, 'a client-picked errand is refused');
        const anonymous = await post(quest, player, { action: 'accept', questId: offered, sector });
        assert.deepEqual(anonymous.body, { ok: false, reason: 'invalid-quest' }, 'a road errand needs a road sage');
        const save = await kv.get<{ activeWandererQuestSeal?: unknown; character: Record<string, unknown> }>(`save:${player}`);
        assert.equal(save?.activeWandererQuestSeal ?? null, null, 'no seal');
        assert.equal(save?.character.activeWandererQuest ?? null, null, 'no mirror');
        assert.equal(await kv.get(`wanderer-quest:${player}`), null);
        assert.equal(await kv.get(`wanderer-use:${player}:${w.id}`), null, 'no wanderer cooldown spent');

        const honest = await post(quest, player, { action: 'accept', questId: offered, sector, wandererId: w.id });
        assert.equal(honest.body?.ok, true, JSON.stringify(honest.body));
    });

    it('sector-bound road services refuse a request that names no sector', async () => {
        const player = 'claimplayernosector';
        const { w, sector } = liveWanderer('merchant');
        await seedPlayer(player, sector);
        for (const [action, extra] of [
            ['merchant', { wandererId: w.id }], ['medic', { wandererId: w.id }], ['favor-start', { wandererId: w.id }],
            ['favor-claim', { favorId: 'favor-x' }], ['tracker-trail-start', { wandererId: w.id }], ['tracker-trail-step', { trailId: 'trail-x' }],
        ] as Array<[string, Record<string, unknown>]>) {
            const out = await post(service, player, { action, ...extra });
            assert.equal(out.statusCode, 400, action);
            assert.equal(out.body?.error, 'Missing sector.', action);
        }
        assert.equal((await kv.get<{ character: Record<string, unknown> }>(`save:${player}`))?.character.ryo, 5_000);
    });

    it('a real wanderer is refused from a sector it is not standing in', async () => {
        // The player really is in `away` (presence passes), but the wanderer the
        // id names stands in its own sector, so nothing is bought, paid or sealed.
        const cases: Array<[string, Handler, string, Record<string, unknown>]> = [
            ['gift', gift, 'gift', {}],
            ['merchant', service, 'merchant', { action: 'merchant' }],
            ['favor-start', service, 'tracker', { action: 'favor-start' }],
            ['quest accept', quest, 'quest', { action: 'accept' }],
        ];
        for (const [name, handler, verb, body] of cases) {
            const { w, sector } = liveWanderer(verb);
            const away = sector === 2 ? 3 : 2;
            const player = `claimplayeraway${verb}`;
            await seedPlayer(player, away);
            const questId = verb === 'quest' ? { questId: questOffer.questIdForWanderer(w.id, questOffer.lockedQuestMetrics({})) } : {};
            const out = await post(handler, player, { ...body, ...questId, sector: away, wandererId: w.id });
            assert.equal(out.statusCode, 200, name);
            assert.equal(out.body?.reason, 'invalid-wanderer', `${name}: ${JSON.stringify(out.body)}`);
            const save = await kv.get<{ character: Record<string, unknown> }>(`save:${player}`);
            assert.equal(save?.character.ryo, 5_000, `${name}: nothing paid or charged`);
            assert.equal(save?.character.boneCharms, 0, `${name}: no bone charms`);
            assert.equal(await kv.get(`wanderer-use:${player}:${w.id}`), null, `${name}: no cooldown spent`);
            assert.equal(await kv.get(`wanderer-favor:${player}`), null, `${name}: no favor sealed`);
            assert.equal(await kv.get(`wanderer-quest:${player}`), null, `${name}: no quest sealed`);
        }
    });

    it('a gift-giver in the outer sectors 61-66 pays', async () => {
        // The gift clamp used a literal 60, so a 61-66 gift was presence-checked
        // against sector 60 and always refused.
        const start = roster.wandererDayBucketFromMs(FIXED_NOW);
        let found: { w: { id: string }; sector: number; bucket: number } | null = null;
        for (let bucket = start; bucket < start + 400 && !found; bucket++) {
            for (let sector = 61; sector <= roster.WANDERER_SECTOR_COUNT && !found; sector++) {
                const w = roster.rollWanderers(sector, bucket).find((candidate) => candidate.verb === 'gift');
                if (w) found = { w, sector, bucket };
            }
        }
        assert.ok(found, 'some window puts a gift-giver in 61-66');
        try {
            // FIXED_NOW is a bucket start, so whole buckets step from it.
            mock.timers.setTime(FIXED_NOW + (found.bucket - start) * roster.WANDERER_BUCKET_MS + 60_000);
            assert.equal(roster.wandererDayBucketFromMs(Date.now()), found.bucket);
            const player = 'claimplayerouter';
            await seedPlayer(player, found.sector);
            const out = await post(gift, player, { sector: found.sector, wandererId: found.w.id });
            assert.equal(out.statusCode, 200, JSON.stringify(out.body));
            assert.equal(out.body?.ok, true, JSON.stringify(out.body));
        } finally {
            mock.timers.setTime(FIXED_NOW);
        }
    });

    it('records the road services and the favour in economy telemetry (I-19)', async () => {
        const day = economy.econUtcDay(Date.now());
        const row = async (player: string) => (await kv.get<Record<string, Record<string, { c: number; d: number; n: number }>>>(economy.econPlayerDayKey(day, player))) ?? {};

        const merchant = liveWanderer('merchant');
        const buyer = 'claimplayertelemetry';
        await seedPlayer(buyer, merchant.sector);
        const bought = await post(service, buyer, { action: 'merchant', sector: merchant.sector, wandererId: merchant.w.id });
        assert.equal(bought.body?.ok, true, JSON.stringify(bought.body));
        const offer = bought.body?.offer as { cost: number; boneCharms: number };
        const bought1 = await row(buyer);
        assert.deepEqual(bought1.ryo?.['wanderer.merchant'], { c: 0, d: offer.cost, n: 1 }, 'the merchant is a ryo sink');
        assert.deepEqual(bought1.boneCharms?.['wanderer.merchant'], { c: offer.boneCharms, d: 0, n: 1 });

        const courier = 'claimplayertelefavor';
        const favor = { id: 'favor-telemetry', originSector: 3, targetSector: 4, giver: 'Courier', expiresAt: Date.now() + 60_000 };
        await seedPlayer(courier, 4, { activeWandererFavor: favor });
        await kv.set(`wanderer-favor:${courier}`, favor);
        const delivered = await post(service, courier, { action: 'favor-claim', sector: 4, favorId: favor.id });
        assert.equal(delivered.body?.ok, true, JSON.stringify(delivered.body));
        const reward = delivered.body?.reward as { ryo: number; boneCharms: number };
        const favorRow = await row(courier);
        assert.deepEqual(favorRow.ryo?.['wanderer.favor'], { c: reward.ryo, d: 0, n: 1 });
        assert.deepEqual(favorRow.boneCharms?.['wanderer.favor'], { c: reward.boneCharms, d: 0, n: 1 });
    });

    it('wanderer-service refuses a forged courier name and still starts an honest favor', async () => {
        const player = 'claimplayerservice';
        const { w, sector } = liveWanderer('tracker');
        await seedPlayer(player, sector);

        const forged = await post(service, player, {
            action: 'favor-start', sector, wandererId: w.id, wandererName: 'Totally Real Courier',
        });
        assert.equal(forged.statusCode, 200);
        assert.equal(forged.body?.ok, false);
        assert.equal(forged.body?.reason, 'invalid-wanderer');
        assert.equal(await kv.get(`wanderer-favor:${player}`), null, 'no favor was sealed');

        const honest = await post(service, player, {
            action: 'favor-start', sector, wandererId: w.id, wandererName: w.name,
        });
        assert.equal(honest.statusCode, 200);
        assert.equal(honest.body?.ok, true, JSON.stringify(honest.body));
        assert.equal((honest.body?.favor as { giver: string }).giver, w.name);
    });

    it('lets an older Sunscar favor finish in playable Festival Grounds', async () => {
        const player = 'claimplayerfestival';
        const favor = { id: 'favor-old-sunscar', originSector: 53, targetSector: 54, giver: 'Courier', expiresAt: Date.now() + 60_000 };
        await seedPlayer(player, 52, { activeWandererFavor: favor });
        await kv.set(`wanderer-favor:${player}`, favor);
        const out = await post(service, player, { action: 'favor-claim', sector: 52, favorId: favor.id });
        assert.equal(out.statusCode, 200);
        assert.equal(out.body?.ok, true, JSON.stringify(out.body));
        assert.equal(await kv.get(`wanderer-favor:${player}`), null);
    });

    it('a real wanderer of the WRONG type is refused even when the client sends no verb', async () => {
        // Hostile ids that really are on the road right now: a daytime bandit
        // (slot 0/1) and a night ninja (slot 2 — the frozen clock is night).
        const bandit = liveWanderer('attack');
        const ninja = liveNightNinja();
        assert.equal(ninja.w.id.endsWith(`-${roster.WANDERER_NIGHT_INDEX}`), true);
        const endpoints: Array<[string, Handler, Record<string, unknown>]> = [
            ['gift', gift, {}],
            ['quest accept', quest, { action: 'accept', questId: 'wq-cull' }],
            ['quest claim', quest, { action: 'claim' }],
            ['merchant', service, { action: 'merchant' }],
            ['medic', service, { action: 'medic' }],
            ['favor-start', service, { action: 'favor-start' }],
            ['tracker-trail-start', service, { action: 'tracker-trail-start' }],
        ];
        for (const [kind, { w, sector }] of [['bandit', bandit], ['night ninja', ninja]] as const) {
            const player = `claimplayerverb${kind === 'bandit' ? 'b' : 'n'}`;
            await seedPlayer(player, sector);
            for (const [name, handler, body] of endpoints) {
                // No wandererVerb / wandererArchetype echoed: the old guard only
                // compared fields the client chose to send, so this passed.
                const out = await post(handler, player, { ...body, sector, wandererId: w.id });
                assert.equal(out.statusCode, 200, `${kind} → ${name}`);
                assert.equal(out.body?.reason, 'invalid-wanderer', `${kind} → ${name}: ${JSON.stringify(out.body)}`);
            }
            const save = await kv.get<{ character: Record<string, unknown> }>(`save:${player}`);
            assert.equal(save?.character.ryo, 5_000, `${kind}: nothing was paid or charged`);
            assert.equal(save?.character.fateShards, 0, `${kind}: no gift shards`);
            assert.equal(await kv.get(`wanderer-quest:${player}`), null, `${kind}: no quest sealed`);
            assert.equal(await kv.get(`wanderer-favor:${player}`), null, `${kind}: no favor sealed`);
        }
    });

    it('each service pays only its own wanderer type', async () => {
        // A pilgrim (gift) id cannot buy from the merchant counter, be healed
        // as a medic, or hand out a favor; the right type still can.
        const pilgrim = liveWanderer('gift');
        const player = 'claimplayercross';
        await seedPlayer(player, pilgrim.sector);
        for (const action of ['merchant', 'medic', 'favor-start']) {
            const out = await post(service, player, { action, sector: pilgrim.sector, wandererId: pilgrim.w.id });
            assert.equal(out.body?.reason, 'invalid-wanderer', action);
        }
        const merchant = liveWanderer('merchant');
        const buyer = 'claimplayerbuyer';
        await seedPlayer(buyer, merchant.sector);
        const bought = await post(service, buyer, { action: 'merchant', sector: merchant.sector, wandererId: merchant.w.id });
        assert.equal(bought.body?.ok, true, JSON.stringify(bought.body));
    });

    it('an id the current roll does not contain is refused by every endpoint', async () => {
        const player = 'claimplayerstale';
        const { sector } = liveWanderer();
        await seedPlayer(player, sector);
        // Correct SHAPE, previous six-hour window: the old shape-only check let
        // this through, so a retired roster stayed farmable.
        const stale = `w-${sector}-${roster.wandererDayBucketFromMs(Date.now()) - 1}-0`;
        for (const [name, handler, body] of [
            ['gift', gift, { sector, wandererId: stale }],
            ['quest', quest, { action: 'accept', questId: 'wq-cull', sector, wandererId: stale }],
            ['service', service, { action: 'merchant', sector, wandererId: stale }],
        ] as Array<[string, Handler, Record<string, unknown>]>) {
            const out = await post(handler, player, body);
            assert.equal(out.body?.reason, 'invalid-wanderer', name);
        }
    });
});

describe('road services commit their jobs with the character', () => {
    const player = 'claimplayerdelivery';
    const favor = () => ({ id: 'favor-short', originSector: 3, targetSector: 4, giver: 'Tala', expiresAt: Date.now() + 60_000 });
    const key = `wanderer-favor:${player}`;
    const claim = (id: string) => post(service, player, { action: 'favor-claim', sector: 4, favorId: id });
    const save = () => kv.get<{ character: { ryo: number; activeWandererFavor: unknown }; _saveVersion: number }>(`save:${player}`);
    const seed = async () => {
        await seedPlayer(player, 4, { activeWandererFavor: favor() });
        await kv.set(key, favor());
    };

    it('a delayed delivery cannot clear the next courier', async () => {
        await seed();
        const result = await claim('favor-previous');
        assert.equal(result.body?.ok, false);
        assert.equal(result.body?.reason, 'changed');
        assert.deepEqual((await save())?.character.activeWandererFavor, favor());
        assert.deepEqual(await kv.get(key), favor());
        assert.equal((await save())?.character.ryo, 5_000);
        assert.equal((await claim(favor().id)).body?.ok, true);
    });

    it('a refused payment leaves the package claimable exactly once', async t => {
        await seed();
        type Many = (ops: readonly KvCasOp[]) => Promise<boolean>;
        const original = kv.compareSetMany!.bind(kv) as Many;
        const refuse = t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
            if (ops.some(op => op.key === `save:${player}`)) throw new Error('test write unavailable');
            return original(ops);
        });
        assert.equal((await claim(favor().id)).statusCode, 500);
        refuse.mock.restore();
        assert.deepEqual(await kv.get(key), favor());
        assert.equal((await save())?.character.ryo, 5_000);
        const paid = await claim(favor().id);
        assert.equal(paid.body?.ok, true);
        assert.equal(await kv.get(key), null);
        const balance = (await save())!.character.ryo;
        assert.ok(balance > 5_000);
        assert.equal((await claim(favor().id)).body?.ok, false);
        assert.equal((await save())?.character.ryo, balance);
    });

    it('a replaced package cannot be paid by a request in flight', async t => {
        await seed();
        const replacement = { ...favor(), id: 'favor-replacement' };
        type Many = (ops: readonly KvCasOp[]) => Promise<boolean>;
        const original = kv.compareSetMany!.bind(kv) as Many;
        let swapped = false;
        t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
            if (!swapped && ops.some(op => op.key === `save:${player}`)) {
                swapped = true;
                await kv.set(key, replacement);
            }
            return original(ops);
        });
        const refused = await claim(favor().id);
        assert.equal(swapped, true);
        assert.notEqual(refused.body?.ok, true);
        assert.deepEqual(await kv.get(key), replacement);
        assert.equal((await save())?.character.ryo, 5_000);
    });

    for (const action of ['merchant', 'medic', 'favor-start', 'tracker-trail-start', 'gift']) {
        it(`${action} has no orphaned cooldown, package, trail or daily slot if the save fails`, async t => {
            const { sector, w } = liveWanderer(action.endsWith('-start') ? 'tracker' : action);
            const name = 'claimplayerroad' + action.replaceAll('-', '');
            await seedPlayer(name, sector);
            const request = () => post(action === 'gift' ? gift : service, name, {
                action, wandererId: w.id, sector, wandererName: w.name,
            });
            type Many = (ops: readonly KvCasOp[]) => Promise<boolean>;
            const original = kv.compareSetMany!.bind(kv) as Many;
            const refuse = t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
                if (ops.some(op => op.key === `save:${name}`)) throw new Error('test write unavailable');
                return original(ops);
            });
            const failed = await request();
            refuse.mock.restore();
            assert.equal(failed.statusCode, 500, JSON.stringify(failed.body));
            assert.equal(await kv.get(`wanderer-use:${name}:${w.id}`), null);
            assert.equal(await kv.get(`wanderer-favor:${name}`), null);
            assert.equal(await kv.get(`tracker-trail:${name}`), null);
            assert.equal(Number(await kv.get(`wanderer-gift:${name}:${new Date().toISOString().slice(0, 10)}`)), 0);
            const accepted = await request();
            assert.equal(accepted.body?.ok, true, JSON.stringify(accepted.body));
            assert.equal(accepted.body?.wandererId, w.id);
            assert.equal(accepted.body?.action, action);
            const stored = await kv.get<{ character: unknown; _saveVersion: number }>(`save:${name}`);
            assert.deepEqual(accepted.body?.character, stored!.character);
            assert.equal(accepted.body?._saveVersion, stored!._saveVersion);
            const retry = await request();
            assert.equal(retry.body?.reason, 'cooldown');
            assert.deepEqual(retry.body?.character, stored!.character);
        });
    }
});
