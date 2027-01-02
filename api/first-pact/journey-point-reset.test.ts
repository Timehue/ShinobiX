import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canResetJourneyPoints, newJourney, type JourneyMember, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea } from '../../shared/first-pact-journey-world.js';
import { createOwnedPet } from '../pet/_owned-pet.js';
import { allocateJourneyGrowth, resetJourneyGrowth } from './_journey-party.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET ??= 'first-pact-point-reset-test-signing-key';

const pets = ['fox', 'owl'].map((id, i) => createOwnedPet('standard-' + i, { origin: 'wild', instanceId: id }));
const character = { level: 50, pets };
const fox = 'owned:fox', owl = 'owned:owl';
const old = { vitality: 10, power: 10, guard: 5, agility: 0 };
function journey(member: Partial<JourneyMember>): JourneyProgress {
    return { ...newJourney(), party: [fox, owl], health: { [fox]: 650 },
        members: [{ key: fox, level: 20, xp: 7, roadWins: 4, useTrait: true, ...member }, { key: owl, level: 20, allocation: old }] };
}
const of = (j: JourneyProgress, key: string) => j.members.find(member => member.key === key)!;

test('a companion trained before critical hits takes every point back once', () => {
    const before = journey({ allocation: old });
    assert.equal(canResetJourneyPoints(of(before, fox)), true);
    const after = resetJourneyGrowth(before, fox, character);
    assert.deepEqual(of(after, fox), { key: fox, level: 20, xp: 7, roadWins: 4, useTrait: true, pointRules: 2 });
    assert.deepEqual(of(after, owl), of(before, owl));
    assert.deepEqual(after.health, before.health);
    assert.throws(() => resetJourneyGrowth(after, fox, character), /no free reset/);

    const again = allocateJourneyGrowth(after, fox, { vitality: 0, power: 10, guard: 0, agility: 40 }, character);
    assert.equal(of(again, fox).allocation?.agility, 40);
    assert.throws(() => resetJourneyGrowth(again, fox, character), /no free reset/);
});

test('points first spent under the new rules are permanent', () => {
    for (const allocation of [undefined, { vitality: 0, power: 0, guard: 0, agility: 0 }]) {
        const untrained = journey({ allocation });
        assert.equal(canResetJourneyPoints(of(untrained, fox)), false);
        const trained = allocateJourneyGrowth(untrained, fox, old, character);
        assert.equal(of(trained, fox).pointRules, 2);
        assert.throws(() => resetJourneyGrowth(trained, fox, character), /no free reset/);
    }
});

test('adding points to an older companion keeps its reset, and saving nothing uses nothing', () => {
    const more = allocateJourneyGrowth(journey({ allocation: old }), fox, { ...old, agility: 3 }, character);
    assert.equal(canResetJourneyPoints(of(more, fox)), true);
    const nothing = allocateJourneyGrowth(journey({}), fox, { vitality: 0, power: 0, guard: 0, agility: 0 }, character);
    assert.equal(of(nothing, fox).pointRules, undefined);
});

test('only a companion in the traveling party can be reset', () => {
    const resting = { ...journey({ allocation: old }), party: [owl] };
    assert.throws(() => resetJourneyGrowth(resting, fox, character), /Select a companion/);
    assert.throws(() => resetJourneyGrowth(journey({ allocation: old }), 'owned:nobody', character), /Select a companion/);
    assert.throws(() => resetJourneyGrowth(journey({ allocation: old }), undefined, character), /Select a companion/);
});

test('the server resets once at a healer house, never on the road, and never twice for a repeated request', async () => {
    const { actJourney } = await import('./_journey-world.js');
    const { kv } = await import('../_storage.js');
    const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
    const rest = journeyArea('floodbell-rest')!, site = rest.sites.find(s => s.kind === 'refuge' || s.kind === 'party')!;
    const name = 'resettester', now = Date.now(), start = journey({ allocation: old });
    const put = (position: JourneyProgress['position']) =>
        kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey: { ...start, scene: null, scenes: ['wake', 'doorstep'], position } });
    const ask = (revision: number) =>
        actJourney(name, character, { action: 'journey-growth', key: fox, reset: true, site: site.id, revision }, now + 4000);

    await put({ area: 'floodbell-road', x: 5, y: 5 });
    await assert.rejects(ask(0));
    await put({ area: rest.id, x: site.tile[0], y: site.tile[1] });
    const done = (await ask(0)).journey!;
    assert.deepEqual(of(done, fox), { key: fox, level: 20, xp: 7, roadWins: 4, useTrait: true, pointRules: 2 });
    await assert.rejects(ask(0));
    await assert.rejects(ask(done.revision), /no free reset/);
});
