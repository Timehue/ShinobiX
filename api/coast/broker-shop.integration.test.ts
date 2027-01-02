import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-broker-test-secret';

/*
 * The coast brokers' common goods (docs/coast-of-exiles-plan.md, 7): five
 * weekly offers per broker, Trusted standing to buy, Tide Coins as the price,
 * weekly limits, and a purchase that is whole or absent and pays once.
 */

type Json = Record<string, any>;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let faction: Handler;
let catalog: typeof import('../../shared/coast-broker-catalog.js');
let ITEM_CATALOG: typeof import('../pvp/_item-catalog.js').ITEM_CATALOG;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    faction = (await import('./faction.js')).default as unknown as Handler;
    catalog = await import('../../shared/coast-broker-catalog.js');
    ({ ITEM_CATALOG } = await import('../pvp/_item-catalog.js'));
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

let names = 0;
async function seed(character: Json = {}) {
    const name = `broker-p${names += 1}`;
    await kv.set(`save:${name}`, { _saveVersion: 1, questLines: { v: 1, active: {}, done: {} },
        character: { name, level: 85, ryo: 0, inventory: [], itemStacks: [], ...character } });
    return name;
}
async function call(name: string, body: Json) {
    const out = { status: 200, body: {} as Json };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    const token = await issueToken(name);
    await faction({ method: 'POST', body: { playerName: name, ...body }, query: {}, headers: { 'x-player-name': name, 'x-player-token': token },
        socket: { remoteAddress: `127.0.3.${names}` } }, res);
    return out;
}
const character = async (name: string) => (await kv.get<Json>(`save:${name}`))!.character;
const held = (c: Json, itemId: string) => (c.inventory ?? []).filter((id: string) => id === itemId).length
    + (c.itemStacks ?? []).filter((s: Json) => s.itemId === itemId).reduce((n: number, s: Json) => n + s.count, 0);

test('every good is an existing ordinary item, and each broker shows five a week', () => {
    for (const good of catalog.COAST_BROKER_GOODS) {
        const item = ITEM_CATALOG[good.itemId];
        assert.ok(item, `${good.itemId} is in the item catalog`);
        assert.ok(!item.questOnly && !item.serviceItem, `${good.itemId} is an ordinary item`);
        assert.ok(['common', 'uncommon', 'rare', 'epic'].includes(item.rarity), `${good.itemId} is not legendary or mythic`);
        assert.ok(good.price > 0 && good.weekly > 0 && good.count > 0);
    }
    for (const id of ['banner', 'sovereigns', 'wild', 'nameless', 'veil'] as const) {
        const offers = catalog.coastBrokerOffers(id, '2026-W50');
        assert.equal(offers.length, catalog.COAST_BROKER_OFFERS);
        assert.deepEqual(catalog.coastBrokerOffers(id, '2026-W50'), offers);
    }
    const weeks = Array.from({ length: 6 }, (_, i) => JSON.stringify(catalog.coastBrokerOffers('banner', `2026-W${40 + i}`)));
    assert.ok(new Set(weeks).size > 1, 'the offers rotate by week');
});

test('Trusted standing buys common goods for Tide Coins, up to the weekly limit, and a replay charges nothing', async () => {
    const name = await seed({ tideCoins: 2_000, coastStanding: { wild: 100, veil: 40 } });
    const listed = await call(name, { action: 'brokers' });
    assert.equal(listed.status, 200);
    const wild = listed.body.brokers.brokers.find((b: Json) => b.faction === 'wild');
    const veil = listed.body.brokers.brokers.find((b: Json) => b.faction === 'veil');
    assert.equal(wild.open, true);
    assert.equal(veil.open, false);

    const refused = await call(name, { action: 'buy', good: veil.goods[0].id, requestId: 'veil-buy-0001' });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.errorCode, 'standing');

    const good = wild.goods[0];
    const first = await call(name, { action: 'buy', good: good.id, requestId: 'wild-buy-0001' });
    assert.equal(first.status, 200);
    assert.equal(first.body.tideCoins, 2_000 - good.price);
    assert.equal(held(await character(name), good.itemId), good.count);

    const replay = await call(name, { action: 'buy', good: good.id, requestId: 'wild-buy-0001' });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.replayed, true);
    assert.equal((await character(name)).tideCoins, 2_000 - good.price);
    assert.equal(held(await character(name), good.itemId), good.count);

    for (let i = 1; i < good.weekly; i++) assert.equal((await call(name, { action: 'buy', good: good.id, requestId: `wild-buy-${1000 + i}` })).status, 200);
    const over = await call(name, { action: 'buy', good: good.id, requestId: 'wild-buy-9999' });
    assert.equal(over.body.errorCode, 'limit-reached');
    assert.equal((await character(name)).tideCoins, 2_000 - good.price * good.weekly);
    assert.equal(held(await character(name), good.itemId), good.count * good.weekly);
});

test('a purchase needs the coins and an offer on this week\'s shelf', async () => {
    const name = await seed({ tideCoins: 5, coastStanding: { banner: 300 } });
    const listed = await call(name, { action: 'brokers' });
    const banner = listed.body.brokers.brokers.find((b: Json) => b.faction === 'banner');
    const poor = await call(name, { action: 'buy', good: banner.goods[0].id, requestId: 'poor-buy-0001' });
    assert.equal(poor.body.errorCode, 'insufficient-coins');
    assert.equal((await character(name)).tideCoins, 5);

    await kv.set(`save:${name}`, { ...(await kv.get<Json>(`save:${name}`)), character: { ...(await character(name)), tideCoins: 5_000 } });
    const offered = new Set(banner.goods.map((g: Json) => g.id));
    const off = catalog.COAST_BROKER_GOODS.find((g) => g.faction === 'banner' && !offered.has(g.id));
    if (off) assert.equal((await call(name, { action: 'buy', good: off.id, requestId: 'off-buy-0001' })).body.errorCode, 'not-on-offer');
    assert.equal((await call(name, { action: 'buy', good: 'banner:golden-apple', requestId: 'odd-buy-0001' })).body.errorCode, 'unknown-good');
    assert.equal((await call(name, { action: 'buy', good: banner.goods[0].id })).body.errorCode, 'invalid-request');
});

test('specialty goods are for the pledged: kept goods are carried, Blind Stock draws from brokers the player has dealt with', async () => {
    const name = await seed({ tideCoins: 1_000, coastStanding: { banner: 150, wild: 5, nameless: 200 }, coastPledge: { faction: 'banner', at: 1 } });
    // Pledged to the Banner, so the Nameless page is refused even with Trusted standing.
    const page = await call(name, { action: 'buy', good: 'nameless:illuminated-page', requestId: 'page-buy-0001' });
    assert.deepEqual([page.status, page.body.errorCode], [403, 'not-pledged']);
    const seal = await call(name, { action: 'buy', good: 'banner:cartographers-seal', requestId: 'seal-buy-0001' });
    assert.equal(seal.status, 200);
    assert.deepEqual((await character(name)).coastGoods, { 'cartographers-seal': 1 });
    assert.equal(seal.body.brokers.kept['cartographers-seal'], 1);
    assert.equal(seal.body.brokers.brokers.find((b: Json) => b.faction === 'banner').specialty[0].remaining, 1);
    // A replay keeps the same one.
    await call(name, { action: 'buy', good: 'banner:cartographers-seal', requestId: 'seal-buy-0001' });
    assert.deepEqual([(await character(name)).coastGoods, (await character(name)).tideCoins], [{ 'cartographers-seal': 1 }, 1_000 - 120]);

    // Blind Stock is the Veil's: a Veil-pledged player draws one item from the pools of brokers they have dealt with.
    const veil = await seed({ tideCoins: 1_000, coastStanding: { veil: 120, wild: 3 }, coastPledge: { faction: 'veil', at: 1 } });
    const pool = new Set(catalog.coastBlindStockPool({ veil: 120, wild: 3 }));
    const blind = await call(veil, { action: 'buy', good: 'veil:blind-stock', requestId: 'blind-buy-0001' });
    assert.equal(blind.status, 200);
    assert.ok(pool.has(blind.body.drawn.itemId), `${blind.body.drawn.itemId} comes from the Veil or Wild stock`);
    assert.equal(held(await character(veil), blind.body.drawn.itemId), 1);
    const again = await call(veil, { action: 'buy', good: 'veil:blind-stock', requestId: 'blind-buy-0001' });
    assert.deepEqual([again.body.replayed, again.body.drawn], [true, blind.body.drawn]);
    assert.equal(held(await character(veil), blind.body.drawn.itemId), 1);
    // Nobody else's stock: the Banner's pills are not in a Veil-and-Wild pool.
    assert.equal(pool.has('item-defense-pill'), false);
});

// A refused update must leave the player and the corresponding limit together.
async function refuseWrite<T>(key: string, run: () => Promise<T>) {
    const originalSet = kv.set;
    const originalMany = kv.compareSetMany!;
    let refused = 0;
    kv.set = async (target, value, options) => {
        if (target === key) { refused++; return null; }
        return originalSet(target, value, options);
    };
    kv.compareSetMany = async ops => {
        if (ops.some(op => op.key === key && op.op === 'cas')) { refused++; return false; }
        return originalMany(ops);
    };
    try {
        const reply = await run();
        assert.ok(refused > 0, 'the target write must have been attempted');
        return reply;
    } finally {
        kv.set = originalSet;
        kv.compareSetMany = originalMany;
    }
}

for (const action of ['buy', 'bracket-pick'] as const) {
    test(`${action} receipt checks only read the matching payment, including the last allowance`, async () => {
        const { coastBrokerCountKey, coastBrokerWeekOf } = await import('./_broker-shop.js');
        const { coastBracketPrizeKey } = await import('./_bracket-prize.js');
        const week = coastBrokerWeekOf(Date.now());
        const [good, other] = catalog.coastBrokerOffers('wild', week);
        const name = await seed({ tideCoins: good.price, coastStanding: { wild: 100 } });
        const countKey = coastBrokerCountKey(name, week);
        const prizeKey = coastBracketPrizeKey(name);
        await kv.set(prizeKey, { picks: 1, claimed: [], awarded: ['coast-finals'] });
        await kv.set(countKey, { [good.id]: good.weekly - 1 });
        const snapshot = () => Promise.all([kv.get(`save:${name}`), kv.get(countKey), kv.get(prizeKey)]);
        const order = { action, good: good.id, requestId: 'coast-receipt-0001' };
        const check = { ...order, action: `check-${action}` };
        const before = await snapshot();
        assert.equal((await call(name, check)).body.errorCode, 'receipt-missing');
        assert.deepEqual(await snapshot(), before);
        const first = await call(name, order);
        assert.equal(first.status, 200);
        assert.equal(first.body.replayed, false);
        assert.equal(action === 'buy' ? first.body.tideCoins : first.body.bracket.picks, 0);
        if (action === 'buy') assert.equal(first.body.remaining, 0);
        const after = await snapshot();
        assert.equal((await call(name, { ...check, good: other.id })).body.errorCode, 'request-conflict');
        assert.equal((await call(name, { ...check, requestId: 'coast-receipt-0002' })).body.errorCode, 'receipt-missing');
        const receipt = await call(name, check);
        assert.equal(receipt.status, 200);
        assert.equal(receipt.body.replayed, true);
        for (const reply of [receipt, first]) {
            assert.equal(reply.body.requestId, order.requestId);
            assert.equal(reply.body.goodId, good.id);
            assert.equal(reply.body.order, action);
            assert.equal(held(reply.body.character, good.itemId), good.count);
            assert.equal(reply.body._saveVersion, first.body._saveVersion);
        }
        assert.deepEqual(await snapshot(), after);
    });

    test(`${action} and its allowance commit together through a refused write and retry`, async () => {
        const { coastBrokerCountKey, coastBrokerWeekOf } = await import('./_broker-shop.js');
        const { coastBracketPrizeKey } = await import('./_bracket-prize.js');
        const name = await seed({ tideCoins: 2_000, coastStanding: { wild: 100 } });
        const countKey = coastBrokerCountKey(name, coastBrokerWeekOf(Date.now()));
        const prizeKey = coastBracketPrizeKey(name);
        const target = action === 'buy' ? countKey : prizeKey;
        await kv.set(prizeKey, { picks: 2, claimed: [], awarded: ['spring-final'] });
        const shelf = (await call(name, { action: 'brokers' })).body.brokers.brokers.find((x: Json) => x.faction === 'wild');
        const good = shelf.goods[0];
        const order = { action, good: good.id, requestId: 'shop-confirm-0001' };
        const saved = () => kv.get<Json>(`save:${name}`);
        const before = await saved(), remaining = await kv.get(target);
        const denied = await refuseWrite(target, () => call(name, order));
        assert.deepEqual(await saved(), before);
        assert.deepEqual(await kv.get(target), remaining);
        assert.notEqual(denied.status, 200);
        const first = await call(name, order);
        assert.equal(first.status, 200);
        assert.equal(first.body.replayed, false);
        const after = await saved();
        assert.equal(held(after!.character, good.itemId), good.count);
        assert.equal(after!.character.tideCoins, action === 'buy' ? 2_000 - good.price : 2_000);
        const again = await call(name, order);
        assert.equal(again.body.replayed, true);
        assert.deepEqual(await saved(), after);
        assert.equal((await kv.get<Json>(prizeKey))!.picks, action === 'buy' ? 2 : 1);
        assert.equal((await kv.get<Json>(countKey))?.[good.id] ?? 0, action === 'buy' ? 1 : 0);
    });
}

test('last free pick stays verifiable when a new week rotates the item off the shelf', async () => {
    const { coastBrokerWeekOf } = await import('./_broker-shop.js');
    const { coastBracketPrizeKey, claimCoastBracketPick } = await import('./_bracket-prize.js');
    const start = Date.UTC(2026, 9, 6, 12);
    const later = start + 7 * 86_400_000;
    const nextIds = new Set(catalog.coastBrokerOffers('wild', coastBrokerWeekOf(later)).map(g => g.id));
    const old = catalog.coastBrokerOffers('wild', coastBrokerWeekOf(start)).find(g => !nextIds.has(g.id));
    assert.ok(old);
    const slug = await seed();
    const prizeKey = coastBracketPrizeKey(slug);
    await kv.set(prizeKey, { picks: 1, claimed: [], awarded: ['coast-finals'] });
    const order = { slug, goodId: old.id, requestId: 'old-shelf-last-pick' };
    const first = await claimCoastBracketPick(order, start);
    assert.ok(first.ok);
    assert.equal(first.picks, 0);
    const after = await kv.get(`save:${slug}`);
    for (const checkOnly of [true, false]) {
        const again = await claimCoastBracketPick({ ...order, checkOnly }, later);
        assert.ok(again.ok);
        assert.equal(again.replayed, true);
        assert.equal(again.itemId, old.itemId);
        assert.equal(again._saveVersion, first._saveVersion);
    }
    const refused = await claimCoastBracketPick({ ...order, requestId: 'new-shelf-next-pick' }, later);
    assert.ok(!refused.ok);
    assert.equal(refused.code, 'not-on-offer');
    assert.deepEqual(await kv.get(`save:${slug}`), after);
    assert.equal((await kv.get<Json>(prizeKey))!.picks, 0);
});

test('a refused restock leaves the free restock usable and a retry resets only that faction', async () => {
    const { coastBrokerCountKey, coastBrokerWeekOf } = await import('./_broker-shop.js');
    const { coastBracketRestockKey } = await import('./_bracket-prize.js');
    const name = await seed({ coastPledge: { faction: 'wild', at: 1 }, coastStanding: { wild: 400 } });
    const now = Date.now();
    const week = coastBrokerWeekOf(now), key = coastBrokerCountKey(name, week);
    const wild = catalog.coastBrokerOffers('wild', week)[0]!;
    const other = catalog.coastBrokerOffers('veil', week)[0]!;
    const counts = { [wild.id]: 1, [other.id]: 2 };
    await kv.set(key, counts);
    await kv.set(coastBracketRestockKey('wild'), { startedAt: now - 1000, until: now + 3600_000 });
    const restock = () => call(name, { action: 'bracket-restock' });
    const refused = await refuseWrite(key, restock);
    assert.deepEqual(await kv.get(key), counts);
    assert.equal((await call(name, { action: 'brokers' })).body.bracket.restock.used, false);
    assert.notEqual(refused.status, 200);
    assert.equal((await restock()).status, 200);
    assert.deepEqual(await kv.get(key), { [other.id]: 2 });
    assert.equal((await restock()).body.errorCode, 'restock-used');
});

test('a refused runner-up award cannot mark the whole bracket as paid or deliver only part of it', async () => {
    const { awardCoastBracket, coastBracketPrizeKey, coastBracketRestockKey } = await import('./_bracket-prize.js');
    const now = Date.now();
    const event: Parameters<typeof awardCoastBracket>[0] = {
        id: "summer-finals", name: "Summer", mode: "pet", notes: "", coast: true,
        createdAt: now - 3_600_000, signupEndsAt: now - 3_300_000, endsAt: now, status: "complete",
        maxEntries: 8, readySeconds: 30, petFormat: "1v1", round: 2, rounds: 2, champion: "first",
        entries: ["first", "second"].map(id => ({ id, members: [{ id, name: id, faction: "wild", accepted: true }] })),
        matches: [{ id: "last", round: 2, a: "first", b: "second", ready: ["first", "second"], readyEndsAt: now - 1,
            endsAt: now, battleId: "last-match", status: "done", winner: "first" }],
    };
    const first = coastBracketPrizeKey("first"), second = coastBracketPrizeKey("second");
    const shared = coastBracketRestockKey("wild"), award = `coast:bracket-award:${event.id}`;
    await refuseWrite(second, () => awardCoastBracket(event, now));
    for (const key of [first, second, shared, award]) assert.equal(await kv.get(key), null, key);
    await awardCoastBracket(event, now);
    await awardCoastBracket(event, now + 60000);
    assert.equal((await kv.get<Json>(first))?.picks, 2);
    assert.equal((await kv.get<Json>(second))?.picks, 1);
    assert.deepEqual(await kv.get(shared), { startedAt: now, until: now + 86_400_000 });
    assert.deepEqual(await kv.get(award), { champion: true, runnerUp: true, restock: true });
});
