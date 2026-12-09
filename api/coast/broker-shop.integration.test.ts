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
