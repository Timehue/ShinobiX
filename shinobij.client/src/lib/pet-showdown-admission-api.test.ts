import assert from 'node:assert/strict';
import { createFirstPactProgress } from '../../../shared/first-pact-contract.js';
import { showdownFixture } from '../../../scripts/test-fixtures/showdown.js';
import { afterEach, test } from 'node:test';
import { startArenaBout, startFirstPactShowdown, startShowdown, startWandererShowdown, startHollowGatePetDuel, startAuthoredEncounter, savedDungeonPetOutcome, fetchShowdownState } from './pet-showdown-api';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

for (const resumed of [false, true]) test(`${resumed ? 'recovered' : 'fresh'} paid entry retains the committed consumable snapshot`, async () => {
    const state = showdownFixture({ sessionId: 'paid-entry' });
    const character = { name: 'Rin', pets: [{ id: 'owned-pet', loadout: {} }] };
    globalThis.fetch = async (_input, init) => {
        assert.deepEqual(JSON.parse(String(init?.body)), { action: 'arena', playerName: 'Rin', format: '1v1', petIds: ['owned-pet'] });
        return json({ state, character, _saveVersion: 8, dailyPetWins: 3, dailyCap: 100, resumed });
    };
    assert.deepEqual(await startArenaBout('Rin', '1v1', ['owned-pet']), { state, character, saveVersion: 8, dailyPetWins: 3, dailyCap: 100 });
});

test('older and incomplete entry responses retain the session without an unversioned snapshot', async () => {
    for (const extra of [{}, { character: {} }, { character: {}, _saveVersion: '8' }]) {
        globalThis.fetch = async () => json({ state: showdownFixture({ sessionId: 'paid-entry' }), ...extra });
        const result = await startArenaBout('Rin', '1v1', ['owned-pet']);
        assert.ok('state' in result);
        assert.equal(Object.hasOwn(result, 'character'), false);
        assert.equal(Object.hasOwn(result, 'saveVersion'), false);
    }
});

test('admission needs a playable battle and an in-progress read needs the requested session', async () => {
    const state = showdownFixture();
    for (const malformed of [{}, { ...state, player: [] }, { ...state, enemy: [null] },
        { ...state, player: [{ ...state.player[0], moves: null }] }, { ...state, round: -1 },
        { ...state, player: [{ ...state.player[0], maxHp: '20' }] }]) {
        globalThis.fetch = async () => json({ state: malformed });
        assert.ok('error' in await startShowdown('Rin', '1v1', 'scrapper', ['owned-pet']));
        assert.ok('error' in await startArenaBout('Rin', '1v1', ['owned-pet']));
        assert.equal(await fetchShowdownState('Rin', state.sessionId), null);
    }
    globalThis.fetch = async () => json({ state });
    assert.equal(await fetchShowdownState('Rin', 'other'), null);
    assert.deepEqual(await fetchShowdownState('Rin', state.sessionId), state);
});

test('a rejected request cannot confirm a cached fight or finish an encounter', async () => {
    const state = showdownFixture();
    globalThis.fetch = async () => json({
        ok: false, state, completed: true, character: { name: 'Rin' }, _saveVersion: 9,
        decided: { petReceipt: 'stale', outcome: 'win' },
    });
    assert.equal(await fetchShowdownState('Rin', state.sessionId), null);
    assert.ok('error' in await startHollowGatePetDuel('Rin', { token: 'seal', runId: 'gate' }));
    assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', { kind: 'dungeon-seal', runToken: 'token' }));
});

test('sparring sends a practice request and First Pact keeps its replay settings', async () => {
    const state = showdownFixture();
    const requests: unknown[] = [];
    const petIds = state.player.map(p => p.id);
    const replay = { hard: true, unbroken: false };
    const progress = { ...createFirstPactProgress(1), mainStep: 'challenge-court-menagerie' };
    globalThis.fetch = async (_input, init) => {
        requests.push(JSON.parse(String(init?.body)));
        return json({ state, firstPact: { progress } });
    };
    assert.deepEqual(await startShowdown('Rin', '1v1', 'sparring', petIds), { state });
    assert.deepEqual(await startFirstPactShowdown('Rin', 'court-menagerie', petIds, replay), { state, progress });
    assert.deepEqual(requests, [
        { action: 'start', playerName: 'Rin', format: '1v1', tier: 'scrapper', petIds, sparring: true },
        { action: 'first-pact', playerName: 'Rin', encounterId: 'court-menagerie', petIds, replay },
    ]);
});

test('a First Pact start cannot attach an empty progress object to the battle', async () => {
    const state = showdownFixture();
    globalThis.fetch = async () => json({ state, firstPact: { progress: {} } });
    assert.ok('error' in await startFirstPactShowdown('Rin', 'court-menagerie', state.player.map(p => p.id)));
});

test('road encounters and Hollow Gate accept only the fielded pets and a verified decision', async () => {
    const state = showdownFixture();
    const petIds = state.player.map(p => p.id);
    const character = { name: 'Rin' };
    const road = { id: 'brush', sector: 5 };
    const gate = { token: 'seal', runId: 'gate' };
    globalThis.fetch = async () => json({ state, character, _saveVersion: 7, petIds });
    assert.deepEqual(await startWandererShowdown('Rin', road), { state, character, saveVersion: 7, petIds });
    assert.deepEqual(await startHollowGatePetDuel('Rin', gate), { state, petIds });
    for (const wrong of [[], ['other'], [...petIds.slice(1), petIds[1]]]) {
        globalThis.fetch = async () => json({ state, character, _saveVersion: 7, petIds: wrong });
        assert.ok('error' in await startWandererShowdown('Rin', road));
        const interrupted = await startHollowGatePetDuel('Rin', gate);
        assert.ok('error' in interrupted && interrupted.retryable);
    }
    for (const outcome of ['win', 'loss', 'draw']) {
        const decided = { petReceipt: 'pet-confirmed', outcome };
        globalThis.fetch = async () => json({ decided });
        assert.deepEqual(await startHollowGatePetDuel('Rin', gate), { decided });
    }
    for (const decided of [{ petReceipt: '', outcome: 'win' }, { petReceipt: 'seal', outcome: ['win'] }]) {
        globalThis.fetch = async () => json({ decided });
        assert.ok('error' in await startHollowGatePetDuel('Rin', gate));
    }
});

// Authored encounters field one pet per side without an arena reserve bench.
function authoredDuel() {
    const state = showdownFixture({ sessionId: 'savedbeast001' });
    return { ...state, player: [state.player[0]!], enemy: [state.enemy[0]!] };
}

const guardianWin = {
    petAuthorityVersion: 1, petDefeated: true, petLastOutcome: 'win',
    petProofId: 'savedbeast001', petLastProofId: 'savedbeast001', petArenaSessionId: 'savedbeast001',
    petSettledAt: 3, petDefeatedAt: 3, petLastPetIds: ['owned-pet'],
};

test('a dungeon completion needs its own player and version, while a playable arena survives an unusable save', async () => {
    const state = showdownFixture();
    const seal = { kind: 'dungeon-seal' as const, runToken: 'token' };
    const finished = { completed: true, character: { name: 'Rin', activeDungeonRun: { token: seal.runToken, ...guardianWin } }, _saveVersion: 6 };
    globalThis.fetch = async () => json(finished);
    assert.deepEqual(await startAuthoredEncounter('Rin', 'owned-pet', seal), finished);
    for (const bad of [{ character: { name: 'Rue' }, _saveVersion: 5 }, { character: {}, _saveVersion: 7 },
        { character: { name: 'Rin' }, _saveVersion: -2 }]) {
        globalThis.fetch = async () => json({ completed: true, ...bad });
        assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', seal));
        globalThis.fetch = async () => json({ state, ...bad });
        const entry = await startArenaBout('Rin', '1v1', ['owned-pet']);
        assert.ok('state' in entry && !('character' in entry));
    }
});

test('resuming a dungeon fight sends no new team and accepts only the original battle', async () => {
    const state = authoredDuel();
    const encounter = { kind: 'dungeon-seal' as const, runToken: 'dungeonrun01', resumeSessionId: state.sessionId };
    let body: Record<string, unknown> | undefined;
    globalThis.fetch = async (_url, init) => {
        body = JSON.parse(String(init?.body));
        return json({ state, character: { name: 'Rin', activeDungeonRun: { token: encounter.runToken, petArenaSessionId: state.sessionId } }, _saveVersion: 4 });
    };
    const reply = await startAuthoredEncounter('Rin', 'other', encounter);
    assert.ok('state' in reply);
    assert.deepEqual(body, { action: 'encounter', playerName: 'Rin', petIds: [], encounter });
    globalThis.fetch = async () => json({ state: { ...state, sessionId: 'otherbattle01' } });
    assert.ok('error' in await startAuthoredEncounter('Rin', '', encounter));
});

test('a guardian win cannot break a boss hold or clear a later run', async () => {
    const encounter = { kind: 'dungeon-seal' as const, runToken: 'dungeonrun01' };
    const run = { token: encounter.runToken, ...guardianWin };
    const reply = (activeDungeonRun: unknown, other = {}) => json({
        ok: true, completed: true, character: { name: 'Rin', activeDungeonRun }, _saveVersion: 6, ...other,
    });
    globalThis.fetch = async () => reply(run);
    assert.ok('error' in await startAuthoredEncounter('Rin', '', { ...encounter, slot: 'hold' }));
    assert.ok('error' in await startAuthoredEncounter('Rin', '', { ...encounter, resumeSessionId: 'different0002' }));
    const hold = Object.fromEntries(Object.entries(guardianWin).map(([k, v]) => [k.replace(/^pet/, 'petHold'), v]));
    globalThis.fetch = async () => reply({ token: run.token, ...hold });
    assert.ok('completed' in await startAuthoredEncounter('Rin', '', { ...encounter, slot: 'hold', resumeSessionId: 'savedbeast001' }));
    assert.ok('error' in await startAuthoredEncounter('Rin', '', encounter));
    for (const bad of [null, {}, { ...run, token: 'olderdungeon' }, { ...run, petLastPetIds: [] },
        { ...run, petLastProofId: 'wrongattempt' }, { ...run, petArenaSessionId: 'newattempt' }, { ...run, petLastOutcome: 'loss' }]) {
        globalThis.fetch = async () => reply(bad);
        assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', encounter), JSON.stringify(bad));
    }
    globalThis.fetch = async () => reply(run, { state: showdownFixture() });
    assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', encounter));
});

test('admission requires a battle bound to this run, slot and save, even for the first response', async () => {
    const encounter = { kind: 'dungeon-seal' as const, runToken: 'dungeonrun01' };
    const state = authoredDuel();
    const run = { token: encounter.runToken, petArenaSessionId: state.sessionId };
    const reply = (activeDungeonRun: unknown) => json({ ok: true, state, character: { name: 'Rin', activeDungeonRun }, _saveVersion: 5 });
    globalThis.fetch = async () => reply(run);
    // A lost acknowledgement can rejoin the original pet even after the selection changes.
    assert.ok('state' in await startAuthoredEncounter('Rin', 'another-pet', encounter));
    assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', { ...encounter, slot: 'hold' }));
    for (const bad of [null, {}, { ...run, token: 'wrongtoken' }, { ...run, petArenaSessionId: 'newbattle001' }, { ...run, ...guardianWin }]) {
        globalThis.fetch = async () => reply(bad);
        assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', encounter), JSON.stringify(bad));
    }
});

test('an authored story bout fields the selected companion and never imports a dungeon win', async () => {
    const story = { kind: 'story-event' as const, petId: 'event-opponent', eventId: 'story01' };
    const state = authoredDuel();
    globalThis.fetch = async () => json({ ok: true, state });
    assert.deepEqual(await startAuthoredEncounter('Rin', 'owned-pet', story), { state });
    assert.ok('error' in await startAuthoredEncounter('Rin', 'other', story));
    globalThis.fetch = async () => json({ ok: true, state: showdownFixture() });
    assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', story));
    globalThis.fetch = async () => json({ ok: true, state, completed: true });
    assert.ok('error' in await startAuthoredEncounter('Rin', 'owned-pet', story));
});

for (const hold of [false, true]) test(`a replayed ${hold ? 'Hold' : 'guardian'} result must include the matching terminal receipt`, async () => {
    const encounter = { kind: 'dungeon-seal' as const, runToken: 'dungeonrun01', ...(hold ? { slot: 'hold' as const } : {}) };
    const { sessionId } = authoredDuel();
    const saved = (proof: Record<string, unknown>) => ({ name: 'Rin', activeDungeonRun: {
        token: encounter.runToken, ...Object.fromEntries(Object.entries(proof).map(([k, v]) => [hold ? k.replace(/^pet/, 'petHold') : k, v])),
    } });
    for (const outcome of ['win', 'loss'] as const) {
        const state = { ...authoredDuel(), finished: true, outcome };
        const proof = outcome === 'win' ? guardianWin : {
            ...guardianWin, petDefeated: false, petDefeatedAt: undefined, petLastOutcome: 'loss', petProofId: undefined,
        };
        const submit = (character: unknown) => {
            globalThis.fetch = async () => json({ ok: true, state, character, _saveVersion: 10 });
            return startAuthoredEncounter('Rin', '', { ...encounter, resumeSessionId: sessionId });
        };
        const valid = saved(proof);
        assert.equal(savedDungeonPetOutcome(valid, encounter, sessionId, 'owned-pet'), outcome);
        assert.ok('state' in await submit(valid));
        for (const invalid of [
            { petLastPetIds: ['other-pet'] }, { petLastPetIds: ['owned-pet', 'other-pet'] }, { petLastProofId: 'otherbattle' },
            { petSettledAt: null }, { petLastOutcome: outcome === 'loss' ? 'win' : 'loss' }, { petAuthorityVersion: 0 },
        ]) {
            const character = saved({ ...proof, ...invalid });
            assert.equal(savedDungeonPetOutcome(character, encounter, sessionId, 'owned-pet'), null);
            assert.ok('error' in await submit(character));
        }
        assert.equal(savedDungeonPetOutcome(valid, { ...encounter, runToken: 'later' }, sessionId, 'owned-pet'), null);
        assert.equal(savedDungeonPetOutcome(valid, encounter, 'otherbattle', 'owned-pet'), null);
    }
});
