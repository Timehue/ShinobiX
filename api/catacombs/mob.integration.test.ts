import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-mob-test';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, step: Handler, boss: Handler, mob: Handler, leave: Handler;
let tower: typeof import('../towers/_tower-store.js');
let runs: typeof import('./_run.js');
let fights: typeof import('./_mob-fight.js');
let shared: typeof import('../../shared/catacombs-mobs.js');
let cardKey: typeof import('../card-clash/_ai-reward.js').cardClashAiTokenKey;
let petKey: typeof import('../pet/_showdown-admission.js').showdownAdmissionKey;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    step = (await import('./step.js')).default as unknown as Handler;
    boss = (await import('./boss.js')).default as unknown as Handler;
    mob = (await import('./mob.js')).default as unknown as Handler;
    leave = (await import('./leave.js')).default as unknown as Handler;
    tower = await import('../towers/_tower-store.js');
    runs = await import('./_run.js');
    fights = await import('./_mob-fight.js');
    shared = await import('../../shared/catacombs-mobs.js');
    cardKey = (await import('../card-clash/_ai-reward.js')).cardClashAiTokenKey;
    petKey = (await import('../pet/_showdown-admission.js')).showdownAdmissionKey;
});

const SAVE_HP = 9_000;
const pet = (id: string) => ({
    id, name: `Pet ${id}`, element: 'Fire', role: 'assassin', rarity: 'rare', level: 40,
    hp: 900, attack: 140, defense: 90, speed: 110, jutsus: [{ name: 'Ember Bite', power: 90, kind: 'damage' }],
});
async function seed(name: string, pets = 0) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 100, clan: 'Ember Court', hp: SAVE_HP, maxHp: 12_000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        specialty: 'Taijutsu', inventory: [], ryo: 0, unspentStats: 0, spentStats: {}, examsPassed: [],
        stats: { strength: 1000, speed: 1000, taijutsuOffense: 2500, taijutsuDefense: 2500 },
        ...(pets ? { pets: Array.from({ length: pets }, (_, index) => pet(`p${index + 1}`)), activePetId: 'p1' } : {}),
    } });
}
let requests = 0;
async function call(handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: player, requestId: `catacombs-mob-${requests += 1}`, ...body };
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
/** A started run for these players (already seeded), led by the first. */
async function startedRun(names: string[]) {
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    const started = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    return started.body!.run as Record<string, any>;
}
async function place(runId: string, slug: string, tile: number, width: number) {
    const key = runs.catacombsMemberKey(runId, slug);
    const row = (await kv.get<Record<string, unknown>>(key))!;
    await kv.set(key, { ...row, floor: 1, x: tile % width, y: Math.floor(tile / width) });
}
/** Stand the member where a floor-1 mob of this kind is walking and let it catch them. */
async function meet(runId: string, slug: string, kind: string, skip: string[] = []) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
        const stored = (await runs.loadCatacombsRun(runId))!;
        const floor = stored.floors['1']!;
        const free = stored.mobs!.specs['1']!.filter((candidate) => candidate.kind === kind && !skip.includes(candidate.id) && !stored.mobs!.state[candidate.id]);
        assert.ok(free.length, `floor 1 holds a free ${kind} mob`);
        // The way in is safe ground: a mob walking over it catches nobody, so wait for it to walk on.
        const spec = free.find((candidate) => shared.catacombsMobTile(candidate, Date.now() - stored.startedAt) !== floor.spawn.y * floor.width + floor.spawn.x);
        if (spec) {
            await place(runId, slug, shared.catacombsMobTile(spec, Date.now() - stored.startedAt), floor.width);
            const reply = await call(mob, slug, { runId, action: 'meet', mobId: spec.id });
            assert.equal(reply.status, 200, JSON.stringify(reply.body));
            if (reply.body!.mobId === spec.id) return { spec, run: reply.body!.run as Record<string, any> };
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return assert.fail('the mob never caught the member');
}
const wake = async (runId: string, slug: string) => runs.editCatacombsMember(runId, slug, (member) => ({ ...member, knockedOutUntil: Date.now() - 1 }));

test('a run starts with its mobs walking, and a mob that catches a member holds them until a won fight kills it', async () => {
    const names = ['mob-a1', 'mob-a2'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    assert.equal(run.mobs.length, 5 * shared.CATACOMBS_MOBS_PER_FLOOR);
    assert.ok(run.mobs.every((entry: Record<string, unknown>) => entry.tile === null && entry.by === null && entry.chase === null && Array.isArray(entry.path)));
    assert.deepEqual([run.you.mobId, run.you.mobFight, run.you.mobKills, run.you.points], [null, null, 0, 0]);
    // A mob nowhere near is not met.
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body?.errorCode, 'no-mob');

    const { spec, run: caught } = await meet(run.id, names[0]!, 'combat');
    const mine = caught.mobs.find((entry: Record<string, unknown>) => entry.id === spec.id);
    assert.equal(mine.by, names[0]);
    assert.ok(spec.path.includes(mine.tile), 'it stopped on its road');
    assert.equal(caught.you.mobId, spec.id);
    // Held: no walking, no boss call; and the mob is theirs alone.
    const { x, y } = caught.you;
    assert.equal((await call(step, names[0]!, { runId: run.id, floor: 1, fromX: x, fromY: y, toX: x + 1, toY: y })).body?.errorCode, 'mob-fight');
    assert.equal((await call(boss, names[0]!, { runId: run.id, action: 'call' })).body?.errorCode, 'mob-fight');
    await place(run.id, names[1]!, mine.tile, (await runs.loadCatacombsRun(run.id))!.floors['1']!.width);
    assert.equal((await call(mob, names[1]!, { runId: run.id, action: 'meet', mobId: spec.id })).body?.mobId, null);
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'pending');

    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, hp: 6_000 }));
    const fought = await call(mob, names[0]!, { runId: run.id, action: 'fight' });
    assert.equal(fought.status, 200, JSON.stringify(fought.body));
    const fight = fought.body!.fight;
    assert.deepEqual([fight.mobId, fight.kind, fight.name], [spec.id, 'combat', shared.CATACOMBS_MOB_LOOKS[spec.look]!.name]);
    assert.match(fight.id, /^catab-[a-f0-9]{32}$/);
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body?.fight.id, fight.id, 'asking again returns the same fight');
    assert.deepEqual(fought.body!.run.you.mobFight, { kind: 'combat', id: fight.id });

    const session = (await tower.readSession(fight.id))!;
    assert.deepEqual(session.catacombs, { runId: run.id, floor: 1, mobId: spec.id });
    const enemies = session.actors.filter((actor) => actor.side === 'enemy');
    assert.ok(enemies.length >= 1 && enemies.length <= 3, 'one to three of them');
    assert.equal(enemies.length, (await runs.loadCatacombsRun(run.id))!.mobs!.state[spec.id]!.fight!.count);
    const level = Number(enemies[0]!.character.level);
    assert.ok(level >= 95 && level <= 100, `the mob is within five levels of a level-100 fighter (got ${level})`);
    const me = session.actors.find((actor) => actor.ownerSlug === names[0])!;
    assert.equal(me.hp, 6_000, 'health carries in from the run');
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'pending');

    await tower.writeSession({ ...session, status: 'done', winner: 'squad',
        actors: session.actors.map((actor) => actor.ownerSlug === names[0] ? { ...actor, hp: 3_333 } : actor) });
    // The member's ordinary poll writes the result back.
    const after = (await call(state, names[0]!, {}, 'GET')).body!.run;
    assert.deepEqual([after.you.mobId, after.you.mobFight, after.you.mobKills, after.you.hp, after.you.knockedOutUntil, after.you.points], [null, null, 1, 3_333, null, 3]);
    assert.equal(after.mobs.some((entry: Record<string, unknown>) => entry.id === spec.id), false, 'a beaten mob is gone');
    const mate = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.equal(mate.mobs.some((entry: Record<string, unknown>) => entry.id === spec.id), false, 'for the whole party');
    assert.equal(mate.you.mobKills, 0);
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'none');
    // Five minutes on, it walks its road again.
    await runs.editCatacombsRun(run.id, (current) => ({ run: { ...current, mobs: { ...current.mobs!, state: { ...current.mobs!.state,
        [spec.id]: { ...current.mobs!.state[spec.id]!, defeatedAt: Date.now() - shared.CATACOMBS_MOB_RESPAWN_MS - 1 } } } }, value: null }));
    const back = (await call(state, names[1]!, {}, 'GET')).body!.run.mobs.find((entry: Record<string, unknown>) => entry.id === spec.id);
    assert.deepEqual([back.by, back.tile], [null, null]);
    const save = await kv.get<{ character: { hp: number; hospitalUntil?: number } }>(`save:${names[0]}`);
    assert.deepEqual([save!.character.hp, save!.character.hospitalUntil], [SAVE_HP, undefined], 'the save was never the fight\'s to change');
});

test('a card mob is a Chronicle duel the server decides: a loss knocks the member out, a draw lets both walk away', async () => {
    const names = ['mob-b1', 'mob-b2'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    const floor = (await runs.loadCatacombsRun(run.id))!.floors['1']!;

    const { spec } = await meet(run.id, names[0]!, 'card');
    const fight = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    assert.equal(fight.kind, 'card');
    const match = (await kv.get<Record<string, any>>(cardKey(fight.id)))!;
    assert.deepEqual([match.playerName, match.settlementMode, match.status, match.catacombsMob], [names[0], 'external', 'active', { runId: run.id, mobId: spec.id }]);
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'pending');

    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, points: 101 }));
    await kv.set(cardKey(fight.id), { ...match, status: 'done', winner: 'opponent', settledAt: Date.now() });
    const lost = await call(mob, names[0]!, { runId: run.id, action: 'settle' });
    assert.equal(lost.body?.outcome, 'lost');
    const you = lost.body!.run.you;
    const stairs = floor.ups[0]!;
    assert.deepEqual([you.x, you.y, you.mobId, you.mobKills, you.hp, you.points], [stairs % floor.width, Math.floor(stairs / floor.width), null, 0, null, 76]);
    assert.ok(you.knockedOutUntil > Date.now() + 50_000, 'out for a minute');
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.knockouts, 1);
    const back = lost.body!.run.mobs.find((entry: Record<string, unknown>) => entry.id === spec.id);
    assert.deepEqual([back.by, back.tile], [null, null], 'the mob walks its road again');
    // Knocked out, nothing catches them.
    await place(run.id, names[0]!, shared.catacombsMobTile(spec, Date.now() - run.startedAt), floor.width);
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'meet', mobId: spec.id })).body?.mobId, null);

    await wake(run.id, names[0]!);
    const again = await meet(run.id, names[0]!, 'card');
    const second = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    assert.notEqual(second.id, fight.id, 'a new meeting is a new duel');
    await kv.set(cardKey(second.id), { ...(await kv.get<Record<string, any>>(cardKey(second.id)))!, status: 'done', winner: 'draw', settledAt: Date.now() });
    const drawn = await call(mob, names[0]!, { runId: run.id, action: 'settle' });
    assert.equal(drawn.body?.outcome, 'draw');
    assert.deepEqual([drawn.body!.run.you.mobId, drawn.body!.run.you.knockedOutUntil, drawn.body!.run.you.mobKills], [null, null, 0]);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.knockouts, 1);
    assert.ok(drawn.body!.run.mobs.some((entry: Record<string, unknown>) => entry.id === again.spec.id));
    // A duel that belongs to someone else's mob is never read as this one's result.
    const third = await meet(run.id, names[0]!, 'card');
    const forged = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    await kv.set(cardKey(forged.id), { ...(await kv.get<Record<string, any>>(cardKey(forged.id)))!, status: 'done', winner: 'player', settledAt: Date.now(),
        catacombsMob: { runId: run.id, mobId: 'someone-else' } });
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'pending');
    assert.ok(third.spec.id);
});

test('a pet mob is a Showdown with two leading and two on the bench; without four companions it is fought as combat', async () => {
    const names = ['mob-c1', 'mob-c2'];
    await seed(names[0]!, 4);
    await seed(names[1]!, 3);
    const run = await startedRun(names);

    const { spec } = await meet(run.id, names[0]!, 'pet');
    const fight = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    assert.equal(fight.kind, 'pet');
    const session = (await kv.get<Record<string, any>>(petKey(names[0]!, fight.id)))!;
    assert.deepEqual([session.playerName, session.format, session.rewardEligible, session.finished], [names[0], '2v2', false, false]);
    for (const side of [session.player, session.enemy]) {
        assert.deepEqual(side.map((entry: { benched: boolean }) => entry.benched), [false, false, true, true], 'two lead, two wait on the bench');
    }
    assert.equal(session.player[0].id.endsWith('p1'), true, 'the active companion leads');
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'pending');
    await kv.set(petKey(names[0]!, fight.id), { ...session, finished: true, outcome: 'win' });
    const won = await call(mob, names[0]!, { runId: run.id, action: 'settle' });
    assert.equal(won.body?.outcome, 'won');
    assert.deepEqual([won.body!.run.you.mobKills, won.body!.run.you.mobId, won.body!.run.you.hp], [1, null, null]);
    assert.equal(won.body!.run.mobs.some((entry: Record<string, unknown>) => entry.id === spec.id), false);

    // Three companions are not a ranked team: the same kind of mob is a combat fight for this member.
    const other = (await runs.loadCatacombsRun(run.id))!.mobs!.specs['2']!.find((candidate) => candidate.kind === 'pet')!;
    const floor2 = (await runs.loadCatacombsRun(run.id))!.floors['2']!;
    let caught: string | null = null;
    for (let attempt = 0; attempt < 10 && !caught; attempt += 1) {
        const tile = shared.catacombsMobTile(other, Date.now() - run.startedAt);
        const key = runs.catacombsMemberKey(run.id, names[1]!);
        await kv.set(key, { ...(await kv.get<Record<string, unknown>>(key))!, floor: 2, x: tile % floor2.width, y: Math.floor(tile / floor2.width) });
        caught = (await call(mob, names[1]!, { runId: run.id, action: 'meet', mobId: other.id })).body?.mobId ?? null;
    }
    assert.equal(caught, other.id);
    const fallback = (await call(mob, names[1]!, { runId: run.id, action: 'fight' })).body!.fight;
    assert.deepEqual([fallback.kind, fallback.name], ['combat', shared.CATACOMBS_MOB_LOOKS[other.look]!.name]);
    assert.equal((await tower.readSession(fallback.id))!.catacombs!.mobId, other.id);
});

test('a conceded pet battle, or a mob nobody fights, ends as a loss once the grace has passed', async () => {
    const names = ['mob-d1', 'mob-d2'];
    await seed(names[0]!, 4);
    await seed(names[1]!);
    const run = await startedRun(names);
    const age = (mobId: string) => runs.editCatacombsRun(run.id, (current) => {
        const held = current.mobs!.state[mobId]!;
        const past = Date.now() - fights.CATACOMBS_MOB_FIGHT_GRACE_MS - 1;
        return { run: { ...current, mobs: { ...current.mobs!, state: { ...current.mobs!.state,
            [mobId]: { ...held, engagedAt: past, ...(held.fight ? { fight: { ...held.fight, startedAt: past } } : {}) } } } }, value: null };
    });

    const { spec } = await meet(run.id, names[0]!, 'pet');
    const fight = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    await kv.del(petKey(names[0]!, fight.id));   // the Showdown endpoint deletes a conceded bout
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'pending');
    await age(spec.id);
    assert.equal((await call(mob, names[0]!, { runId: run.id, action: 'settle' })).body?.outcome, 'lost');

    const idle = await meet(run.id, names[1]!, 'combat');
    assert.equal((await call(state, names[1]!, {}, 'GET')).body!.run.you.mobId, idle.spec.id, 'held while the mob waits');
    await age(idle.spec.id);
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run;
    assert.equal(seen.you.mobId, null);
    assert.ok(seen.you.knockedOutUntil > Date.now());
});

test('a step that ends beside a walking mob is caught by it', async () => {
    const names = ['mob-e1', 'mob-e2'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const open = (tile: number) => tile >= 0 && tile < floor.walkable.length && floor.walkable[tile] === '1';
    const beside = (tile: number) => [tile - floor.width, tile + floor.width, tile % floor.width ? tile - 1 : -1, tile % floor.width < floor.width - 1 ? tile + 1 : -1].filter(open);
    let caught: string | undefined;
    for (let attempt = 0; attempt < 12 && !caught; attempt += 1) {
        const spec = stored.mobs!.specs['1']![attempt % stored.mobs!.specs['1']!.length]!;
        const at = shared.catacombsMobTile(spec, Date.now() - stored.startedAt);
        // Stand two tiles from the mob and step to the tile beside it.
        const next = beside(at).find((tile) => beside(tile).some((from) => from !== at && !shared.catacombsTilesTouch(from, at, floor.width)));
        if (next === undefined) continue;
        const from = beside(next).find((tile) => tile !== at && !shared.catacombsTilesTouch(tile, at, floor.width))!;
        await place(run.id, names[0]!, from, floor.width);
        const reply = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: from % floor.width, fromY: Math.floor(from / floor.width),
            toX: next % floor.width, toY: Math.floor(next / floor.width) });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        caught = reply.body!.mobId;
    }
    assert.ok(caught, 'a mob caught the member on a step');
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.mobId, caught);
    assert.equal((await runs.loadCatacombsRun(run.id))!.mobs!.state[caught!]!.by, names[0]);
});

test('a member standing at the way in cannot be caught or chased, and a mob already after them turns back', async () => {
    const names = ['mob-s1', 'mob-s2'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const entrance = floor.spawn.y * floor.width + floor.spawn.x;
    const beside = [entrance - floor.width, entrance + floor.width, entrance - 1, entrance + 1].find((tile) => floor.walkable[tile] === '1')!;
    const [first, second] = stored.mobs!.specs['1']!;
    assert.ok(first && second && beside !== undefined, 'floor 1 holds two mobs and an open tile beside the way in');
    const chasing = async (mobId: string, slug: string, tile: number) => kv.set(runs.catacombsRunKey(run.id), {
        ...(await runs.loadCatacombsRun(run.id))!, mobs: { specs: stored.mobs!.specs, state: { [mobId]: { chase: { slug, tile, at: Date.now() - 500 } } } } });

    // The members start on the way in. A mob that reached the tile beside one would catch anywhere else; here it turns back.
    assert.deepEqual({ x: (await runs.loadCatacombsMember(run.id, names[0]!))!.x, y: (await runs.loadCatacombsMember(run.id, names[0]!))!.y }, floor.spawn);
    await chasing(first.id, names[0]!, beside);
    const met = await call(mob, names[0]!, { runId: run.id, action: 'meet', mobId: first.id });
    assert.equal(met.status, 200, JSON.stringify(met.body));
    assert.equal(met.body!.mobId, null);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.mobId, undefined);
    let state = (await runs.loadCatacombsRun(run.id))!.mobs!.state[first.id]!;
    assert.equal(state.by, undefined);
    assert.equal(state.chase, undefined, 'the chase is over');
    assert.ok(state.back, 'the mob walks back to its road');

    // The check a step makes finds nothing either, whatever the mobs are doing.
    await kv.set(runs.catacombsRunKey(run.id), { ...(await runs.loadCatacombsRun(run.id))!, mobs: { specs: stored.mobs!.specs, state: {} } });
    assert.deepEqual(await fights.engageCatacombsMob((await runs.loadCatacombsRun(run.id))!, names[0]!, null), { mobId: null, changed: false });
    // A step that ends on the way in, with a mob right behind, is not caught.
    await place(run.id, names[0]!, beside, floor.width);
    await chasing(first.id, names[0]!, entrance);
    const home = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: beside % floor.width, fromY: Math.floor(beside / floor.width), toX: floor.spawn.x, toY: floor.spawn.y });
    assert.equal(home.status, 200, JSON.stringify(home.body));
    assert.equal(home.body!.mobId, undefined);
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.mobId, undefined);

    // One tile off the way in, the same mob catches them.
    await place(run.id, names[1]!, beside, floor.width);
    await chasing(second.id, names[1]!, entrance);
    const caught = await call(mob, names[1]!, { runId: run.id, action: 'meet', mobId: second.id });
    assert.equal(caught.body!.mobId, second.id);
    state = (await runs.loadCatacombsRun(run.id))!.mobs!.state[second.id]!;
    assert.equal(state.by, names[1]);
});

test('a teammate in the same room joins a combat mob fight, and both are paid for the win', async () => {
    const names = ['mob-f1', 'mob-f2'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const rooms = shared.catacombsRoomIds(stored.seed, 1, stored.floorDepth);
    // The teammate starts on another floor, so the mob does not pull them in when it catches the first member.
    const mateKey = runs.catacombsMemberKey(run.id, names[1]!);
    await kv.set(mateKey, { ...(await kv.get<Record<string, unknown>>(mateKey))!, floor: 2 });
    const { spec } = await meet(run.id, names[0]!, 'combat');
    // Stand the mob inside a room: a tile of its road that is in one, or any room tile when its road
    // runs through corridors only. (In a corridor nobody shares a room with it, which failed this test on CI.)
    const tile = spec.path.find((at) => rooms[at]! >= 0) ?? rooms.findIndex((room, index) => room >= 0 && floor.walkable[index] === '1');
    await runs.editCatacombsRun(run.id, (current) => ({ run: { ...current, mobs: { ...current.mobs!, state: { ...current.mobs!.state,
        [spec.id]: { ...current.mobs!.state[spec.id]!, tile } } } }, value: null }));
    const elsewhere = rooms.findIndex((room, index) => room >= 0 && room !== rooms[tile] && floor.walkable[index] === '1');
    await place(run.id, names[1]!, elsewhere, floor.width);
    assert.equal((await call(mob, names[1]!, { runId: run.id, action: 'join', mobId: spec.id })).body?.errorCode, 'not-in-room');
    const near = rooms.findIndex((room, index) => room === rooms[tile] && index !== tile && floor.walkable[index] === '1');
    await place(run.id, names[1]!, near, floor.width);
    const joined = await call(mob, names[1]!, { runId: run.id, action: 'join', mobId: spec.id });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    assert.equal(joined.body!.run.you.mobId, spec.id);
    assert.deepEqual(joined.body!.run.mobs.find((entry: Record<string, unknown>) => entry.id === spec.id).joined, names);
    // A card mob cannot be joined.
    const card = stored.mobs!.specs['1']!.find((candidate) => candidate.kind === 'card')!;
    assert.equal((await call(mob, names[1]!, { runId: run.id, action: 'join', mobId: card.id })).body?.errorCode, 'mob-fight');

    const fight = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    assert.equal((await call(mob, names[1]!, { runId: run.id, action: 'fight' })).body?.fight.id, fight.id, 'the joiner is handed the same fight');
    assert.equal((await call(mob, names[1]!, { runId: run.id, action: 'join', mobId: spec.id })).body?.errorCode, 'mob-fight');
    const session = (await tower.readSession(fight.id))!;
    assert.deepEqual(session.actors.filter((actor) => actor.side === 'squad' && !actor.ai).map((actor) => actor.ownerSlug), names);
    await tower.writeSession({ ...session, status: 'done', winner: 'squad' });
    assert.equal((await call(mob, names[1]!, { runId: run.id, action: 'settle' })).body?.outcome, 'won');
    for (const name of names) {
        const row = (await runs.loadCatacombsMember(run.id, name))!;
        assert.deepEqual([row.mobId, row.mobKills, row.points], [undefined, 1, 3], name);
    }
});

test('a combat mob that catches a member pulls in the teammates standing in the same room, and no one else', async () => {
    const names = ['mob-p1', 'mob-p2', 'mob-p3'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const rooms = shared.catacombsRoomIds(stored.seed, 1, stored.floorDepth);
    let caught: { id: string } | null = null;
    for (let attempt = 0; attempt < 40 && !caught; attempt += 1) {
        const at = Date.now() - stored.startedAt;
        // A combat mob that is inside a room right now.
        const spec = stored.mobs!.specs['1']!.find((candidate) => candidate.kind === 'combat' && rooms[shared.catacombsMobTile(candidate, at)]! >= 0);
        if (!spec) { await new Promise((resolve) => setTimeout(resolve, 150)); continue; }
        const tile = shared.catacombsMobTile(spec, at);
        const near = rooms.findIndex((room, index) => room === rooms[tile] && index !== tile && floor.walkable[index] === '1');
        const far = rooms.findIndex((room, index) => room >= 0 && room !== rooms[tile] && floor.walkable[index] === '1');
        await place(run.id, names[1]!, near, floor.width);
        await place(run.id, names[2]!, far, floor.width);
        await place(run.id, names[0]!, tile, floor.width);
        const reply = await call(mob, names[0]!, { runId: run.id, action: 'meet', mobId: spec.id });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        if (reply.body!.mobId === spec.id) caught = spec;
    }
    assert.ok(caught, 'a combat mob caught the member inside a room');
    const state = (await runs.loadCatacombsRun(run.id))!.mobs!.state[caught.id]!;
    assert.deepEqual(state.joined, [names[0], names[1]], 'the teammate in the room is in the fight; the one elsewhere is not');
    assert.equal((await runs.loadCatacombsMember(run.id, names[1]!))!.mobId, caught.id, 'the pulled teammate is held');
    assert.equal((await runs.loadCatacombsMember(run.id, names[2]!))!.mobId, undefined);

    const fight = (await call(mob, names[0]!, { runId: run.id, action: 'fight' })).body!.fight;
    const session = (await tower.readSession(fight.id))!;
    assert.deepEqual(session.actors.filter((actor) => actor.side === 'squad' && !actor.ai).map((actor) => actor.ownerSlug), [names[0], names[1]]);
});

test('a mob that shares a member\'s room chases them, and catches them when it arrives', async () => {
    const names = ['mob-g1', 'mob-g2'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    const stored = (await runs.loadCatacombsRun(run.id))!;
    const floor = stored.floors['1']!;
    const rooms = shared.catacombsRoomIds(stored.seed, 1, stored.floorDepth);
    const far = (a: number, b: number) => Math.abs(a % floor.width - b % floor.width) + Math.abs(Math.floor(a / floor.width) - Math.floor(b / floor.width));
    let chased: string | undefined;
    for (let attempt = 0; attempt < 40 && !chased; attempt += 1) {
        const spec = stored.mobs!.specs['1']![attempt % 4]!;
        const at = shared.catacombsMobTile(spec, Date.now() - stored.startedAt);
        const inRoom = rooms.map((room, index) => room === rooms[at] && room >= 0 && far(index, at) >= 3 ? index : -1).filter((index) => index >= 0);
        const to = inRoom.find((tile) => inRoom.includes(tile + 1) && tile % floor.width < floor.width - 1);
        if (to === undefined) { await new Promise((resolve) => setTimeout(resolve, 150)); continue; }
        await place(run.id, names[0]!, to + 1, floor.width);
        const reply = await call(step, names[0]!, { runId: run.id, floor: 1, fromX: (to + 1) % floor.width, fromY: Math.floor((to + 1) / floor.width),
            toX: to % floor.width, toY: Math.floor(to / floor.width) });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        if (reply.body!.mobs && !reply.body!.mobId) chased = spec.id;
        // A mob that was closer than it looked caught them instead: let them go and try again.
        else if (reply.body!.mobId) {
            const held = reply.body!.mobId as string;
            await runs.editCatacombsRun(run.id, (current) => { const state = { ...current.mobs!.state }; delete state[held]; return { run: { ...current, mobs: { ...current.mobs!, state } }, value: null }; });
            await runs.editCatacombsMember(run.id, names[0]!, ({ mobId: _held, ...free }) => free);
        }
    }
    assert.ok(chased, 'a mob in the room set off after the member');
    const seen = (await call(state, names[1]!, {}, 'GET')).body!.run.mobs.find((entry: Record<string, any>) => entry.chase?.slug === names[0]);
    assert.ok(seen, 'the party is shown the chase');
    assert.equal((await runs.loadCatacombsMember(run.id, names[0]!))!.mobId, undefined, 'not caught yet');
    // Time passes: every chasing mob has had long enough to arrive.
    await runs.editCatacombsRun(run.id, (current) => ({ run: { ...current, mobs: { ...current.mobs!, state: Object.fromEntries(Object.entries(current.mobs!.state)
        .map(([id, held]) => [id, held.chase ? { ...held, chase: { ...held.chase, at: Date.now() - 15_000 } } : held])) } }, value: null }));
    const caught = await call(mob, names[0]!, { runId: run.id, action: 'meet', mobId: seen.id });
    assert.equal(caught.body?.mobId, seen.id);
    assert.equal(caught.body!.run.you.mobId, seen.id);
});

test('a run that ends pays a shard for every ten points to members who stayed, once, and nothing to one who left', async () => {
    const names = ['mob-h1', 'mob-h2', 'mob-h3'];
    for (const name of names) await seed(name);
    const run = await startedRun(names);
    await runs.editCatacombsMember(run.id, names[0]!, (member) => ({ ...member, points: 57 }));
    await runs.editCatacombsMember(run.id, names[1]!, (member) => ({ ...member, points: 9 }));
    await runs.editCatacombsMember(run.id, names[2]!, (member) => ({ ...member, points: 300 }));
    // The third member is caught by a mob and then leaves: the mob walks on, and they are paid nothing.
    const { spec } = await meet(run.id, names[2]!, 'combat');
    const fight = (await call(mob, names[2]!, { runId: run.id, action: 'fight' })).body!.fight;
    assert.equal((await call(leave, names[2]!, { runId: run.id })).status, 200);
    assert.equal((await runs.loadCatacombsRun(run.id))!.mobs!.state[spec.id], undefined, 'the mob is free again');
    assert.equal((await runs.loadCatacombsMember(run.id, names[2]!))!.mobId, undefined);
    assert.equal(await kv.get(`battle-lock:${names[2]}`), null, `no battle lease is left behind (${fight.id})`);

    // The 30 minutes are up.
    await kv.set(runs.catacombsRunKey(run.id), { ...(await runs.loadCatacombsRun(run.id))!, endsAt: Date.now() - 1 });
    const ended = await call(state, names[0]!, {}, 'GET');
    assert.equal(ended.body!.run.status, 'settled');
    assert.deepEqual([ended.body!.run.you.points, ended.body!.run.you.paid], [57, 5]);
    assert.equal(ended.body!.character.hollowShards, 5, 'the reply carries the paid save');
    assert.ok(Number.isSafeInteger(ended.body!._saveVersion));
    const save = async (name: string) => (await kv.get<{ character: Record<string, any> }>(`save:${name}`))!.character;
    assert.equal((await save(names[0]!)).hollowShards, 5);
    assert.equal((await save(names[0]!)).serverSettlementReceipts.length, 1);
    assert.equal((await save(names[1]!)).hollowShards ?? 0, 0, 'nine points are not a shard');
    assert.equal((await save(names[2]!)).hollowShards ?? 0, 0, 'leaving early pays nothing');
    // The run is no longer anyone's active run, so the browser names it to read how it ended.
    assert.equal((await call(state, names[1]!, {}, 'GET')).body!.run, null);
    const again = await call(state, names[1]!, { runId: run.id }, 'GET');
    assert.deepEqual([again.body!.run.status, again.body!.run.you.paid, again.body!.character], ['settled', 0, undefined]);
    assert.deepEqual(again.body!.run.members.map((member: Record<string, unknown>) => [member.slug, member.points, member.left]),
        [[names[0], 57, false], [names[1], 9, false], [names[2], 300, true]]);
    // Paying again pays nothing more.
    const payout = await import('./_payout.js');
    const settled = (await runs.loadCatacombsRun(run.id))!;
    await runs.editCatacombsMember(run.id, names[0]!, (member) => { const { paid: _paid, ...unpaid } = member; return unpaid; });
    assert.deepEqual(await payout.payCatacombsMember(settled, names[0]!), { points: 57, shards: 5, left: false });
    assert.equal((await save(names[0]!)).hollowShards, 5, 'the receipt in the save stops a second credit');
    await seed('mob-h9');
    assert.equal((await call(state, 'mob-h9', { runId: run.id }, 'GET')).body!.run, null, 'a stranger cannot read the run');
});

test('a party with a member in hospital cannot enter', async () => {
    const names = ['mob-j1', 'mob-j2'];
    for (const name of names) await seed(name);
    const save = (await kv.get<{ character: Record<string, unknown> }>(`save:${names[1]}`))!;
    await kv.set(`save:${names[1]}`, { ...save, character: { ...save.character, hospitalized: true } });
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    room = await bringIn(names[0]!, names[1]!, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    const refused = await call(start, names[0]!, { partyId: room.id, expectedVersion: room.version });
    assert.deepEqual([refused.status, refused.body?.errorCode, refused.body?.members], [409, 'hospitalized', [names[1]]]);
});
