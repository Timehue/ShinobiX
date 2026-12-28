import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JOURNEY_REPLAYS, newJourney, recordJourneyResult, weeklySitting, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { applyBarter, barterOffers, canBarter } from '../../shared/first-pact-barter.js';
import { campStock } from '../../shared/first-pact-camp.js';
import { frontierArea, FRONTIER_AREAS } from '../../shared/first-pact-frontier.js';
import { playedFor, tickJourneyClock, waitingMarks } from '../../shared/first-pact-records.js';
import { campAction } from './_journey-camp.js';
import { createJourneyShowdown } from './_journey-battle.js';
import { journeyEncounter } from '../../shared/first-pact-journey.js';
import { buildJourneyMember, chooseJourneyParty, journeyOptions } from './_journey-party.js';
import { regionRecords, techniqueRecords } from './_journey-records.js';
import { PET_CATALOG } from '../pet/_catalog.js';

const scenes = JSON.parse(readFileSync('shared/first-pact-scenes.json', 'utf8')) as { id: string; vnPages: unknown[] }[];

const pet = { ...PET_CATALOG['standard-0'], id: 'fox', templateId: 'standard-0', level: 12 };
const character = { name: 'Reader', level: 50, pets: [pet], activePetId: 'fox' };
function traveler(): JourneyProgress {
    const j = newJourney(), key = 'owned:fox';
    return chooseJourneyParty({ ...j, members: [{ key, level: 12, xp: 0 }] } as JourneyProgress, [key], journeyOptions(character, j));
}
const withStock = (j: JourneyProgress, meals: number, charms: number): JourneyProgress => ({ ...j, camp: { ...j.camp, gifts: { meals, charms } } });

test('every pedlar who sells keeps a trade, and no trade can be turned around for profit', () => {
    const pedlars = [...FRONTIER_AREAS.values()].flatMap(area => (area.people ?? []).filter(p => p.stock).map(p => [area.id, p.id] as const));
    assert.equal(pedlars.length, 6);
    const kept = new Set<string>();
    for (const [area, site] of pedlars) {
        let j = withStock(traveler(), 9, 9);
        const special = barterOffers(j, area, site).find(offer => 'keepsake' in offer.get)!;
        kept.add((special.get as { keepsake: string }).keepsake);
        j = applyBarter(j, area, site, 'keepsake') as JourneyProgress;
        assert.equal(barterOffers(j, area, site).some(offer => offer.id === 'keepsake'), false, 'a keepsake is traded once');
        assert.equal(typeof applyBarter(j, area, site, 'keepsake'), 'string');
        const before = campStock(j.camp);
        j = applyBarter(applyBarter(j, area, site, 'charm') as JourneyProgress, area, site, 'meal') as JourneyProgress;
        const after = campStock(j.camp);
        assert.equal(after.charms, before.charms);
        assert.equal(after.meals, before.meals - 1);
    }
    assert.equal(kept.size, 6);
});

test('a trade needs the goods in hand and a pedlar in front of you', () => {
    const j = traveler();
    const offer = barterOffers(j, 'stilt-row', 'stall').find(row => row.id === 'charm')!;
    assert.equal(canBarter(j, offer), false);
    assert.match(applyBarter(j, 'stilt-row', 'stall', 'charm') as string, /more camp supplies/);
    assert.equal(typeof applyBarter(withStock(j, 9, 9), 'floodbell-town', 'fen', 'charm'), 'string');
});

test('field marks pay once each, in order, and only for species really bound', () => {
    const sightings = Object.fromEntries(Array.from({ length: 5 }, (_, i) => ['standard-' + i, { name: 'x', seen: 2, bound: 1, defeated: 0 }]));
    let j: JourneyProgress = { ...traveler(), sightings: { ...sightings, 'standard-9': { name: 'y', seen: 4, bound: 0, defeated: 4 } } };
    assert.deepEqual(waitingMarks(j).map(mark => mark.count), [1, 5]);
    j = campAction(j, character, { task: 'mark' }, 0);
    j = campAction(j, character, { task: 'mark' }, 0);
    assert.deepEqual(j.camp?.marks, [1, 5]);
    assert.deepEqual([campStock(j.camp).meals, campStock(j.camp).charms], [2, 1]);
    assert.throws(() => campAction(j, character, { task: 'mark' }, 0), /Bind more species/);
});

test('a favorite is a companion on the roster and can be cleared', () => {
    const j = traveler(), key = j.party[0];
    const kept = campAction(j, character, { task: 'favorite', key }, 0);
    assert.deepEqual(kept.camp?.favorites, [key]);
    assert.deepEqual(campAction(kept, character, { task: 'favorite', key }, 0).camp?.favorites, []);
    assert.throws(() => campAction(j, character, { task: 'favorite', key: 'owned:someone-else' }, 0));
});

test('regions count only what lives there, and techniques name who knows them', () => {
    const j = { ...traveler(), sightings: { 'standard-0': { name: 'Red Fox', seen: 1, bound: 1, defeated: 0 } } };
    const regions = regionRecords(j);
    assert.equal(regions.length, 6);
    for (const row of regions) assert.ok(row.total > 4 && row.bound <= row.seen && row.seen <= row.total, JSON.stringify(row));
    assert.ok(regions.some(row => row.bound === 1));
    const techniques = techniqueRecords(j, character);
    assert.ok(techniques.length > 0);
    for (const row of techniques) assert.ok(row.name && row.effect && row.known.length);
});

test('the journey clock counts play and leaves out time away', () => {
    const j = newJourney(), start = 1_000_000;
    let clock = tickJourneyClock(j, start);
    assert.equal(clock.ms, 0);
    clock = tickJourneyClock({ ...j, clock }, start + 60_000);
    clock = tickJourneyClock({ ...j, clock }, start + 9 * 3_600_000);
    assert.equal(clock.ms, 60_000);
    assert.equal(tickJourneyClock({ ...j, clock }, start).at, clock.at, 'the clock never runs backward');
    assert.equal(playedFor(3_660_000), '1:01');
});

test('the weekly sitting is the same draw for everyone and turns over on Monday', () => {
    const monday = Date.UTC(2026, 11, 21);
    assert.equal(weeklySitting(monday - 1).week + 1, weeklySitting(monday).week);
    assert.equal(weeklySitting(monday).endsAt, monday + 7 * 86_400_000);
    assert.equal(weeklySitting(monday).week, weeklySitting(monday + 7 * 86_400_000 - 1).week);
    const j = traveler(), draw = weeklySitting(monday), encounter = journeyEncounter(draw.encounter)!;
    const choice = journeyOptions(character, j).find(o => o.key === j.party[0])!;
    const team = [buildJourneyMember(choice, j.members[0], character)];
    const rivals = () => createJourneyShowdown(encounter, team, 'Reader', 'w', draw.week, 'weekly', 0, draw.element).enemy.map(p => [p.name, p.element, p.level]);
    assert.deepEqual(rivals(), rivals());
    for (const [, element, level] of rivals()) { assert.equal(element, draw.element); assert.equal(level, 100); }
});

test('a weekly win keeps the best result and counts each week once', () => {
    const sit = (j: JourneyProgress, id: string, week: number, rounds: number, won = true) => recordJourneyResult(
        { ...j, fight: { sessionId: id, encounter: JOURNEY_REPLAYS[0], party: j.party, replay: 'weekly', week } }, id, won, undefined, undefined, { rounds, fallen: 1 });
    let j = sit(traveler(), 'a', 10, 14);
    j = sit(j, 'b', 10, 20);
    assert.deepEqual(j.weekly, { week: 10, rounds: 14, fallen: 1, weeks: 1 });
    j = sit(j, 'c', 10, 9);
    j = sit(j, 'd', 11, 30, false);
    assert.deepEqual(j.weekly, { week: 10, rounds: 9, fallen: 1, weeks: 1 });
    j = sit(j, 'e', 11, 30);
    assert.deepEqual(j.weekly, { week: 11, rounds: 30, fallen: 1, weeks: 2 });
    assert.equal(j.hall, undefined);
});

test('the Hall writes the championship and each full Unbroken clear', () => {
    let j = traveler();
    for (const [i, encounter] of JOURNEY_REPLAYS.entries()) j = recordJourneyResult({ ...j,
        fight: { sessionId: 'u' + i, encounter, party: j.party, partyNames: { [j.party[0]]: 'Reed' }, replay: 'unbroken' } }, 'u' + i, true, undefined, undefined, { rounds: 5, fallen: 0 }, 77);
    assert.deepEqual(j.hall, [{ kind: 'unbroken', at: 77, team: ['Reed'], difficulty: 1, rounds: 5 * JOURNEY_REPLAYS.length, fallen: 0 }]);
});

test('the ending has a closing scene and the old companion is met outside after it is freed', () => {
    const credits = scenes.find(scene => scene.id === 'first-pact-credits')!;
    assert.equal(credits.vnPages.length, 8);
    const inside = frontierArea('undercourt-shrine')!.people!.find(p => p.id === 'old-one')!;
    const outside = frontierArea('the-unfenced')!.people!.find(p => p.id === 'old-one')!;
    assert.deepEqual(inside.gone, { scenes: ['seventh-shrine'] });
    assert.deepEqual(outside.needs, { scenes: ['seventh-shrine'] });
});

test('an animal in the story is drawn as an animal', () => {
    for (const area of FRONTIER_AREAS.values()) for (const person of area.people ?? [])
        if (/\b(crane|marten|hound|heron|fox|otter|wolf|companion)\b/i.test(person.name) && !/watcher|feeder/i.test(person.name))
            assert.match(person.figure ?? '', /^beast:/, area.id + '/' + person.id);
});
