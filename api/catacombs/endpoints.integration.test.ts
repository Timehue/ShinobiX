import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { CATACOMBS_FLOOR_DEPTH, CATACOMBS_RUN_MS, catacombsFloor } from '../../shared/catacombs.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-endpoints-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, step: Handler, leave: Handler;
let towerParties: typeof import('../towers/_party.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    step = (await import('./step.js')).default as unknown as Handler;
    leave = (await import('./leave.js')).default as unknown as Handler;
    towerParties = await import('../towers/_party.js');
});

/** A saved player. Everyone is in the same clan unless the test says otherwise. */
async function seed(name: string, level: number, extra: Record<string, unknown> = {}) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, level, clan: 'Ember Court', ...extra } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-test-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: '127.0.0.36' } } as never, res as never);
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
/** A ready party of these players, led by the first. */
async function readyParty(names: string[]) {
    const created = await call(party, names[0]!, { action: 'create' });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    let room = created.body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) {
        const ready = await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version });
        assert.equal(ready.status, 200, JSON.stringify(ready.body));
        room = ready.body!.party;
    }
    return room;
}

test('level 49 cannot form, join or be invited to a Catacombs party; level 50 can', async () => {
    await seed('cata-low', 49); await seed('cata-host', 50);
    const refused = await call(party, 'cata-low', { action: 'create' });
    assert.equal(refused.status, 403);
    assert.equal(refused.body?.errorCode, 'level-gate');
    const created = await call(party, 'cata-host', { action: 'create' });
    assert.equal(created.status, 200);
    const room = created.body!.party;
    assert.deepEqual([room.min, room.max, room.canStart], [2, 3, false]);
    const lowJoin = await call(party, 'cata-low', { action: 'join', inviteCode: room.inviteCode });
    assert.deepEqual([lowJoin.status, lowJoin.body?.errorCode], [403, 'level-gate']);
    const invited = await call(party, 'cata-host', { action: 'invite', partyId: room.id, expectedVersion: room.version, target: 'cata-low' });
    assert.equal(invited.body?.errorCode, 'target-level-gate');
    // The Tower's own ready rooms never see a Catacombs party.
    assert.equal(await towerParties.activeTowerPartyForPlayer('cata-host'), null);
    const entry = (await call(party, 'cata-low', {}, 'GET')).body!.entry;
    assert.deepEqual([entry.minLevel, entry.level, entry.eligible, entry.runsPerDay], [50, 49, false, 2]);
    await call(party, 'cata-host', { action: 'leave', partyId: room.id, expectedVersion: room.version });
});

test('a Catacombs party is one clan: no clan, another clan and a clan change are all refused', async () => {
    await seed('cata-k1', 60); await seed('cata-k2', 60);
    await seed('cata-loner', 60, { clan: '' }); await seed('cata-rival', 60, { clan: 'Tide Court' });
    const loner = await call(party, 'cata-loner', { action: 'create' });
    assert.deepEqual([loner.status, loner.body?.errorCode], [403, 'not-in-clan']);
    assert.equal((await call(party, 'cata-loner', {}, 'GET')).body!.entry.clan, '');

    const room = (await call(party, 'cata-k1', { action: 'create' })).body!.party;
    assert.equal((await call(party, 'cata-k1', {}, 'GET')).body!.entry.clan, 'Ember Court');
    assert.equal((await call(party, 'cata-rival', { action: 'join', inviteCode: room.inviteCode })).body?.errorCode, 'other-clan');
    assert.equal((await call(party, 'cata-loner', { action: 'join', inviteCode: room.inviteCode })).body?.errorCode, 'not-in-clan');
    for (const target of ['cata-rival', 'cata-loner']) {
        const invited = await call(party, 'cata-k1', { action: 'invite', partyId: room.id, expectedVersion: room.version, target });
        assert.equal(invited.body?.errorCode, 'target-other-clan');
    }
    // A clanmate is invited and accepts.
    const invited = await call(party, 'cata-k1', { action: 'invite', partyId: room.id, expectedVersion: room.version, target: 'cata-k2' });
    assert.equal(invited.status, 200, JSON.stringify(invited.body));
    let current = (await call(party, 'cata-k2', { action: 'accept', partyId: room.id })).body!.party;
    for (const name of ['cata-k1', 'cata-k2']) {
        current = (await call(party, name, { action: 'ready', partyId: current.id, expectedVersion: current.version })).body!.party;
    }
    // A member who has left the clan since stops the start.
    await seed('cata-k2', 60, { clan: 'Tide Court' });
    const gated = await call(start, 'cata-k1', { partyId: current.id, expectedVersion: current.version });
    assert.deepEqual([gated.status, gated.body?.errorCode, gated.body?.members], [403, 'clan-gate', ['cata-k2']]);
    for (const name of ['cata-k1', 'cata-k2']) {
        const mine = (await call(party, name, {}, 'GET')).body!.party;
        await call(party, name, { action: 'leave', partyId: mine.id, expectedVersion: mine.version });
    }
});

test('a Catacombs party is invite-only: the room code alone lets nobody in, and an invited clanmate joins', async () => {
    const names = ['cata-i1', 'cata-i2', 'cata-i3'];
    for (const name of names) await seed(name, 60);
    const room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    // An eligible clanmate who holds the code but was never invited.
    const refused = await call(party, names[1]!, { action: 'join', inviteCode: room.inviteCode });
    assert.deepEqual([refused.status, refused.body?.errorCode], [403, 'invite-required'], JSON.stringify(refused.body));
    assert.equal((await call(party, names[1]!, {}, 'GET')).body!.party, null);
    assert.deepEqual((await call(party, names[0]!, {}, 'GET')).body!.party.members.map((member: { slug: string }) => member.slug), [names[0]]);
    // The invited player gets in with the same request.
    const joined = await bringIn(names[0]!, names[2]!, room);
    assert.deepEqual(joined.members.map((member: { slug: string }) => member.slug), [names[0], names[2]]);
    for (const name of [names[0]!, names[2]!]) {
        const current = (await call(party, name, {}, 'GET')).body!.party;
        await call(party, name, { action: 'leave', partyId: current.id, expectedVersion: current.version });
    }
});

test('one player cannot start, and a fourth cannot join', async () => {
    const names = ['cata-a1', 'cata-a2', 'cata-a3', 'cata-a4'];
    for (const name of names) await seed(name, 60);
    const solo = (await call(party, names[0]!, { action: 'create' })).body!.party;
    const ready = (await call(party, names[0]!, { action: 'ready', partyId: solo.id, expectedVersion: solo.version })).body!.party;
    assert.equal(ready.canStart, false);
    const alone = await call(start, names[0]!, { partyId: ready.id, expectedVersion: ready.version });
    assert.equal(alone.status, 409);
    assert.equal(alone.body?.errorCode, 'invalid-size');
    let room = ready;
    for (const name of names.slice(1, 3)) room = await bringIn(names[0]!, name, room);
    assert.equal(room.members.length, 3);
    // A full room takes no fourth: the invitation is refused, and so is the join.
    const fourth = await call(party, names[0]!, { action: 'invite', partyId: room.id, expectedVersion: room.version, target: names[3]! });
    assert.deepEqual([fourth.status, fourth.body?.errorCode], [409, 'party-full']);
    assert.notEqual((await call(party, names[3]!, { action: 'join', inviteCode: room.inviteCode })).status, 200);
    for (const name of names.slice(0, 3)) {
        const current = (await call(party, name, {}, 'GET')).body!.party;
        await call(party, name, { action: 'leave', partyId: current.id, expectedVersion: current.version });
    }
});

test('a run starts for a ready party of two, checks every step, and ends for a member who leaves', async () => {
    const names = ['cata-b1', 'cata-b2'];
    for (const name of names) await seed(name, 50);
    const room = await readyParty(names);
    assert.equal(room.canStart, true);
    // Only the leader starts it; a member whose level has dropped below the gate stops the launch.
    assert.equal((await call(start, names[1]!, { partyId: room.id, expectedVersion: room.version })).status, 403);
    await seed(names[1]!, 49);
    const gated = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(gated.status, 403);
    assert.equal(gated.body?.errorCode, 'level-gate');
    // Each member's model is sealed at the start; a portrait never is.
    const worn = { assetId: 'a'.repeat(32), version: 'b'.repeat(64) };
    await seed(names[0]!, 50, { starterWorldModel: 'starter-two', avatarImage: 'data:image/png;base64,AAAA' });
    await seed(names[1]!, 50, { avatarImage: '/starter-avatar-one.webp?v=3', playerModel: { ...worn, extra: 'dropped' } });

    const before = Date.now();
    const started = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const run = started.body!.run;
    // Mobs have their own tests (mob.integration.test.ts). Floor 1's are taken out here, because a
    // mob whose route crosses the first tiles holds the stepping member and the step answers 'mob-fight'.
    const stored = (await kv.get<Record<string, any>>(`catacombs-run:${run.id}`))!;
    await kv.set(`catacombs-run:${run.id}`, { ...stored, mobs: { ...stored.mobs, specs: { ...stored.mobs.specs, 1: [] } } });
    assert.equal(run.floorDepth, CATACOMBS_FLOOR_DEPTH);
    assert.deepEqual(run.members.map((member: Record<string, unknown>) => [member.slug, member.starterWorldModel, member.playerModel, 'avatarImage' in member]), [
        [names[0], 'starter-two', undefined, false],
        [names[1], 'starter-one', worn, false],
    ]);
    assert.ok(run.endsAt >= before + CATACOMBS_RUN_MS && run.endsAt <= Date.now() + CATACOMBS_RUN_MS);
    const floor = catacombsFloor(run.seed, 1);
    assert.deepEqual([run.you.floor, run.you.x, run.you.y], [1, floor.spawn.x, floor.spawn.y]);
    for (const name of names) {
        const entry = (await call(party, name, {}, 'GET')).body!.entry;
        assert.deepEqual([entry.runsToday, entry.activeRunId], [1, run.id]);
        assert.equal((await call(state, name, {}, 'GET')).body?.run.id, run.id);
    }

    const { x, y } = floor.spawn;
    const open = (nx: number, ny: number) => floor.walkable[ny * floor.width + nx] === '1';
    const [toX, toY] = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].find(([nx, ny]) => open(nx!, ny!))!;
    const stepped = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: x, fromY: y, toX, toY });
    assert.equal(stepped.status, 200, JSON.stringify(stepped.body));
    assert.deepEqual([stepped.body!.position.x, stepped.body!.position.y], [toX, toY]);
    // Two tiles at once, a step from a tile the member is not on, and stairs away from a stair are all refused.
    assert.equal((await call(step, names[1]!, { runId: run.id, floor: 1, fromX: x, fromY: y, toX: x + 2, toY: y })).status, 409);
    const stale = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: x, fromY: y, toX, toY });
    assert.equal(stale.body?.errorCode, 'stale-origin');
    assert.deepEqual([stale.body!.position.x, stale.body!.position.y], [toX, toY]);
    assert.equal((await call(step, names[1]!, { runId: run.id, stairs: 'down' })).body?.errorCode, 'no-stairs');
    // A player outside the party has no run to step in.
    await seed('cata-outsider', 70);
    assert.equal((await call(step, 'cata-outsider', { runId: run.id, floor: 1, fromX: x, fromY: y, toX, toY })).status, 409);
    // The teammate sees the step, and the fog it opened.
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run;
    const mate = seen.members.find((member: { slug: string }) => member.slug === names[0]);
    assert.deepEqual([mate.x, mate.y], [toX, toY]);
    assert.equal(seen.visited['1'][toY! * floor.width + toX!], '1');

    assert.equal((await call(leave, names[0]!, { runId: run.id })).status, 200);
    assert.equal((await call(step, names[0]!, { runId: run.id, floor: 1, fromX: toX, fromY: toY, toX: x, toY: y })).status, 409);
    assert.equal((await call(state, names[1]!, {}, 'GET')).body?.run?.status, 'active', 'the run goes on for the member who stayed');
    assert.equal((await call(leave, names[1]!, { runId: run.id })).status, 200);
    assert.equal((await call(state, names[1]!, {}, 'GET')).body?.run ?? null, null);
    assert.equal((await call(party, names[1]!, {}, 'GET')).body!.entry.activeRunId, null);
});

test('the third run of a UTC day is refused for the whole party and counts against nobody', async () => {
    const names = ['cata-c1', 'cata-c2'];
    for (const name of names) await seed(name, 50);
    for (let attempt = 1; attempt <= 2; attempt += 1) {
        const room = await readyParty(names);
        const started = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
        assert.equal(started.status, 200, JSON.stringify(started.body));
        for (const name of names) await call(leave, name, { runId: started.body!.run.id });
    }
    // A fresh partner still has both runs; the spent leader blocks the start and the partner keeps them.
    await seed('cata-c3', 50);
    const room = await readyParty([names[0]!, 'cata-c3']);
    const refused = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(refused.status, 429, JSON.stringify(refused.body));
    assert.equal(refused.body?.errorCode, 'daily-cap');
    assert.equal((await call(party, 'cata-c3', {}, 'GET')).body!.entry.runsToday, 0);
    const after = (await call(party, names[0]!, {}, 'GET')).body!;
    assert.equal(after.entry.runsToday, 2);
    assert.equal(after.party?.status, 'forming', 'the ready room reopens');
});

test('a leave received after the timer returns the settled result and preserves the earned shards', async () => {
    const names = ['cata-clock1', 'cata-clock2'];
    for (const name of names) await seed(name, 50);
    const room = await readyParty(names);
    const entered = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(entered.status, 200, JSON.stringify(entered.body));
    const runId = entered.body!.run.id;
    const runKey = `catacombs-run:${runId}`, me = `catacombs-member:${runId}:${names[0]}`;
    await kv.set(me, { ...await kv.get<Record<string, unknown>>(me), points: 57 });
    await kv.set(runKey, { ...await kv.get<Record<string, unknown>>(runKey), endsAt: Date.now() - 1 });
    for (let attempt = 0; attempt < 2; attempt++) {
        const result = await call(leave, names[0]!, { runId });
        assert.equal(result.body?.settled, true);
        const summary = await call(state, names[0]!, { runId }, 'GET');
        assert.equal(summary.body?.run.status, 'settled');
        assert.equal(summary.body?.run.you.paid, 5);
        assert.equal(summary.body?.character.hollowShards, 5);
    }
});
