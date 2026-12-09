import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-expedition-test';

type Handler = typeof import('./expedition.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let expedition: Handler;
let tower: typeof import('../towers/_tower-store.js');
let shared: typeof import('../../shared/coast-expeditions.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    expedition = (await import('./expedition.js')).default as unknown as Handler;
    tower = await import('../towers/_tower-store.js');
    shared = await import('../../shared/coast-expeditions.js');
});

let names = 0;
let player = '';
beforeEach(() => { player = `exp-p${names += 1}`; });

async function seed(name: string, extra: Record<string, unknown> = {}, region = 2) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, {
        _saveVersion: 1,
        questLines: { v: 1, active: {}, done: { 'crossing-war-1': { at: 1, marks: 1, opensRegion: region } } },
        character: {
            name, level: 85, hp: 9000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
            specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [], tideCoins: 5,
            stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
            ...extra,
        },
    });
}

let requests = 0;
async function call(body: Record<string, unknown>, name = player) {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: name, requestId: `coast-exp-req-${requests += 1}`, ...body };
    await expedition({ method: 'POST', body: input, query: input, headers: { 'x-player-name': name, 'x-player-token': issueToken(name) },
        socket: { remoteAddress: '127.0.0.39' } } as never, res as never);
    return output;
}
const ok = (reply: { status: number; body?: Record<string, any> }) => {
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return reply.body!;
};

/** Start the stage's next fight and end it on the Tower session, as the engine would. */
async function fight(won: boolean, name = player) {
    const started = ok(await call({ action: 'fight' }, name));
    const session = (await tower.readSession(started.fightId))!;
    assert.ok(session, 'the fight has a Tower session');
    assert.equal(session.coastExpedition?.foeKey !== undefined, true);
    for (const actor of session.actors) if (actor.side === 'squad') actor.hp = Math.floor(actor.maxHp * 0.6);
    session.status = 'done';
    session.winner = won ? 'squad' : 'enemy';
    await tower.writeSession(session);
    return ok(await call({ action: 'settle' }, name));
}

test('Infamy is chosen at the gate and limited to 8', () => {
    assert.deepEqual(shared.coastInfamyOf(['tide', 'elites']), { infamy: 3, ids: ['elites', 'tide'] });
    assert.equal(shared.coastInfamyOf(['elites', 'elites']), null);
    assert.equal(shared.coastInfamyOf(['nope']), null);
    // Every penalty at once is exactly the budget.
    assert.equal(shared.coastInfamyOf(['reinforcements', 'elites', 'hardened', 'snares', 'tide'])?.infamy, shared.COAST_INFAMY_MAX);
    assert.equal(shared.COAST_INFAMY.reduce((sum, option) => sum + option.cost, 0), shared.COAST_INFAMY_MAX);
    assert.equal(shared.coastInfamySpoilsPct(0), 100);
    assert.equal(shared.coastInfamySpoilsPct(8), 200);
});

test('a full Relay Ford run: route, three acts, shrine, keeper, champion, then it banks itself and pays', async () => {
    await seed(player, { coastPledge: { faction: 'banner', at: 1 }, coastStanding: { banner: 10 } });
    const start = ok(await call({ action: 'start', expedition: 'relay-ford', infamy: ['elites', 'tide'] }));
    assert.equal(start.run.stage, 'route');
    assert.equal(start.run.infamy, 3);
    assert.equal(start.run.level, 85);
    assert.equal(start.run.endsAt - start.run.startedAt, shared.COAST_EXPEDITION_RUN_MS - shared.COAST_TIDE_INFAMY_MS);
    // The Nameless way is shut to a Banner man.
    assert.equal((await call({ action: 'route', route: 'third' })).body?.errorCode, 'pledge-required');
    let run = ok(await call({ action: 'route', route: 'intercept' })).run;
    assert.equal(run.stage, 'act1');
    assert.equal(run.nextFight.name, 'Relay Courier');
    // Nothing can be banked mid-act.
    assert.equal((await call({ action: 'bank' })).body?.errorCode, 'wrong-stage');

    run = (await fight(true)).run;
    assert.equal(run.stage, 'check1');
    assert.equal(run.spoils, Math.floor(30 * shared.coastInfamySpoilsPct(3) / 100));
    assert.equal(run.members[0].hpPct, 60);
    // The keeper sells a field dressing for Spoils.
    const before = run.spoils;
    run = ok(await call({ action: 'shop', item: 'field-dressing' })).run;
    assert.equal(run.spoils, before - 15);
    assert.equal(run.members[0].hpPct, 95);

    run = ok(await call({ action: 'continue' })).run;
    assert.equal(run.stage, 'shrine');
    assert.equal(run.shrine.offers.length, shared.COAST_SHRINE_OFFERS);
    const boon = run.shrine.offers[0].id;
    run = ok(await call({ action: 'boon', boon })).run;
    assert.equal(run.stage, 'act2');
    assert.deepEqual(run.boons.map((entry: { id: string }) => entry.id), [boon]);
    // The courier's pouch: the convoy's tripwire crew is skipped.
    assert.equal(run.nextFight.name, 'Convoy Guard');

    run = (await fight(true)).run;
    assert.equal(run.stage, 'check2');
    run = ok(await call({ action: 'continue' })).run;
    assert.equal(run.stage, 'act3');
    run = (await fight(true)).run;
    run = (await fight(true)).run;
    assert.equal(run.stage, 'check3');
    run = ok(await call({ action: 'continue' })).run;
    assert.equal(run.stage, 'champion');
    const settled = await fight(true);
    run = settled.run;
    assert.equal(run.status, 'over');
    assert.equal(run.end, 'banked');
    const payout = shared.coastBankPayout(run.spoils);
    assert.deepEqual(run.paid && { tideCoins: run.paid.tideCoins, standing: run.paid.standing, faction: run.paid.faction }, { ...payout, faction: 'banner' });
    const save = (await kv.get<Record<string, any>>(`save:${player}`))!;
    assert.equal(save.character.tideCoins, 5 + payout.tideCoins);
    assert.equal(save.character.coastStanding.banner, 10 + payout.standing);
    // Settling again pays nothing more.
    assert.equal((await call({ action: 'settle' })).body?.errorCode, 'no-run');
    assert.equal((await kv.get<Record<string, any>>(`save:${player}`))!.character.tideCoins, 5 + payout.tideCoins);
    // One a day.
    assert.equal((await call({ action: 'start', expedition: 'relay-ford', infamy: [] })).body?.errorCode, 'daily-cap');
});

test('banking at a checkpoint ends the run and pays; a lost fight pays nothing', async () => {
    await seed(player);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    ok(await call({ action: 'route', route: 'follow' }));
    await fight(true);
    const run = (await fight(true)).run;
    assert.equal(run.stage, 'check1');
    // Two lookouts and the cache.
    assert.equal(run.spoils, 15 + 20 + 40);
    const banked = ok(await call({ action: 'bank' })).run;
    assert.equal(banked.end, 'banked');
    assert.equal(banked.paid.tideCoins, 75);
    // Not pledged: no standing.
    assert.equal(banked.paid.standing, 0);
    assert.equal((await kv.get<Record<string, any>>(`save:${player}`))!.character.tideCoins, 80);

    const loser = `${player}-l`;
    await seed(loser);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }, loser));
    ok(await call({ action: 'route', route: 'intercept' }, loser));
    const started = ok(await call({ action: 'fight' }, loser));
    const session = (await tower.readSession(started.fightId))!;
    session.status = 'done';
    session.winner = 'enemy';
    await tower.writeSession(session);
    const lost = ok(await call({ action: 'settle' }, loser)).run;
    assert.equal(lost.end, 'lost');
    assert.equal(lost.spoils, 0);
    assert.equal(lost.paid, null);
    assert.equal((await kv.get<Record<string, any>>(`save:${loser}`))!.character.tideCoins, 5);
});

test('the gate checks the region, the level and the third route\'s pledge', async () => {
    await seed(player, {}, 1);
    assert.equal((await call({ action: 'start', expedition: 'relay-ford', infamy: [] })).body?.errorCode, 'region-gate');
    const low = `${player}-low`;
    await seed(low, { level: 79 });
    assert.equal((await call({ action: 'start', expedition: 'relay-ford', infamy: [] }, low)).body?.errorCode, 'level-gate');
    const nameless = `${player}-n`;
    await seed(nameless, { coastPledge: { faction: 'nameless', at: 1 }, clan: 'Quiet Ink' });
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: ['snares'] }, nameless));
    // The third route is the Nameless faction action: the pledge alone is not enough.
    const { clanRecordKey } = await import('../_utils.js');
    const clan = { name: 'Quiet Ink', founderName: nameless, createdAt: 1, level: 3, hallTier: 0, members: [{ name: nameless, joinedAt: 1 }], roleOverrides: {} };
    await kv.set(clanRecordKey('Quiet Ink'), clan);
    assert.equal((await call({ action: 'route', route: 'third' }, nameless)).body?.errorCode, 'banner-mismatch');
    await kv.set(clanRecordKey('Quiet Ink'), { ...clan, coastBanner: 'nameless' });
    assert.equal((await call({ action: 'route', route: 'third' }, nameless)).body?.errorCode, 'hall-tier');
    await kv.set(clanRecordKey('Quiet Ink'), { ...clan, coastBanner: 'nameless', level: 7, hallTier: 1 });
    const run = ok(await call({ action: 'route', route: 'third' }, nameless)).run;
    assert.equal(run.nextFight.name, 'Relay Escort');
    // Snares: the fight starts at 90% of the health carried.
    const started = ok(await call({ action: 'fight' }, nameless));
    const session = (await tower.readSession(started.fightId))!;
    const me = session.actors.find((actor) => actor.side === 'squad' && actor.ownerSlug === nameless)!;
    assert.equal(me.hp, Math.floor(me.maxHp * 0.9));
    assert.equal(session.actors.filter((actor) => actor.side === 'enemy').length, 2);
});

test('a run can be given up, and the shrine can reveal more for Spoils', async () => {
    await seed(player);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    ok(await call({ action: 'route', route: 'intercept' }));
    await fight(true);
    ok(await call({ action: 'continue' }));
    const revealed = ok(await call({ action: 'reveal' })).run;
    assert.equal(revealed.shrine.offers.length, shared.COAST_SHRINE_OFFERS + shared.COAST_SHRINE_REVEAL);
    assert.equal(revealed.spoils, 30 - shared.COAST_SHRINE_REVEAL_SPOILS);
    assert.equal((await call({ action: 'reveal' })).body?.errorCode, 'revealed');
    const favoured = ok(await call({ action: 'favour' })).run;
    assert.equal(favoured.stage, 'act2');
    const gone = ok(await call({ action: 'forfeit' })).run;
    assert.equal(gone.end, 'forfeit');
    assert.equal(gone.paid, null);
    assert.equal((await kv.get<Record<string, any>>(`save:${player}`))!.character.tideCoins, 5);
});

test('a member taken to hospital mid-run starts no fight until they recover', async () => {
    await seed(player);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    ok(await call({ action: 'route', route: 'intercept' }));
    const save = (await kv.get<Record<string, any>>(`save:${player}`))!;
    await kv.set(`save:${player}`, { ...save, character: { ...save.character, hospitalized: true, hp: 0 } });
    const refused = await call({ action: 'fight' });
    assert.equal(refused.status, 409);
    assert.equal(refused.body?.errorCode, 'hospitalized');
    assert.equal(ok(await call({ action: 'state' })).run.fightId, null, 'no fight was reserved');
    await kv.set(`save:${player}`, save);
    assert.ok(ok(await call({ action: 'fight' })).fightId, 'recovered, the fight starts');
});

test('a Cartographer\'s Seal shows the next act at each checkpoint, and an Illuminated Page adds a shrine boon; each is spent once', async () => {
    await seed(player, { coastGoods: { 'cartographers-seal': 1, 'illuminated-page': 2 } });
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    // A good the player does not hold cannot be used, and an unknown one is refused.
    assert.equal((await call({ action: 'prep', good: 'golden-apple' })).body?.errorCode, 'invalid-good');
    let used = ok(await call({ action: 'prep', good: 'illuminated-page' }));
    assert.equal(used.used, true);
    // Twice on one run takes nothing more.
    assert.equal(ok(await call({ action: 'prep', good: 'illuminated-page' })).used, false);
    used = ok(await call({ action: 'prep', good: 'cartographers-seal' }));
    assert.deepEqual(used.run.prep, ["Illuminated Page", "Cartographer's Seal"]);
    const save = (await kv.get<Record<string, any>>(`save:${player}`))!;
    assert.deepEqual(save.character.coastGoods, { 'cartographers-seal': 0, 'illuminated-page': 1 });

    ok(await call({ action: 'route', route: 'intercept' }));
    let run = (await fight(true)).run;
    assert.equal(run.stage, 'check1');
    // The Seal shows act II's fights (the convoy) before the party goes on.
    assert.ok(Array.isArray(run.ahead) && run.ahead.length > 0, 'act II is shown');
    const act2 = shared.coastExpeditionFoes(shared.COAST_EXPEDITIONS['relay-ford'], 'act2', 'intercept').map((foe) => foe.name);
    assert.deepEqual(run.ahead.map((foe: { name: string }) => foe.name), act2);
    run = ok(await call({ action: 'continue' })).run;
    assert.equal(run.shrine.offers.length, shared.COAST_SHRINE_OFFERS + 1);
    // Too late now for a second page.
    assert.equal((await call({ action: 'prep', good: 'illuminated-page' })).body?.errorCode, undefined, 'already used on this run: a no-op');
});

test('a page is refused after the shrine, and a good the player does not hold costs nothing', async () => {
    await seed(player, { coastGoods: { 'illuminated-page': 1 } });
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    assert.equal((await call({ action: 'prep', good: 'cartographers-seal' })).body?.errorCode, 'none-kept');
    ok(await call({ action: 'route', route: 'intercept' }));
    await fight(true);
    ok(await call({ action: 'continue' }));
    const late = await call({ action: 'prep', good: 'illuminated-page' });
    assert.equal(late.body?.errorCode, 'wrong-stage');
    assert.deepEqual((await kv.get<Record<string, any>>(`save:${player}`))!.character.coastGoods, { 'illuminated-page': 1 });
});

/** A Black Veil smuggler whose clan flies the Veil banner over a Fortified Dojo. */
async function smuggler(name: string, extra: Record<string, unknown> = {}, clan: Record<string, unknown> = {}) {
    await seed(name, { coastPledge: { faction: 'veil', at: 1 }, clan: `Veil ${name}`, tideCoins: 200, ...extra });
    const { clanRecordKey } = await import('../_utils.js');
    await kv.set(clanRecordKey(`Veil ${name}`), {
        name: `Veil ${name}`, founderName: name, createdAt: 1, level: 7, hallTier: 1, coastBanner: 'veil',
        members: [{ name, joinedAt: 1 }], roleOverrides: {}, ...clan,
    });
}
const coins = async (name: string) => (await kv.get<Record<string, any>>(`save:${name}`))!.character.tideCoins;

test('Contraband freight is the Black Veil faction action, is paid for once, and must pass the first checkpoint', async () => {
    // Not pledged to the Veil: refused before anything is charged.
    await seed(player, { tideCoins: 200 });
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    assert.equal((await call({ action: 'load-freight' })).body?.errorCode, 'not-pledged');
    assert.equal(await coins(player), 200);

    // Pledged, but the clan flies another banner.
    const wrong = `${player}-b`;
    await smuggler(wrong, {}, { coastBanner: 'banner' });
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }, wrong));
    assert.equal((await call({ action: 'load-freight' }, wrong)).body?.errorCode, 'banner-mismatch');

    // Too few Tide Coins: refused, and the slot is free again.
    const poor = `${player}-p`;
    await smuggler(poor, { tideCoins: shared.COAST_FREIGHT_COST - 1 });
    const start = ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }, poor));
    assert.deepEqual(start.run.freightOffer, { cost: shared.COAST_FREIGHT_COST, payout: shared.COAST_FREIGHT_PAYOUT, seizeOneIn: 3 });
    assert.equal((await call({ action: 'load-freight' }, poor)).body?.errorCode, 'tide-coins');
    assert.equal(ok(await call({ action: 'state' }, poor)).run.freight, null);
    assert.equal(await coins(poor), shared.COAST_FREIGHT_COST - 1);

    // The real thing: loaded once, charged once.
    const veil = `${player}-v`;
    await smuggler(veil);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }, veil));
    const loaded = ok(await call({ action: 'load-freight' }, veil));
    assert.equal(loaded.loaded, true);
    assert.equal(loaded.run.freight.seizeOneIn, 3, 'the chance shown is the real one');
    assert.equal(loaded.run.freightOffer, null);
    assert.equal(ok(await call({ action: 'load-freight' }, veil)).loaded, false);
    assert.equal(await coins(veil), 200 - shared.COAST_FREIGHT_COST);

    ok(await call({ action: 'route', route: 'intercept' }, veil));
    const run = (await fight(true, veil)).run;
    assert.equal(run.stage, 'check1');
    assert.equal((await call({ action: 'load-freight' }, veil)).body?.loaded, false, 'already loaded: a no-op');
    // Not loaded after the first checkpoint, and not past it until the Watch has seen it.
    assert.equal((await call({ action: 'continue' }, veil)).body?.errorCode, 'freight-waiting');
    assert.equal((await call({ action: 'bank' }, veil)).body?.errorCode, 'freight-waiting');
    assert.equal((await call({ action: 'freight', way: 'sideways' }, veil)).body?.errorCode, 'invalid-way');
});

test('freight straight through the checkpoint: one server roll, never re-rolled; delivered pays the loader at once', async () => {
    await smuggler(player);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    ok(await call({ action: 'load-freight' }));
    ok(await call({ action: 'route', route: 'intercept' }));
    await fight(true);
    const inspected = ok(await call({ action: 'freight', way: 'direct', requestId: 'freight-direct-1' })).run;
    assert.equal(inspected.freight.way, 'direct');
    assert.ok(inspected.freight.result === 'seized' || inspected.freight.result === 'delivered');
    const expected = 200 - shared.COAST_FREIGHT_COST + (inspected.freight.result === 'delivered' ? shared.COAST_FREIGHT_PAYOUT : 0);
    assert.equal(inspected.freight.paid, inspected.freight.result === 'delivered' ? shared.COAST_FREIGHT_PAYOUT : null);
    assert.equal(await coins(player), expected);
    // The same request again changes nothing, and a fresh one is refused: the roll is made once.
    assert.equal(ok(await call({ action: 'freight', way: 'direct', requestId: 'freight-direct-1' })).run.freight.result, inspected.freight.result);
    assert.equal((await call({ action: 'freight', way: 'direct' })).body?.errorCode, 'no-freight');
    // The run goes on, and banking later pays the Spoils without paying the freight twice.
    const banked = ok(await call({ action: 'bank' })).run;
    assert.equal(banked.end, 'banked');
    assert.equal(await coins(player), expected + banked.paid.tideCoins);
});

test('freight by the back road: won, delivered and the run goes on; lost, only the freight is gone', async () => {
    await smuggler(player);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }));
    ok(await call({ action: 'load-freight' }));
    ok(await call({ action: 'route', route: 'intercept' }));
    await fight(true);
    let run = ok(await call({ action: 'freight', way: 'detour' })).run;
    assert.equal(run.stage, 'detour');
    assert.equal(run.nextFight.name, 'Watch Outrider');
    // No banking on the back road.
    assert.equal((await call({ action: 'bank' })).body?.errorCode, 'wrong-stage');
    run = (await fight(true)).run;
    assert.equal(run.stage, 'check1');
    assert.equal(run.status, 'active');
    assert.equal(run.freight.result, 'delivered');
    assert.equal(run.freight.paid, shared.COAST_FREIGHT_PAYOUT);
    assert.equal(run.spoils, 30, 'the outriders pay no Spoils');
    assert.equal(await coins(player), 200 - shared.COAST_FREIGHT_COST + shared.COAST_FREIGHT_PAYOUT);
    assert.equal(ok(await call({ action: 'continue' })).run.stage, 'shrine');

    const loser = `${player}-l`;
    await smuggler(loser);
    ok(await call({ action: 'start', expedition: 'relay-ford', infamy: [] }, loser));
    ok(await call({ action: 'load-freight' }, loser));
    ok(await call({ action: 'route', route: 'intercept' }, loser));
    const won = ok(await call({ action: 'fight' }, loser));
    let session = (await tower.readSession(won.fightId))!;
    session.status = 'done'; session.winner = 'squad';
    await tower.writeSession(session);
    ok(await call({ action: 'settle' }, loser));
    ok(await call({ action: 'freight', way: 'detour' }, loser));
    const escort = ok(await call({ action: 'fight' }, loser));
    session = (await tower.readSession(escort.fightId))!;
    for (const actor of session.actors) if (actor.side === 'squad') actor.hp = Math.floor(actor.maxHp * 0.2);
    session.status = 'done'; session.winner = 'enemy';
    await tower.writeSession(session);
    const after = ok(await call({ action: 'settle' }, loser)).run;
    assert.equal(after.status, 'active', 'the run survives a lost escort');
    assert.equal(after.stage, 'check1');
    assert.equal(after.freight.result, 'lost');
    assert.equal(after.freight.paid, null);
    assert.equal(after.members[0].hpPct, 20);
    assert.equal(await coins(loser), 200 - shared.COAST_FREIGHT_COST);
    assert.equal(ok(await call({ action: 'bank' }, loser)).run.end, 'banked');
});

test('the Emptied Garrison stays shut until The Crossing War I; the later gates wait for their regions', async () => {
    // The Shuttered Boat opens region 1, but the garrison opens only after Crossing War I.
    await kv.set(`auth:${player}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${player}`, { _saveVersion: 1, questLines: { v: 1, active: {}, done: { 'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] } } },
        character: { name: player, level: 85, hp: 9000, maxHp: 12_000, inventory: [], stats: {}, tideCoins: 0 } });
    const shut = await call({ action: 'start', expedition: 'emptied-garrison', infamy: [] });
    assert.equal(shut.status, 403);
    assert.equal(shut.body?.errorCode, 'quest-gate');
    assert.match(String(shut.body?.error), /The Crossing War I/);

    const opened = `${player}-cw1`;
    await seed(opened);
    const run = ok(await call({ action: 'start', expedition: 'emptied-garrison', infamy: [] }, opened)).run;
    assert.equal(run.expedition, 'emptied-garrison');
    assert.equal(run.level, 85);
    assert.deepEqual(run.routes.map((route: { pledge: string | null }) => route.pledge), [null, null, 'nameless']);

    for (const [id, region] of [['antler-run', 3], ['horned-rim-climb', 4], ['keelroot-descent', 5]] as const) {
        const early = `${player}-${id}`;
        await seed(early, { level: 100 }, region - 1);
        assert.equal((await call({ action: 'start', expedition: id, infamy: [] }, early)).body?.errorCode, 'region-gate', id);
    }
});

test('a level 100 clear at Infamy 8 stamps its territory for the Warlord trials; a lower one does not', async () => {
    const { coastWarlordView } = await import('./_warlord.js');
    const runThrough = async (name: string, infamy: string[]) => {
        let run = ok(await call({ action: 'start', expedition: 'relay-ford', infamy }, name)).run;
        for (let step = 0; run.status !== 'over' && step < 40; step += 1) {
            if (run.stage === 'route') run = ok(await call({ action: 'route', route: 'intercept' }, name)).run;
            else if (run.stage.startsWith('check')) run = ok(await call({ action: 'continue' }, name)).run;
            else if (run.stage === 'shrine') run = ok(await call({ action: 'boon', boon: run.shrine.offers[0].id }, name)).run;
            else run = (await fight(true, name)).run;
        }
        assert.equal(run.end, 'banked');
        return run;
    };
    const top = `${player}-100`;
    await seed(top, { level: 100 });
    const run = await runThrough(top, ['reinforcements', 'elites', 'hardened', 'snares', 'tide']);
    assert.equal(run.infamy, 8);
    let view = await coastWarlordView(top);
    assert.equal(view.seals, 1);
    assert.equal(view.territories.find((entry) => entry.expedition === 'relay-ford')?.stamped, true);
    assert.equal(view.territories.filter((entry) => entry.stamped).length, 1);

    const lower = `${player}-99`;
    await seed(lower, { level: 99 });
    await runThrough(lower, ['reinforcements', 'elites', 'hardened', 'snares', 'tide']);
    view = await coastWarlordView(lower);
    assert.equal(view.seals, 0, 'level 99 does not count');
});

test('a Warlord trial: shut without the stamps, then run past the day\'s expedition, never banked, won for its title and nothing else', async () => {
    const warlord = await import('./_warlord.js');
    await seed(player, { level: 100, tideCoins: 5, serverTitles: [], earnedTitles: [] }, 5);
    assert.equal((await call({ action: 'start', expedition: 'shattered-standard', infamy: [] })).body?.errorCode, 'trials-shut');
    for (const def of Object.values(shared.COAST_EXPEDITIONS)) {
        await warlord.recordWarlordClear(player, { runId: `stamp-${def.id}`, expedition: def.id, infamy: 8, runLevel: 100, playerLevel: 100, championBeaten: true });
    }
    // The Throne waits first for The Crossing War V, then for the three trials.
    assert.equal((await call({ action: 'start', expedition: 'throne-of-exiles', infamy: [] })).body?.errorCode, 'quest-gate');
    // The day's expedition is already spent; a trial does not count against it.
    await kv.set(`coast-exp-days:${player}:${new Date().toISOString().slice(0, 10)}`, ['cexp-spent']);
    let run = ok(await call({ action: 'start', expedition: 'shattered-standard', infamy: [] })).run;
    assert.deepEqual([run.trial, run.freightOffer], [true, null]);
    assert.equal((await call({ action: 'load-freight' })).body?.errorCode !== undefined, true, 'no freight on a trial');
    run = ok(await call({ action: 'route', route: 'intercept' })).run;
    for (let step = 0; step < 40 && run.status === 'active'; step += 1) {
        if (run.stage === 'check1') assert.equal((await call({ action: 'bank' })).body?.errorCode, 'trial-no-bank');
        if (run.stage.startsWith('check')) run = ok(await call({ action: 'continue' })).run;
        else if (run.stage === 'shrine') run = ok(await call({ action: 'boon', boon: run.shrine.offers[0].id })).run;
        else run = (await fight(true)).run;
    }
    assert.deepEqual([run.status, run.end], ['over', 'banked']);
    const save = await kv.get<{ character: { tideCoins: number; serverTitles: string[] } }>(`save:${player}`);
    assert.equal(save!.character.tideCoins, 5, 'a trial pays no Tide Coins');
    assert.deepEqual(save!.character.serverTitles, ['Standard Sunderer']);
    const view = await warlord.coastWarlordView(player);
    assert.equal(view.trials.find((entry) => entry.id === 'shattered-standard')?.cleared, true);
    assert.equal(view.seals, 5, 'a trial earns no Seal');
});