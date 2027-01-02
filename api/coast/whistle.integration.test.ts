import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-whistle-test';

type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let faction: Handler;
let encounterStart: Handler;
let wildBinding: Handler;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    faction = (await import('./faction.js')).default as unknown as Handler;
    encounterStart = (await import('../pet/encounter-start.js')).default as unknown as Handler;
    wildBinding = (await import('../pet/wild-binding.js')).default as unknown as Handler;
});

let names = 0;
let hunter = '';
beforeEach(() => { hunter = `whistle-h${names += 1}`; });

/** A Wild Ascendants member at level 85 with Saltstair and Brackwater open (region 2). */
async function seed(name: string, options: { clan?: boolean; whistles?: number; untamed?: boolean } = {}) {
    const clan = options.clan === false ? undefined : `Wild ${name}`;
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, {
        _saveVersion: 1,
        questLines: { v: 1, active: {}, done: {
            'crossing-war-1': { at: 1, marks: 1, opensRegion: 2 },
            ...(options.untamed ? { 'untamed-coast-3': { at: 1, marks: 2 } } : {}),
        } },
        character: {
            name, displayName: name, level: 85, hp: 9000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
            specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [], tideCoins: 500,
            coastPledge: { faction: 'wild', at: 1 }, coastStanding: { wild: 400 },
            coastGoods: options.whistles ? { 'tracked-whistle': options.whistles } : {},
            pets: [],
            ...(clan ? { clan } : {}),
        },
    });
    if (!clan) return;
    const { clanRecordKey } = await import('../_utils.js');
    await kv.set(clanRecordKey(clan), {
        name: clan, founderName: name, createdAt: 1, level: 7, hallTier: 1, coastBanner: 'wild',
        members: [{ name, joinedAt: 1 }], roleOverrides: {},
    });
}

let requests = 0;
async function send(handler: Handler, body: Record<string, unknown>, name: string) {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: name, requestId: `whistle-req-${requests += 1}`, ...body };
    await handler({ method: 'POST', body: input, query: input, headers: { 'x-player-name': name, 'x-player-token': issueToken(name) },
        socket: { remoteAddress: '127.0.0.42' } } as never, res as never);
    return output;
}
const act = (body: Record<string, unknown>, name: string) => send(faction, body, name);
const ok = (reply: { status: number; body?: Record<string, any> }) => {
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return reply.body!;
};
const held = async (name: string) => (await kv.get<{ character: Record<string, any> }>(`save:${name}`))?.character.coastGoods?.['tracked-whistle'] ?? 0;

test('the Wild broker sells the Tracked Whistle only after Untamed Coast III', async () => {
    await seed(hunter);
    assert.equal((await act({ action: 'buy', good: 'wild:tracked-whistle' }, hunter)).body?.errorCode, 'quest-required');
    await seed(hunter, { untamed: true });
    const bought = ok(await act({ action: 'buy', good: 'wild:tracked-whistle' }, hunter));
    assert.equal(bought.character.coastGoods['tracked-whistle'], 1);
    assert.equal(bought.tideCoins, 410);
});

test('a whistle blown toward a region rolls one of its beasts, from Explore\'s rarity split', async () => {
    const { rollCoastWhistleSpecies, COAST_WHISTLE_RARE_CHANCE } = await import('./_whistle.js');
    const { COAST_WILD_PETS } = await import('../../shared/coast-wild-pets.js');
    // 0.85 : 2.8, the rare and standard Explore bands: about 23.3% rare.
    assert.ok(Math.abs(COAST_WHISTLE_RARE_CHANCE - 0.0085 / 0.0365) < 1e-9);
    const rolls = (first: number, second: number) => { const values = [first, second]; return () => values.shift() ?? 0; };
    // Region 1 is three standard beasts then two rare ones.
    assert.equal(rollCoastWhistleSpecies(1, rolls(0.1, 0)), 'rare-33', 'a low first roll is rare');
    assert.equal(rollCoastWhistleSpecies(1, rolls(0.1, 0.99)), 'rare-4');
    assert.equal(rollCoastWhistleSpecies(1, rolls(0.5, 0)), 'standard-32', 'a high first roll is standard');
    assert.equal(rollCoastWhistleSpecies(1, rolls(0.5, 0.99)), 'standard-17');
    assert.equal(rollCoastWhistleSpecies(9, rolls(0.5, 0)), null, 'no such region');

    // 0.05% of whistles call a legendary instead, never a mythic.
    const { COAST_WHISTLE_LEGENDARY_CHANCE, COAST_WHISTLE_LEGENDARIES, cleanCoastWhistleTrail } = await import('./_whistle.js');
    const { PET_CATALOG } = await import('../pet/_catalog.js');
    assert.equal(COAST_WHISTLE_LEGENDARY_CHANCE, 0.0005);
    assert.ok(COAST_WHISTLE_LEGENDARIES.length > 0);
    assert.ok(COAST_WHISTLE_LEGENDARIES.every(id => PET_CATALOG[id]?.rarity === 'legendary'));
    const legendary = rollCoastWhistleSpecies(3, rolls(0.0004, 0))!;
    assert.equal(legendary, COAST_WHISTLE_LEGENDARIES[0]);
    assert.equal(rollCoastWhistleSpecies(3, rolls(0.0004, 0.999)), COAST_WHISTLE_LEGENDARIES.at(-1));
    assert.notEqual(PET_CATALOG[rollCoastWhistleSpecies(3, rolls(0.0005, 0))!]?.rarity, 'legendary', 'the band ends at 0.05%');
    // A legendary trail keeps the region it was blown toward.
    const row = { id: `whistle-${'a'.repeat(24)}`, requestId: `whistle_${'b'.repeat(24)}`, order: 'order-legend-1',
        species: legendary, region: 3, sector: 121, blownAt: 1, expiresAt: 2, paid: true };
    assert.equal(cleanCoastWhistleTrail(row)?.region, 3);
    assert.equal(cleanCoastWhistleTrail({ ...row, species: 'standard-32' }), null, 'a region-1 beast cannot sit in region 3');
    for (let region = 1; region <= 5; region += 1) {
        for (const first of [0.01, 0.9]) for (const second of [0, 0.5, 0.999]) {
            assert.ok(COAST_WILD_PETS[region].includes(rollCoastWhistleSpecies(region, rolls(first, second))!));
        }
    }
});

test('a whistle marks a trail to a den once, and the beast is met only by walking into that den', async () => {
    await seed(hunter, { whistles: 2 });
    const table = ok(await act({ action: 'whistle' }, hunter)).whistle;
    assert.equal(table.whistles, 2);
    assert.deepEqual(table.regions.map((region: { open: boolean }) => region.open), [true, true, false, false, false]);
    assert.equal(table.trail, null);

    // A region the hunter has not opened is refused, and nothing is spent.
    assert.equal((await act({ action: 'blow-whistle', region: 3 }, hunter)).body?.errorCode, 'region-closed');
    assert.equal((await act({ action: 'blow-whistle', region: 9 }, hunter)).body?.errorCode, 'unknown-region');
    assert.equal((await act({ action: 'blow-whistle', species: 'standard-32' }, hunter)).body?.errorCode, 'unknown-region', 'a beast cannot be named');
    assert.equal(await held(hunter), 2);

    const blown = ok(await act({ action: 'blow-whistle', region: 1, requestId: 'whistle-blow-1' }, hunter));
    assert.equal(blown.character.coastGoods['tracked-whistle'], 1);
    const trail = blown.whistle.trail;
    const { coastRegionOf, COAST_WILD_PETS } = await import('../../shared/coast-wild-pets.js');
    const { COAST_WHISTLE_LEGENDARIES } = await import('./_whistle.js');
    // This request uses the live rarity split, including the 0.05% legendary roll.
    assert.ok(COAST_WILD_PETS[1].includes(trail.species) || COAST_WHISTLE_LEGENDARIES.includes(trail.species),
        `expected a region 1 beast or an eligible whistle legendary, got ${trail.species}`);
    assert.equal(trail.region, 1);
    assert.equal(trail.found, false);
    assert.equal(coastRegionOf(trail.sector), 1, 'the den is in that region');
    // The same blow sent again spends nothing more and keeps the same beast.
    assert.equal(ok(await act({ action: 'blow-whistle', region: 1, requestId: 'whistle-blow-1' }, hunter)).replayed, true);
    assert.equal(await held(hunter), 1);
    assert.equal(ok(await act({ action: 'whistle' }, hunter)).whistle.trail.species, trail.species);
    // One trail at a time.
    assert.equal((await act({ action: 'blow-whistle', region: 2 }, hunter)).body?.errorCode, 'trail-open');

    // The wrong sector, or a made-up trail, finds nothing.
    const other = trail.sector === 101 ? 102 : 101;
    assert.equal((await send(encounterStart, { sector: other, requestId: trail.requestId, coastWhistleId: trail.id }, hunter)).body?.reason, 'trail-cold');
    assert.equal((await send(encounterStart, { sector: 120, requestId: 'whistle-made-up-1' }, hunter)).status, 400, 'a coast sector has no ordinary search');

    // The den holds the beast only for a hunter standing in it.
    const { onlineStore } = await import('../_realtime/online-store.js');
    const follow = () => send(encounterStart, { sector: trail.sector, requestId: trail.requestId, coastWhistleId: trail.id }, hunter);
    assert.equal((await follow()).body?.reason, 'no-presence', 'not in the world at all');
    onlineStore.upsert({ name: hunter, sector: other, character: null });
    assert.equal((await follow()).body?.reason, 'sector-mismatch', 'somewhere else on the coast');
    assert.equal(ok(await act({ action: 'whistle' }, hunter)).whistle.trail.found, false, 'a refused approach leaves the trail as it was');
    onlineStore.remove(hunter);
    onlineStore.upsert({ name: hunter, sector: trail.sector, character: null });
    const found = ok(await follow());
    assert.ok(found.token);
    assert.ok(String(found.pet.id).startsWith(`${trail.species}-`), 'the beast that answered is the one met');
    // Retrying the follow returns the same beast.
    assert.equal(ok(await send(encounterStart, { sector: trail.sector, requestId: trail.requestId, coastWhistleId: trail.id }, hunter)).token, found.token);
    assert.equal(ok(await act({ action: 'whistle' }, hunter)).whistle.trail.found, true);

    // The trail is the battle's discovery proof.
    const battle = await send(wildBinding, { action: 'start', token: found.token }, hunter);
    assert.equal(battle.status, 200, JSON.stringify(battle.body));
    onlineStore.remove(hunter);
});

test('blowing the whistle is the faction action: a pledge without the clan banner is refused and keeps the whistle', async () => {
    await seed(hunter, { clan: false, whistles: 1 });
    assert.equal((await act({ action: 'blow-whistle', region: 1 }, hunter)).body?.errorCode, 'no-clan');
    assert.equal(await held(hunter), 1);
    assert.equal(ok(await act({ action: 'whistle' }, hunter)).whistle.trail, null);
});

test('with the day\'s wild searches used up, blowing is refused and keeps the whistle', async () => {
    await seed(hunter, { whistles: 1 });
    const { DAILY_WILD_ENCOUNTER_ATTEMPTS } = await import('../pet/_encounter.js');
    await kv.set(`pet-encounter-attempt:${hunter}:${new Date().toISOString().slice(0, 10)}`, DAILY_WILD_ENCOUNTER_ATTEMPTS);
    const refused = await act({ action: 'blow-whistle', region: 1 }, hunter);
    assert.equal(refused.status, 429);
    assert.equal(refused.body?.errorCode, 'daily-limit');
    assert.equal(await held(hunter), 1);
    assert.equal(await kv.get(`coast-whistle:${hunter}`), null);
});

test('with no whistle held, blowing is refused and leaves no trail', async () => {
    await seed(hunter);
    assert.equal((await act({ action: 'blow-whistle', region: 2 }, hunter)).body?.errorCode, 'no-whistle');
    assert.equal(ok(await act({ action: 'whistle' }, hunter)).whistle.trail, null);
    assert.equal(await kv.get(`coast-whistle:${hunter}`), null);
});

function requireTransactions(store: typeof kv): asserts store is typeof kv & Required<Pick<typeof kv, 'compareSetMany'>> {
    assert.equal(typeof store.compareSetMany, 'function', 'the interruption fixture needs atomic multi-key writes');
}

test('a lost whistle transaction commits neither side or both, and an order cannot switch regions', async (t) => {
    await seed(hunter, { whistles: 2 });
    const { coastWhistleKey } = await import('./_whistle.js');
    const key = coastWhistleKey(hunter);
    const order = { action: 'blow-whistle', region: 1, requestId: 'order-at-sea' };
    requireTransactions(kv);
    const cas = kv.compareSetMany.bind(kv);
    let fault: 'before' | 'after' | null = 'before';
    t.mock.method(kv, 'compareSetMany', async (ops: Parameters<typeof cas>[0]) => {
        if (!fault || !ops.some(op => op.key === key)) return cas(ops);
        assert.ok(ops.some(op => op.key === `save:${hunter}`));
        if (fault === 'after') await cas(ops);
        fault = null;
        throw new Error('Test interruption of the whistle transaction');
    });
    assert.ok((await act(order, hunter)).status >= 400);
    assert.equal(fault, null);
    assert.equal(await held(hunter), 2);
    assert.equal(await kv.get(key), null);

    // A lost acknowledgement after commit can be confirmed by reading the
    // exact character back. That read must agree with the visible trail.
    fault = 'after';
    const confirmed = ok(await act(order, hunter));
    assert.equal(fault, null);
    assert.equal(confirmed.replayed, false);
    assert.equal(confirmed.character.coastGoods['tracked-whistle'], 1);
    const marked = ok(await act({ action: 'whistle' }, hunter)).whistle;
    assert.deepEqual(confirmed.whistle.trail, marked.trail);
    assert.equal(marked.whistles, 1);
    assert.equal(marked.trail.region, 1);
    assert.ok(marked.serverNow < marked.trail.expiresAt);
    const again = ok(await act(order, hunter));
    assert.equal(again.replayed, true);
    assert.deepEqual(again.whistle.trail, marked.trail);
    assert.equal(again.character.coastGoods['tracked-whistle'], 1);
    assert.equal(again._saveVersion, 2);
    assert.equal((await act({ ...order, region: 2 }, hunter)).body?.errorCode, 'order-mismatch');
    assert.equal(await held(hunter), 1);
});

test('an old interrupted trail recovers only with the exact surviving receipt and keeps its deadline', async () => {
    await seed(hunter, { whistles: 2 });
    const { coastWhistleKey, coastWhistleView, loadCoastWhistleTrail } = await import('./_whistle.js');
    const key = coastWhistleKey(hunter);
    const order = { action: 'blow-whistle', region: 1, requestId: 'order-recover' };
    const paid = ok(await act(order, hunter)).whistle.trail;
    const trail = await loadCoastWhistleTrail(hunter);
    assert.ok(trail);
    const unpaid = { ...trail, paid: false };
    for (const other of [
        { ...unpaid, order: 'order-not-mine' },
        { ...unpaid, sector: unpaid.sector === 101 ? 102 : 101 },
        { ...unpaid, species: 'unrecognized' },
    ]) {
        await kv.set(key, other);
        assert.equal((await coastWhistleView(hunter)).trail, null);
        assert.deepEqual(await kv.get(key), other);
    }
    await kv.set(key, unpaid);
    assert.equal((await coastWhistleView(hunter, trail.expiresAt)).trail, null);
    assert.deepEqual(await kv.get(key), unpaid);
    const restored = ok(await act({ action: 'whistle' }, hunter)).whistle.trail;
    assert.deepEqual(restored, paid);
    assert.deepEqual(await kv.get(key), trail);
    assert.equal((await act({ ...order, requestId: 'second-order' }, hunter)).body?.errorCode, 'trail-open');
    assert.equal(await held(hunter), 1);
});

test('an interrupted den keeps the paid trail or the same pet, token and discovery proof', async (t) => {
    await seed(hunter, { whistles: 1 });
    const { coastWhistleKey } = await import('./_whistle.js');
    const { petEncounterActiveKey, petEncounterRequestKey } = await import('../pet/_encounter-pointer.js');
    const { onlineStore } = await import('../_realtime/online-store.js');
    const trail = ok(await act({ action: 'blow-whistle', region: 1 }, hunter)).whistle.trail;
    const key = coastWhistleKey(hunter);
    const follow = () => send(encounterStart, { sector: trail.sector, requestId: trail.requestId, coastWhistleId: trail.id }, hunter);
    onlineStore.upsert({ name: hunter, sector: trail.sector, character: null });
    t.after(() => onlineStore.remove(hunter));
    const activeKey = petEncounterActiveKey(hunter);
    const requestKey = petEncounterRequestKey(hunter, trail.requestId);
    requireTransactions(kv);
    const cas = kv.compareSetMany.bind(kv);
    let after = false;
    t.mock.method(kv, 'compareSetMany', async (ops: Parameters<typeof cas>[0]) => {
        if (!ops.some(op => op.key === key)) return cas(ops);
        assert.ok(ops.some(op => op.key === activeKey));
        assert.ok(ops.some(op => op.key === requestKey));
        if (!after) return false;
        await cas(ops);
        throw new Error('Test interruption after den commit');
    });
    assert.ok((await follow()).status >= 400);
    assert.equal(await kv.get(activeKey), null);
    assert.equal(await kv.get(requestKey), null);
    assert.deepEqual(ok(await act({ action: 'whistle' }, hunter)).whistle.trail, trail);
    after = true;
    assert.ok((await follow()).status >= 400);
    const first = await kv.get<{ token: string; pet: unknown }>(activeKey);
    assert.ok(first?.token);
    assert.ok(await kv.get(requestKey));
    assert.equal(ok(await act({ action: 'whistle' }, hunter)).whistle.trail.found, true);
    // A prior server might have retained only the active pointer.
    await kv.del(requestKey);
    const replayed = ok(await follow());
    assert.equal(replayed.token, first.token);
    assert.deepEqual(replayed.pet, first.pet);
    assert.equal((await kv.get<{ coastWhistleId: string }>(requestKey))?.coastWhistleId, trail.id);
    assert.equal((await send(wildBinding, { action: 'start', token: replayed.token }, hunter)).status, 200);
    assert.equal(await held(hunter), 0);
});
