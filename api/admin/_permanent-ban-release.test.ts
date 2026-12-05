import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.BOUNTY_OWNER_REFUNDS_ENABLED = '1';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'permanent-ban-release-admin';
process.env.SESSION_SECRET = 'permanent-ban-release-secret';

/*
 * What a permanent ban releases (owner ruling 2026-11-04): Kage, Elder and Anbu
 * seats, a founded clan, and Exchange listings. A timed ban releases nothing.
 * Driven through the real moderation handler on the in-memory store.
 */

type Obj = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let moderation: (req: never, res: never) => Promise<unknown>;
let exchange: typeof import('../festival/_exchange.js');
let kageKey: (village: string) => string;
let elderVillageKey: (village: unknown) => string;
let WAR_VILLAGES: readonly string[];
let itemId: string;
let bountyHandler: (req: never, res: never) => Promise<unknown>;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    moderation = (await import('./moderation.js')).default as unknown as typeof moderation;
    exchange = await import('../festival/_exchange.js');
    ({ kageKey } = await import('../village/_kage-settle.js'));
    ({ elderVillageKey } = await import('../village/_elders.js'));
    ({ WAR_VILLAGES } = await import('../_war-map-sectors.js'));
    bountyHandler = (await import('../pvp/bounty.js')).default as unknown as typeof bountyHandler;
    const items = (await (await import('../shop/_catalog.js')).loadSettlementCatalogs()).items;
    itemId = [...items.values()].find(item => item.slot === 'hand' && !item.serviceItem && !item.stackable)!.id;
});

function save(name: string, extra: Obj = {}): Obj {
    return { _saveVersion: 1, character: { name, level: 100, ryo: 10_000, examsPassed: ['jonin'], inventory: [], itemStacks: [], pets: [], tileCards: [], equipment: {}, fateShards: 100, ...extra }, creatorItems: [] };
}

beforeEach(async () => {
    for (const key of await kv.keys('*')) await kv.del(key);
    for (const name of ['kaze', 'rival']) await kv.set(`auth:${name}`, { hash: 'scrypt:owner', salt: name, sessionEpoch: 0 });
    const [home] = WAR_VILLAGES;
    await kv.set('save:wanderer', save('Wanderer', { clan: 'Storm Petals', inventory: [itemId], equipment: { scroll: 'clan-forbidden-scroll' } }));
    await kv.set('save:kaze', save('Kaze', { clan: 'Storm Petals' }));
    await kv.set('save:rival', save('Rival', { inventory: [itemId] }));
    await kv.set(kageKey(home), { kageSystemUnlocked: true, seatedKage: 'Wanderer', seatedAt: 5, history: [{ kage: 'Wanderer', startedAt: 5 }] });
    await kv.set(elderVillageKey(home), { elderAppointees: ['Wanderer', 'Rival'], hushAppointees: ['wanderer'] });
    await kv.set('save:clan-stormpetals', {
        name: 'Storm Petals', founderName: 'Wanderer',
        members: [{ name: 'Wanderer', joinedAt: 1 }, { name: 'Kaze', joinedAt: 2 }], roleOverrides: {},
    });
});

async function ban(target: string, days: number | 'permanent') {
    const out = { status: 200, body: {} as Obj };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Obj) { out.body = value; return res; }, end() { return res; } };
    await moderation({ method: 'POST', body: { kind: 'ban', target, days, reason: 'test', actor: 'mod' },
        headers: { 'x-admin-password': 'permanent-ban-release-admin' }, query: {}, socket: { remoteAddress: '127.0.0.94' } } as never, res as never);
    assert.equal(out.status, 200, JSON.stringify(out.body));
    return out.body;
}

async function placeBounty(placer: string, target: string, amount: number) {
    const out = { status: 200, body: {} as Obj };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Obj) { out.body = value; return res; }, end() { return res; } };
    await bountyHandler({ method: 'POST', headers: { 'x-admin-password': 'permanent-ban-release-admin' }, socket: { remoteAddress: '127.0.0.1' },
        body: { action: 'place', playerName: placer, target, amount, requestId: randomUUID() } } as never, res as never);
    assert.equal(out.status, 200, JSON.stringify(out.body));
}

describe('banning a player', () => {
    it('keeps timed bans eligible but refuses succession when ban state cannot be read', async (t) => {
        const { resolveEligibleClanSuccession } = await import('../clan/_succession.js');
        const clan = (await kv.get<Obj>('save:clan-stormpetals'))!;
        await kv.set('mod:ban:kaze', { permanent: false, until: Date.now() + 86_400_000 });
        const result = await resolveEligibleClanSuccession(clan, 'wanderer');
        assert.equal(result.kind, 'succeeded');
        const mget = kv.mget.bind(kv);
        t.mock.method(kv, 'mget', async (...keys: string[]) => {
            if (keys.includes('mod:ban:kaze')) throw new Error('injected ban lookup outage');
            return mget(...keys);
        });
        await assert.rejects(resolveEligibleClanSuccession(clan, 'wanderer'), /ban lookup outage/);
    });
    it('skips a roster row whose player has since joined another clan', async () => {
        const { resolveEligibleClanSuccession } = await import('../clan/_succession.js');
        const clan = (await kv.get<Obj>('save:clan-stormpetals'))!;
        // Rival outranks Kaze on tenure but their save now says Night Owls.
        await kv.set('save:rival', save('Rival', { clan: 'Night Owls' }));
        await kv.set('save:quiet', save('Quiet', { clan: '' }));
        const rec = { ...clan, members: [{ name: 'Rival', joinedAt: 1 }, ...clan.members, { name: 'Quiet', joinedAt: 9 }] };
        const result = await resolveEligibleClanSuccession(rec, 'wanderer');
        assert.equal(result.kind === 'succeeded' && result.successorSlug, 'kaze');
        // A save with no clan yet (an accepted join not seen) stays eligible.
        const onlyQuiet = await resolveEligibleClanSuccession({ ...rec, members: [{ name: 'Wanderer' }, { name: 'Rival' }, { name: 'Quiet' }] }, 'wanderer');
        assert.equal(onlyQuiet.kind === 'succeeded' && onlyQuiet.successorSlug, 'quiet');
    });
    it('does not give the clan back to an earlier permanently banned founder', async () => {
        const clan = (await kv.get<Obj>('save:clan-stormpetals'))!;
        await kv.set('save:clan-stormpetals', { ...clan, members: [...clan.members, { name: 'Rival', joinedAt: 3 }] });
        await kv.set('save:rival', save('Rival', { clan: 'Storm Petals' }));
        await ban('Wanderer', 'permanent');
        assert.equal((await kv.get<Obj>('save:clan-stormpetals'))?.founderName, 'Kaze');
        await ban('Kaze', 'permanent');
        assert.equal((await kv.get<Obj>('save:clan-stormpetals'))?.founderName, 'Rival');
        assert.equal((await kv.get<Obj>('save:clan-stormpetals'))?.members.length, 3);
    });
    it('permanently takes down a bounty on them and refunds every backer', async () => {
        await placeBounty('kaze', 'wanderer', 2_000);
        await placeBounty('rival', 'wanderer', 1_000);
        const before = { kaze: (await kv.get<Obj>('save:kaze'))!.character.ryo, rival: (await kv.get<Obj>('save:rival'))!.character.ryo };
        const body = await ban('Wanderer', 'permanent');
        assert.deepEqual(body.releaseFailures, []);
        assert.deepEqual((await kv.get<Obj>('pvp:bounties'))?.bounties, []);
        assert.equal((await kv.get<Obj>('save:kaze'))!.character.ryo, before.kaze + 2_000);
        assert.equal((await kv.get<Obj>('save:rival'))!.character.ryo, before.rival + 1_000);
        assert.ok(body.released.includes('pvp:bounties[wanderer]'));
    });

    it('permanently removes an unproven legacy bounty while retaining the money for reconciliation', async () => {
        await kv.set('pvp:bounties', { bounties: [{ target: 'wanderer', amount: 3_001, contributors: ['kaze', 'rival'], updatedAt: 50 }] });
        const before = { kaze: (await kv.get<Obj>('save:kaze'))!.character.ryo, rival: (await kv.get<Obj>('save:rival'))!.character.ryo };
        const body = await ban('Wanderer', 'permanent');
        assert.deepEqual(body.releaseFailures, []);
        const board = await kv.get<Obj>('pvp:bounties');
        assert.deepEqual(board?.bounties, []);
        const keys = await kv.keys('pvp:bounty-owner-refund:v1:*');
        assert.equal((await kv.get<Obj>(keys[0]))?.unresolvedAmount, 3_001);
        assert.equal(board?.pendingClaims, undefined);
        await ban('Wanderer', 'permanent');
        assert.equal((await kv.get<Obj>('save:kaze'))!.character.ryo, before.kaze);
        assert.equal((await kv.get<Obj>('save:rival'))!.character.ryo, before.rival);
    });

    it('for a few days leaves a bounty on them standing', async () => {
        await placeBounty('kaze', 'wanderer', 2_000);
        await ban('Wanderer', 3);
        assert.equal((await kv.get<Obj>('pvp:bounties'))?.bounties.length, 1);
    });

    it('permanently releases their seats, their clan and their listings', async () => {
        const [home] = WAR_VILLAGES;
        const listing = await exchange.createExchangeListing('wanderer', { requestId: randomUUID(), kind: 'item', assetId: itemId, quantity: 1, price: 500 });
        const theirs = await exchange.createExchangeListing('rival', { requestId: randomUUID(), kind: 'item', assetId: itemId, quantity: 1, price: 300, listingType: 'auction', durationHours: 24 });
        await exchange.actOnExchangeListing('wanderer', theirs.id, 'bid', 400, 'ryo');
        assert.deepEqual((await kv.get<Obj>('save:wanderer'))!.character.inventory, [], 'the item sits in escrow');

        const body = await ban('Wanderer', 'permanent');
        assert.deepEqual(body.releaseFailures, []);

        assert.equal((await kv.get<Obj>(kageKey(home)))?.seatedKage, undefined, 'the Kage seat opens');
        const elders = await kv.get<Obj>(elderVillageKey(home));
        assert.deepEqual(elders?.elderAppointees, ['', 'Rival']);
        assert.deepEqual(elders?.hushAppointees, ['']);

        const clan = await kv.get<Obj>('save:clan-stormpetals');
        assert.equal(clan?.founderName, 'Kaze', 'the clan goes to the next in line');
        assert.equal(clan?.members.length, 2, 'the banned player stays on the roster, so an appeal needs no rejoin');
        assert.ok(!(await kv.get<Obj>('save:wanderer'))!.character.equipment?.scroll, 'the worn clan scroll empties');
        assert.ok(body.released.includes('clan-scroll'));

        assert.equal((await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))?.state, 'cancelled');
        assert.deepEqual((await kv.get<Obj>('save:wanderer'))!.character.inventory, [itemId], 'the escrow comes back to the banned save');
        const auction = await kv.get<Obj>(exchange.exchangeListingKey(theirs.id));
        assert.equal(auction?.state, 'active', "another seller's auction stays open");
        assert.equal(auction?.highestBid, undefined, 'the banned high bid is withdrawn');
        assert.ok(body.released.includes(`kage-seat:${home}`));

        const again = await ban('Wanderer', 'permanent');
        assert.deepEqual(again.releaseFailures, [], 'a second ban is a no-op');
        assert.deepEqual(again.released, []);
    });

    it('for a few days releases nothing', async () => {
        const [home] = WAR_VILLAGES;
        const listing = await exchange.createExchangeListing('wanderer', { requestId: randomUUID(), kind: 'item', assetId: itemId, quantity: 1, price: 500 });
        const body = await ban('Wanderer', 3);
        assert.equal(body.released, undefined);
        assert.equal((await kv.get<Obj>(kageKey(home)))?.seatedKage, 'Wanderer');
        assert.deepEqual((await kv.get<Obj>(elderVillageKey(home)))?.hushAppointees, ['wanderer']);
        assert.equal((await kv.get<Obj>('save:clan-stormpetals'))?.founderName, 'Wanderer');
        assert.equal((await kv.get<Obj>(exchange.exchangeListingKey(listing.id)))?.state, 'active');
    });
});
