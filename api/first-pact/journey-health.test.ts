import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { createFirstPactProgress } from '../../shared/first-pact-contract.js';
import { RECUT_ROADS } from '../../shared/first-pact-frontier.js';
import { JOURNEY_LOANS, newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea } from '../../shared/first-pact-journey-world.js';
import { HABITATS } from '../../shared/first-pact-wildlife.js';
import type { ShowdownSession } from '../_pet-showdown/engine.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

let kv: typeof import('../_storage.js').kv;
let battle: typeof import('./_journey-battle.js');
let world: typeof import('./_journey-world.js');
let party: typeof import('./_journey-party.js');
let camp: typeof import('./_journey-camp.js');
let spar: typeof import('./_journey-spar.js');
let state: typeof import('./_state.js');

const PLAYER = 'healthwalker', KEY = 'first-pact:' + PLAYER, character = { name: PLAYER, level: 50, hp: 500, maxHp: 500, pets: [] };
const keys = JOURNEY_LOANS.slice(0, 3).map(id => 'loan:' + id), [A, B, C] = keys;
const HURT = { [A]: 333, [B]: 700 };

before(async () => {
    ({ kv } = await import('../_storage.js'));
    [battle, world, party, camp, spar, state] = await Promise.all([import('./_journey-battle.js'), import('./_journey-world.js'),
        import('./_journey-party.js'), import('./_journey-camp.js'), import('./_journey-spar.js'), import('./_state.js')]);
});
beforeEach(async () => { for (const key of await kv.keys('*')) await kv.del(key); });

const beside = (area: string, id: string) => {
    const site = journeyArea(area)!.sites.find(s => s.id === id)!, [x, y] = site.approach ?? site.tile;
    return { area, x, y };
};
async function saved(patch: Partial<JourneyProgress> = {}) {
    const j: JourneyProgress = { ...newJourney(), scene: null, revision: 7, scenes: ['doorstep'], party: keys, roadCut: [...RECUT_ROADS],
        members: keys.map(key => ({ key, level: 40 })), cleared: ['fen-first', 'floodbell-handler'], health: HURT,
        position: beside('floodbell-road', 'stop-2'), ...patch };
    await kv.set('save:' + PLAYER, { character, _saveVersion: 1 });
    await kv.set(KEY, { ...createFirstPactProgress(), journey: j });
    return j;
}
const stored = async () => (await state.readFirstPactProgress(PLAYER)).journey!;
const act = async (action: string, body: Record<string, unknown> = {}) =>
    (await world.actJourney(PLAYER, character, { action: 'journey-' + action, revision: (await stored()).revision, ...body })).journey!;
const begin = async (encounterId: string, site: string) => battle.beginJourneyFight(PLAYER, { encounterId, site, petIds: keys, revision: (await stored()).revision }, 600);

test('a road fight starts from the stored health, settles once and keeps the critical chance', async () => {
    await saved();
    const session = await begin('floodbell-handler', 'stop-2');
    assert.deepEqual((await stored()).fight!.health, { [A]: 333, [B]: 700, [C]: 1000 });
    assert.deepEqual(session.player.map(pet => pet.hp), session.player.map((pet, i) => Math.round(pet.maxHp * [.333, .7, 1][i])));
    assert.ok(session.journeyCrit, 'both seals live on one fight');
    assert.ok(session.enemy.every(pet => pet.hp === pet.maxHp));

    session.player[2].hp = 0;
    Object.assign(session, { finished: true, outcome: 'win' });
    await kv.set('pet:showdown:' + PLAYER + ':' + session.sessionId, session);
    const settled = (await Promise.all([battle.settleJourneyFight(PLAYER, session), battle.settleJourneyFight(PLAYER, session), world.recoverJourney(PLAYER)]))[0].journey!;
    // Nobody touched the first two, so their exact shares come back.
    assert.deepEqual((await stored()).health, { ...HURT, [C]: 500 });
    assert.equal((await stored()).revision, settled.revision);
    assert.equal((await stored()).fight, null);
});

test('hurt companions change nothing about the critical chance or the opponents', async () => {
    const chance = async (health?: Record<string, number>) => {
        await saved({ health, members: keys.map(key => ({ key, level: 40, allocation: { vitality: 0, power: 0, guard: 0, agility: 50 } })) });
        const s = await begin('floodbell-handler', 'stop-2');
        return [s.journeyCrit!.chance, s.enemy.map(pet => [pet.id, pet.maxHp])];
    };
    assert.deepEqual(await chance(HURT), await chance());
});

test('a lost fight is recovered at the refuge with everyone restored', async () => {
    await saved();
    const session: ShowdownSession = await begin('floodbell-handler', 'stop-2');
    for (const pet of session.player) pet.hp = 0;
    Object.assign(session, { finished: true, outcome: 'loss' });
    await kv.set('pet:showdown:' + PLAYER + ':' + session.sessionId, session);
    const lost = (await world.recoverJourney(PLAYER)).journey!;
    assert.deepEqual([lost.position, lost.health], [lost.refuge, undefined]);
});

test('before the win over Tovin a fight starts at full health and records nothing', async () => {
    await saved({ cleared: ['fen-first'], health: undefined });
    const session = await begin('floodbell-handler', 'stop-2');
    assert.ok(session.player.every(pet => pet.hp === pet.maxHp));
    assert.equal((await stored()).fight!.health, undefined);
    session.player[0].hp = 0;
    Object.assign(session, { finished: true, outcome: 'win' });
    assert.equal((await battle.settleJourneyFight(PLAYER, session)).journey!.health, undefined);
});

test('a fight already open at release finishes under the old rules', async () => {
    await saved({ health: undefined });
    const session = await begin('floodbell-handler', 'stop-2'), progress = (await kv.get<{ journey: JourneyProgress }>(KEY))!;
    const { health: _seal, ...fight } = progress.journey.fight!;
    await kv.set(KEY, { ...progress, journey: { ...progress.journey, fight } });
    session.player[0].hp = 0;
    Object.assign(session, { finished: true, outcome: 'win' });
    assert.equal((await battle.settleJourneyFight(PLAYER, session)).journey!.health, undefined);
});

test('a keeper is met at full health, and the party leaves restored', async () => {
    const shrine = journeyArea('floodbell-shrine')!, site = shrine.sites.find(s => s.encounter === 'floodbell-keeper')!;
    await saved({ position: beside(shrine.id, site.id), scenes: ['doorstep', site.scene!], cleared: ['fen-first', 'floodbell-handler', 'floodbell-acolyte-a', 'floodbell-acolyte-b'] });
    const session = await begin('floodbell-keeper', site.id);
    assert.ok(session.player.every(pet => pet.hp === pet.maxHp));
    assert.equal((await stored()).fight!.health, undefined);
    session.player[0].hp = 0;
    Object.assign(session, { finished: true, outcome: 'win' });
    assert.equal((await battle.settleJourneyFight(PLAYER, session)).journey!.health, undefined);
});

test('a bed, the bowls, growth and the walk back each restore everyone', async () => {
    const bed = beside('floodbell-rest', 'bowls'), rest = journeyArea('floodbell-rest')!;
    const refuge = rest.sites.find(s => s.kind === 'refuge')!, at = beside('floodbell-rest', refuge.id);
    await saved({ position: at });
    assert.equal((await act('interact', { site: refuge.id })).health, undefined);
    await saved({ position: bed });
    assert.equal((await act('party', { site: 'bowls', party: [A, B] })).health, undefined);
    await saved({ position: bed });
    assert.equal((await act('growth', { site: 'bowls', key: A, allocation: { power: 1, vitality: 0, guard: 0, agility: 0 } })).health, undefined);
    await saved();
    const home = await act('refuge');
    assert.deepEqual([home.position, home.health], [home.refuge, undefined]);
    // Out on the road the same requests are refused and restore nobody.
    await saved();
    await assert.rejects(act('party', { site: 'stop-2', party: [A, B] }), /healer house/);
    await assert.rejects(act('growth', { site: 'stop-2', key: A, allocation: {} }), /healer house/);
    assert.deepEqual((await stored()).health, HURT);
});

test('walking, swapping and visiting the registrar restore nobody', async () => {
    await saved({ veteran: true, veteranEntryChosen: true });
    assert.deepEqual((await act('swap', { first: A, second: B })).health, HURT);
    const lobby = await act('visit-lobby');
    assert.deepEqual(lobby.health, HURT);
    await assert.rejects(act('party', { site: 'bowls', party: [A] }), /lobby/);
    assert.deepEqual((await act('resume-road')).health, HURT);
});

test('welcoming a companion from a result card restores nobody', async () => {
    const recruit = 'loan:habitat-floodbell', { area, approach: [x, y] } = HABITATS.floodbell;
    await saved({ cleared: ['fen-first', 'floodbell-handler', 'floodbell-habitat'], position: { area, x, y },
        lastResult: { sessionId: 'bout', encounter: 'floodbell-habitat', won: true, levels: [] } });
    const next = await act('ack-result', { sessionId: 'bout', restingKey: C });
    assert.deepEqual(next.party, [A, B, recruit]);
    assert.deepEqual(next.health, HURT);
});

test('choosing a party drops the record of someone who left the roster and keeps the rest', async () => {
    const j = await saved({ health: { ...HURT, [C]: 90 } }), options = party.journeyOptions(character, j);
    const { members, health } = party.chooseJourneyParty(j, [A, B], options);
    assert.deepEqual(Object.keys(health!).sort(), members.map(m => m.key).filter(key => ({ ...HURT, [C]: 90 })[key]).sort());
    const gone = party.chooseJourneyParty({ ...j, health: { ...HURT, 'owned:released': 40 } }, [A, B], options);
    assert.equal(gone.health!['owned:released'], undefined);
    assert.equal(gone.health![A], 333);
});

test('a meal restores the one who eats it, even at the training limit', async () => {
    const fish = { fish: { 'floodbell-road': 'Carp', 'lanternwood-road': 'Carp' }, meals: 2 };
    const j = await saved({ camp: fish, members: keys.map(key => ({ key, level: 100 })) });
    const feed = (from: JourneyProgress, key: string) => camp.campAction(from, character, { task: 'feed', key }, 1000);
    const fed = feed(j, A);
    assert.deepEqual(fed.health, { [B]: 700 });
    assert.equal(fed.camp!.fed, 1);
    assert.deepEqual(fed.members, j.members, 'nothing to learn at the limit');
    assert.throws(() => feed(fed, A), /training limit/);
    // Below the limit a meal still teaches, hurt or not.
    const young = { ...j, members: keys.map(key => ({ key, level: 5 })) };
    const learned = feed(young, B);
    assert.ok(learned.members[1].xp! > 0);
    assert.deepEqual(learned.health, { [A]: 333 });
    assert.equal(feed(young, C).health, young.health);
});

test('a lost spar or a repaired place wakes at a refuge, restored, and a won spar changes nothing', async () => {
    const { tacticsRoomKey } = await import('../_pet-tactics/session.js');
    for (const [result, health] of [['a', undefined], ['b', HURT]] as const) {
        await saved({ spar: { room: 'abcd1234', rival: 'nobody' } });
        await kv.set(tacticsRoomKey('abcd1234'), { phase: 'finished', names: { a: 'nobody', b: PLAYER }, arenaResult: result });
        assert.deepEqual((await spar.recoverJourneySpar(PLAYER, await state.readFirstPactProgress(PLAYER))).journey!.health, health, result);
    }
    const lost = world.repairJourneyPlace({ ...await saved(), position: { area: 'nowhere', x: 1, y: 1 } });
    assert.equal(lost.health, undefined);
});

test('a player leaving the hospital wakes at the refuge, restored', async () => {
    await saved();
    const back = await world.actJourney(PLAYER, { ...character, lastDischargeAt: 123,
        firstPactHospitalReturn: { sessionId: 'drill', admittedAt: 100, dischargedAt: 123 } }, { action: 'journey-state' });
    assert.equal(back.journey!.returnedFromHospital, 'drill');
    assert.equal(back.journey!.health, undefined);
});
