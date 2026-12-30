import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-expedition-party-test';

type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let expedition: Handler;
let party: Handler;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    expedition = (await import('./expedition.js')).default as unknown as Handler;
    party = (await import('./expedition-party.js')).default as unknown as Handler;
});

let names = 0;
let host = '';
beforeEach(() => { host = `xparty-h${names += 1}`; });

async function seed(name: string, extra: Record<string, unknown> = {}) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, {
        _saveVersion: 1,
        questLines: { v: 1, active: {}, done: { 'crossing-war-1': { at: 1, marks: 1, opensRegion: 2 } } },
        character: {
            name, displayName: name, level: 85, hp: 9000, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
            specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [], tideCoins: 5,
            stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
            ...extra,
        },
    });
}

/** A Broken Banner member whose clan flies the Banner over a Fortified Dojo. */
async function bannerman(name: string) {
    await seed(name, { coastPledge: { faction: 'banner', at: 1 }, clan: `Banner ${name}` });
    const { clanRecordKey } = await import('../_utils.js');
    await kv.set(clanRecordKey(`Banner ${name}`), {
        name: `Banner ${name}`, founderName: name, createdAt: 1, level: 7, hallTier: 1, coastBanner: 'banner',
        members: [{ name, joinedAt: 1 }], roleOverrides: {},
    });
}

let requests = 0;
async function send(handler: Handler, method: 'GET' | 'POST', body: Record<string, unknown>, name: string) {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: name, requestId: `xparty-req-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: { 'x-player-name': name, 'x-player-token': issueToken(name) },
        socket: { remoteAddress: '127.0.0.41' } } as never, res as never);
    return output;
}
const room = (body: Record<string, unknown>, name: string) => send(party, 'POST', body, name);
const look = (name: string) => send(party, 'GET', {}, name);
const exp = (body: Record<string, unknown>, name: string) => send(expedition, 'POST', body, name);
const ok = (reply: { status: number; body?: Record<string, any> }) => {
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return reply.body!;
};

/** A room is invite-only: the host invites the player by name, and the player then joins. Returns the room as it stands. */
async function bringIn(name: string, view: { id: string; version: number; inviteCode: string }) {
    ok(await room({ action: 'invite', partyId: view.id, expectedVersion: view.version, target: name }, host));
    return ok(await room({ action: 'join', inviteCode: view.inviteCode }, name)).party;
}

/** Host a room, invite the others and bring them in, and ready everyone. Returns the room as it stands. */
async function formRoom(members: string[]) {
    let view = ok(await room({ action: 'create' }, host)).party;
    for (const name of members) view = await bringIn(name, view);
    for (const name of [host, ...members]) {
        view = ok(await look(name)).party;
        ok(await room({ action: 'ready', partyId: view.id, expectedVersion: view.version }, name));
    }
    return ok(await look(host)).party;
}

test('a ready room of two sets out together: one run, both members in it, both days counted, the room closed when it ends', async () => {
    const mate = `${host}-m`;
    await seed(host);
    await seed(mate, { level: 82 });
    const view = await formRoom([mate]);
    assert.equal(view.canStart, true);
    assert.deepEqual(view.members.map((member: { slug: string }) => member.slug), [host, mate]);
    // Only the host sets out.
    assert.equal((await exp({ action: 'start', expedition: 'relay-ford', infamy: [], partyId: view.id, expectedVersion: view.version }, mate)).body?.errorCode, 'host-required');
    const started = ok(await exp({ action: 'start', expedition: 'relay-ford', infamy: [], partyId: view.id, expectedVersion: view.version, requestId: 'xparty-start-1' }, host));
    assert.deepEqual(started.run.members.map((member: { slug: string }) => member.slug), [host, mate]);
    assert.equal(started.run.leader, host);
    assert.equal(started.run.level, 85, 'the run is sealed at the party\'s level');
    // A retried start returns the same run.
    assert.equal(ok(await exp({ action: 'start', expedition: 'relay-ford', infamy: [], partyId: view.id, expectedVersion: view.version, requestId: 'xparty-start-1' }, host)).run.id, started.run.id);
    // The member sees the same run, and only the leader decides the route.
    assert.equal(ok(await exp({ action: 'state' }, mate)).run.id, started.run.id);
    assert.equal((await exp({ action: 'route', route: 'intercept' }, mate)).body?.errorCode, 'leader-required');
    const { coastExpRunsToday } = await import('./_expedition.js');
    assert.deepEqual([await coastExpRunsToday(host), await coastExpRunsToday(mate)], [1, 1]);
    assert.equal(ok(await look(mate)).party.runId, started.run.id);

    const ended = ok(await exp({ action: 'forfeit' }, host));
    assert.equal(ended.run.end, 'forfeit');
    // The run is over, so the room is closed and both are free to form the next one.
    assert.equal(ok(await look(host)).party, null);
    assert.equal(ok(await look(mate)).party, null);
    ok(await room({ action: 'create' }, mate));
});

test('members can flag current decisions together without spending or advancing the run', async () => {
    const mate = `${host}-m`;
    await seed(host);
    await seed(mate);
    const party = await formRoom([mate]);
    const { run } = ok(await exp({ action: 'start', expedition: 'relay-ford', infamy: ['reinforcements'], partyId: party.id, expectedVersion: party.version }, host));
    const advice = { action: 'advise', runId: run.id, decision: 'route', prior: '', option: 'follow' };
    assert.deepEqual(run.advice, { decision: 'route', allowed: ['intercept', 'follow', 'third'], picks: [] });
    assert.deepEqual(run.routes.map((path: { bypass: boolean }) => path.bypass), [true, false, true]);
    assert.equal((await exp({ ...advice, runId: 'different' }, mate)).status, 409);
    assert.equal((await exp({ ...advice, option: 'free text' }, mate)).status, 400);
    assert.equal((await exp({ ...advice, option: 'bank' }, mate)).status, 400);
    const [a, b] = await Promise.all([exp(advice, mate), exp({ ...advice, option: 'intercept' }, host)]);
    ok(a);
    ok(b);
    const shared = ok(await exp(advice, mate)).run;
    assert.equal(shared.spoils, run.spoils);
    assert.equal(shared.route, null);
    assert.deepEqual(shared.advice.picks.map((p: { option: string }) => p.option).sort(), ['follow', 'intercept']);
    assert.equal((await exp({ ...advice, option: 'third' }, mate)).status, 409);
    const withdrew = ok(await exp({ ...advice, option: '', prior: 'follow' }, mate)).run;
    assert.deepEqual(withdrew.advice.picks, [{ slug: host, option: 'intercept' }]);
    assert.equal((await exp({ action: 'route', route: 'follow' }, mate)).status, 403);
    const chosen = ok(await exp({ action: 'route', route: 'intercept' }, host)).run;
    assert.equal(chosen.advice, null);
    assert.equal(chosen.bypass, true);
    assert.equal(chosen.nextFight.visual, 'nightblade');
    assert.equal(chosen.nextFight.key, 'courier');
    assert.equal(chosen.nextFight.count, 1);
    assert.equal(chosen.nextFight.extra, 1);
    assert.equal(run.routes[0].spoils, 37);
    assert.equal((await exp(advice, mate)).status, 409);
    ok(await exp({ action: 'forfeit' }, host));
});

test('a member out of runs today stops the start: nobody\'s day is counted and the room reopens', async () => {
    const mate = `${host}-m`;
    await seed(host);
    await seed(mate);
    const { reserveCoastExpDay, coastExpRunsToday } = await import('./_expedition.js');
    const { COAST_EXPEDITION_RUNS_PER_DAY } = await import('../../shared/coast-expeditions.js');
    for (let index = 0; index < COAST_EXPEDITION_RUNS_PER_DAY; index += 1) await reserveCoastExpDay(mate, `cexp-${String(index).padStart(32, '0')}`);
    const view = await formRoom([mate]);
    const refused = await exp({ action: 'start', expedition: 'relay-ford', infamy: [], partyId: view.id, expectedVersion: view.version }, host);
    assert.equal(refused.status, 429, JSON.stringify(refused.body));
    assert.equal(refused.body?.errorCode, 'daily-cap');
    assert.equal(await coastExpRunsToday(host), 0, 'the host\'s run was given back');
    assert.equal(ok(await look(host)).party.status, 'forming');
    assert.equal(ok(await exp({ action: 'state' }, host)).run, null);
});

test('every member must pass the expedition\'s gates, and the coast door keeps out a player below level 75', async () => {
    const mate = `${host}-m`;
    await seed(host);
    await seed(mate, { level: 79 });
    const view = await formRoom([mate]);
    const refused = await exp({ action: 'start', expedition: 'relay-ford', infamy: [], partyId: view.id, expectedVersion: view.version }, host);
    assert.equal(refused.body?.errorCode, 'level-gate');
    assert.deepEqual(refused.body?.members, [mate]);
    const low = `${host}-low`;
    await seed(low, { level: 74 });
    assert.equal((await room({ action: 'create' }, low)).body?.errorCode, 'coast-gate');
    assert.equal((await room({ action: 'join', inviteCode: view.inviteCode }, low)).body?.errorCode, 'coast-gate');
});

test('a ready room is invite-only: the room code alone lets nobody in, and an invited player joins', async () => {
    const outsider = `${host}-o`;
    const mate = `${host}-m`;
    await seed(host);
    await seed(outsider);
    await seed(mate);
    const created = ok(await room({ action: 'create' }, host)).party;
    // A player who passes the coast door and holds the code, but was never invited.
    const refused = await room({ action: 'join', inviteCode: created.inviteCode }, outsider);
    assert.deepEqual([refused.status, refused.body?.errorCode], [403, 'invite-required'], JSON.stringify(refused.body));
    assert.equal(ok(await look(outsider)).party, null);
    assert.deepEqual(ok(await look(host)).party.members.map((member: { slug: string }) => member.slug), [host]);
    // The invited player gets in with the same request.
    const joined = await bringIn(mate, created);
    assert.deepEqual(joined.members.map((member: { slug: string }) => member.slug), [host, mate]);
});

test('the Rally Standard is the Broken Banner action: planted once, it lets the faction in without an invitation until the room is full', async () => {
    await seed(host, { coastPledge: { faction: 'banner', at: 1 } });
    const created = ok(await room({ action: 'create' }, host)).party;
    // The pledge alone is not the faction action.
    assert.equal((await room({ action: 'rally', partyId: created.id }, host)).body?.errorCode, 'no-clan');

    const planter = `${host}-b`;
    await bannerman(planter);
    await bringIn(planter, created);
    const planted = ok(await room({ action: 'rally', partyId: created.id }, planter));
    assert.deepEqual(planted.party.rally, { byName: planter, faction: 'banner' });
    // Planting again changes nothing.
    assert.deepEqual(ok(await room({ action: 'rally', partyId: created.id }, planter)).party.rally, { byName: planter, faction: 'banner' });

    // A Banner-pledged player sees the call and answers it with no invitation.
    const ally = `${host}-a`;
    await seed(ally, { coastPledge: { faction: 'banner', at: 1 } });
    const calls = ok(await look(ally)).rallies;
    assert.deepEqual(calls.map((call: { partyId: string }) => call.partyId), [created.id]);
    assert.equal(calls[0].byName, planter);
    // Another faction cannot answer, and sees no call.
    const stranger = `${host}-v`;
    await seed(stranger, { coastPledge: { faction: 'veil', at: 1 } });
    assert.deepEqual(ok(await look(stranger)).rallies, []);
    assert.equal((await room({ action: 'answer', partyId: created.id }, stranger)).body?.errorCode, 'not-pledged');

    const joined = ok(await room({ action: 'answer', partyId: created.id }, ally)).party;
    assert.equal(joined.members.length, 3);
    // Full: the call closes, and nobody else can answer it.
    const late = `${host}-late`;
    await seed(late, { coastPledge: { faction: 'banner', at: 1 } });
    assert.deepEqual(ok(await look(late)).rallies, []);
    assert.equal((await room({ action: 'answer', partyId: created.id }, late)).body?.errorCode, 'rally-closed');
});
