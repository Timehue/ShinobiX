import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-boss-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, step: Handler, boss: Handler;
let tower: typeof import('../towers/_tower-store.js');
let runs: typeof import('./_run.js');
let fights: typeof import('./_boss-fight.js');
let bosses: typeof import('./_bosses.js');
let outcome: typeof import('../pve/_fight-outcome-settlement.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    step = (await import('./step.js')).default as unknown as Handler;
    boss = (await import('./boss.js')).default as unknown as Handler;
    tower = await import('../towers/_tower-store.js');
    runs = await import('./_run.js');
    fights = await import('./_boss-fight.js');
    bosses = await import('./_bosses.js');
    outcome = await import('../pve/_fight-outcome-settlement.js');
});

const SAVE_HP = 9_000;
async function seed(name: string) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 100, clan: 'Ember Court', hp: SAVE_HP, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [],
        stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
    } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-boss-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: '127.0.0.37' } } as never, res as never);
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
/** Put a member on a tile of their floor, as if they had walked there. */
async function place(runId: string, slug: string, tile: number, width: number) {
    const key = runs.catacombsMemberKey(runId, slug);
    const row = (await kv.get<Record<string, unknown>>(key))!;
    await kv.set(key, { ...row, x: tile % width, y: Math.floor(tile / width) });
}
/** End the fight as the engine would have: a winner, and each fighter's health. */
async function finish(fightRunId: string, winner: 'squad' | 'enemy', hp: Record<string, number>) {
    const session = (await tower.readSession(fightRunId))!;
    await tower.writeSession({ ...session, status: 'done', winner,
        actors: session.actors.map((actor) => actor.ownerSlug && actor.ownerSlug in hp ? { ...actor, hp: hp[actor.ownerSlug]! } : actor) });
}

test('a run seals two bosses on every floor, away from the stairs and from each other', async () => {
    const run = await startedRun(['boss-a1', 'boss-a2']);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    assert.deepEqual(Object.keys(run.bosses).sort(), Object.keys(stored.floors).flatMap((key) => [key, `${key}b`]).sort());
    for (const [key, floor] of Object.entries(stored.floors)) {
        const drawn = bosses.catacombsBossesForFloor(stored.seed, floor.floor, stored.floorDepth).map((boss) => boss.id);
        const pair = [run.bosses[key], run.bosses[`${key}b`]];
        assert.deepEqual(pair.map((here) => here.bossId), drawn);
        assert.notEqual(pair[0].tile, pair[1].tile, 'the two stand in different rooms');
        for (const here of pair) {
            assert.equal(here.floor, floor.floor);
            assert.equal(floor.walkable[here.tile], '1', 'the boss stands on open floor');
            assert.equal([...floor.ups, ...floor.downs, floor.spawn.y * floor.width + floor.spawn.x].includes(here.tile), false);
            assert.deepEqual([here.defeated, here.call], [false, null]);
        }
    }
    assert.deepEqual([run.you.hp, run.you.fightRunId, run.you.knockedOutUntil], [null, null, null]);
});

test('a called fight seats whoever joined, and a win kills the boss for the whole party', async () => {
    const names = ['boss-b1', 'boss-b2', 'boss-b3'];
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const tile = run.bosses['1'].tile as number;

    // The call opens only from the boss tile.
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call' })).body?.errorCode, 'no-boss');
    await place(run.id, names[0]!, tile, floor.width);
    const called = await call(boss, names[0]!, { runId: run.id, action: 'call' });
    assert.equal(called.status, 200, JSON.stringify(called.body));
    const open = called.body!.run.bosses['1'].call;
    assert.deepEqual([open.by, open.joined, open.fightRunId], [names[0], [names[0]], null]);
    assert.ok(open.closesAt - Date.now() > 15_000 && open.closesAt - Date.now() <= fights.CATACOMBS_BOSS_CALL_MS);
    // A teammate on the floor joins; the third stays out. The fight waits for the call to close.
    assert.equal((await call(boss, names[1]!, { runId: run.id, action: 'join' })).status, 200);
    assert.equal((await call(boss, names[1]!, { runId: run.id, action: 'call' })).body?.errorCode, 'no-boss');
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'fight' })).body?.errorCode, 'call-waiting');
    assert.equal((await call(boss, names[2]!, { runId: run.id, action: 'fight' })).body?.errorCode, 'no-call');
    await runs.editCatacombsRun(run.id, (current) => {
        const state = current.bosses!['1']!;
        return { run: { ...current, bosses: { ...current.bosses, '1': { ...state, call: { ...state.call!, closesAt: Date.now() - 1 } } } }, value: null };
    });
    assert.equal((await call(boss, names[2]!, { runId: run.id, action: 'join' })).body?.errorCode, 'no-call', 'a closed call takes nobody else');

    // Aya carries a wound in from an earlier fight.
    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, hp: 4_321 }));
    const fought = await call(boss, names[1]!, { runId: run.id, action: 'fight' });
    assert.equal(fought.status, 200, JSON.stringify(fought.body));
    const fightRunId = fought.body!.fightRunId as string;
    assert.match(fightRunId, fights.CATACOMBS_FIGHT_ID);
    assert.deepEqual(fought.body!.fighters, [names[0], names[1]]);
    // Asking again returns the same fight.
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'fight' })).body?.fightRunId, fightRunId);

    const session = (await tower.readSession(fightRunId))!;
    assert.deepEqual(session.catacombs, { runId: run.id, floor: 1, bossId: run.bosses['1'].bossId, bracket: 100, signature: bosses.catacombsBossById(run.bosses['1'].bossId)!.signature });
    const squad = session.actors.filter((actor) => actor.side === 'squad');
    // A fighter with no wound enters at the full health the engine gives them.
    assert.deepEqual(squad.map((actor) => [actor.ownerSlug, actor.hp]), [[names[0], 4_321], [names[1], squad[1]!.maxHp]]);
    assert.ok(squad[0]!.maxHp > 4_321);
    assert.equal(session.actors.find((actor) => actor.id === session.phaseState.bossId)!.maxHp, bosses.catacombsBossHp(1, 2, 100));
    assert.equal(session.status, 'active');

    // Fighters cannot walk while the fight is on; the member who stayed out can.
    const stuck = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: tile % floor.width, fromY: Math.floor(tile / floor.width), toX: 0, toY: 0 });
    assert.equal(stuck.body?.errorCode, 'in-fight');
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'settle' })).body?.settled.length, 0, 'a fight still going settles nothing');

    await finish(fightRunId, 'squad', { [names[0]!]: 0, [names[1]!]: 7_777 });
    // The third member's ordinary poll is enough to write the result back.
    const seen = (await call(state, names[2]!, {}, 'GET')).body!.run;
    assert.deepEqual([seen.bosses['1'].defeated, seen.bosses['1'].call], [true, null]);
    const after = await Promise.all(names.map((name) => runs.loadCatacombsMember(run.id, name)));
    assert.deepEqual(after.map((member) => [member!.hp, member!.fightRunId, member!.knockedOutUntil, member!.knockouts]), [
        [1, undefined, undefined, undefined],          // fell in a fight the party won: alive, at 1
        [7_777, undefined, undefined, undefined],
        [undefined, undefined, undefined, undefined],  // never fought
    ]);
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call' })).body?.errorCode, 'boss-dead');
    // The save was never the fight's to change, and a client report of the fight changes nothing.
    for (const name of names.slice(0, 2)) {
        const report = await outcome.settlePveFightOutcome((await tower.readSession(fightRunId))!, name);
        assert.deepEqual([report.ok, report.ok && report.applied], [true, false]);
        const save = await kv.get<{ character: { hp: number; hospitalUntil?: number } }>(`save:${name}`);
        assert.deepEqual([save!.character.hp, save!.character.hospitalUntil], [SAVE_HP, undefined]);
    }
});

test('a lone fighter can skip the call, and a loss knocks them out to the stairs for a minute', async () => {
    const names = ['boss-c1', 'boss-c2'];
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const tile = run.bosses['1'].tile as number;
    await place(run.id, names[0]!, tile, floor.width);

    const solo = await call(boss, names[0]!, { runId: run.id, action: 'call', solo: true });
    assert.equal(solo.status, 200, JSON.stringify(solo.body));
    assert.equal((await call(boss, names[1]!, { runId: run.id, action: 'join' })).body?.errorCode, 'no-call', 'nobody joins a solo call');
    const fought = await call(boss, names[0]!, { runId: run.id, action: 'fight' });
    assert.equal(fought.status, 200, JSON.stringify(fought.body));
    const fightRunId = fought.body!.fightRunId as string;
    const session = (await tower.readSession(fightRunId))!;
    assert.equal(session.actors.filter((actor) => actor.side === 'squad').length, 1);
    assert.equal(session.actors.find((actor) => actor.id === session.phaseState.bossId)!.maxHp, bosses.catacombsBossHp(1, 1, 100));

    await finish(fightRunId, 'enemy', { [names[0]!]: 0 });
    const before = Date.now();
    const settled = await call(boss, names[1]!, { runId: run.id, action: 'settle' });
    assert.deepEqual(settled.body?.settled, [{ floor: 1, outcome: 'lost', fighters: [names[0]] }]);
    const mine = (await call(state, names[0]!, {}, 'GET')).body!.run;
    assert.deepEqual([mine.bosses['1'].defeated, mine.bosses['1'].call], [false, null], 'the boss is whole again');
    const wake = floor.ups[0]!;
    assert.deepEqual([mine.you.x, mine.you.y], [wake % floor.width, Math.floor(wake / floor.width)], 'they wake at the floor\'s stairs');
    const fullHp = session.actors.find((actor) => actor.ownerSlug === names[0])!.maxHp;
    assert.equal(mine.you.hp, Math.ceil(fullHp * fights.CATACOMBS_WAKE_HP_SHARE));
    assert.ok(mine.you.knockedOutUntil >= before + fights.CATACOMBS_KNOCKOUT_MS && mine.you.knockedOutUntil <= Date.now() + fights.CATACOMBS_KNOCKOUT_MS);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.knockouts, 1);
    // Knocked out: no walking, no calling. Settling again changes nothing.
    const { x, y } = mine.you;
    assert.equal((await call(step, names[0]!, { runId: run.id, floor: 1, fromX: x, fromY: y, toX: x + 1, toY: y })).body?.errorCode, 'knocked-out');
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call' })).body?.errorCode, 'knocked-out');
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'settle' })).body?.settled.length, 0);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.knockouts, 1);
    // No hospital, and the save's health is as it was.
    const save = await kv.get<{ character: { hp: number; hospitalUntil?: number } }>(`save:${names[0]}`);
    assert.deepEqual([save!.character.hp, save!.character.hospitalUntil], [SAVE_HP, undefined]);
    // A minute later they are up, and the teammate was never held.
    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, knockedOutUntil: Date.now() - 1 }));
    assert.equal((await call(state, names[0]!, {}, 'GET')).body!.run.you.knockedOutUntil, null);
    assert.notEqual((await call(step, names[0]!, { runId: run.id, floor: 1, fromX: x, fromY: y, toX: x + 2, toY: y })).body?.errorCode, 'knocked-out');
});

test('a boss beaten in the last seconds is paid, and pressing Leave once the time is up still pays', async () => {
    const names = ['boss-d1', 'boss-d2'];
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    await place(run.id, names[0]!, run.bosses['1'].tile as number, stored.floors['1']!.width);
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call', solo: true })).status, 200);
    const fightRunId = (await call(boss, names[0]!, { runId: run.id, action: 'fight' })).body!.fightRunId as string;
    await finish(fightRunId, 'squad', { [names[0]!]: 5_000 });
    // The run's time ends before anyone has written the won fight back.
    await kv.set(runs.catacombsRunKey(run.id), { ...(await runs.loadCatacombsRun(run.id))!, endsAt: Date.now() - 1 });
    const leave = (await import('./leave.js')).default as unknown as Handler;
    assert.equal((await call(leave, names[0]!, { runId: run.id })).status, 200);
    const row = (await runs.loadCatacombsMember(run.id, names[0]!))!;
    assert.deepEqual([row.points, row.leftAt, row.paid?.shards, row.fightRunId], [50, undefined, 5, undefined]);
    assert.equal((await kv.get<{ character: { hollowShards?: number } }>(`save:${names[0]}`))!.character.hollowShards, 5);
    assert.equal((await runs.loadCatacombsRun(run.id))!.settleReason, 'time');
});

test('a member who joined the call and then left the floor is not seated in the fight', async () => {
    const names = ['boss-e1', 'boss-e2'];
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    await place(run.id, names[0]!, run.bosses['1'].tile as number, stored.floors['1']!.width);
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call' })).status, 200);
    assert.equal((await call(boss, names[1]!, { runId: run.id, action: 'join' })).status, 200);
    // The teammate walks down the stairs while the call is still open.
    await runs.editCatacombsMember(run.id, names[1]!, (member) => ({ ...member, floor: 2 }));
    await runs.editCatacombsRun(run.id, (current) => {
        const state = current.bosses!['1']!;
        return { run: { ...current, bosses: { ...current.bosses, '1': { ...state, call: { ...state.call!, closesAt: Date.now() - 1 } } } }, value: null };
    });
    const fought = await call(boss, names[0]!, { runId: run.id, action: 'fight' });
    assert.equal(fought.status, 200, JSON.stringify(fought.body));
    assert.deepEqual(fought.body!.fighters, [names[0]]);
    assert.equal((await runs.loadCatacombsMember(run.id, names[1]!))!.fightRunId, undefined, 'the teammate is not held by a fight they are not in');
    assert.equal((await tower.readSession(fought.body!.fightRunId))!.actors.filter((actor) => actor.side === 'squad').length, 1);
});

test('a party that splits up fights both bosses of a floor at the same time', async () => {
    const names = ['boss-f1', 'boss-f2'];
    const run = await startedRun(names);
    const floor = (await runs.loadCatacombsRun(run.id))!.floors['1']!;
    const fights: string[] = [];
    for (const [index, key] of ['1', '1b'].entries()) {
        await place(run.id, names[index]!, run.bosses[key].tile as number, floor.width);
        assert.equal((await call(boss, names[index]!, { runId: run.id, action: 'call', solo: true })).status, 200);
        const fought = await call(boss, names[index]!, { runId: run.id, action: 'fight' });
        assert.equal(fought.status, 200, JSON.stringify(fought.body));
        assert.deepEqual(fought.body!.fighters, [names[index]]);
        fights.push(fought.body!.fightRunId as string);
    }
    assert.notEqual(fights[0], fights[1]);
    assert.notEqual((await tower.readSession(fights[0]!))!.catacombs!.bossId, (await tower.readSession(fights[1]!))!.catacombs!.bossId);
    // One wins while the other is still fighting: only that boss dies, and only that member is paid for it.
    await finish(fights[0]!, 'squad', { [names[0]!]: 4_000 });
    const settled = await call(boss, names[0]!, { runId: run.id, action: 'settle' });
    assert.equal(settled.status, 200, JSON.stringify(settled.body));
    assert.deepEqual([settled.body!.run.bosses['1'].defeated, settled.body!.run.bosses['1b'].defeated], [true, false]);
    assert.equal(settled.body!.run.bosses['1b'].call.fightRunId, fights[1]);
    assert.deepEqual([(await runs.loadCatacombsMember(run.id, names[0]!))!.points, (await runs.loadCatacombsMember(run.id, names[1]!))!.points ?? 0], [50, 0]);
    assert.equal((await runs.loadCatacombsMember(run.id, names[1]!))!.fightRunId, fights[1]);
});
