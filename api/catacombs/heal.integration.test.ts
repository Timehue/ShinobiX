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
async function call(handler: Handler, player: string, body: Record<string, unknown>) {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-heal-${requests += 1}`, ...body };
    await handler({ method: 'POST', body: input, query: input, headers: { 'x-player-name': player, 'x-player-token': issueToken(player) },
        socket: { remoteAddress: '127.0.0.41' } } as never, res as never);
    return output;
}
async function startedRun(members: Array<[string, string, number?]>) {
    for (const [name, profession, chakra] of members) await seed(name, profession, chakra);
    const names = members.map(([name]) => name);
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = (await call(party, name, { action: 'join', inviteCode: room.inviteCode })).body!.party;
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
