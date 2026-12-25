import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-features-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, step: Handler;
let runs: typeof import('./_run.js');
let payout: typeof import('./_payout.js');
let mobs: typeof import('../../shared/catacombs-mobs.js');
let shared: typeof import('../../shared/catacombs.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    step = (await import('./step.js')).default as unknown as Handler;
    runs = await import('./_run.js');
    payout = await import('./_payout.js');
    mobs = await import('../../shared/catacombs-mobs.js');
    shared = await import('../../shared/catacombs.js');
});

async function seed(name: string) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 100, clan: 'Ember Court', hp: 9_000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [],
        stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
    } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-features-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: '127.0.0.39' } } as never, res as never);
    return output;
}

/** A party is invite-only: the leader invites the player by name, and the player then joins. */
async function bringIn(leader: string, name: string, room: { id: string; version: number; inviteCode: string }) {
    const invited = await call(party, leader, { action: 'invite', partyId: room.id, expectedVersion: room.version, target: name });
    assert.equal(invited.status, 200, JSON.stringify(invited.body));
    const joined = await call(party, name, { action: 'join', inviteCode: room.inviteCode });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    return joined.body!.party;
}
/** A started run for these players, led by the first. */
async function startedRun(names: string[]) {
    for (const name of names) await seed(name);
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    const started = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    return started.body!.run as Record<string, any>;
}
/**
 * A started run draws its seed at random, and about one floor in a hundred has no Keeper. These
 * tests need a floor they know, so the run's first floor is replaced by a fixed seed's.
 */
async function knownFirstFloor(runId: string) {
    const floor = shared.catacombsFloor('catacombs-test-seed', 1);
    await runs.editCatacombsRun(runId, (current) => ({ run: { ...current, floors: { ...current.floors, '1': floor } }, value: null }));
    return floor;
}
type Floor = { width: number; height: number; walkable: string; chests?: number[]; keepers?: number[] };
/** An open tile beside `tile` that is neither a chest nor a Keeper. */
function beside(floor: Floor, tile: number): number {
    const x = tile % floor.width;
    const found = [tile - floor.width, tile + floor.width, x > 0 ? tile - 1 : -1, x < floor.width - 1 ? tile + 1 : -1]
        .find((next) => next >= 0 && floor.walkable[next] === '1' && !floor.chests?.includes(next) && !floor.keepers?.includes(next));
    assert.ok(found !== undefined, 'the tile has an open neighbour');
    return found;
}
/** Put a member beside a tile, as if they had walked there, then send the one step onto it. */
async function stepOnto(runId: string, slug: string, floor: Floor, tile: number, requestId?: string) {
    const from = beside(floor, tile);
    const key = runs.catacombsMemberKey(runId, slug);
    const row = (await kv.get<Record<string, unknown>>(key))!;
    // A mob that caught the member on an earlier step is let go: these tests are about the tile.
    const { mobId: _mob, ...free } = row;
    await kv.set(key, { ...free, x: from % floor.width, y: Math.floor(from / floor.width) });
    return call(step, slug, {
        runId, floor: 1, fromX: from % floor.width, fromY: Math.floor(from / floor.width), toX: tile % floor.width, toY: Math.floor(tile / floor.width),
        ...(requestId ? { requestId } : {}),
    });
}

test('a chest pays the first member to reach it, once, and every member sees it open', async () => {
    const names = ['feat-a1', 'feat-a2'];
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    assert.equal(stored.clan, 'Ember Court', 'the run records the leader\'s clan');
    const floor = await knownFirstFloor(run.id);
    assert.equal(floor.chests?.length, 2, 'the test seed\'s first floor holds two chests');
    assert.deepEqual(run.chests, [], 'no chest is open at the start');
    const [first, second] = floor.chests as [number, number];
    const key = `1:${first}`;
    const worth = mobs.catacombsChestPoints(1);

    const opened = await stepOnto(run.id, names[0]!, floor, first, 'catacombs-chest-first-step');
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    assert.deepEqual(opened.body!.chest, { key, points: worth });
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.points, worth);
    assert.equal((await runs.loadCatacombsRun(run.id))!.chests![key]!.by, names[0]);

    // The same step sent again is a replay: no second chest, no second payment.
    const position = opened.body!.position;
    const retried = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: 0, fromY: 0, toX: position.x, toY: position.y, requestId: 'catacombs-chest-first-step' });
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body!.chest, undefined);
    // Walking off and back on pays nothing either.
    assert.equal((await stepOnto(run.id, names[0]!, floor, first)).body!.chest, undefined);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.points, worth);

    // A teammate who arrives later finds it open.
    const late = await stepOnto(run.id, names[1]!, floor, first);
    assert.equal(late.status, 200, JSON.stringify(late.body));
    assert.equal(late.body!.chest, undefined);
    assert.equal((await runs.loadCatacombsMember(run.id, names[1]!))!.points ?? 0, 0);
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.deepEqual(seen.chests, [key]);
    assert.deepEqual(seen.members.map((member: Record<string, unknown>) => [member.slug, member.points]), [[names[0], worth], [names[1], 0]]);

    // The party row names the opener but their points were never written (the call died between
    // the two writes): the next step onto the chest pays them, once.
    const gap = `1:${second}`;
    await runs.editCatacombsRun(run.id, (current) => ({ run: { ...current, chests: { ...current.chests, [gap]: { by: names[1]!, at: Date.now() } } }, value: null }));
    assert.equal((await stepOnto(run.id, names[0]!, floor, second)).body!.chest, undefined, 'the chest is not the teammate\'s to take');
    assert.deepEqual((await stepOnto(run.id, names[1]!, floor, second)).body!.chest, { key: gap, points: worth });
    assert.equal((await stepOnto(run.id, names[1]!, floor, second)).body!.chest, undefined);
    assert.deepEqual((await Promise.all(names.map((name) => runs.loadCatacombsMember(run.id, name)))).map((member) => member!.points), [worth, worth]);
});

test('the Keeper restores a wounded member once on a floor, and the reply says so', async () => {
    const names = ['feat-b1', 'feat-b2'];
    const run = await startedRun(names);
    const floor = await knownFirstFloor(run.id);
    assert.equal(floor.keepers?.length, 1, 'the test seed\'s first floor has a Keeper');
    const keeper = floor.keepers![0]!;
    const key = `1:${keeper}`;
    assert.deepEqual(run.you.healed, []);

    // Unhurt: the Keeper has nothing to mend, and is not used up.
    const unhurt = await stepOnto(run.id, names[0]!, floor, keeper);
    assert.equal(unhurt.status, 200, JSON.stringify(unhurt.body));
    assert.equal(unhurt.body!.healed, undefined);

    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, hp: 1_234 }));
    const healed = await stepOnto(run.id, names[0]!, floor, keeper);
    assert.equal(healed.body!.healed, true);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.hp, undefined, 'full health is an absent hp');
    const mine = (await call(state, names[0]!, {}, 'GET')).body!.run.you;
    assert.deepEqual([mine.hp, mine.healed], [null, [key]]);

    // Wounded again on the same floor: the Keeper has already helped this member.
    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, hp: 77 }));
    assert.equal((await stepOnto(run.id, names[0]!, floor, keeper)).body!.healed, undefined);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.hp, 77);
    // The teammate has not been helped yet.
    await runs.editCatacombsMember(run.id, names[1]!, (member) => ({ ...member, hp: 50 }));
    assert.equal((await stepOnto(run.id, names[1]!, floor, keeper)).body!.healed, true);
});

test('the weekly cap cuts a payout that would cross it, a retry pays the same, and the next week pays again', async () => {
    const name = 'feat-c1';
    await seed(name);
    const save = async () => (await kv.get<{ character: Record<string, any> }>(`save:${name}`))!.character;
    const closed = Date.UTC(2026, 11, 9, 12);   // a Wednesday
    /** A settled run in which this member holds enough points for the run's top payout. */
    const settledRun = async (letter: string, settledAt: number) => {
        const id = `tower-${letter.repeat(32)}`;
        const run = { id, partyId: 'p', seed: 's', floorDepth: 5, members: [{ slug: name, displayName: name }], startedAt: settledAt - 60_000,
            endsAt: settledAt, status: 'settled', settledAt, settleReason: 'time', floors: {} } as unknown as import('./_run.js').CatacombsRun;
        await kv.set(runs.catacombsRunKey(id), run);
        await kv.set(runs.catacombsMemberKey(id, name), { runId: id, slug: name, floor: 1, x: 0, y: 0, stepVersion: 0, recentRequestIds: [], visited: {}, points: 5_000 });
        return run;
    };
    const top = payout.CATACOMBS_SHARDS_MAX;
    const first = await settledRun('c', closed);
    const weekKey = payout.catacombsWeekKey(name, first);
    // Earlier runs this week left 100 under the cap.
    await kv.set(weekKey, { paid: payout.CATACOMBS_WEEKLY_SHARDS - 100, runs: {} });

    assert.deepEqual(await payout.payCatacombsMember(first, name), { points: 5_000, shards: 100, left: false, withheld: top - 100 });
    assert.equal((await save()).hollowShards, 100);
    assert.deepEqual((await runs.loadCatacombsMember(first.id, name))!.paid?.withheld, top - 100);
    assert.deepEqual(await kv.get(weekKey), { paid: payout.CATACOMBS_WEEKLY_SHARDS, runs: { [first.id]: 100 } });
    const view = await runs.catacombsRunView(first, name);
    assert.deepEqual([view.you?.paid, view.you?.withheld], [100, top - 100]);

    // The payout died before the member's row was written: the retry is allowed the same 100
    // although the week is now full, and the receipt on the save stops a second credit.
    await runs.editCatacombsMember(first.id, name, (member) => { const { paid: _paid, ...unpaid } = member; return unpaid; });
    assert.deepEqual(await payout.payCatacombsMember(first, name), { points: 5_000, shards: 100, left: false, withheld: top - 100 });
    assert.equal((await save()).hollowShards, 100);
    assert.deepEqual(await kv.get(weekKey), { paid: payout.CATACOMBS_WEEKLY_SHARDS, runs: { [first.id]: 100 } });

    // Another run the same week: the cap is reached, so it pays nothing.
    const second = await settledRun('d', closed + 60 * 60_000);
    assert.deepEqual(await payout.payCatacombsMember(second, name), { points: 5_000, shards: 0, left: false, withheld: top });
    assert.equal((await save()).hollowShards, 100);
    assert.equal((await runs.catacombsRunView(second, name)).you?.withheld, top);

    // The next ISO week starts from nothing.
    const third = await settledRun('e', closed + 7 * 24 * 60 * 60_000);
    assert.notEqual(payout.catacombsWeekKey(name, third), weekKey);
    assert.deepEqual(await payout.payCatacombsMember(third, name), { points: 5_000, shards: top, left: false });
    assert.equal((await save()).hollowShards, 100 + top);
    assert.equal((await runs.catacombsRunView(third, name)).you?.withheld, 0);
});

test('a member whose save is gone takes nothing from the week', async () => {
    const name = 'feat-d1';
    const id = `tower-${'f'.repeat(32)}`;
    const settledAt = Date.UTC(2026, 11, 9, 12);
    const run = { id, partyId: 'p', seed: 's', floorDepth: 5, members: [{ slug: name, displayName: name }], startedAt: settledAt - 60_000,
        endsAt: settledAt, status: 'settled', settledAt, settleReason: 'time', floors: {} } as unknown as import('./_run.js').CatacombsRun;
    await kv.set(runs.catacombsMemberKey(id, name), { runId: id, slug: name, floor: 1, x: 0, y: 0, stepVersion: 0, recentRequestIds: [], visited: {}, points: 400 });
    assert.deepEqual(await payout.payCatacombsMember(run, name), { points: 400, shards: 0, left: false });
    assert.deepEqual(await kv.get(payout.catacombsWeekKey(name, run)), { paid: 0, runs: {} });
});
