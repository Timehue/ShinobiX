/**
 * Owner ruling 2026-12-06: a Healer heals between fights, themselves or a
 * teammate in the same room, at 1 chakra per 5 HP. Chakra is the only limit
 * and does not come back during the run.
 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-heal-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, heal: Handler;
let runs: typeof import('./_run.js');
let fights: typeof import('./_boss-fight.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    heal = (await import('./heal.js')).default as unknown as Handler;
    runs = await import('./_run.js');
    fights = await import('./_boss-fight.js');
});

const MAX_HP = 12_000;
async function seed(name: string, profession: string, maxChakra = 1000) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 100, clan: 'Ember Court', hp: MAX_HP, maxHp: MAX_HP, chakra: maxChakra, maxChakra, stamina: 1000, maxStamina: 1000,
        specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [], profession, professionRank: 1,
        stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
    } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method: 'GET' | 'POST' = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-heal-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: '127.0.0.41' } } as never, res as never);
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
async function startedRun(members: Array<[string, string, number?]>) {
    for (const [name, profession, chakra] of members) await seed(name, profession, chakra);
    const names = members.map(([name]) => name);
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    const started = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    return started.body!.run as Record<string, any>;
}
const row = async (runId: string, slug: string) => (await runs.loadCatacombsMember(runId, slug))!;
const edit = (runId: string, slug: string, change: Record<string, unknown>) => runs.editCatacombsMember(runId, slug, (member) => ({ ...member, ...change }));

test('a Healer heals a teammate standing with them, for 1 chakra per 5 HP, and the chakra is gone for the run', async () => {
    const run = await startedRun([['heal-a1', 'healer'], ['heal-a2', 'vanguard']]);
    // Both stand where the run put them: the same tile of the first room.
    // Full health is the sealed fighter's, as a fight would seat them.
    const sealed = await fights.sealFighters(['heal-a2']);
    const full = Math.floor(Number((sealed as { squad: Array<{ character: Record<string, unknown> }> }).squad[0]!.character.maxHp));
    assert.ok(full > 2_000, `sealed full health ${full}`);
    await edit(run.id, 'heal-a2', { hp: full - 1_003 });

    const done = await call(heal, 'heal-a1', { runId: run.id, target: 'heal-a2' });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual(done.body!.heal, { target: 'heal-a2', restored: 1_003, cost: 201, chakraLeft: 799 });
    assert.equal((await row(run.id, 'heal-a2')).hp, undefined, 'full health is an absent hp');
    assert.equal((await row(run.id, 'heal-a1')).healChakraSpent, 201);
    assert.equal(done.body!.run.you.healChakraSpent, 201);
    assert.equal(done.body!.run.members.find((member: { slug: string }) => member.slug === 'heal-a2').hp, null);

    const again = await call(heal, 'heal-a1', { runId: run.id, target: 'heal-a2' });
    assert.equal(again.status, 409);
    assert.equal(again.body!.errorCode, 'full-health');
    assert.equal((await row(run.id, 'heal-a1')).healChakraSpent, 201, 'a refused heal spends nothing');
});

test('a Healer heals themselves, and only as far as their chakra reaches', async () => {
    const run = await startedRun([['heal-b1', 'healer', 100], ['heal-b2', 'vanguard']]);
    await edit(run.id, 'heal-b1', { hp: 2_000 });

    const done = await call(heal, 'heal-b1', { runId: run.id });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual(done.body!.heal, { target: 'heal-b1', restored: 500, cost: 100, chakraLeft: 0 });
    assert.equal((await row(run.id, 'heal-b1')).hp, 2_500);

    const dry = await call(heal, 'heal-b1', { runId: run.id });
    assert.equal(dry.status, 409);
    assert.equal(dry.body!.errorCode, 'no-chakra');
    assert.equal((await row(run.id, 'heal-b1')).hp, 2_500);
});

test('only a Healer heals, only a teammate in the same room, and never one in a fight', async () => {
    const run = await startedRun([['heal-c1', 'healer'], ['heal-c2', 'vanguard'], ['heal-c3', 'petTamer']]);
    await edit(run.id, 'heal-c1', { hp: 5_000 });
    await edit(run.id, 'heal-c2', { hp: 5_000 });

    const notHealer = await call(heal, 'heal-c2', { runId: run.id, target: 'heal-c1' });
    assert.equal(notHealer.status, 403);
    assert.equal(notHealer.body!.errorCode, 'not-healer');
    assert.equal((await row(run.id, 'heal-c1')).hp, 5_000);

    // On another floor: not in the same room.
    await edit(run.id, 'heal-c2', { floor: 2 });
    const far = await call(heal, 'heal-c1', { runId: run.id, target: 'heal-c2' });
    assert.equal(far.status, 409);
    assert.equal(far.body!.errorCode, 'not-in-room');

    // Back beside the Healer, but caught by a mob.
    await edit(run.id, 'heal-c2', { floor: 1, mobId: 'm1' });
    const busy = await call(heal, 'heal-c1', { runId: run.id, target: 'heal-c2' });
    assert.equal(busy.status, 409);
    assert.equal(busy.body!.errorCode, 'target-busy');
    assert.equal((await row(run.id, 'heal-c2')).hp, 5_000);
    assert.equal((await row(run.id, 'heal-c1')).healChakraSpent, undefined, 'nothing was spent on refused heals');

    const stranger = await call(heal, 'heal-c1', { runId: run.id, target: 'heal-a1' });
    assert.equal(stranger.status, 400);
    assert.equal(stranger.body!.errorCode, 'no-target');
});

test('a read-only quote offers half and full without charging, then pays the exact price for the chosen half', async () => {
    const run = await startedRun([['heal-d1', 'healer', 90_000], ['heal-d2', 'vanguard']]);
    const runId = run.id, target = 'heal-d2';
    await edit(runId, target, { hp: 101 });
    const before = [await row(runId, 'heal-d1'), await row(runId, target)];
    const quote = await call(heal, 'heal-d1', { runId, target }, 'GET');
    assert.equal(quote.status, 200, JSON.stringify(quote.body));
    const { hp, maxHp, chakraLeft, choices } = quote.body!;
    assert.deepEqual([await row(runId, 'heal-d1'), await row(runId, target)], before);
    const half = Math.ceil(maxHp / 2);
    assert.equal(hp, 101);
    assert.deepEqual(choices, [
        { percent: 50, restored: half, cost: Math.ceil(half / 5) },
        { percent: 100, restored: maxHp - hp, cost: Math.ceil((maxHp - hp) / 5) },
    ]);
    const selection = { runId, target, percent: 50, expectedChakra: chakraLeft, expectedHp: hp, expectedMaxHp: maxHp };
    const done = await call(heal, 'heal-d1', { ...selection, cost: 0, restored: 999_999 });
    assert.equal(done.status, 200);
    assert.deepEqual(done.body!.heal, { target, restored: half, cost: choices[0].cost, chakraLeft: chakraLeft - choices[0].cost });
    assert.equal((await row(runId, target)).hp, hp + half);
    assert.equal((await row(runId, target)).healChakraSpent, undefined);
    const repeat = await call(heal, 'heal-d1', selection);
    assert.equal(repeat.status, 409);
    assert.equal(repeat.body!.errorCode, 'heal-changed');
    const next = await call(heal, 'heal-d1', { runId, target }, 'GET');
    assert.deepEqual(next.body!.choices, [{ percent: 100, restored: maxHp - hp - half, cost: Math.ceil((maxHp - hp - half) / 5) }]);
    const topUp = await call(heal, 'heal-d1', { runId, target, percent: 100 });
    assert.equal(topUp.status, 200);
    assert.equal(topUp.body!.heal.restored, maxHp - hp - half);
    assert.equal((await row(runId, target)).hp, undefined);
    assert.equal((await row(runId, 'heal-d1')).healChakraSpent, choices[0].cost + next.body!.choices[0].cost);
});

test('half healing cannot double-spend a quote, exceed a wound or trust an invalid percentage', async () => {
    const run = await startedRun([['heal-e1', 'healer', 90_000], ['heal-e2', 'vanguard']]);
    const runId = run.id, name = 'heal-e1';
    await edit(runId, name, { hp: 741 });
    const quote = (await call(heal, name, { runId }, 'GET')).body!;
    for (const percent of [null, 0, 25, 99, 101, '50', [100]]) {
        const result = await call(heal, name, { runId, percent });
        assert.equal(result.status, 400);
        assert.equal(result.body!.errorCode, 'invalid-heal');
    }
    assert.equal((await row(runId, name)).healChakraSpent, undefined);
    const intent = { runId, percent: 50, expectedHp: quote.hp, expectedMaxHp: quote.maxHp, expectedChakra: quote.chakraLeft };
    const taps = await Promise.all([call(heal, name, intent), call(heal, name, intent)]);
    assert.deepEqual(taps.map(t => t.status).sort(), [200, 409]);
    const saved = await row(runId, name);
    assert.equal(saved.healChakraSpent, quote.choices[0].cost);
    assert.equal(saved.hp, 741 + Math.ceil(quote.maxHp / 2));
    await edit(runId, name, { hp: quote.maxHp - 3 });
    const small = await call(heal, name, { runId, percent: 50 });
    assert.equal(small.body!.heal.restored, 3);
    assert.equal(small.body!.heal.cost, 1);
    assert.equal((await row(runId, name)).hp, undefined);
});

test('an exhausted Healer sees the remaining affordable HP and a teammate outside their room cannot be previewed', async () => {
    const run = await startedRun([['heal-f1', 'healer', 7], ['heal-f2', 'vanguard']]);
    const runId = run.id;
    await edit(runId, 'heal-f2', { hp: 1, floor: 2 });
    const denied = await call(heal, 'heal-f1', { runId, target: 'heal-f2' }, 'GET');
    assert.equal(denied.status, 409);
    assert.equal(denied.body!.errorCode, 'not-in-room');
    await edit(runId, 'heal-f1', { hp: 1 });
    const quote = await call(heal, 'heal-f1', { runId }, 'GET');
    assert.deepEqual(quote.body!.choices, [{ percent: 100, restored: 35, cost: 7 }]);
    const healSelf = await call(heal, 'heal-f1', { runId, percent: 100 });
    assert.deepEqual(healSelf.body!.heal, { target: 'heal-f1', restored: 35, cost: 7, chakraLeft: 0 });
    assert.deepEqual((await call(heal, 'heal-f1', { runId }, 'GET')).body!.choices, []);
});

test('a refused write to the patient leaves their HP and the healer’s chakra unchanged', async () => {
    const { healCatacombsMember } = await import('./_heal.js');
    const { id } = await startedRun([['heal-g1', 'healer'], ['heal-g2', 'vanguard']]);
    await edit(id, 'heal-g2', { hp: 100 });
    const run = (await runs.loadCatacombsRun(id))!;
    const patientKey = runs.catacombsMemberKey(id, 'heal-g2');
    const before = await row(id, 'heal-g1');
    let tried = false;
    const refused: NonNullable<typeof kv.compareSetMany> = async ops => {
        tried = true;
        assert.ok(ops.some(op => op.op === 'cas' && op.key === patientKey));
        // Force only the patient's comparison to fail, after the payer sorts first.
        return kv.compareSetMany!(ops.map(op => op.key === patientKey ? { ...op, expected: null } : op));
    };
    const store = Object.create(kv, { compareSetMany: { value: refused } });
    const result = await healCatacombsMember(run, 'heal-g1', 'heal-g2', { kv: store }, { percent: 50 });
    assert.equal(tried, true);
    assert.equal(result.ok, false);
    assert.deepEqual(await row(id, 'heal-g1'), before);
    assert.equal((await row(id, 'heal-g2')).hp, 100);
});

test('two Healers treating the same wound pay for the accepted quote only', async () => {
    const { id: runId } = await startedRun([['heal-h1', 'healer', 90_000], ['heal-h2', 'healer', 90_000], ['heal-h3', 'vanguard']]);
    const target = 'heal-h3';
    await edit(runId, target, { hp: 1 });
    const quote = (await call(heal, 'heal-h1', { runId, target }, 'GET')).body!;
    const intent = { runId, target, percent: 50, expectedHp: quote.hp, expectedMaxHp: quote.maxHp, expectedChakra: quote.chakraLeft };
    const healers = ['heal-h1', 'heal-h2'];
    const replies = await Promise.all(healers.map(name => call(heal, name, intent)));
    assert.deepEqual(replies.map(t => t.status).sort(), [200, 409]);
    const costs = await Promise.all(healers.map(async name => (await row(runId, name)).healChakraSpent ?? 0));
    assert.equal(costs[0]! + costs[1]!, quote.choices[0].cost);
    assert.equal((await row(runId, target)).hp, 1 + quote.choices[0].restored);
});
