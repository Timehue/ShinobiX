import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PET_CATALOG } from '../../../api/pet/_catalog.js';
import { beginChampionshipRace, checkpointChampionship, makeRallyEntrants, prepareChampionship, rallyDaily, rallyProgress } from '../../../api/festival/_rally.js';
import { createRallyRace, stepRally, validateRallyActions } from '../../../shared/sunscar/rally-simulation.js';
import type { RallyAction } from '../../../shared/sunscar/rally-types.js';
import { rallyInputBatch, replayPendingRallyInputs } from '../features/sunscar/rally-checkpoints';
import { requestRally } from './sunscar-rally';

const now = Date.UTC(2026, 8, 15, 12);
const character = () => ({ name: 'racer', level: 30, ryo: 1000, pets: [{ ...PET_CATALOG['starter-fire'], id: 'my-fire', templateId: 'starter-fire' }] });

test('the race desk rejects damaged and mismatched saves before opening or advancing a course', async t => {
    const prepared = prepareChampionship(character(), 'racer', 'my-fire', now);
    const runId = rallyProgress(prepared).current!.id;
    const race = beginChampionshipRace(prepared, runId, now);
    const checkpoint = { action: 'checkpoint', runId, raceIndex: 0, fromTick: 0, toTick: 240, actions: [] };
    const saved = checkpointChampionship(race, checkpoint, now + 4000).character;
    const progress = rallyProgress(saved), current = progress.current!;
    const daily = rallyDaily('racer', now);
    const result = { ok: true, daily, progress, character: saved, _saveVersion: 7, serverNow: now + 4000 };
    let body: unknown = result;
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    const read = () => requestRally('racer', checkpoint);
    assert.equal((await read()).progress.current?.race?.tick, 240);
    for (const damaged of [
        { serverNow: 'invalid' }, { progress: null }, { daily: { ...daily, tracks: ['missing'] } },
        { daily: { ...daily, rivals: ['unavailable', ...daily.rivals.slice(1)] } },
        { _saveVersion: 0 }, { character: { ...saved, name: 'another' } }, { character: null },
        { progress: rallyProgress(race) }, { progress: { ...progress, current: { ...current, id: 'elsewhere' } } },
        { progress: { ...progress, current: { ...current, raceIndex: 1 } } },
        { progress: { ...progress, current: { ...current, race: { ...current.race, racers: [] } } } },
    ]) {
        body = { ...result, ...damaged };
        await assert.rejects(read(), /race|checkpoint/i);
    }
    body = { ok: true, daily, progress, serverNow: now };
    assert.equal((await requestRally('racer')).progress.current?.id, runId);
    body = { ok: true };
    await assert.rejects(requestRally('racer'), /race/i);
});

test('a missing or busy pet can be replaced before the entry is spent', () => {
    const companion = { ...PET_CATALOG['starter-water'], id: 'water', templateId: 'starter-water' };
    const prepared = prepareChampionship(character(), 'racer', 'my-fire', now);
    const old = rallyProgress(prepared).current!;
    for (const pets of [[companion], [{ ...character().pets[0], expedition: { endsAt: now + 30_000 } }, companion]]) {
        const changed = { ...prepared, pets };
        assert.throws(() => beginChampionshipRace(changed, old.id, now), /own companions|busy/);
        const replacement = prepareChampionship(changed, 'racer', 'water', now);
        const next = rallyProgress(replacement);
        assert.equal(next.lastEntryDay, null);
        assert.equal(next.current?.pet.id, 'water');
        assert.notEqual(next.current?.id, old.id);
        assert.throws(() => beginChampionshipRace(replacement, old.id, now), /changed/);
        const racing = beginChampionshipRace(replacement, next.current!.id, now);
        assert.equal(rallyProgress(racing).lastEntryDay, next.current!.day);
        assert.throws(() => prepareChampionship(racing, 'racer', 'water', now), /Resume/);
    }
});

test('a full race day keeps every genuine checkpoint and rejects impossible rosters and podiums', async t => {
    let clock = now;
    let saved = prepareChampionship(character(), 'racer', 'my-fire', now);
    const daily = rallyDaily('racer', now);
    const runId = rallyProgress(saved).current!.id;
    let body: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    async function accept(action: Record<string, unknown>) {
        const progress = rallyProgress(saved), run = progress.current!;
        const preview = run.status === 'ready' || run.status === 'between'
            ? createRallyRace(run.seed + run.results.length, run.tracks[run.results.length], makeRallyEntrants(run.pet, run.rivals))
            : undefined;
        const data = { ok: true, character: saved, _saveVersion: 6, daily, progress, serverNow: clock, preview };
        body = data;
        const receipt = await requestRally('racer', action);
        // JSON sends the lead racer's starting distance (-0) as 0.
        assert.deepEqual(receipt.progress, JSON.parse(JSON.stringify(progress)));
    }
    await accept({ action: 'prepare', petId: 'my-fire' });
    for (let index = 0; index < 3; index++) {
        saved = beginChampionshipRace(saved, runId, clock);
        await accept({ action: 'begin', raceIndex: index, runId });
        while (rallyProgress(saved).current!.status === 'racing') {
            const fromTick = rallyProgress(saved).current!.race!.tick;
            const input = { action: 'checkpoint', runId, raceIndex: index, fromTick, toTick: fromTick + 300, actions: [] };
            clock += 5000;
            saved = checkpointChampionship(saved, input, clock).character;
            await accept(input);
        }
    }
    const final = rallyProgress(saved);
    const run = final.current!, first = run.results[0];
    const reached = { ok: true, daily, progress: final, serverNow: clock };
    body = reached;
    assert.equal((await requestRally('racer')).progress.current?.reward?.ryo, run.reward?.ryo);
    for (const bad of [
        { rivals: [...run.rivals.slice(0, 2), 'unknown'] },
        { tracks: run.tracks.map(() => run.tracks[0]) },
        { results: run.results.slice(0, 2) },
        { results: [{ ...first, placements: first.placements.map(() => first.placements[0]) }, ...run.results.slice(1)] },
        { race: { ...run.race, finished: false } }, { race: { ...run.race, shots: [null] } },
        { race: { ...run.race, racers: run.race!.racers.map(r => ({ ...r, processed: null })) } },
        { reward: { ...run.reward, place: 'unknown' } },
    ]) {
        body = { ...reached, progress: { ...final, current: { ...run, ...bad } } };
        await assert.rejects(requestRally('racer'), /could not confirm/);
    }
});

test('a busy input stream splits only between ticks and replays identically after a delayed reply', () => {
    const prepared = prepareChampionship(character(), 'racer', 'my-fire', now);
    const runId = rallyProgress(prepared).current!.id;
    let saved = beginChampionshipRace(prepared, runId, now);
    const initial = rallyProgress(saved).current!.race!;
    const predicted = structuredClone(initial);
    const pending: RallyAction[] = [];
    for (let tick = 0; tick < 600; tick++) {
        const actions: RallyAction[] = [
            { tick, kind: tick % 2 ? 'left' : 'right' }, { tick, kind: 'attack' }, { tick, kind: 'jump' },
            ...(tick % 4 ? [] : [{ tick, kind: 'technique' as const }]),
        ];
        stepRally(predicted, actions);
        pending.push(...actions);
    }
    assert.equal(rallyInputBatch(0, 600, []).to, 300);
    assert.throws(() => validateRallyActions(pending.filter(a => a.tick < 300), 0, 300));
    let from = 0;
    const received: RallyAction[] = [];
    while (from < predicted.tick) {
        const { to, actions } = rallyInputBatch(from, predicted.tick, pending);
        assert.ok(to > from && to <= from + 300);
        assert.deepEqual(validateRallyActions(actions, from, to), actions);
        received.push(...actions);
        saved = checkpointChampionship(saved, { runId, raceIndex: 0, fromTick: from, toTick: to, actions }, now + 10_000).character;
        const ack = rallyProgress(saved).current!.race!;
        assert.equal(ack.tick, to);
        assert.deepEqual(replayPendingRallyInputs(ack, predicted.tick, pending.filter(a => a.tick >= to), 0), predicted);
        from = to;
    }
    assert.deepEqual(received, pending);
    assert.deepEqual(rallyProgress(saved).current?.race, predicted);
});

test('a resumed race needs usable shots and finish markers while older projectile defaults still work', async t => {
    const prepared = prepareChampionship(character(), 'racer', 'my-fire', now);
    const runId = rallyProgress(prepared).current!.id;
    const saved = beginChampionshipRace(prepared, runId, now);
    const progress = rallyProgress(saved), current = progress.current!, race = current.race!;
    const shot = { ownerId: 'player', element: race.racers[0].pet.element, distance: 5, lane: 0, remaining: 20, slowTicks: 44 };
    let payload: unknown = { ...race, shots: [shot] };
    t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, progress: { ...progress, current: { ...current, race: payload } },
        daily: rallyDaily('racer', now), serverNow: now }));
    assert.equal((await requestRally('racer')).progress.current?.race?.shots.length, 1);
    for (const broken of [{ distance: 1 }, { ...shot, element: 'unknown' }, { ...shot, ownerId: 'absent' },
        { ...shot, lane: null }, { ...shot, speed: 'fast' }, { ...shot, width: -1 }, { ...shot, remaining: -2 }]) {
        payload = { ...race, shots: [broken] };
        await assert.rejects(requestRally('racer'), /confirm/i);
    }
    payload = { ...race, racers: race.racers.map(r => ({ ...r, finishTick: undefined })) };
    await assert.rejects(requestRally('racer'), /confirm/i);
});

test('a delayed race desk read cannot outlive its sign-in', async t => {
    const { setActivePlayer } = await import('../authFetch');
    const reply = { ok: true, progress: rallyProgress(character()), daily: rallyDaily('racer', now), serverNow: now };
    setActivePlayer('racer');
    t.after(() => setActivePlayer(null));
    t.mock.method(globalThis, 'fetch', async () => {
        setActivePlayer(null);
        setActivePlayer('racer');
        return Response.json(reply);
    });
    await assert.rejects(requestRally('racer'));
});
