import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchLegacyDefinitions, fetchLegacyStatus, fetchSageState, sageAccept, sageDecline, trialComplete, trialReroll, trialStart, type CharacterLegacy, type TrialView } from './legacy.js';

const name = 'Snow Finch';
const legacy: CharacterLegacy = { legacyId: 'first-steps', stage: 1, acceptedAt: 100, titles: [] };
const objectives = [{ stat: 'gatheringClaims', progress: 2, delta: 10, done: false }];
const trial: TrialView = { id: 'first', legacyId: legacy.legacyId, attempt: 1, kind: 'awaken', startedAt: 110, objectives };
const status = { legacy, trial, minLevelReached: true, level: 60, eligibleCount: 1, strongest: [], offer: null };
const next = { ...legacy, stage: 2, awakenedAt: 130 };
const character = { name, level: 60, ryo: 5, inventory: [], stats: {}, legacy: next };
const committed = { ok: true, legacy: next, receiptId: trial.id, character, _saveVersion: 4 };

test('a Legacy read needs playable objectives and a repair needs a matching versioned character', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    let reply: unknown;
    globalThis.fetch = async () => Response.json(reply);
    for (const problem of [{ trial: {} }, { legacy: { ...legacy, titles: null } }, { strongest: [null] },
        { repaired: true }, { character, _saveVersion: 4 }, { trialIntro: {} }, { offer: {} },
        ...[{ id: '' }, { kind: 'bind' }, { legacyId: 'other' }, { objectives: [] }, { objectives: [null] },
            { objectives: [{ ...objectives[0], done: true }] }, { objectives: [{ ...objectives[0], delta: null }] }]
            .map(changes => ({ trial: { ...trial, ...changes } }))]) {
        reply = { ...status, ...problem };
        assert.equal(await fetchLegacyStatus(name), null, JSON.stringify(problem));
    }
    for (const value of [status, { ...status, legacy: null, trial: null },
        { ...status, repaired: true, _saveVersion: 4, character: { ...character, legacy } }]) {
        reply = value;
        assert.deepEqual(await fetchLegacyStatus(name), value);
    }
    reply = { minLevel: 50, legacies: [null] };
    assert.equal(await fetchLegacyDefinitions(), null);
});

test('a reset names the displayed attempt and can only acknowledge its replacement', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    let reply: unknown;
    const sent: unknown[] = [];
    globalThis.fetch = async (_url, init) => {
        assert.ok(init?.signal);
        sent.push(JSON.parse(String(init.body)));
        return Response.json(reply);
    };
    reply = { ok: true, trial };
    assert.deepEqual(await trialStart(name, legacy), reply);
    assert.equal(await trialReroll(name, legacy, trial), null);
    const replacement = { ...trial, attempt: 2, id: 'second' };
    reply = { ok: true, trial: replacement };
    assert.deepEqual(await trialReroll(name, legacy, trial), reply);
    assert.deepEqual(sent.at(-1), { playerName: name, action: 'reroll', trialId: trial.id });
    for (const fields of [{ attempt: 3 }, { id: 'first' }, { objectives: [] }, { kind: 'prove' }]) {
        reply = { ok: true, trial: { ...replacement, ...fields } };
        assert.equal(await trialReroll(name, legacy, trial), null);
    }
});

test('a Legacy completion must match the attempt, player, path and version before announcing a grant', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    let reply: unknown, code = 200;
    globalThis.fetch = async (_url, init) => {
        assert.deepEqual(JSON.parse(String(init?.body)), { action: 'complete', playerName: name, trialId: trial.id });
        return Response.json(reply, { status: code });
    };
    assert.equal(await trialComplete(name), null);
    for (const fields of [{ receiptId: 'other' }, { _saveVersion: -1 }, { legacy }, { character: {} },
        { character: { ...character, name: 'River' } }, { character: { ...character, stats: null } },
        { character: { ...character, legacy: { ...next, legacyId: 'other' } } }, { completion: {} }, { chronicleCards: [null] }]) {
        reply = { ...committed, ...fields };
        assert.equal(await trialComplete(name, trial.id), null);
    }
    reply = { ok: false, reason: 'incomplete', objectives };
    assert.deepEqual(await trialComplete(name, trial.id), reply);
    reply = committed;
    assert.deepEqual(await trialComplete(name, trial.id), committed);
    code = 409;
    assert.equal(await trialComplete(name, trial.id), null);
    reply = { ok: false, reason: 'stale-trial' };
    assert.deepEqual(await trialComplete(name, trial.id), reply);
});

test('the map keeps an uncertain offer separate from a confirmed departure and recovers an unseen choice', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const path = { name: 'Evergreen', flavor: 'Stand tall.', title: 'Rooted', category: 'combat', legacyId: legacy.legacyId };
    const offer = { status: 'spawned', sector: 2, spawnedAt: 20, expiresAt: 500, offers: [path] };
    let state: unknown;
    let snapshot = { character: { ...character, legacy }, _saveVersion: 19 };
    const calls: string[] = [];
    globalThis.fetch = async url => {
        calls.push(String(url));
        return Response.json(String(url).includes('/api/save/') ? snapshot : state);
    };
    for (const bad of [{}, { offer: { ...offer, offers: [] } }, { offer: { ...offer, offers: [null] } },
        { offer: { ...offer, offers: [path, path] } }, { offer: { ...offer, offers: [{ ...path, signature: {} }] } },
        { offer: { ...offer, status: 'accepted' } }, { offer: { ...offer, expiresAt: 0 } }, { offer, legacy }]) {
        state = bad;
        assert.equal(await fetchSageState(name), null, JSON.stringify(bad));
    }
    state = { offer, legacy: null };
    assert.deepEqual(await fetchSageState(name), state);
    state = { offer: null, legacy: null };
    assert.deepEqual(await fetchSageState(name), state);
    state = { offer: null, legacy, ...snapshot };
    assert.deepEqual(await fetchSageState(name), state);
    assert.equal(calls.some(url => url.includes('/api/save/')), false);
    state = { offer: null, legacy };
    assert.deepEqual(await fetchSageState(name), { offer: null, legacy, ...snapshot });
    assert.equal(calls.at(-1), '/api/save/snow%20finch');
    snapshot = { ...snapshot, character: { ...snapshot.character, name: 'Wren' } };
    assert.equal(await fetchSageState(name), null);
});

test('Sage choices identify the displayed visit and only a matching seal can introduce the first trial', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const receipt = { ok: true, legacy, trial, character: { ...character, legacy }, _saveVersion: 5, chronicleCards: ['oak'] };
    let reply: unknown = { ok: true };
    const bodies: unknown[] = [];
    globalThis.fetch = async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json(reply);
    };
    const submit = () => sageAccept(name, legacy.legacyId, 90);
    assert.equal((await sageDecline(name, 90))?.ok, true);
    reply = receipt;
    assert.deepEqual(await submit(), receipt);
    assert.deepEqual(bodies, [
        { action: 'decline', playerName: name, spawnedAt: 90 },
        { action: 'accept', playerName: name, spawnedAt: 90, legacyId: legacy.legacyId },
    ]);
    for (const change of [{ character: { ...receipt.character, name: 'Wren' } }, { character }, { _saveVersion: -1 },
        { _saveVersion: 2.5 }, { legacy: { ...legacy, legacyId: 'other' } }, { trial: null },
        { trial: { ...trial, kind: 'bind' } }, { intro: {} }, { chronicleCards: [null] }]) {
        reply = { ...receipt, ...change };
        assert.equal((await submit())?.reason, 'unverified', JSON.stringify(change));
    }
    reply = { ...committed, trial: null };
    assert.deepEqual(await submit(), reply, 'a later-stage replay belongs in the profile');
    reply = { ok: false, reason: 'offer-changed' };
    assert.deepEqual(await submit(), reply);
});
