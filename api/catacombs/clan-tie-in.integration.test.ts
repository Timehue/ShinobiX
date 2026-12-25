/*
 * The Catacombs and the clan objective, on the in-memory store: a boss kill
 * fills the clan's bars and the run tells the fighter what it added, and a won
 * Clear the Catacombs objective gives the clan a third run a day for a week.
 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-clan-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, boss: Handler;
let tower: typeof import('../towers/_tower-store.js');
let runs: typeof import('./_run.js');
let pass: typeof import('./_clan-pass.js');
let payout: typeof import('./_payout.js');
let objectives: typeof import('../clan/_objective-store.js');
let clanPayout: typeof import('../clan/_objective-payout.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    boss = (await import('./boss.js')).default as unknown as Handler;
    tower = await import('../towers/_tower-store.js');
    runs = await import('./_run.js');
    pass = await import('./_clan-pass.js');
    payout = await import('./_payout.js');
    objectives = await import('../clan/_objective-store.js');
    clanPayout = await import('../clan/_objective-payout.js');
});

async function seed(name: string, clan: string) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, _saveAt: Date.now(), character: {
        name, level: 100, clan, hp: 9_000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [],
        stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
    } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-clan-${requests += 1}`, ...body };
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
/** Form a ready party of these (already seeded) players and ask to start. */
async function tryStart(names: string[]) {
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    return call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
}
/** Close a run at once, as its timer would. */
async function endRun(runId: string, names: string[]) {
    await kv.set(runs.catacombsRunKey(runId), { ...(await runs.loadCatacombsRun(runId))!, endsAt: Date.now() - 1 });
    for (const name of names) await call(state, name, {}, 'GET');
}

test('a boss kill fills the clan objective, and the run tells the fighter what it added', async () => {
    const clan = 'Lantern Court';
    const names = ['tie-a1', 'tie-a2'];
    for (const name of names) await seed(name, clan);
    const objectiveRun = { runId: 'cobj-tie-a', objectiveId: 'clear-catacombs' as const, clan, startedAt: Date.now(), pickedBy: names[0]!,
        countedMembers: 3, barSize: 60, memberCap: 40, status: 'filling' as const };
    await objectives.writeClanObjectiveRun(objectiveRun, Date.now());
    objectives.evictClanObjectiveCache();

    const started = await tryStart(names);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const run = started.body!.run as Record<string, any>;
    assert.equal(run.you.clanCredit, null);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const tile = run.bosses['1'].tile as number;
    const width = stored.floors['1']!.width;
    const key = runs.catacombsMemberKey(run.id, names[0]!);
    await kv.set(key, { ...(await kv.get<Record<string, unknown>>(key))!, x: tile % width, y: Math.floor(tile / width) });
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call', solo: true })).status, 200);
    const fightRunId = (await call(boss, names[0]!, { runId: run.id, action: 'fight' })).body!.fightRunId as string;
    const session = (await tower.readSession(fightRunId))!;
    await tower.writeSession({ ...session, status: 'done', winner: 'squad' });

    // The teammate's poll settles the fight; asking again adds nothing.
    await call(boss, names[1]!, { runId: run.id, action: 'settle' });
    await call(boss, names[0]!, { runId: run.id, action: 'settle' });
    const fighter = (await call(state, names[0]!, {}, 'GET')).body!.run;
    assert.deepEqual(fighter.you.clanCredit, { objective: 'Clear the Catacombs', points: 12 });
    const bystander = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.equal(bystander.you.clanCredit, null, 'a member who did not fight added nothing');
    // The clan's own row agrees: 12 points on the "Fight below ground" bar, once.
    const points = await kv.get<{ bars: number[] }>(objectives.clanObjectivePointsKey(objectiveRun.runId, names[0]!));
    assert.deepEqual(points!.bars, [0, 12, 0]);
    // The summary a closed run shows still carries it.
    await endRun(run.id, names);
    const ended = (await call(state, names[0]!, { runId: run.id }, 'GET')).body!.run;
    assert.deepEqual([ended.status, ended.you.clanCredit?.points], ['settled', 12]);
});

test('a clan with no objective running gets no credit line', async () => {
    const names = ['tie-b1', 'tie-b2'];
    for (const name of names) await seed(name, 'Quiet Court');
    const run = (await tryStart(names)).body!.run as Record<string, any>;
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const tile = run.bosses['1'].tile as number;
    const width = stored.floors['1']!.width;
    const key = runs.catacombsMemberKey(run.id, names[0]!);
    await kv.set(key, { ...(await kv.get<Record<string, unknown>>(key))!, x: tile % width, y: Math.floor(tile / width) });
    await call(boss, names[0]!, { runId: run.id, action: 'call', solo: true });
    const fightRunId = (await call(boss, names[0]!, { runId: run.id, action: 'fight' })).body!.fightRunId as string;
    await tower.writeSession({ ...(await tower.readSession(fightRunId))!, status: 'done', winner: 'squad' });
    const seen = (await call(state, names[0]!, {}, 'GET')).body!.run;
    assert.deepEqual([seen.bosses['1'].defeated, seen.you.clanCredit, seen.you.points], [true, null, 50]);
    await endRun(run.id, names);
});

test('winning Clear the Catacombs gives the clan a third run a day for 7 days', async () => {
    const clan = 'Vault Court';
    const names = ['tie-c1', 'tie-c2'];
    for (const name of names) await seed(name, clan);
    const now = Date.now();
    await kv.set('save:clan-vault-court', { name: clan, founderName: names[0], members: names.map((name) => ({ name })), xp: 0, level: 1, notices: [] });
    await objectives.writeClanObjectiveRun({ runId: 'cobj-tie-c', objectiveId: 'clear-catacombs', clan, startedAt: now - 1000, pickedBy: names[0]!,
        countedMembers: 3, barSize: 60, memberCap: 40, status: 'won', wonAt: now }, now);
    objectives.evictClanObjectiveCache();

    assert.equal(await pass.catacombsRunsPerDay(clan, now), 2);
    await clanPayout.payClanObjective({ clan, runId: 'cobj-tie-c', bonus: {}, caller: names[0]!, now });
    assert.equal(await pass.catacombsRunsPerDay(clan, now), 3);
    assert.equal(await pass.catacombsRunsPerDay(clan, now + 7 * 86_400_000 - 1), 3);
    assert.equal(await pass.catacombsRunsPerDay(clan, now + 7 * 86_400_000 + 1), 2, 'the pass ends after 7 days');
    assert.equal(await pass.catacombsRunsPerDay('Some Other Clan', now), 2);
    // Paying the same won run again never moves the end.
    const before = await kv.get(pass.catacombsPassKey(clan));
    await clanPayout.payClanObjective({ clan, runId: 'cobj-tie-c', bonus: {}, caller: names[0]!, now: now + 60_000 });
    assert.deepEqual(await kv.get(pass.catacombsPassKey(clan)), before);

    // The ready room says 3 a day, and three runs start where a fourth is refused.
    assert.equal((await call(party, names[0]!, {}, 'GET')).body!.entry.runsPerDay, 3);
    for (let index = 0; index < 3; index += 1) {
        const started = await tryStart(names);
        assert.equal(started.status, 200, `run ${index + 1}: ${JSON.stringify(started.body)}`);
        assert.equal((await runs.loadCatacombsRun(started.body!.run.id))!.pass, true);
        await endRun(started.body!.run.id, names);
    }
    const fourth = await tryStart(names);
    assert.deepEqual([fourth.status, fourth.body?.errorCode, fourth.body?.runsPerDay], [429, 'daily-cap', 3]);
});

test('a clan without the pass still stops at two runs a day', async () => {
    const names = ['tie-d1', 'tie-d2'];
    for (const name of names) await seed(name, 'Plain Court');
    for (let index = 0; index < 2; index += 1) {
        const started = await tryStart(names);
        assert.equal(started.status, 200, JSON.stringify(started.body));
        assert.equal((await runs.loadCatacombsRun(started.body!.run.id))!.pass, undefined);
        await endRun(started.body!.run.id, names);
    }
    const third = await tryStart(names);
    assert.deepEqual([third.status, third.body?.errorCode, third.body?.runsPerDay], [429, 'daily-cap', 2]);
});

test('a run under the pass is paid against the wider week, and a plain run is not', async () => {
    const settledAt = Date.UTC(2026, 11, 9, 12);
    const make = async (slug: string, id: string, withPass: boolean, points: number) => {
        await seed(slug, 'Week Court');
        const run = { id, partyId: 'p', seed: 's', floorDepth: 1, members: [{ slug, displayName: slug }], startedAt: settledAt - 1000, endsAt: settledAt,
            status: 'settled' as const, settledAt, floors: {}, ...(withPass ? { pass: true as const } : {}) };
        await kv.set(runs.catacombsMemberKey(id, slug), { runId: id, slug, floor: 1, x: 0, y: 0, stepVersion: 0, recentRequestIds: [], visited: {}, points });
        return run;
    };
    // The week already holds the normal cap less 100.
    const weekKeyOf = (slug: string, run: { settledAt: number; endsAt: number }) => payout.catacombsWeekKey(slug, run);
    const plain = await make('tie-e1', 'catab-week-plain', false, 1_500);
    await kv.set(weekKeyOf('tie-e1', plain), { paid: payout.CATACOMBS_WEEKLY_SHARDS - 100, runs: {} });
    assert.deepEqual(await payout.payCatacombsMember(plain as never, 'tie-e1'), { points: 1_500, shards: 100, left: false, withheld: 50 });

    const passed = await make('tie-e2', 'catab-week-pass', true, 1_500);
    await kv.set(weekKeyOf('tie-e2', passed), { paid: payout.CATACOMBS_WEEKLY_SHARDS - 100, runs: {} });
    assert.deepEqual(await payout.payCatacombsMember(passed as never, 'tie-e2'), { points: 1_500, shards: 150, left: false });
    // The wider cap stays for the rest of that week, and still has a top.
    const later = await make('tie-e2', 'catab-week-later', false, 1_500);
    await kv.set(weekKeyOf('tie-e2', later), { ...(await kv.get<Record<string, unknown>>(weekKeyOf('tie-e2', later)))!, paid: payout.CATACOMBS_PASS_WEEKLY_SHARDS - 20 });
    assert.deepEqual(await payout.payCatacombsMember(later as never, 'tie-e2'), { points: 1_500, shards: 20, left: false, withheld: 130 });
});
