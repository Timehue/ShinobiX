import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PET_CATALOG } from '../pet/_catalog.js';
import { beginChampionshipRace, checkpointChampionship, ownedRallyPet, prepareChampionship, rallyDaily, rallyProgress } from './_rally.js';
import { rallyActive, rallyStandings } from '../../shared/sunscar/rally-championship.js';
import { rallyProfile } from '../../shared/sunscar/rally-profiles.js';

const now = Date.UTC(2026, 8, 15, 12);
const character = () => ({ name: 'racer', level: 30, ryo: 1000, pets: [{ ...PET_CATALOG['starter-fire'], id: 'my-fire', templateId: 'starter-fire' }] });
test('only owned, registered, available pets can enter', () => {
    assert.equal(ownedRallyPet(character(), 'my-fire').templateId, 'starter-fire');
    assert.throws(() => ownedRallyPet(character(), 'rare-1'), /own companions/);
    assert.throws(() => ownedRallyPet({ pets: [{ id: 'x', name: 'fake' }] }, 'x'), /registered/);
    const c = character();
    assert.throws(() => ownedRallyPet({ ...c, pets: [{ ...c.pets[0], expedition: { endsAt: now + 1000 } }] }, 'my-fire'), /busy/);
});
test('racing uses saved pet stats and freezes them for the championship', () => {
    const c = character();
    const trainedPet = Object.assign(c.pets[0], { speed: 220, attack: 300, defense: 250, hp: 2000 });
    const expected = rallyProfile({ id: 'starter-fire', name: String(PET_CATALOG['starter-fire'].name) }, trainedPet);
    assert.deepEqual(ownedRallyPet(c, 'my-fire').profile, expected);
    const prepared = prepareChampionship(c, 'racer', 'my-fire', now);
    const run = rallyProgress(prepared).current!;
    trainedPet.speed = 1;
    const begun = beginChampionshipRace(prepared, run.id, now);
    assert.deepEqual(rallyProgress(begun).current!.race!.racers[0].pet.profile, expected);
});
test('daily courses are three unique seeded courses and preparation does not spend entry', () => {
    assert.deepEqual(rallyDaily('racer', now), rallyDaily('racer', now + 5000));
    assert.equal(new Set(rallyDaily('racer', now).tracks).size, 3);
    const prepared = prepareChampionship(character(), 'racer', 'my-fire', now);
    assert.equal(rallyProgress(prepared).lastEntryDay, null);
    const run = rallyProgress(prepared).current!;
    assert.throws(() => beginChampionshipRace(prepared, run.id, now + 86400000), /new festival day/);
    const begun = beginChampionshipRace(prepared, run.id, now);
    assert.equal(rallyProgress(begun).lastEntryDay, '2026-09-15');
    assert.deepEqual(beginChampionshipRace(begun, run.id, now + 1000), begun);
    assert.throws(() => prepareChampionship(begun, 'racer', 'my-fire', now), /Resume/);
});
test('three verified races form one championship and pay exactly once', () => {
    let c = prepareChampionship(character(), 'racer', 'my-fire', now);
    const id = rallyProgress(c).current!.id;
    let clock = now;
    let finalBody: Record<string, unknown> = {};
    for (let index = 0; index < 3; index++) {
        c = beginChampionshipRace(c, id, clock);
        let run = rallyProgress(c).current!;
        assert.equal(run.raceIndex, index);
        while (run.status === 'racing') {
            const fromTick = run.race!.tick;
            finalBody = { runId: id, raceIndex: index, fromTick, toTick: fromTick + 300, actions: [] };
            clock += 5000;
            c = checkpointChampionship(c, finalBody, clock).character;
            run = rallyProgress(c).current!;
        }
        assert.equal(run.results.length, index + 1);
        if (index < 2) assert.equal(c.ryo, 1000);
    }
    const progress = rallyProgress(c);
    assert.equal(progress.current!.status, 'complete');
    assert.equal(rallyActive(progress.current, rallyDaily('racer', clock).day), false);
    assert.equal(rallyActive(progress.current, rallyDaily('racer', clock + 86400000).day), false);
    assert.equal(rallyStandings(progress.current!.results).length, 4);
    assert.equal(progress.championships, 1);
    assert.equal(c.ryo, 1000 + progress.current!.reward!.ryo);
    assert.equal(checkpointChampionship(c, finalBody, clock).paid, 0);
    assert.deepEqual(checkpointChampionship(c, finalBody, clock).character, c);
    assert.throws(() => prepareChampionship(c, 'racer', 'my-fire', clock), /daily Grand Prix/);
    assert.ok(prepareChampionship(c, 'racer', 'my-fire', clock + 86400000));
});
test('ready reservations expire by the authoritative festival day and permit another owned companion', () => {
    const c = character();
    c.pets.push({ ...PET_CATALOG['starter-water'], id: 'my-water', templateId: 'starter-water' });
    const prepared = prepareChampionship(c, 'racer', 'my-fire', now);
    const old = rallyProgress(prepared).current!;
    assert.equal(rallyActive(old, rallyDaily('racer', now).day), true);
    assert.equal(rallyActive(old, rallyDaily('racer', now + 86400000).day), false);
    assert.throws(() => beginChampionshipRace(prepared, old.id, now + 86400000), /new festival day/);
    const refreshed = prepareChampionship(prepared, 'racer', 'my-water', now + 86400000);
    const fresh = rallyProgress(refreshed).current!;
    assert.notEqual(fresh.id, old.id);
    assert.equal(fresh.pet.id, 'my-water');
    assert.equal(rallyActive(fresh, rallyDaily('racer', now + 86400000).day), true);
    assert.equal(rallyProgress(beginChampionshipRace(refreshed, fresh.id, now + 86400000)).current!.status, 'racing');
});
test('started racing and between runs remain resumable across the day boundary', () => {
    let c = prepareChampionship(character(), 'racer', 'my-fire', now);
    const id = rallyProgress(c).current!.id;
    c = beginChampionshipRace(c, id, now);
    const nextDay = now + 86400000;
    assert.equal(rallyActive(rallyProgress(c).current, rallyDaily('racer', nextDay).day), true);
    assert.deepEqual(beginChampionshipRace(c, id, nextDay), c);
    assert.throws(() => prepareChampionship(c, 'racer', 'my-fire', nextDay), /Resume/);
    let clock = now;
    while (rallyProgress(c).current!.status === 'racing') {
        const fromTick = rallyProgress(c).current!.race!.tick;
        clock += 5000;
        c = checkpointChampionship(c, { runId: id, raceIndex: 0, fromTick, toTick: fromTick + 300, actions: [] }, clock).character;
    }
    assert.equal(rallyProgress(c).current!.status, 'between');
    assert.equal(rallyActive(rallyProgress(c).current, rallyDaily('racer', nextDay).day), true);
    assert.throws(() => prepareChampionship(c, 'racer', 'my-fire', nextDay), /Resume/);
    const resumed = rallyProgress(beginChampionshipRace(c, id, nextDay)).current!;
    assert.equal(resumed.id, id);
    assert.equal(resumed.raceIndex, 1);
    assert.equal(resumed.status, 'racing');
});
test('clock acceleration, rewinds, altered stats and client placement are not accepted as authority', () => {
    let c = prepareChampionship(character(), 'racer', 'my-fire', now);
    const id = rallyProgress(c).current!.id;
    c = beginChampionshipRace(c, id, now);
    const body = { runId: id, raceIndex: 0, fromTick: 0, toTick: 600, actions: [], place: 1, ryo: 999999, profile: { speed: 99999 } };
    assert.throws(() => checkpointChampionship(c, body, now), /official clock/);
    const advanced = checkpointChampionship(c, body, now + 10000);
    assert.equal(advanced.paid, 0);
    assert.ok(rallyProgress(advanced.character).current!.race!.racers[0].speed < 30);
    assert.throws(() => checkpointChampionship(advanced.character, { ...body, toTick: 900 }, now + 15000), /checkpoint was saved/);
    assert.equal(checkpointChampionship(advanced.character, body, now + 15000).replay, true);
    const resumed = JSON.parse(JSON.stringify(advanced.character));
    assert.deepEqual(rallyProgress(resumed), rallyProgress(advanced.character));
});

test('a started Grand Prix can be withdrawn: no pay, the pet is free, and today stays entered', async () => {
    const { withdrawChampionship } = await import('./_rally.js');
    const { festivalAssignedPetIds } = await import('../pet/_pet-busy.js');
    const prepared = prepareChampionship(character(), 'racer', 'my-fire', now);
    const run = rallyProgress(prepared).current!;
    const begun = beginChampionshipRace(prepared, run.id, now);
    assert.ok(festivalAssignedPetIds(begun).has('my-fire'), 'a racing pet is held by the festival');

    const withdrawn = withdrawChampionship(begun, run.id);
    const progress = rallyProgress(withdrawn);
    assert.equal(progress.current, null);
    assert.equal(progress.championships, rallyProgress(begun).championships, 'a withdrawal is not a finished championship');
    assert.equal(withdrawn.ryo, begun.ryo, 'nothing is paid');
    assert.equal(festivalAssignedPetIds(withdrawn).has('my-fire'), false, 'the pet is free again');
    assert.throws(() => prepareChampionship(withdrawn, 'racer', 'my-fire', now), /daily Grand Prix/, 'today stays entered');
    assert.ok(prepareChampionship(withdrawn, 'racer', 'my-fire', now + 86_400_000), 'tomorrow is open');
    assert.equal(withdrawChampionship(withdrawn, run.id), withdrawn, 'a replayed withdraw changes nothing');
});

test('a delayed start cannot start a different race or reset a saved checkpoint', () => {
    let player = prepareChampionship(character(), 'racer', 'my-fire', now);
    const id = rallyProgress(player).current!.id;
    assert.throws(() => beginChampionshipRace(player, id, now, 1), /race desk/i);
    assert.equal(rallyProgress(player).lastEntryDay, null);
    player = beginChampionshipRace(player, id, now, 0);
    let clock = now;
    while (rallyProgress(player).current!.status === 'racing') {
        const fromTick = rallyProgress(player).current!.race!.tick;
        clock += 5000;
        player = checkpointChampionship(player, { runId: id, raceIndex: 0, fromTick, toTick: fromTick + 300, actions: [] }, clock).character;
        if (!fromTick) assert.equal(beginChampionshipRace(player, id, clock, 0), player);
    }
    assert.throws(() => beginChampionshipRace(player, id, clock, 0), /race desk/i);
    assert.equal(rallyProgress(player).current!.status, 'between');
    const second = beginChampionshipRace(player, id, clock, 1);
    assert.throws(() => beginChampionshipRace(second, id, clock, 0), /race desk/i);
    assert.equal(rallyProgress(second).current!.raceIndex, 1);
    assert.equal(beginChampionshipRace(second, id, clock, 1), second);
});
