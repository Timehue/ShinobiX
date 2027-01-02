import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-shop-test';
type Handler = typeof import('./shop.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let shop: Handler;
let logic: typeof import('./_shop.js');
let catalog: typeof import('../../shared/catacombs-shop-catalog.js');
let items: typeof import('../pvp/_item-catalog.js').ITEM_CATALOG;
let registry: typeof import('../_forged-item-registry.js');
let packs: typeof import('../card-clash/_pack.js');
let levelReq: number;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    shop = (await import('./shop.js')).default as unknown as Handler;
    logic = await import('./_shop.js');
    catalog = await import('../../shared/catacombs-shop-catalog.js');
    items = (await import('../pvp/_item-catalog.js')).ITEM_CATALOG;
    registry = await import('../_forged-item-registry.js');
    packs = await import('../card-clash/_pack.js');
    levelReq = (await import('../../shared/item-level-gate.js')).NAMED_ITEM_LEVEL_REQ;
});

type Save = { _saveVersion: number; creatorItems?: Array<Record<string, any>>; character: Record<string, any> };
let seeded = 0;
/** A save with a wallet. Each player gets an address of their own, so the per-address limit never joins two tests. */
const address = new Map<string, string>();
async function seed(name: string, character: Record<string, unknown> = {}) {
    address.set(name, `127.0.1.${seeded += 1}`);
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 100, hp: 9_000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        inventory: [], itemStacks: [], tileCards: [], ryo: 0, fateShards: 0, chroniclePoints: 0, hollowShards: 1_000, ...character,
    } });
}
const saveOf = async (name: string) => (await kv.get<Save>(`save:${name}`))!;
const stackOf = (save: Save, itemId: string) => (save.character.itemStacks as Array<{ itemId: string; count: number }>).find((row) => row.itemId === itemId)?.count ?? 0;
const countsOf = async (name: string, kind: 'weekly' | 'monthly') =>
    await kv.get<Record<string, number>>(logic.catacombsShopCountKey(name, logic.catacombsShopPeriodKey(kind, Date.now()))) ?? {};

let requests = 0;
async function call(player: string, body: Record<string, unknown> = {}, method: 'GET' | 'POST' = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, ...(method === 'POST' ? { requestId: `catacombs-shop-${requests += 1}` } : {}), ...body };
    await shop({ method, body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: address.get(player) ?? '127.0.1.250' } } as never, res as never);
    return output;
}

test('every material shelf names an item the catalog holds, and the draft table is as written', () => {
    const table = Object.fromEntries(catalog.CATACOMBS_SHOP_ITEMS.filter((item) => !item.unlimited).map((item) => [item.id, [item.cost, item.limit.kind, item.limit.count]]));
    assert.deepEqual(table, {
        shuriken: [20, 'weekly', 10], senbon: [25, 'weekly', 10], 'serpent-dust': [25, 'weekly', 10], 'smoke-bomb': [25, 'weekly', 10],
        'pristine-iron-sand': [150, 'weekly', 4], 'superior-rime-crystal': [120, 'weekly', 2], 'superior-ember-ore': [120, 'weekly', 2],
        'superior-stormglass': [120, 'weekly', 2], 'shadow-pelt': [150, 'weekly', 2], 'legendary-material': [250, 'weekly', 2],
        'ancient-beast-core': [250, 'weekly', 1], 'titan-bone': [250, 'weekly', 1], 'elite-card-pack': [300, 'weekly', 3],
        'legendary-card-pack': [900, 'weekly', 1], 'named-weapon-roll': [4200, 'monthly', 1], 'named-armor-roll': [4200, 'monthly', 1],
    });
    for (const item of catalog.CATACOMBS_SHOP_ITEMS) {
        if (item.reward.kind === 'items') assert.ok(items[item.reward.itemId], `${item.id} names ${item.reward.itemId}`);
        if (item.reward.kind === 'namedRoll') assert.ok(item.description.includes(`level ${levelReq}`), `${item.id} states the level it needs`);
    }
});

test('the listing shows every shelf with the caller\'s wallet and counts', async () => {
    await seed('shop-a1', { hollowShards: 777 });
    const listed = await call('shop-a1', {}, 'GET');
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    assert.equal(listed.body!.shards, 777);
    assert.equal(listed.body!.items.length, catalog.CATACOMBS_SHOP_ITEMS.length);
    for (const shelf of listed.body!.items) assert.deepEqual([shelf.bought, shelf.remaining], [0, shelf.limit.count], shelf.id);
    assert.equal((await call('shop-a1', { itemId: 'nothing' })).body?.errorCode, 'unknown-item');
    assert.equal((await call('shop-a1', { itemId: 'titan-bone', requestId: 'short' })).body?.errorCode, 'invalid-request');
});

test('buying materials takes the shards, lands the items as stacks, and counts against the week', async () => {
    await seed('shop-b1');
    const sand = await call('shop-b1', { itemId: 'pristine-iron-sand' });
    assert.equal(sand.status, 200, JSON.stringify(sand.body));
    assert.deepEqual([sand.body!.shards, sand.body!.bought, sand.body!.remaining, sand.body!.replayed], [850, 1, 3, false]);
    assert.deepEqual(sand.body!.reveal, { kind: 'items', itemId: 'gather-iron-sand-pristine', count: 5 });
    assert.equal(sand.body!.character.hollowShards, 850);
    const pelt = await call('shop-b1', { itemId: 'shadow-pelt' });
    assert.equal(pelt.status, 200, JSON.stringify(pelt.body));

    const save = await saveOf('shop-b1');
    assert.equal(save.character.hollowShards, 700);
    assert.equal(save._saveVersion, pelt.body!._saveVersion);
    assert.deepEqual([stackOf(save, 'gather-iron-sand-pristine'), stackOf(save, 'hunt-shadow-pelt')], [5, 2]);
    assert.deepEqual(save.character.inventory, [], 'materials are stacks, not bag slots');
    assert.deepEqual(await countsOf('shop-b1', 'weekly'), { 'pristine-iron-sand': 1, 'shadow-pelt': 1 });
    const listed = (await call('shop-b1', {}, 'GET')).body!;
    const shelf = listed.items.find((entry: { id: string }) => entry.id === 'pristine-iron-sand');
    assert.deepEqual([listed.shards, shelf.bought, shelf.remaining], [700, 1, 3]);
});

test('a small shelf sells throwables as stacks', async () => {
    await seed('shop-t1', { hollowShards: 45 });
    assert.equal((await call('shop-t1', { itemId: 'shuriken' })).status, 200);
    assert.equal((await call('shop-t1', { itemId: 'smoke-bomb' })).status, 200);
    const save = await saveOf('shop-t1');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'thrown-shuriken'), stackOf(save, 'item-smoke-bomb'), save.character.inventory], [0, 5, 3, []]);
});

test('a shelf at its limit sells no more, and a short wallet buys nothing', async () => {
    await seed('shop-c1');
    assert.equal((await call('shop-c1', { itemId: 'ancient-beast-core' })).status, 200);
    const again = await call('shop-c1', { itemId: 'ancient-beast-core' });
    assert.deepEqual([again.status, again.body?.errorCode], [409, 'limit-reached']);
    let save = await saveOf('shop-c1');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'hunt-ancient-beast-core')], [750, 1]);

    await seed('shop-c2', { hollowShards: 249 });
    const poor = await call('shop-c2', { itemId: 'titan-bone' });
    assert.deepEqual([poor.status, poor.body?.errorCode], [409, 'insufficient-shards']);
    save = await saveOf('shop-c2');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'hunt-titan-bone'), save._saveVersion], [249, 0, 1]);
    assert.deepEqual(await countsOf('shop-c2', 'weekly'), {});
});

test('the same request sent twice charges once, even when it was the purchase that filled the limit', async () => {
    await seed('shop-d1');
    const requestId = 'shop-replay-request-1';
    const first = await call('shop-d1', { itemId: 'titan-bone', requestId });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const second = await call('shop-d1', { itemId: 'titan-bone', requestId });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.deepEqual([second.body!.replayed, second.body!.shards, second.body!.bought, second.body!.remaining], [true, 750, 1, 0]);
    assert.deepEqual(second.body!.reveal, first.body!.reveal);
    const save = await saveOf('shop-d1');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'hunt-titan-bone'), save._saveVersion], [750, 1, first.body!._saveVersion]);
    assert.deepEqual(await countsOf('shop-d1', 'weekly'), { 'titan-bone': 1 });
    // The id belongs to that purchase: it buys nothing else.
    const other = await call('shop-d1', { itemId: 'shadow-pelt', requestId });
    assert.deepEqual([other.status, other.body?.errorCode], [409, 'request-conflict']);
    assert.equal((await saveOf('shop-d1')).character.hollowShards, 750);
});

test('a card pack grants a card for Hollow Shards and leaves the Fate Shards alone', async () => {
    await seed('shop-e1', { fateShards: 7, starterCardsClaimed: true });
    const bought = await call('shop-e1', { itemId: 'elite-card-pack' });
    assert.equal(bought.status, 200, JSON.stringify(bought.body));
    const reveal = bought.body!.reveal;
    assert.deepEqual([reveal.kind, reveal.pack, reveal.cards.length, reveal.converted], ['cardPack', 'epic', 1, []]);
    let save = await saveOf('shop-e1');
    assert.deepEqual(save.character.tileCards, reveal.cards);
    assert.deepEqual([save.character.hollowShards, save.character.fateShards, save.character.chroniclePoints], [700, 7, 0]);

    // A full playset of every card the Legendary pack can hold: whatever is pulled converts,
    // and that conversion is the only Fate Shard change.
    const cards = await import('../clan/war/_card-catalog.js');
    const pool = Object.entries(cards.BUILTIN_CLASH).filter(([id, card]) => card.rarity === 'legendary' && cards.isMarketplaceCard(id)).map(([id]) => id);
    const owned = pool.flatMap((id) => Array.from({ length: packs.CARD_PLAYSET_COPIES }, () => id));
    await seed('shop-e2', { fateShards: 2, starterCardsClaimed: true, tileCards: owned });
    const dupe = await call('shop-e2', { itemId: 'legendary-card-pack' });
    assert.equal(dupe.status, 200, JSON.stringify(dupe.body));
    const rebate = packs.CARD_DUPLICATE_CONVERSION.legendary.fateShards;
    assert.deepEqual(dupe.body!.reveal.refund, { chroniclePoints: 0, fateShards: rebate });
    assert.equal(dupe.body!.reveal.converted.length, 1);
    save = await saveOf('shop-e2');
    assert.deepEqual([save.character.fateShards, save.character.tileCards.length, save.character.hollowShards], [2 + rebate, owned.length, 100]);

    // No codex, no packs, and nothing is charged.
    await seed('shop-e4');
    const locked = await call('shop-e4', { itemId: 'elite-card-pack' });
    assert.deepEqual([locked.status, locked.body?.errorCode], [409, 'chronicle-locked']);
    assert.equal((await saveOf('shop-e4')).character.hollowShards, 1_000);
});

test('a named roll grants one kept piece at the level gate, once a month', async () => {
    await seed('shop-f1', { hollowShards: 9_000 });
    const requestId = 'shop-named-request-1';
    const rolled = await call('shop-f1', { itemId: 'named-weapon-roll', requestId, name: 'Gravewind', flavorText: 'It hums below the stairs.' });
    assert.equal(rolled.status, 200, JSON.stringify(rolled.body));
    const piece = rolled.body!.reveal.item as Record<string, any>;
    assert.deepEqual([rolled.body!.reveal.kind, rolled.body!.reveal.gear, rolled.body!.reveal.itemId, piece.name, piece.levelReq], ['namedRoll', 'weapon', piece.id, 'Gravewind', levelReq]);
    assert.match(piece.id, registry.FORGED_ITEM_ID);
    let save = await saveOf('shop-f1');
    assert.deepEqual([save.character.hollowShards, save.character.inventory, save.character.fateShards], [4_800, [piece.id], 0]);
    assert.deepEqual(save.creatorItems!.map((item) => item.id), [piece.id]);
    assert.equal(save.character.redeemedNamedForges.length, 1);
    assert.ok(save.character.redeemedNamedForges[0].endsWith(`:${piece.id}`));
    assert.equal((await kv.get<{ id: string }>(registry.forgedItemKey(piece.id)))!.id, piece.id);
    assert.deepEqual(await countsOf('shop-f1', 'monthly'), { 'named-weapon-roll': 1 });

    // The same request returns the same piece; a new one finds the month spent.
    const replay = await call('shop-f1', { itemId: 'named-weapon-roll', requestId });
    assert.deepEqual([replay.status, replay.body!.replayed, replay.body!.reveal.item.id, replay.body!.shards], [200, true, piece.id, 4_800]);
    const again = await call('shop-f1', { itemId: 'named-weapon-roll' });
    assert.deepEqual([again.status, again.body?.errorCode], [409, 'limit-reached']);
    // Armor is its own shelf, and rolls for the slot asked for.
    const armor = await call('shop-f1', { itemId: 'named-armor-roll', slot: 'legs' });
    assert.equal(armor.status, 200, JSON.stringify(armor.body));
    assert.equal(armor.body!.reveal.item.slot, 'legs');
    save = await saveOf('shop-f1');
    assert.deepEqual([save.character.hollowShards, save.character.inventory.length, save.creatorItems!.length], [600, 2, 2]);

    await seed('shop-f2', { hollowShards: 9_000, level: levelReq - 1 });
    const early = await call('shop-f2', { itemId: 'named-weapon-roll' });
    assert.deepEqual([early.status, early.body?.errorCode], [403, 'level-locked']);
    save = await saveOf('shop-f2');
    assert.deepEqual([save.character.hollowShards, save.character.inventory, save.creatorItems], [9_000, [], undefined]);
    assert.deepEqual(await countsOf('shop-f2', 'monthly'), {});
});

test('a full inventory refuses a named roll and charges nothing', async () => {
    const filler = Object.values(items).find((item) => !item.stackable && item.slot !== 'item')!.id;
    await seed('shop-g1', { hollowShards: 9_000, inventory: Array.from({ length: 500 }, () => filler) });
    const full = await call('shop-g1', { itemId: 'named-armor-roll' });
    assert.deepEqual([full.status, full.body?.errorCode], [409, 'inventory-full']);
    const save = await saveOf('shop-g1');
    assert.deepEqual([save.character.hollowShards, save.character.inventory.length, save.creatorItems, save._saveVersion], [9_000, 500, undefined, 1]);
    assert.deepEqual(await countsOf('shop-g1', 'monthly'), {});
    // Materials are stacks, so the same full bag still takes them.
    assert.equal((await call('shop-g1', { itemId: 'legendary-material' })).status, 200);
});

/*
 * Gear schematics on the Hollow Shard shelves (owner rulings 2026-12-23: "add
 * the schematics as rewards for hollow shards" and "these do not need limits").
 */
test('the schematic shelves are priced as the shared table says, name catalog items, and have no limit', async () => {
    const { SCHEMATIC_HOLLOW_SHARD_PRICE: price } = await import('../../shared/schematic-recipes.js');
    const shelves = Object.fromEntries(catalog.CATACOMBS_SHOP_ITEMS.filter((item) => item.unlimited).map((item) => [item.id, [item.cost, item.levelReq]]));
    assert.deepEqual(shelves, {
        'schematic-rare-weapon': [price.rare, 30], 'schematic-rare-armor': [price.rare, 30],
        'schematic-epic-weapon': [price.epic, 50], 'schematic-epic-armor': [price.epic, 50],
        'schematic-legendary-weapon': [price.legendary, 65], 'schematic-legendary-armor': [price.legendary, 65],
        'schematic-mythic-weapon': [price.mythic, 80],
        'inscribed-legendary-schematic': [price.inscribedLegendary, 65], 'stat-seal': [price.statSeal, 30],
    });
    for (const item of catalog.CATACOMBS_SHOP_ITEMS.filter((entry) => entry.unlimited)) {
        assert.ok(item.description.includes(`level ${item.levelReq}`), `${item.id} states the level it needs`);
        assert.ok(item.limit.count >= 1_000_000, `${item.id} has no reachable limit`);
    }
});

test('a schematic shelf sells the same schematic again and again, as one counted stack', async () => {
    await seed('shop-s1', { hollowShards: 2_000 });
    for (let i = 1; i <= 6; i++) {
        const bought = await call('shop-s1', { itemId: 'schematic-rare-weapon' });
        assert.equal(bought.status, 200, JSON.stringify(bought.body));
        assert.deepEqual(bought.body!.reveal, { kind: 'items', itemId: 'schematic-rare-weapon', count: 1 });
        assert.equal(bought.body!.shards, 2_000 - 150 * i);
    }
    const seal = await call('shop-s1', { itemId: 'stat-seal' });
    assert.equal(seal.status, 200, JSON.stringify(seal.body));
    const save = await saveOf('shop-s1');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'schematic-rare-weapon'), stackOf(save, 'schematic-stat-seal'), save.character.inventory], [900, 6, 1, []]);
    const shelf = (await call('shop-s1', {}, 'GET')).body!.items.find((entry: { id: string }) => entry.id === 'schematic-rare-weapon');
    assert.equal(shelf.unlimited, true);
    assert.equal(shelf.bought, 6);
});

test('a schematic shelf is refused below its level, and charges nothing', async () => {
    await seed('shop-s2', { level: 64, hollowShards: 5_000 });
    for (const [itemId, extra] of [['schematic-legendary-weapon', {}], ['schematic-mythic-weapon', {}], ['inscribed-legendary-schematic', { choice: 'schematic-legendary-weapon-absorb' }]] as const) {
        const refused = await call('shop-s2', { itemId, ...extra });
        assert.deepEqual([refused.status, refused.body?.errorCode], [403, 'level-locked'], itemId);
    }
    assert.equal((await call('shop-s2', { itemId: 'schematic-epic-armor' })).status, 200);
    const save = await saveOf('shop-s2');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'schematic-epic-armor'), stackOf(save, 'schematic-legendary-weapon')], [4_700, 1, 0]);
});

test('the Inscribed shelf sells the legendary effect the buyer picks, and nothing else', async () => {
    await seed('shop-s3', { hollowShards: 4_000 });
    for (const choice of [undefined, 'schematic-legendary-weapon', 'schematic-epic-weapon-wound', 'schematic-mythic-weapon-absorb', 'named-weapon-roll', 'schematic-legendary-weapon-nothing']) {
        const refused = await call('shop-s3', { itemId: 'inscribed-legendary-schematic', ...(choice ? { choice } : {}) });
        assert.deepEqual([refused.status, refused.body?.errorCode], [400, 'choice-required'], String(choice));
    }
    assert.equal((await saveOf('shop-s3')).character.hollowShards, 4_000, 'a refused pick charges nothing');
    const request = { itemId: 'inscribed-legendary-schematic', choice: 'schematic-legendary-armor-reflect', requestId: 'catacombs-shop-inscribed-1' };
    const bought = await call('shop-s3', request);
    assert.equal(bought.status, 200, JSON.stringify(bought.body));
    assert.deepEqual(bought.body!.reveal, { kind: 'items', itemId: 'schematic-legendary-armor-reflect', count: 1 });
    // The same request again reads back the first answer, even with a different pick.
    const replay = await call('shop-s3', { ...request, choice: 'schematic-legendary-weapon-absorb' });
    assert.deepEqual([replay.status, replay.body!.replayed, replay.body!.reveal.itemId], [200, true, 'schematic-legendary-armor-reflect']);
    const second = await call('shop-s3', { itemId: 'inscribed-legendary-schematic', choice: 'schematic-legendary-weapon-absorb' });
    assert.equal(second.status, 200, 'no monthly limit');
    const save = await saveOf('shop-s3');
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'schematic-legendary-armor-reflect'), stackOf(save, 'schematic-legendary-weapon-absorb')], [1_000, 1, 1]);
});

test('a missing count row cannot reopen a weekly shelf paid for in the saved receipts', async () => {
    const slug = 'shop-count-recovery';
    await seed(slug);
    const order = { itemId: 'titan-bone', requestId: 'recover-bone-001' };
    assert.equal((await call(slug, order)).status, 200);
    const key = logic.catacombsShopCountKey(slug, logic.catacombsShopPeriodKey('weekly', Date.now()));
    await kv.del(key);
    const view = await logic.listCatacombsShop(slug);
    assert.equal(view?.items.find(row => row.id === order.itemId)?.remaining, 0);
    const replay = await call(slug, order);
    assert.deepEqual([replay.status, replay.body?.replayed, replay.body?.bought], [200, true, 1]);
    const second = await call(slug, { itemId: order.itemId });
    assert.deepEqual([second.status, second.body?.errorCode], [409, 'limit-reached']);
    const save = await saveOf(slug);
    assert.deepEqual([save.character.hollowShards, stackOf(save, 'hunt-titan-bone')], [750, 1]);
    // An earlier receipt must not use next week's allowance.
    const next = await logic.listCatacombsShop(slug, { now: () => Date.now() + 8 * 86_400_000 });
    assert.equal(next?.items.find(row => row.id === order.itemId)?.remaining, 1);
});

test('the last weekly allowance and the paid save survive together after earlier receipts roll off', async t => {
    const slug = 'shop-last-slot';
    await seed(slug);
    const itemId = 'pristine-iron-sand';
    const key = logic.catacombsShopCountKey(slug, logic.catacombsShopPeriodKey('weekly', Date.now()));
    await kv.set(key, { [itemId]: 3, 'shadow-pelt': 1 });
    const set = kv.set.bind(kv);
    t.mock.method(kv, 'set', async (...args: Parameters<typeof set>) => {
        if (args[0] === key) throw new Error('the secondary count write was interrupted');
        return set(...args);
    });
    const order = { itemId, requestId: 'shop-final-iron-allowance' };
    const last = await call(slug, order);
    assert.deepEqual([last.status, last.body?.bought, last.body?.remaining], [200, 4, 0]);
    assert.deepEqual(await countsOf(slug, 'weekly'), { [itemId]: 4, 'shadow-pelt': 1 });
    const listing = await logic.listCatacombsShop(slug);
    assert.equal(listing?.items.find(s => s.id === itemId)?.remaining, 0);
    assert.equal((await call(slug, order)).body?.replayed, true);
    assert.equal((await call(slug, { itemId })).body?.errorCode, 'limit-reached');
    const saved = await saveOf(slug);
    assert.deepEqual([saved.character.hollowShards, stackOf(saved, 'gather-iron-sand-pristine'), saved._saveVersion], [850, 5, 2]);
});

test('a replaced stock row refuses the order without a shard debit, item, receipt or reverted stock', async t => {
    const slug = 'shop-stock-change';
    await seed(slug);
    const itemId = 'shuriken';
    const key = logic.catacombsShopCountKey(slug, logic.catacombsShopPeriodKey('weekly', Date.now()));
    const initial = await saveOf(slug);
    const get = kv.get.bind(kv);
    let replaced = false;
    t.mock.method(kv, 'get', async (address: string) => {
        const previous = await get(address);
        if (address === key && !replaced) {
            replaced = true;
            await kv.set(key, { [itemId]: 10 });
        }
        return previous;
    });
    const order = { itemId, requestId: 'shop-stock-changed-01' };
    const raced = await call(slug, order);
    assert.ok(replaced);
    assert.equal(raced.status, 503);
    assert.equal((await call(slug, order)).body?.errorCode, 'limit-reached');
    assert.deepEqual(await countsOf(slug, 'weekly'), { [itemId]: 10 });
    assert.deepEqual(await saveOf(slug), initial);
});

test('a lost confirmation of the shop transaction cannot roll, charge or take a second slot', async t => {
    const slug = 'shop-lost-reply';
    await seed(slug);
    const itemId = 'pristine-iron-sand';
    const key = logic.catacombsShopCountKey(slug, logic.catacombsShopPeriodKey('weekly', Date.now()));
    const order = { itemId, requestId: 'shop-lost-confirmation-01' };
    function requireTransactions(store: typeof kv): asserts store is typeof kv & Required<Pick<typeof kv, 'compareSetMany'>> {
        assert.equal(typeof store.compareSetMany, 'function');
    }
    requireTransactions(kv);
    const write = kv.compareSetMany.bind(kv);
    let dropped = false;
    t.mock.method(kv, 'compareSetMany', async (ops: Parameters<typeof write>[0]) => {
        const written = await write(ops);
        if (written && !dropped && ops.some(op => op.key === key) && ops.some(op => op.key === `save:${slug}`)) {
            dropped = true;
            throw new Error('transaction acknowledgement lost');
        }
        return written;
    });
    const first = await call(slug, order);
    assert.ok(dropped);
    // The save coordinator can confirm the exact committed record by reading it back.
    assert.deepEqual([first.status, first.body?.replayed, first.body?.bought], [200, false, 1]);
    const retried = await call(slug, order);
    assert.deepEqual([retried.status, retried.body?.replayed, retried.body?.bought], [200, true, 1]);
    assert.deepEqual(retried.body?.reveal, first.body?.reveal);
    assert.equal(retried.body?._saveVersion, first.body?._saveVersion);
    assert.deepEqual(await countsOf(slug, 'weekly'), { [itemId]: 1 });
    const saved = await saveOf(slug);
    assert.deepEqual([saved.character.hollowShards, stackOf(saved, 'gather-iron-sand-pristine'), saved._saveVersion], [850, 5, 2]);
});
