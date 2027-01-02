import { before, beforeEach, after, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Auction-kill exploit: a top bid the bidder can never pay (over their rolling
// transfer budget, or spent/banked before close) used to cancel the whole
// auction at close, so honest under-bidders got nothing and the attacker paid
// nothing. Bids are now refused when the budget cannot pay them, and a failed
// close falls through to the next best bid.

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
delete process.env.SESSION_SECRET;

type Obj = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let exchange: typeof import('./_exchange.js');
let budget: typeof import('../player/_transfer-budget.js');
let itemId: string;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    exchange = await import('./_exchange.js');
    budget = await import('../player/_transfer-budget.js');
    const catalog = await import('../shop/_catalog.js');
    const items = (await catalog.loadSettlementCatalogs()).items;
    itemId = [...items.values()].find(item => item.slot === 'hand' && !item.serviceItem && !item.stackable)!.id;
});
beforeEach(async () => {
    for (const key of await kv.keys('sunscar-exchange:*')) await kv.del(key);
    for (const key of await kv.keys('xfer:out:*')) await kv.del(key);
    for (const player of ['seller', 'buyer', 'rival', 'attacker']) {
        await kv.del(`ledger:currency:${player}`);
        await kv.set(`save:${player}`, { _saveVersion: 1, character: { name: player, level: 100, ryo: 10_000, inventory: player === 'seller' ? [itemId] : [],
            itemStacks: [], pets: [], tileCards: [], equipment: {}, fateShards: 100, boneCharms: 100, auraStones: 100 } });
    }
});
after(() => { delete process.env.SHINOBIX_QA_MEMORY_KV; });

const character = async (player: string): Promise<Obj> => (await kv.get<Obj>(`save:${player}`))!.character;
async function patch(player: string, fields: Obj) {
    const rec = (await kv.get<Obj>(`save:${player}`))!;
    await kv.set(`save:${player}`, { ...rec, character: { ...rec.character, ...fields } });
}
async function auction(price = 800) {
    return exchange.createExchangeListing('seller', { requestId: randomUUID(), kind: 'item', assetId: itemId, quantity: 1, price, listingType: 'auction', durationHours: 24 });
}
async function expire(id: string) {
    const stored = (await kv.get<Obj>(exchange.exchangeListingKey(id)))!;
    await kv.set(exchange.exchangeListingKey(id), { ...stored, auctionEndsAt: 0 });
    return exchange.recoverExpiredExchangeAuctions();
}

it('refuses a bid the bidder\'s outbound transfer budget could not pay', async () => {
    // A brand-new account holding 100k ryo has a 25k restricted daily budget.
    await patch('attacker', { ryo: 100_000, createdAt: Date.now() });
    const listing = await auction();
    await assert.rejects(exchange.actOnExchangeListing('attacker', listing.id, 'bid', 100_000, 'ryo'),
        (error: Error & { status?: number }) => /daily transfer limit/.test(error.message) && error.status === 409);
    assert.equal((await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))!.highestBid, undefined, 'the refused bid is not recorded');
    // A bid inside the budget is still accepted.
    const accepted = await exchange.actOnExchangeListing('attacker', listing.id, 'bid', 20_000, 'ryo');
    assert.equal(accepted.highestBid?.player, 'attacker');
    // Budget already spent elsewhere counts too.
    await patch('buyer', { ryo: 100_000 });
    await budget.chargeOutboundBudget('buyer', 'ryo', budget.TRUSTED_OUTBOUND.ryo);
    await assert.rejects(exchange.actOnExchangeListing('buyer', listing.id, 'bid', 20_001, 'ryo'), /daily transfer limit/);
    // The public listing never carries the server-only bid book.
    assert.equal('bidHistory' in accepted, false);
});

it('falls through to the next best bid when the winner cannot pay at close', async () => {
    const listing = await auction();
    await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo');
    await exchange.actOnExchangeListing('rival', listing.id, 'bid', 950, 'ryo');
    await exchange.actOnExchangeListing('attacker', listing.id, 'bid', 5_000, 'ryo');
    // The top bidder empties their purse (spent or banked) before close.
    await patch('attacker', { ryo: 0 });
    await patch('rival', { ryo: 100 });
    assert.deepEqual(await expire(listing.id), { closed: 1 });

    const closed = (await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))!;
    assert.equal(closed.state, 'sold');
    assert.equal(closed.buyer, 'buyer', 'the next bidder who can pay wins');
    assert.equal(closed.price, 900);
    assert.deepEqual(closed.failedBidders, ['attacker', 'rival']);
    assert.equal((await character('buyer')).ryo, 9_100);
    assert.equal((await character('buyer')).inventory.length, 1);
    assert.equal((await character('seller')).ryo, 10_000 + closed.proceeds);
    assert.equal((await character('attacker')).ryo, 0, 'the refused bidder is never charged');
    assert.equal((await character('rival')).ryo, 100);
    assert.equal((await character('attacker')).inventory.length, 0);
    // A retry of the close settles nothing twice.
    await exchange.recoverPendingExchangeListings();
    assert.equal((await character('buyer')).ryo, 9_100);
    assert.equal((await character('seller')).ryo, 10_000 + closed.proceeds);
});

it('falls through when the winner\'s budget is used up by close', async () => {
    const listing = await auction();
    await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo');
    await exchange.actOnExchangeListing('rival', listing.id, 'bid', 950, 'ryo');
    await budget.chargeOutboundBudget('rival', 'ryo', budget.TRUSTED_OUTBOUND.ryo);
    await expire(listing.id);
    const closed = (await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))!;
    assert.equal(closed.state, 'sold');
    assert.equal(closed.buyer, 'buyer');
    assert.equal((await character('rival')).ryo, 10_000);
});

it('cancels and returns the item only when no bid can settle', async () => {
    const listing = await auction();
    await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo');
    await exchange.actOnExchangeListing('rival', listing.id, 'bid', 950, 'ryo');
    await patch('buyer', { ryo: 0 });
    await patch('rival', { ryo: 0 });
    await expire(listing.id);
    const closed = (await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))!;
    assert.equal(closed.state, 'cancelled');
    assert.equal((await character('seller')).inventory.length, 1, 'the escrowed item goes home');
    assert.equal((await character('seller')).ryo, 10_000);
});

it('a withdrawn bidder is never a close-time fallback', async () => {
    const listing = await auction();
    await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo');
    await exchange.actOnExchangeListing('rival', listing.id, 'bid', 950, 'ryo');
    const pulled = await exchange.pullExchangeListingsOfBannedPlayer('buyer');
    assert.deepEqual(pulled.failures, []);
    const open = (await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))!;
    assert.equal(open.highestBid.player, 'rival');
    assert.equal(open.bidHistory.some((bid: Obj) => bid.player === 'buyer'), false);
    await patch('rival', { ryo: 0 });
    await expire(listing.id);
    assert.equal((await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))!.state, 'cancelled');
    assert.equal((await character('buyer')).ryo, 10_000);
});

it('replaying a bid checks the quoted currency before confirming the highest bidder', async () => {
    const listing = await auction();
    await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo');
    await assert.rejects(exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'fateShards'), /currency/);
    const repeat = await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900);
    assert.equal(repeat.bidCount, 1);
    assert.equal(repeat.highestBid?.amount, 900);
});

it('replaying an accepted bid repairs an interrupted bidder index without placing a second bid', async () => {
    const listing = await auction();
    const index = 'sunscar-exchange:player:buyer';
    const hset = kv.hset;
    kv.hset = async (key, fields) => {
        if (key === index) throw new Error('bidder index unavailable');
        return hset(key, fields);
    };
    try {
        await assert.rejects(exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo'), /index unavailable/);
    } finally { kv.hset = hset; }
    const repeat = await exchange.actOnExchangeListing('buyer', listing.id, 'bid', 900, 'ryo');
    assert.equal(repeat.bidCount, 1);
    assert.equal((await kv.hgetall<Record<string, number>>(index))?.[listing.id], listing.createdAt);
    assert.equal((await character('buyer')).ryo, 10_000);
    assert.deepEqual(await expire(listing.id), { closed: 1 });
    assert.equal((await character('buyer')).ryo, 9_100);
});
