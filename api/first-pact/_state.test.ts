import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { FRONTIER_AREAS, RECUT_ROADS } from '../../shared/first-pact-frontier.js';
import { newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea, journeyWalkMask } from '../../shared/first-pact-journey-world.js';
import {
    createFirstPactProgress, FIRST_PACT_DISTRICT_WRITS, FIRST_PACT_FINDING_COST,
    FIRST_PACT_STANDING_COURT_ROUNDS, type FirstPactProgress,
} from '../../shared/first-pact-contract.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

let kv: typeof import('../_storage.js').kv;
let state: typeof import('./_state.js');
let player: string;
let key: string;
let sequence = 0;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    state = await import('./_state.js');
});

beforeEach(async () => {
    player = `first-pact-state-cas-${++sequence}`;
    key = `first-pact:${player}`;
    await kv.set(key, { ...createFirstPactProgress(), mainStep: 'complete' });
});

test('a checkpoint delayed beyond its lease rebases without erasing a Standing Court clear or its proof', async t => {
    const initial = (await kv.get<FirstPactProgress>(key))!;
    await kv.set(key, { ...initial, standingCourt: { ...initial.standingCourt, round: 4, best: 4 } });
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    let release!: () => void;
    let entered!: () => void;
    const reachedWrite = new Promise<void>(resolve => { entered = resolve; });
    const delayedWrite = new Promise<void>(resolve => { release = resolve; });
    const set = kv.set.bind(kv);
    const compareSet = kv.compareSet.bind(kv);
    let held = false;
    const delayFirstProgressWrite = async (writeKey: string) => {
        if (writeKey === key && !held) {
            held = true;
            entered();
            await delayedWrite;
        }
    };
    // Hold either storage primitive so this also fails with the original
    // unconditional set, rather than hanging while waiting for a CAS call.
    t.mock.method(kv, 'set', async (...args: Parameters<typeof kv.set>) => {
        await delayFirstProgressWrite(args[0]);
        return set(...args);
    });
    t.mock.method(kv, 'compareSet', async (...args: Parameters<typeof kv.compareSet>) => {
        await delayFirstProgressWrite(args[0]);
        return compareSet(...args);
    });

    const position = { x: 68, y: 46, district: 'gateworks' as const };
    const checkpoint = state.checkpointFirstPact(player, position);
    try {
        await reachedWrite;
        now += 6_000;
        const won = await state.settleFirstPactStandingCourtBattle(
            player, FIRST_PACT_STANDING_COURT_ROUNDS[4].id, 'win', 'showdown:finishing-win',
        );
        assert.equal(won.advanced, true);
        assert.equal(won.progress.courtStanding, 400);
    } finally {
        release();
    }
    const result = await checkpoint;
    const stored = (await kv.get<FirstPactProgress>(key))!;
    assert.equal(result.checkpointed, true);
    assert.equal(stored.courtStanding, 400);
    assert.equal(stored.standingCourt.round, 0);
    assert.equal(stored.standingCourt.clears, 1);
    assert.deepEqual(stored.standingCourt.battleProofs, ['showdown:finishing-win']);
    assert.deepEqual(stored.lastPosition, position);
    assert.deepEqual(result.progress, stored);
});

test('a finding write with a lost acknowledgement is preserved and its retry does not spend twice', async t => {
    const writId = FIRST_PACT_DISTRICT_WRITS[0].id;
    await kv.set(key, { ...createFirstPactProgress(), mainStep: 'complete',
        courtStanding: 2 * FIRST_PACT_FINDING_COST, writs: [writId] });
    const compareSet = kv.compareSet.bind(kv);
    let lostReply = false;
    t.mock.method(kv, 'compareSet', async (...args: Parameters<typeof kv.compareSet>) => {
        const swapped = await compareSet(...args);
        if (args[0] === key && swapped && !lostReply) {
            lostReply = true;
            throw new Error('injected committed write acknowledgement loss');
        }
        return swapped;
    });

    await assert.rejects(state.enterFirstPactFindingForPlayer(player, writId), /acknowledgement loss/);
    const committed = (await kv.get<FirstPactProgress>(key))!;
    assert.equal(committed.courtStanding, FIRST_PACT_FINDING_COST);
    assert.deepEqual(committed.findings, [writId]);
    const retry = await state.enterFirstPactFindingForPlayer(player, writId);
    assert.equal(retry.entered, false);
    assert.equal(retry.progress.courtStanding, FIRST_PACT_FINDING_COST);
    assert.deepEqual(retry.progress.findings, [writId]);
});

test('a definite CAS conflict re-evaluates finding affordability against the latest progress', async t => {
    const writId = FIRST_PACT_DISTRICT_WRITS[0].id;
    await kv.set(key, { ...createFirstPactProgress(), mainStep: 'complete',
        courtStanding: FIRST_PACT_FINDING_COST, writs: [writId] });
    const compareSet = kv.compareSet.bind(kv);
    let raced = false;
    t.mock.method(kv, 'compareSet', async (...args: Parameters<typeof kv.compareSet>) => {
        if (args[0] === key && !raced) {
            raced = true;
            const current = (await kv.get<FirstPactProgress>(key))!;
            await kv.set(key, { ...current, courtStanding: 0 });
        }
        return compareSet(...args);
    });

    const result = await state.enterFirstPactFindingForPlayer(player, writId);
    assert.equal(result.entered, false);
    assert.equal(result.progress.courtStanding, 0);
    assert.deepEqual(result.progress.findings, []);
});

test('repeated CAS rejection is bounded and never falls through to an unconditional progress write', async t => {
    const before = await kv.get(key);
    let attempts = 0;
    t.mock.method(kv, 'compareSet', async () => { attempts++; return false; });
    await assert.rejects(state.enterFirstPact(player), /first-pact-progress-conflict/);
    assert.equal(attempts, 5);
    assert.deepEqual(await kv.get(key), before);
});

const roadEnd = (road: string, end: 0 | 1) => {
    const [x, y] = journeyArea(road)!.sites.find(site => site.id === FRONTIER_AREAS.get(road)!.road!.ends[end])!.tile;
    return { area: road, x, y };
};
/** A save from before the roads were recut carries no mark. */
async function olderJourney(patch: Partial<JourneyProgress>) {
    const { roadCut: _unmarked, ...before } = newJourney();
    const journey: JourneyProgress = { ...before, scene: null, revision: 7, ...patch };
    await kv.set(key, { ...createFirstPactProgress(), journey });
    return journey;
}

test('an older save on any road stands at the end it had reached, and loses nothing else', async () => {
    for (const road of RECUT_ROADS) {
        const handler = road.replace('-road', '-handler');
        // Places on the old 160-tile map, on either side of its handler.
        for (const [x, y] of [[0, 48], [24, 26], [40, 14], [100, 58], [159, 48]]) for (const cleared of [[], [handler]]) {
            const before = await olderJourney({ position: { area: road, x, y }, cleared, notes: ['chalk'] });
            const read = (await state.readFirstPactProgress(player)).journey!;
            assert.deepEqual(read, { ...before, position: roadEnd(road, cleared.length && x >= 100 ? 1 : 0), roadCut: RECUT_ROADS }, road + ' ' + x);
        }
    }
});

test('a recut road is only settled once, so later steps are kept', async () => {
    for (const road of RECUT_ROADS) {
        await olderJourney({ position: { area: road, x: 140, y: 48 } });
        await state.updateFirstPactProgress(player, progress => progress);
        const area = journeyArea(road)!, floor = journeyWalkMask(area, false), i = floor.findIndex((open, at) => open === 1 && at > area.width * 10);
        const position = { area: road, x: i % area.width, y: Math.floor(i / area.width) };
        assert.notDeepEqual(position, roadEnd(road, 0));
        await state.updateFirstPactProgress(player, progress => ({ ...progress, journey: { ...progress.journey!, position } }));
        const again = (await state.readFirstPactProgress(player)).journey!;
        assert.deepEqual(again.position, position);
        assert.deepEqual(again.roadCut, RECUT_ROADS);
    }
});

test('an open bout and a pending wild animal from an old road survive the move', async () => {
    for (const road of RECUT_ROADS) {
        const fight = { sessionId: 'open', encounter: road.replace('-road', '-handler'), party: ['loan:standard-1'] } as unknown as JourneyProgress['fight'];
        const wildVisit = { enteredAt: 5, slots: { 2: 'token' } };
        await olderJourney({ position: { area: road, x: 90, y: 48 }, fight, wildVisit });
        const moved = (await state.updateFirstPactProgress(player, progress => progress)).journey!;
        assert.deepEqual(moved.position, roadEnd(road, 0));
        assert.deepEqual(moved.fight, fight);
        assert.deepEqual(moved.wildVisit, wildVisit);
        assert.equal(moved.revision, 7, 'the open bout still answers to its revision');
    }
});

test('a road parked behind the Court lobby is moved too, and a place off the roads is left alone', async () => {
    const lobby = { area: 'tournament-lobby', x: 4, y: 6 };
    for (const road of RECUT_ROADS) {
        await olderJourney({ position: lobby, lobbyReturn: { position: { area: road, x: 150, y: 48 }, scene: null }, cleared: [road.replace('-road', '-handler')] });
        const read = (await state.readFirstPactProgress(player)).journey!;
        assert.deepEqual(read.position, lobby);
        assert.deepEqual(read.lobbyReturn, { position: roadEnd(road, 1), scene: null });
    }
    const home = await olderJourney({ position: { area: 'home-bank', x: 24, y: 33 } });
    assert.deepEqual((await state.readFirstPactProgress(player)).journey!, { ...home, roadCut: RECUT_ROADS });
    // A journey begun on the new roads is already marked, so nothing moves it.
    const fresh: JourneyProgress = { ...newJourney(), scene: null, position: roadEnd('skyweir-road', 1) };
    await kv.set(key, { ...createFirstPactProgress(), journey: fresh });
    assert.deepEqual((await state.readFirstPactProgress(player)).journey, fresh);
});
