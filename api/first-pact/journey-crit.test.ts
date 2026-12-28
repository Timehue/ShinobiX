import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { createFirstPactProgress } from '../../shared/first-pact-contract.js';
import { RECUT_ROADS } from '../../shared/first-pact-frontier.js';
import { JOURNEY_LOANS, journeyEncounter, newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea } from '../../shared/first-pact-journey-world.js';
import { JOURNEY_CRIT_CAP, journeyCritFromGrowth } from '../../shared/pet-showdown-contract.js';
import type { ShowdownSession } from '../_pet-showdown/engine.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

let kv: typeof import('../_storage.js').kv;
let battle: typeof import('./_journey-battle.js');
let party: typeof import('./_journey-party.js');
let world: typeof import('./_journey-world.js');
let crit: typeof import('./_journey-crit.js');
let engine: typeof import('../_pet-showdown/engine.js');

const PLAYER = 'critwalker', keys = JOURNEY_LOANS.slice(0, 2).map(id => 'loan:' + id);

before(async () => {
    ({ kv } = await import('../_storage.js'));
    battle = await import('./_journey-battle.js');
    party = await import('./_journey-party.js');
    world = await import('./_journey-world.js');
    crit = await import('./_journey-crit.js');
    engine = await import('../_pet-showdown/engine.js');
});
beforeEach(async () => { for (const key of await kv.keys('*')) await kv.del(key); });

const members = [{ key: keys[0], level: 40, allocation: { vitality: 0, power: 0, guard: 0, agility: 50 } }, { key: keys[1], level: 40 }];
const team = () => party.journeyTeam({ ...newJourney(), party: keys, members }, keys, {});

test('the chance follows the full growth curve, capped at half, the same on both sides', async () => {
    for (const [points, chance] of [[0, 0], [7, .07], [20, .2], [50, .35], [110, .5], [297, .5]] as const)
        assert.equal(crit.journeyCritChance(points), chance);
    for (const bad of [-5, Number.NaN, undefined, 'x', {}]) assert.equal(crit.journeyCritChance(bad), 0);
    // A plain string keeps the browser's module out of the server typecheck.
    const browser: string = '../../shinobij.client/src/lib/pet-balance.js';
    const { petSpecializationGrowth } = await import(browser) as { petSpecializationGrowth: (points: number) => number };
    for (let points = 0; points <= 297; points++) {
        assert.equal(journeyCritFromGrowth(petSpecializationGrowth(points)), crit.journeyCritChance(points));
        assert.ok(crit.journeyCritChance(points) <= JOURNEY_CRIT_CAP);
    }
});

test('a story fight seals the chance of each companion, and a replay or a fight without a seed seals none', () => {
    const start = (id: string, replay?: 'hard' | 'unbroken' | 'weekly', seed?: number) =>
        battle.createJourneyShowdown(journeyEncounter(id)!, team(), 'traveler', id, 103, replay, 0, undefined, 'Water', seed);
    for (const id of ['fen-first', 'floodbell-road-linnet', 'floodbell-acolyte-a', 'floodbell-keeper', 'sitting-1']) {
        assert.deepEqual(start(id, undefined, 77).journeyCrit, { rng: 77, chance: { [keys[0]]: .35, [keys[1]]: 0 } }, id);
        assert.equal('journeyCrit' in start(id), false, id);
    }
    for (const replay of ['hard', 'unbroken', 'weekly'] as const) assert.equal('journeyCrit' in start('floodbell-keeper', replay, 77), false, replay);
});

test('the visiting companion alone can land one in a habitat bout, never the host', () => {
    const host = 'loan:habitat-floodbell', order = [...keys, host];
    const j = { ...newJourney(), cleared: ['floodbell-habitat'], party: order, members: [...members, { key: host, level: 40, allocation: { agility: 50 } }] };
    const session = battle.createJourneyShowdown(journeyEncounter('floodbell-habitat')!, party.journeyTeam(j, order, {}), 'traveler', 'home', 103,
        undefined, 0, undefined, 'Water', 77);
    assert.equal(session.enemy[0].id, host);
    assert.deepEqual(session.journeyCrit!.chance, { [keys[0]]: .35 });
});

test('a real fight draws its own dice, keeps them over a reload and never shows them', async () => {
    const area = 'floodbell-road', site = journeyArea(area)!.sites.find(s => s.id === 'stop-2')!, [x, y] = site.approach ?? site.tile;
    const journey: JourneyProgress = { ...newJourney(), scene: null, revision: 7, party: keys, members, scenes: ['doorstep'],
        position: { area, x, y }, roadCut: [...RECUT_ROADS] };
    await kv.set('save:' + PLAYER, { character: { name: PLAYER, level: 50, hp: 500, maxHp: 500, pets: [] }, _saveVersion: 1 });
    await kv.set('first-pact:' + PLAYER, { ...createFirstPactProgress(), journey });
    const order = { site: site.id, encounterId: 'floodbell-handler', revision: 7, petIds: keys };
    const session = await battle.beginJourneyFight(PLAYER, order, 600), sealed = session.journeyCrit!;
    assert.deepEqual(sealed.chance, { [keys[0]]: .35, [keys[1]]: 0 });
    assert.ok(Number.isInteger(sealed.rng) && sealed.rng > 0);
    assert.equal(sealed.spareWild, undefined);
    assert.notEqual(sealed.rng, session.rng);
    assert.deepEqual((await battle.beginJourneyFight(PLAYER, order, 600)).journeyCrit, sealed);
    const view = engine.showdownStateView(session);
    assert.deepEqual(view.player.map(pet => pet.critChance), [.35, 0]);
    assert.equal(JSON.stringify(view).includes(String(sealed.rng)), false);

    // A fight opened before critical hits existed goes on without them.
    const key = 'pet:showdown:' + PLAYER + ':' + session.sessionId, { journeyCrit: _seal, ...old } = (await kv.get<ShowdownSession>(key))!;
    await kv.set(key, old);
    const resumed = await battle.beginJourneyFight(PLAYER, order, 600);
    assert.equal('journeyCrit' in resumed, false);
    const guard = resumed.player.filter(p => !p.benched).map(p => ({ kind: 'guard' as const, petId: p.id }));
    assert.ok(battle.resolveJourneyRound(resumed, guard).length);
});

test('a hard replay at the registrar has no critical hits', async () => {
    const name = 'critveteran', character = { name, level: 50, serverTitles: ['Pactbound'] };
    await kv.set('save:' + name, { character, _saveVersion: 1 });
    const act = async (body: Record<string, unknown>) => (await world.actJourney(name, character, body)).journey!;
    const visit = await act({ action: 'journey-visit-lobby', revision: (await act({ action: 'journey-enter' })).revision });
    const { revision } = await act({ action: 'journey-walk', revision: visit.revision, tiles: [[6, 7], [6, 6], [6, 5], [6, 4]] });
    const fight = await battle.beginJourneyFight(name, { encounterId: 'floodbell-keeper', replayMode: 'hard',
        petIds: JOURNEY_LOANS.map(id => 'loan:' + id), revision }, 600);
    assert.equal('journeyCrit' in fight, false);
    assert.equal(engine.showdownStateView(fight).player.some(pet => 'critChance' in pet), false);
});
