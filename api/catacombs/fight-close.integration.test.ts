/**
 * What a Catacombs fight leaves outside the run (audit of 2026-12-04): the items
 * spent in it, its Tower session, and the fighters' battle leases. None of
 * these was handled before that audit.
 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-close-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, boss: Handler, leave: Handler;
let tower: typeof import('../towers/_tower-store.js');
let lapse: typeof import('../towers/_lapse.js');
let leases: typeof import('../towers/_battle-lease.js');
let runs: typeof import('./_run.js');
let fights: typeof import('./_boss-fight.js');
let payout: typeof import('./_payout.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    boss = (await import('./boss.js')).default as unknown as Handler;
    leave = (await import('./leave.js')).default as unknown as Handler;
    tower = await import('../towers/_tower-store.js');
    lapse = await import('../towers/_lapse.js');
    leases = await import('../towers/_battle-lease.js');
    runs = await import('./_run.js');
    fights = await import('./_boss-fight.js');
    payout = await import('./_payout.js');
});

const PILL = 'catacombs-test-pill';
async function seed(name: string) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 100, clan: 'Ember Court', hp: 9_000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        specialty: 'Taijutsu', inventory: [PILL, PILL, PILL], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [],
        stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
    } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-close-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: '127.0.0.38' } } as never, res as never);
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
async function startedRun(names: string[]) {
    for (const name of names) await seed(name);
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    const started = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    return started.body!.run as Record<string, any>;
}
/** A solo boss fight on floor 1, started by `slug`. */
async function soloFight(run: Record<string, any>, slug: string, key = '1') {
    const floor = (await runs.loadCatacombsRun(run.id))!.floors['1']!;
    const tile = run.bosses[key].tile as number;
    const row = (await kv.get<Record<string, unknown>>(runs.catacombsMemberKey(run.id, slug)))!;
    await kv.set(runs.catacombsMemberKey(run.id, slug), { ...row, x: tile % floor.width, y: Math.floor(tile / floor.width) });
    assert.equal((await call(boss, slug, { runId: run.id, action: 'call', solo: true })).status, 200);
    const fought = await call(boss, slug, { runId: run.id, action: 'fight' });
    assert.equal(fought.status, 200, JSON.stringify(fought.body));
    return fought.body!.fightRunId as string;
}
const pills = async (name: string) => (await kv.get<{ character: { inventory: string[] } }>(`save:${name}`))!.character.inventory.filter((id) => id === PILL).length;
const held = async (name: string) => !!(await kv.get(leases.battleLockKey(name)));

test('items spent in a boss fight come off the save once, and the finished session frees its fighter', async () => {
    const names = ['close-a1', 'close-a2'];
    const run = await startedRun(names);
    const fightRunId = await soloFight(run, names[0]!);
    assert.equal(await held(names[0]!), true, 'the fight holds its fighter');
    const session = (await tower.readSession(fightRunId))!;
    await tower.writeSession({ ...session, status: 'done', winner: 'squad',
        actors: session.actors.map((actor) => actor.ownerSlug === names[0] ? { ...actor, itemsUsed: { [PILL]: 2 } } : actor) });

    assert.equal((await call(state, names[1]!, {}, 'GET')).body!.run.bosses['1'].defeated, true);
    assert.equal(await pills(names[0]!), 1, 'two of the three were spent');
    assert.equal((await tower.readSession(fightRunId))!.rewardSettlementState, 'settled', 'a late Tower poll frees the lease instead of claiming it again');
    assert.equal(await held(names[0]!), false);
    // Asking again takes nothing more.
    await call(boss, names[0]!, { runId: run.id, action: 'settle' });
    assert.equal(await pills(names[0]!), 1);
});

test('a lone fighter may give the fight up, and the run reads it as a knockout', async () => {
    const names = ['close-b1', 'close-b2'];
    const run = await startedRun(names);
    const fightRunId = await soloFight(run, names[0]!);
    const gone = await lapse.forfeitTowerRun(fightRunId, names[0]!);
    assert.deepEqual([gone.ok, gone.ok && gone.transitioned], [true, true]);
    const settled = await call(boss, names[1]!, { runId: run.id, action: 'settle' });
    assert.deepEqual(settled.body?.settled, [{ floor: 1, outcome: 'lost', fighters: [names[0]] }]);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.knockouts, 1);
    assert.equal(await held(names[0]!), false);
});

test('a fighter who leaves the run mid-fight ends that fight, so the boss is free for the others', async () => {
    const names = ['close-c1', 'close-c2'];
    const run = await startedRun(names);
    const fightRunId = await soloFight(run, names[0]!);
    assert.equal((await call(leave, names[0]!, { runId: run.id })).status, 200);
    const session = (await tower.readSession(fightRunId))!;
    assert.deepEqual([session.status, session.winner, session.rewardSettlementState], ['done', 'enemy', 'settled']);
    assert.equal(await held(names[0]!), false);
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.deepEqual([seen.bosses['1'].defeated, seen.bosses['1'].call], [false, null], 'the teammate can call the boss at once');
});

test('a run that closes while a fight is being played ends the fight and frees its fighter', async () => {
    const names = ['close-d1', 'close-d2'];
    const run = await startedRun(names);
    const fightRunId = await soloFight(run, names[0]!);
    await kv.set(runs.catacombsRunKey(run.id), { ...(await runs.loadCatacombsRun(run.id))!, endsAt: Date.now() - 1 });
    assert.equal((await call(state, names[1]!, { runId: run.id }, 'GET')).body!.run.status, 'settled');
    assert.equal((await tower.readSession(fightRunId))!.status, 'done', 'the session cannot hold its fighter after the run is gone');
    assert.equal(await held(names[0]!), false);
});

test('a party that kills every boss is paid at once, without waiting for the timer', async () => {
    const names = ['close-e1', 'close-e2'];
    const run = await startedRun(names);
    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, points: 120 }));
    const killAll = (except?: string) => runs.editCatacombsRun(run.id, (current) => ({ value: null, run: { ...current,
        bosses: Object.fromEntries(Object.entries(current.bosses!).map(([key, state]) => [key, key === except ? state : { ...state, defeatedAt: Date.now() }])) } }));
    await killAll('5b');
    assert.equal((await call(state, names[1]!, {}, 'GET')).body!.run.status, 'active', 'one boss still stands');
    await killAll();
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.deepEqual([seen.status, seen.cleared], ['settled', true]);
    assert.equal((await runs.loadCatacombsRun(run.id))!.settleReason, 'cleared');
    assert.equal((await kv.get<{ character: { hollowShards?: number } }>(`save:${names[0]}`))!.character.hollowShards, 12);
    // The teammate's summary says the same, and both may start another run.
    const mine = (await call(state, names[0]!, { runId: run.id }, 'GET')).body!.run;
    assert.deepEqual([mine.cleared, mine.you.paid], [true, 12]);
});

// Owner ruling 2026-12-04: a fight cut short because the party cleared the run is excused.
test('a fight still being played when the run is cleared costs its fighter nothing', async () => {
    const names = ['close-f1', 'close-f2'];
    const run = await startedRun(names);
    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, points: 120 }));
    const fightRunId = await soloFight(run, names[0]!);
    // The teammate's kills leave every boss dead while this fight is still open.
    await runs.editCatacombsRun(run.id, (current) => ({ value: null, run: { ...current,
        bosses: Object.fromEntries(Object.entries(current.bosses!).map(([key, state]) => [key, { ...state, defeatedAt: Date.now() }])) } }));
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.deepEqual([seen.status, seen.cleared], ['settled', true]);
    assert.equal((await tower.readSession(fightRunId))!.status, 'done', 'the fight is ended with the run');
    assert.equal(await held(names[0]!), false, 'and its fighter is free');
    const fighter = (await runs.loadCatacombsMember(run.id, names[0]!))!;
    assert.equal(fighter.knockouts ?? 0, 0, 'no knockout is counted');
    assert.equal(fighter.points, 120, 'no quarter of the points is taken');
    assert.equal(fighter.paid?.shards, 12, 'and the run pays in full');
});

// Audit of 2026-12-05: members were paid in a row, so one failed payout left the rest unpaid.
test('one member whose payout cannot go through does not leave a teammate unpaid', async () => {
    const names = ['close-g1', 'close-g2'];
    const run = await startedRun(names);
    for (const name of names) await runs.editCatacombsMember(run.id, name, (member) => ({ ...member, points: 120 }));
    const settle = await import('./_settle.js');
    // The first member's weekly row cannot be read; everything else is the real store.
    const broken = new Proxy(kv, { get: (target, prop) => prop !== 'get' ? Reflect.get(target, prop)
        : async (key: string) => { if (key.startsWith(`catacombs-week:${names[0]}:`)) throw new Error('store down'); return target.get(key); } });
    await assert.rejects(settle.settleCatacombsRun(run.id, 'time', { kv: broken }), /payout pending.*close-g1/);
    assert.equal((await runs.loadCatacombsMember(run.id, names[1]!))!.paid?.shards, 12, 'the teammate is paid');
    assert.equal((await kv.get<{ character: { hollowShards?: number } }>(`save:${names[1]}`))!.character.hollowShards, 12);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.paid, undefined);
    assert.ok((await runs.listOpenCatacombsRuns()).some((entry) => entry.id === run.id), 'the run stays listed for the sweep');
    // The sweep's next pass, with the store back, pays the first member once and closes the run.
    await settle.settleCatacombsRun(run.id, 'time');
    assert.equal((await kv.get<{ character: { hollowShards?: number } }>(`save:${names[0]}`))!.character.hollowShards, 12);
    assert.equal((await kv.get<{ character: { hollowShards?: number } }>(`save:${names[1]}`))!.character.hollowShards, 12, 'paid once');
    assert.ok(!(await runs.listOpenCatacombsRuns()).some((entry) => entry.id === run.id));
});

test('a call that never became a fight stops shielding its caller from mobs', () => {
    const now = 1_000_000;
    const call = { id: 'c', by: 'a', openedAt: now, closesAt: now + fights.CATACOMBS_BOSS_CALL_MS, joined: ['a'] };
    assert.equal(fights.catacombsCallHolds(call, 'a', now + 1_000), true, 'while it is open');
    assert.equal(fights.catacombsCallHolds(call, 'b', now + 1_000), false, 'only those who joined');
    assert.equal(fights.catacombsCallHolds(call, 'a', call.closesAt + 5_000), true, 'while the fight is being started');
    assert.equal(fights.catacombsCallHolds(call, 'a', call.closesAt + 60_000), false, 'not for the rest of the run');
    assert.equal(fights.catacombsCallHolds(undefined, 'a', now), false);
});

test('a run pays at most 150 shards, however many mobs came back', () => {
    assert.equal(payout.catacombsShardsFor(1_500), 150);
    assert.equal(payout.catacombsShardsFor(1_499), 149);
    assert.equal(payout.catacombsShardsFor(9_999), payout.CATACOMBS_SHARDS_MAX);
});
