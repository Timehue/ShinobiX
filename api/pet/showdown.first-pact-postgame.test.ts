import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import {
    createFirstPactProgress,
    FIRST_PACT_DISTRICT_WRITS,
    FIRST_PACT_TOURNAMENT,
    FIRST_PACT_EXHIBITION_LENGTH,
    FIRST_PACT_EXHIBITION_ROUNDS,
    FIRST_PACT_EXHIBITION_STANDING,
    FIRST_PACT_UNBROKEN_ROUNDS,
    type FirstPactProgress,
} from '../../shared/first-pact-contract.js';
import type { ShowdownSession } from '../_pet-showdown/engine.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'first-pact-postgame-test-secret';

let PLAYER: string;
let caseIndex = 0;
const PET_IDS = ['own-a', 'own-b', 'own-c', 'own-d'];
let kv: typeof import('../_storage.js').kv;
let showdown: typeof import('./showdown.js').default;
let state: typeof import('../first-pact/state.js').default;
let token: string;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    showdown = (await import('./showdown.js')).default as unknown as typeof showdown;
    state = (await import('../first-pact/state.js')).default as unknown as typeof state;
});

beforeEach(async () => {
    PLAYER = `fppostgame${++caseIndex}`;
    token = (await import('../_auth.js')).issuePlayerToken(PLAYER)!;
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    await kv.set(`first-pact:${PLAYER}`, { ...createFirstPactProgress(), mainStep: 'complete' });
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: {
        name: PLAYER, level: 100,
        pets: PET_IDS.map(id => ({ id, name: id, element: 'Water', role: 'defender',
            rarity: 'standard', level: 90, hp: 800, attack: 120, defense: 95, speed: 105,
            jutsus: [{ name: 'Tide', power: 90, kind: 'damage' }] })),
    } });
});

async function call(handler: typeof showdown | typeof state, body: Record<string, unknown>) {
    const out = { status: 200, body: {} as Record<string, any> };
    const res = { setHeader() { return res; }, status(status: number) { out.status = status; return res; },
        json(value: Record<string, any>) { out.body = value; return res; }, end() { return res; } };
    await handler({ method: 'POST', body: { playerName: PLAYER, ...body },
        headers: { 'x-player-token': token }, socket: { remoteAddress: '127.0.0.95' } } as never, res as never);
    return out;
}
const pact = (body: Record<string, unknown>) => call(state, body);
const battle = (body: Record<string, unknown>) => call(showdown, body);
const progress = async () => (await kv.get<FirstPactProgress>(`first-pact:${PLAYER}`))!;

/** Seal a terminal result onto a started session, then claim it. Combat itself is covered elsewhere. */
async function finish(sessionId: string, outcome: 'win' | 'loss') {
    const key = `pet:showdown:${PLAYER}:${sessionId}`;
    const session = (await kv.get<ShowdownSession>(key))!;
    await kv.set(key, { ...session, finished: true, outcome }, { ex: 45 * 60 });
    const claimed = await battle({ action: 'turn', sessionId, commands: [] });
    assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
    return claimed.body;
}

async function draftRun() {
    const started = await pact({ action: 'exhibition-start' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.exhibition.pool.length, 6);
    const ids = started.body.exhibition.pool.slice(0, 4).map((pet: { id: string }) => pet.id);
    const drafted = await pact({ action: 'exhibition-draft', petIds: ids });
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    return drafted.body.exhibition;
}

test('an Exhibition round fields the server\'s rentals, never pets the browser names', async () => {
    const run = await draftRun();
    const started = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id, petIds: PET_IDS });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const fielded = started.body.state.player.map((pet: { id: string }) => pet.id);
    assert.deepEqual(fielded, run.team.map((pet: { id: string }) => pet.id));
    assert.ok(fielded.every((id: string) => id.startsWith('rental-')));
    const skipped = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[2].id });
    assert.equal(skipped.status, 409, 'rounds are fought in order');
});

test('a returning player keeps the final stable win and an answered writ across a repeat crossing', async () => {
    const writ = FIRST_PACT_DISTRICT_WRITS[0];
    const final = FIRST_PACT_TOURNAMENT.find(round => round.requiredWins === 2)!;
    await kv.set(`first-pact:${PLAYER}`, {
        ...createFirstPactProgress(), version: 9, chapter: 2, courtStanding: 200,
        stableQuest: { status: 'accepted', tournamentWins: 2, battleProofs: ['quarter', 'semi'] },
    });
    for (const encounter of [final, writ]) {
        const id = 'retained-' + encounter.id;
        await kv.set(`sd-fp:${PLAYER}:${id}`, { encounterId: encounter.id });
        await kv.set(`pet:showdown:${PLAYER}:${id}`, {
            sessionId: id, bindingKind: 'first-pact', finished: true, outcome: 'win', player: [],
        });
    }
    // A state read can settle a retained session before the crossing itself is saved.
    for (const action of ['journey-state', 'journey-enter', 'journey-enter']) {
        const result = await pact({ action });
        assert.equal(result.status, 200);
        const saved = await progress();
        assert.equal(saved.courtStanding, 200 + 300 + writ.standing);
        assert.equal(saved.stableQuest.status, 'complete');
        assert.deepEqual(saved.stableQuest.battleProofs, ['quarter', 'semi', 'showdown:retained-' + final.id]);
        assert.deepEqual(saved.writs, [writ.id]);
        assert.deepEqual(saved.writProofs, ['showdown:retained-' + writ.id]);
        assert.equal(!!saved.journey, action === 'journey-enter');
    }
});

test('the crossing preserves an old Exhibition trade and charges an expired round once', async () => {
    await kv.set(`first-pact:${PLAYER}`, { ...createFirstPactProgress(), version: 9, mainStep: 'complete' });
    const run = await draftRun();
    const first = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    assert.equal(first.status, 200);
    const won = await finish(String(first.body.state.sessionId), 'win');
    const offered = won.firstPact.exhibition.offered;
    assert.equal(offered.length, 4);

    const arrival = await pact({ action: 'journey-enter' });
    assert.equal(arrival.status, 200);
    assert.equal(arrival.body.progress.journey.veteran, true);
    assert.deepEqual(arrival.body.progress.journey.party, []);
    assert.equal(arrival.body.exhibition.runId, run.runId);
    assert.equal(arrival.body.exhibition.round, 1);
    assert.deepEqual(arrival.body.exhibition.team, run.team);
    assert.deepEqual(arrival.body.exhibition.offered, offered);
    const staleDraft = await pact({ action: 'exhibition-abandon' });
    assert.equal(staleDraft.status, 409);
    assert.match(String(staleDraft.body.error), /registrar/);

    const lobby = await pact({ action: 'journey-visit-lobby', revision: arrival.body.progress.journey.revision });
    assert.equal(lobby.status, 200);
    const registrar = await pact({ action: 'journey-walk', revision: lobby.body.progress.journey.revision,
        tiles: [[6,7], [6,6], [6,5], [6,4]] });
    assert.equal(registrar.status, 200);
    const second = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[1].id });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    const sessionId = String(second.body.state.sessionId);
    const staleBattle = await battle({ action: 'first-pact', encounterId: 'court-menagerie', petIds: PET_IDS });
    assert.equal(staleBattle.status, 410);
    assert.match(String(staleBattle.body.error), /Court campaign has closed/);
    const live = await pact({ action: 'journey-state' });
    assert.equal(live.body.previousBattle, sessionId);
    // Simulate the 45-minute session expiring while the longer-lived run pointer survives.
    await kv.del(`pet:showdown:${PLAYER}:${sessionId}`);
    const expired = await pact({ action: 'journey-state' });
    assert.equal(expired.status, 200);
    assert.equal(expired.body.previousBattle, undefined);
    assert.equal(expired.body.exhibition.status, 'lost');
    assert.deepEqual(expired.body.progress.journey.cleared, []);
    const refreshed = await pact({ action: 'journey-state' });
    assert.equal(refreshed.status, 200);
    assert.deepEqual(refreshed.body.exhibition, expired.body.exhibition);
    assert.deepEqual(refreshed.body.progress.journey, expired.body.progress.journey);
});

test('a win offers one trade from the beaten stable; the trade swaps in place, once', async () => {
    await draftRun();
    const started = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    const settled = await finish(String(started.body.state.sessionId), 'win');
    const view = settled.firstPact.exhibition;
    assert.equal(view.round, 1);
    assert.equal(view.offered.length, 4);
    const outgoing = view.team[1].id;
    const incoming = view.offered[0];
    const traded = await pact({ action: 'exhibition-swap', outPetId: outgoing, inPetId: incoming.id });
    assert.equal(traded.status, 200, JSON.stringify(traded.body));
    assert.equal(traded.body.exhibition.team[1].templateId, incoming.templateId, 'the recruit takes the traded slot');
    assert.equal(traded.body.exhibition.offered, null);
    assert.equal((await pact({ action: 'exhibition-swap', outPetId: view.team[0].id, inPetId: view.offered[1].id })).status, 409, 'one trade per win');
    assert.equal((await pact({ action: 'exhibition-swap', outPetId: 'own-a', inPetId: incoming.id })).status, 409);
});

test('walking away from an Exhibition round and starting it again costs the run', async () => {
    await draftRun();
    const round = FIRST_PACT_EXHIBITION_ROUNDS[0].id;
    const first = await battle({ action: 'first-pact', encounterId: round });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const again = await battle({ action: 'first-pact', encounterId: round });
    assert.equal(again.status, 409, 'the abandoned round settled as a loss, so the run is over');
    assert.equal((await pact({ action: 'state' })).body.exhibition.status, 'lost');
    assert.equal(await kv.get(`pet:showdown:${PLAYER}:${first.body.state.sessionId}`), null, 'the abandoned fight cannot be finished later');
});

test('a won round left unclaimed still counts, and offers the stable it faced', async () => {
    await draftRun();
    const first = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    const firstId = String(first.body.state.sessionId);
    const key = `pet:showdown:${PLAYER}:${firstId}`;
    const session = (await kv.get<ShowdownSession>(key))!;
    await kv.set(key, { ...session, finished: true, outcome: 'win' }, { ex: 45 * 60 });
    const next = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[1].id });
    assert.equal(next.status, 200, JSON.stringify(next.body));
    const progressed = await finish(String(next.body.state.sessionId), 'win');
    assert.equal(progressed.firstPact.exhibition.round, 2);
    // The second round's own win replaced the first's offer: the trade is
    // always the stable that was just beaten.
    const faced = (await kv.get<ShowdownSession>(`pet:showdown:${PLAYER}:${next.body.state.sessionId}`))!.enemy.map((pet) => pet.id);
    assert.deepEqual(progressed.firstPact.exhibition.offered.map((pet: { id: string }) => pet.id), faced);
});

test('an Unbroken fight walked away from ends the attempt; a withdrawn attempt does not haunt the next', async () => {
    assert.equal((await pact({ action: 'replay-unbroken-start', hard: false })).status, 200);
    const round = FIRST_PACT_UNBROKEN_ROUNDS[0].id;
    const settings = { hard: false, unbroken: true };
    assert.equal((await battle({ action: 'first-pact', encounterId: round, petIds: PET_IDS, replay: settings })).status, 200);
    const restarted = await battle({ action: 'first-pact', encounterId: round, petIds: PET_IDS, replay: settings });
    assert.equal(restarted.status, 409, 'the walked-away fight was the loss that ended the attempt');
    assert.equal((await progress()).replays.run, null);

    assert.equal((await pact({ action: 'replay-unbroken-start', hard: false })).status, 200);
    assert.equal((await battle({ action: 'first-pact', encounterId: round, petIds: PET_IDS, replay: settings })).status, 200);
    assert.equal((await pact({ action: 'replay-unbroken-abandon' })).status, 200);
    assert.equal((await pact({ action: 'replay-unbroken-start', hard: false })).status, 200);
    assert.deepEqual((await progress()).replays.run, { hard: false, round: 0 }, 'the old fight settled against the old attempt');
    assert.equal((await battle({ action: 'first-pact', encounterId: round, petIds: PET_IDS, replay: settings })).status, 200);
});

test('a veteran can finish a retained Hard Unbroken round with the original carried roster', async () => {
    const round = 2;
    const original = await progress();
    await kv.set(`first-pact:${PLAYER}`, { ...original, version: 9,
        replays: { ...original.replays, run: { hard: true, round } } });
    const entry = await pact({ action: 'journey-enter' });
    const lobby = await pact({ action: 'journey-visit-lobby', revision: entry.body.progress.journey.revision });
    const arrived = await pact({ action: 'journey-walk', revision: lobby.body.progress.journey.revision,
        tiles: [[6,7], [6,6], [6,5], [6,4]] });
    assert.equal(arrived.status, 200);
    const encounterId = FIRST_PACT_UNBROKEN_ROUNDS[round].id;
    const started = await battle({ action: 'first-pact', encounterId, replay: { hard: true, unbroken: true }, petIds: PET_IDS });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.deepEqual(started.body.state.player.map((pet: { id: string }) => pet.id), PET_IDS);
    await finish(String(started.body.state.sessionId), 'win');
    const refreshed = await pact({ action: 'journey-state' });
    assert.deepEqual(refreshed.body.progress.replays.run, { hard: true, round: round + 1 });
    assert.deepEqual(refreshed.body.progress.journey.cleared, []);
    assert.equal((await pact({ action: 'replay-unbroken-start', hard: true })).status, 409);
});

test('a refused Exhibition action returns the run as it stands', async () => {
    const run = await draftRun();
    const refused = await pact({ action: 'exhibition-swap', outPetId: run.team[0].id, inPetId: 'nobody' });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.exhibition.runId, run.runId);
    assert.equal(refused.body.exhibition.status, 'active');
});

test('a conceded Exhibition round ends the run and returns its view', async () => {
    await draftRun();
    const started = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    const conceded = await battle({ action: 'forfeit', sessionId: String(started.body.state.sessionId) });
    assert.equal(conceded.status, 200, JSON.stringify(conceded.body));
    assert.equal(conceded.body.firstPact.exhibition.status, 'lost');
});

test('a loss ends the run, keeps the best streak and pays nothing', async () => {
    await draftRun();
    const first = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    await finish(String(first.body.state.sessionId), 'win');
    const second = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[1].id });
    const lost = await finish(String(second.body.state.sessionId), 'loss');
    assert.equal(lost.firstPact.exhibition.status, 'lost');
    assert.equal((await progress()).exhibition.best, 1);
    assert.equal((await progress()).courtStanding, 0);
    assert.equal((await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[2].id })).status, 409);
});

test('a full run pays Court Standing once a day and credits Stable Champion', async () => {
    for (let pass = 0; pass < 2; pass++) {
        await draftRun();
        for (let index = 0; index < FIRST_PACT_EXHIBITION_LENGTH; index++) {
            const started = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[index].id });
            assert.equal(started.status, 200, JSON.stringify(started.body));
            await finish(String(started.body.state.sessionId), 'win');
        }
    }
    const after = await progress();
    assert.equal(after.exhibition.clears, 2);
    assert.equal(after.courtStanding, FIRST_PACT_EXHIBITION_STANDING, 'the second clear the same day pays nothing');
    const read = await pact({ action: 'state' });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const save = await kv.get<{ character: { serverTitles?: string[] } }>(`save:${PLAYER}`);
    assert.ok(save?.character.serverTitles?.includes('Stable Champion'));
});

test('an Unbroken Hard replay fights stronger opponents and never touches the story record', async () => {
    const story = await progress();
    assert.equal((await pact({ action: 'replay-unbroken-start', hard: true })).status, 200);
    const round = FIRST_PACT_UNBROKEN_ROUNDS[0];
    const wrongSetting = await battle({ action: 'first-pact', encounterId: round.id, petIds: PET_IDS, replay: { hard: false, unbroken: true } });
    assert.equal(wrongSetting.status, 409, 'a Hard attempt is fought on Hard');
    const started = await battle({ action: 'first-pact', encounterId: round.id, petIds: PET_IDS, replay: { hard: true, unbroken: true } });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.ok(started.body.state.enemy.every((pet: { level: number }) => pet.level === 98), 'Hard opponents stand eight levels above the mirror');
    await finish(String(started.body.state.sessionId), 'win');
    const after = await progress();
    assert.deepEqual(after.replays.run, { hard: true, round: 1 });
    assert.deepEqual(after.finalTrial, story.finalTrial);
    assert.equal(after.courtStanding, story.courtStanding);
});

test('a replay needs the battle won first', async () => {
    const unanswered = await battle({ action: 'first-pact', encounterId: 'writ-audit', petIds: PET_IDS, replay: { hard: false, unbroken: false } });
    assert.equal(unanswered.status, 409);
});

test('the registrar can retire an unfinished draft or a team with a missing rental', async () => {
    const draft = (await pact({ action: 'exhibition-start' })).body.exhibition;
    const retire = (runId: string) => pact({ action: 'exhibition-abandon', runId });
    assert.equal((await retire(draft.runId)).body.exhibition.status, 'lost');
    const first = await draftRun();
    const { exhibitionKey, readExhibition } = await import('../first-pact/_exhibition.js');
    const run = (await readExhibition(PLAYER))!;
    await kv.set(exhibitionKey(PLAYER), { ...run, pool: run.pool.slice(1) });
    assert.equal((await pact({ action: 'state' })).body.exhibition.team.length, 3);
    assert.equal((await retire(first.runId)).body.exhibition.status, 'lost');
    const replacement = await draftRun();
    assert.notEqual(replacement.runId, first.runId);
    assert.equal((await retire(first.runId)).status, 409);
    assert.equal((await pact({ action: 'state' })).body.exhibition.status, 'active');
});

test('a delayed withdrawal leaves the next live round playable', async () => {
    const retired = await draftRun();
    await pact({ action: 'exhibition-abandon', runId: retired.runId });
    const replacement = await draftRun();
    const opened = await battle({ action: 'first-pact', encounterId: replacement.nextRoundId });
    assert.equal(opened.status, 200);
    const retry = await pact({ action: 'exhibition-abandon', runId: retired.runId });
    assert.equal(retry.status, 409);
    assert.equal(retry.body.exhibition.runId, replacement.runId);
    assert.equal(retry.body.exhibition.status, 'active');
    const won = await finish(opened.body.state.sessionId, 'win');
    assert.equal(won.firstPact.exhibition.round, 1);
});

test('drafts require four exact rentals and a refused order leaves the current leads untouched', async () => {
    const draft = (await pact({ action: 'exhibition-start' })).body.exhibition;
    const ids = draft.pool.slice(0, 4).map((pet: { id: string }) => pet.id);
    const draftFour = (petIds: string[]) => pact({ action: 'exhibition-draft', runId: draft.runId, petIds });
    assert.equal((await draftFour([...ids, ids[2]])).status, 400);
    assert.equal((await draftFour(ids)).status, 200);
    const reversed = [...ids].reverse();
    assert.equal((await pact({ action: 'exhibition-order', runId: 'old-run', petIds: reversed })).status, 409);
    assert.equal((await pact({ action: 'exhibition-order', runId: draft.runId, petIds: [...reversed, ''] })).status, 400);
    assert.deepEqual((await pact({ action: 'state' })).body.exhibition.team.map((p: { id: string }) => p.id), ids);
    assert.equal((await pact({ action: 'exhibition-order', runId: draft.runId, petIds: reversed })).status, 200);
    const opened = await battle({ action: 'first-pact', encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    assert.deepEqual(opened.body.state.player.map((p: { id: string }) => p.id), reversed);
});

test('an incomplete rental record can be viewed and withdrawn without losing saved progress', async () => {
    const run = await draftRun();
    const { exhibitionKey, readExhibition } = await import('../first-pact/_exhibition.js');
    const current = (await readExhibition(PLAYER))!;
    const before = (await progress()).exhibition;
    await kv.set(exhibitionKey(PLAYER), { ...current, team: [current.team[0], current.team[0]], pool: null });
    const viewed = await pact({ action: 'state' });
    assert.equal(viewed.status, 200);
    assert.deepEqual(viewed.body.exhibition.team, []);
    const closed = await pact({ action: 'exhibition-abandon', runId: run.runId });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.exhibition.status, 'lost');
    assert.deepEqual((await progress()).exhibition, before);
    assert.notEqual((await draftRun()).runId, run.runId);
});

test('an old Exhibition start cannot open the same round for a replacement team', async () => {
    const old = await draftRun();
    await pact({ action: 'exhibition-abandon', runId: old.runId });
    const current = await draftRun();
    assert.equal(old.nextRoundId, current.nextRoundId);
    const stale = await battle({ action: 'first-pact', encounterId: old.nextRoundId, runId: old.runId });
    assert.equal(stale.status, 409);
    assert.equal(await kv.get(`first-pact-run-battle:${PLAYER}`), null);
    assert.deepEqual((await pact({ action: 'state' })).body.exhibition, current);
});

test('a stale Exhibition bell cannot concede a live round or erase its trade', async () => {
    const prior = await draftRun();
    await pact({ action: 'exhibition-abandon', runId: prior.runId });
    const current = await draftRun();
    const ring = (runId: unknown, encounterId = current.nextRoundId) => battle({ action: 'first-pact', encounterId, runId });
    const started = await ring(current.runId);
    assert.equal(started.status, 200);
    const session = started.body.state.sessionId;
    for (const stale of [prior.runId, null, [current.runId]]) {
        assert.equal((await ring(stale)).status, 409);
        assert.ok(await kv.get(`pet:showdown:${PLAYER}:${session}`));
    }
    const next = (await finish(session, 'win')).firstPact.exhibition;
    assert.equal(next.offered.length, 4);
    assert.equal((await ring(prior.runId, next.nextRoundId)).status, 409);
    assert.deepEqual((await pact({ action: 'state' })).body.exhibition, next);
    const second = await ring(next.runId, next.nextRoundId);
    assert.equal(second.status, 200);
    assert.equal((await ring(current.runId)).status, 409, 'round one has already closed');
    assert.equal((await finish(second.body.state.sessionId, 'win')).firstPact.exhibition.round, 2);
});

test('an order changed at another desk leaves the current Exhibition team in place', async () => {
    const run = await draftRun();
    const rentalOrder = run.team.map((pet: { id: string }) => pet.id);
    const request = { action: 'first-pact', runId: run.runId, encounterId: run.nextRoundId };
    const stale = await battle({ ...request, rentalOrder: [...rentalOrder].reverse() });
    assert.equal(stale.status, 409);
    assert.deepEqual((await pact({ action: 'state' })).body.exhibition, run);
    const opened = await battle({ ...request, rentalOrder });
    assert.equal(opened.status, 200);
    assert.deepEqual(opened.body.state.player.map((pet: { id: string }) => pet.id), rentalOrder);
    const again = await battle({ ...request, rentalOrder });
    assert.equal(again.status, 409);
    assert.equal((await pact({ action: 'state' })).body.exhibition.status, 'lost', 'a repeat start of this exact round still concedes it');
});
