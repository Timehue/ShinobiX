import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { createFirstPactProgress, normalizeFirstPactProgress } from '../../shared/first-pact-contract.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'pet-sanctuary-traveling-memory-only';
delete process.env.SESSION_SECRET;

/*
 * A stored companion can travel in the First Pact, so releasing one for good has
 * to wait until it is home. Moving it to and from the Sanctuary stays free: it is
 * the player's own companion in either place.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Reply = { status: number; body: Record<string, any> };
type Pet = Record<string, any>;

let kv: typeof import('../_storage.js').kv;
let createOwnedPet: typeof import('./_owned-pet.js').createOwnedPet;
let sanctuary: typeof import('./_sanctuary.js');
let transfer: Handler;

const PLAYER = 'travelingtamer';
const STATE = 'first-pact:' + PLAYER;
const own = (pet: Pet) => 'owned:' + pet.id;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ createOwnedPet } = await import('./_owned-pet.js'));
    sanctuary = await import('./_sanctuary.js');
    transfer = (await import('./sanctuary-transfer.js')).default as unknown as Handler;
});
beforeEach(async () => { for (const key of await kv.keys('*')) await kv.del(key); });

async function call(handler: Handler, body: Record<string, unknown>): Promise<Reply> {
    const output: Reply = { status: 200, body: {} };
    const res = {
        setHeader() { return res; },
        status(n: number) { output.status = n; return res; },
        json(payload: Record<string, any>) { output.body = payload; return res; },
        end() { return res; },
    };
    await handler({
        method: 'POST', body: { playerName: PLAYER, ...body }, query: {},
        headers: { 'x-admin-password': process.env.ADMIN_PASSWORD }, socket: { remoteAddress: '127.0.0.94' },
    } as never, res as never);
    return output;
}
const move = (pet: Pet, action: 'to-sanctuary' | 'to-roster' | 'release') => call(transfer, { petId: pet.id, action });

const make = (template: string, patch: Pet = {}): Pet => ({ ...createOwnedPet(template, { origin: 'wild' }), ...patch });
/** A player carrying one companion, with two more in the Sanctuary. */
async function setUp(options: { party?: (pets: Pet[]) => string[]; journey?: Partial<JourneyProgress> | null } = {}) {
    const home = make('standard-0'), first = make('rare-24', { nickname: 'Moss' }), second = make('rare-10');
    await kv.set('save:' + PLAYER, { _saveVersion: 1, character: { name: PLAYER, level: 50, ryo: 0, pets: [home] } });
    await sanctuary.storePetInSanctuary(PLAYER, first, 'wild', 1);
    await sanctuary.storePetInSanctuary(PLAYER, second, 'wild', 2);
    if (options.journey !== null) {
        const party = options.party?.([home, first, second]) ?? [own(home)];
        await kv.set(STATE, { ...createFirstPactProgress(), journey: { ...newJourney(), scene: null, party,
            members: [home, first, second].map(pet => ({ key: own(pet), level: 7 })), ...options.journey } });
    }
    return { home, first, second };
}
const journey = async () => normalizeFirstPactProgress(await kv.get(STATE)).journey!;
const storedIds = async () => (await sanctuary.listPetSanctuary(PLAYER)).items.map(item => item.pet.id);

test('a traveling companion cannot be released, and nothing changes', async () => {
    const { home, first, second } = await setUp({ party: ([a, b]) => [own(a), own(b)] });
    const state = await kv.get(STATE);
    const reply = await move(first, 'release');
    assert.equal(reply.status, 409, JSON.stringify(reply.body));
    assert.equal(reply.body.error, 'pet-is-traveling');
    assert.match(reply.body.message, /^Moss is traveling with you in the First Pact\. Let them rest/);
    assert.deepEqual(await storedIds(), [second.id, first.id]);
    assert.deepEqual(await kv.get(STATE), state);
    assert.equal((await move(home, 'release')).body.error, 'pet-is-carried');
});

test('a companion sealed into an open fight cannot be released even if the party no longer names it', async () => {
    const { first } = await setUp();
    const j = await journey();
    await kv.set(STATE, { ...createFirstPactProgress(), journey: { ...j,
        fight: { sessionId: 'open', encounter: 'floodbell-handler', party: [own(first)] } } });
    assert.equal((await move(first, 'release')).body.error, 'pet-is-traveling');
});

test('a stored companion sits in the Standing Court, which holds it until the battle finishes', async () => {
    const { FIRST_PACT_STANDING_COURT_ROUNDS } = await import('../../shared/first-pact-contract.js');
    const showdown = (await import('./showdown.js')).default as unknown as Handler;
    const { home, first, second } = await setUp({ party: ([a, b]) => [own(a), own(b)],
        journey: { position: { area: 'tournament-lobby', x: 6, y: 4 } } });
    const row = (await kv.get<Record<string, any>>(STATE))!;
    await kv.set(STATE, { ...row, mainStep: 'complete' });
    const saved = await kv.get('save:' + PLAYER);
    const started = await call(showdown, { action: 'first-pact', encounterId: FIRST_PACT_STANDING_COURT_ROUNDS[0].id,
        petIds: [own(home), own(first)] });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.deepEqual(await kv.get('save:' + PLAYER), saved, 'the save never gains the stored companion');

    // The Court does not hold the party, so the companion can go back to the bowls mid-battle.
    await kv.set(STATE, { ...row, mainStep: 'complete', journey: { ...row.journey, party: [own(home)] } });
    const held = await move(first, 'release');
    assert.equal(held.status, 409, JSON.stringify(held.body));
    assert.match(held.body.message, /^Moss is still in a First Pact battle\./);
    assert.equal((await move(second, 'release')).status, 200, 'a companion outside the battle is free');
    const key = `pet:showdown:${PLAYER}:${started.body.state.sessionId}`;
    await kv.set(key, { ...await kv.get<Record<string, any>>(key), finished: true, outcome: 'win' });
    assert.equal((await move(first, 'release')).status, 200);
});

test('a resting companion is released, its index stays correct, and only the visit time of the journey moves', async () => {
    const { first, second } = await setUp();
    const state = await kv.get<Record<string, any>>(STATE);
    const reply = await move(first, 'release');
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal(reply.body.pet.id, first.id);
    const listed = await sanctuary.listPetSanctuary(PLAYER);
    assert.equal(listed.total, 1);
    assert.deepEqual(listed.items.map(item => item.pet.id), [second.id]);
    const after = await kv.get<Record<string, any>>(STATE);
    assert.ok(after!.lastVisitedAt > (state!.lastVisitedAt ?? 0));
    assert.deepEqual({ ...after, lastVisitedAt: 0 }, { ...state, lastVisitedAt: 0 });
    assert.equal((await move(first, 'release')).status, 404, 'a second release finds nothing');
});

test('a player with no journey releases exactly as before and gains no journey row', async () => {
    const { first } = await setUp({ journey: null });
    assert.equal((await move(first, 'release')).status, 200);
    assert.equal(await kv.get(STATE), null);
});

test('a traveler moves home and back without leaving the party or losing its road level', async () => {
    const { first } = await setUp({ party: ([a, b]) => [own(a), own(b)] });
    const start = await journey();
    for (const action of ['to-roster', 'to-sanctuary', 'to-roster'] as const) {
        const reply = await move(first, action);
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        const now = await journey();
        assert.deepEqual([now.party, now.members], [start.party, start.members]);
    }
    const saved = await kv.get<Record<string, any>>('save:' + PLAYER);
    assert.equal(saved!.character.pets.filter((pet: Pet) => pet.id === first.id).length, 1);
    assert.equal((await storedIds()).includes(first.id), false);
});

test('a full carried roster still refuses a withdrawal, traveling or not', async () => {
    const { first } = await setUp({ party: ([, b]) => [own(b)] });
    const { maxPets } = await import('../_entitlements.js');
    const character = { name: PLAYER, level: 30, ryo: 0, pets: [] as Pet[] };
    character.pets = Array.from({ length: maxPets(character) }, () => make('standard-0'));
    await kv.set('save:' + PLAYER, { _saveVersion: 1, character });
    assert.equal((await move(first, 'to-roster')).body.error, 'carried-roster-full');
});

test('a party save racing a release: one side wins and the other is told why', async () => {
    const { updateFirstPactProgress } = await import('../first-pact/_state.js');
    const { choosePlayerJourneyParty } = await import('../first-pact/_journey-party.js');
    const { home, first } = await setUp();
    const { character } = (await kv.get<{ character: Pet }>('save:' + PLAYER))!;
    let released: Reply | undefined;
    // The release lands after the party save has read the companion but before it commits.
    await assert.rejects(updateFirstPactProgress(PLAYER, async progress => {
        const next = await choosePlayerJourneyParty(PLAYER, progress.journey!, [own(home), own(first)], character);
        released ??= await move(first, 'release');
        return { ...progress, journey: next };
    }), /companion/i);
    assert.equal(released?.status, 200, JSON.stringify(released?.body));
    assert.deepEqual((await journey()).party, [own(home)], 'a released companion never joins');
});

test('a release racing a party save reads again and refuses', async () => {
    const { first } = await setUp();
    const real = kv.compareSetMany!;
    kv.compareSetMany = (async (ops: Parameters<typeof real>[0]) => {
        kv.compareSetMany = real;
        const row = (await kv.get<Record<string, any>>(STATE))!;
        await kv.set(STATE, { ...row, journey: { ...row.journey, party: [own(first)], revision: row.journey.revision + 1 } });
        return real.call(kv, ops);
    }) as typeof real;
    try {
        const reply = await move(first, 'release');
        assert.equal(reply.body.error, 'pet-is-traveling', JSON.stringify(reply.body));
    } finally { kv.compareSetMany = real; }
    assert.ok((await storedIds()).includes(first.id));
});

test('a journey that never holds still ends in a clear refusal, not a lost companion', async () => {
    const { first } = await setUp();
    const real = kv.compareSetMany!;
    kv.compareSetMany = (async () => false) as typeof real;
    try {
        const reply = await move(first, 'release');
        assert.equal(reply.status, 409);
        assert.equal(reply.body.error, 'journey-is-moving');
    } finally { kv.compareSetMany = real; }
    assert.ok((await storedIds()).includes(first.id));
});
