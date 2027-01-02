import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { gauntletFightReady, revealedGauntletRun } from './pet-gauntlet-rolls.js';
import { gauntletEntryFeeToday, gauntletNewRunFee } from './entry-fee.js';
import { startGauntletRun } from './pet-gauntlet.js';
import { fetchGauntletLeaderboard, pendingGauntlet, rememberGauntlet, clearGauntletReport, reportGauntlet, startGauntlet, type PendingGauntlet } from './pet-gauntlet-api.js';

const fetchBefore = globalThis.fetch;
const storageBefore = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => {
    globalThis.fetch = fetchBefore;
    if (storageBefore) Object.defineProperty(globalThis, 'localStorage', storageBefore);
    else Reflect.deleteProperty(globalThis, 'localStorage');
});
test('pending terminal reports retain the exact account, token and transcript until confirmed', () => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
    const pending: PendingGauntlet = { player: 'Rin', run: { ...startGauntletRun(42), status: 'lost' },
        meta: { token: 'sealed-run', weekKey: 'week', rewardEligible: true }, transcript: [{ k: 'reroll' }] };
    rememberGauntlet(pending);
    assert.deepEqual(pendingGauntlet('Rin'), pending);
    assert.equal(pendingGauntlet('Another player'), null);
    clearGauntletReport('Rin', 'earlier-run');
    clearGauntletReport('Another player', pending.meta.token);
    assert.deepEqual(pendingGauntlet('Rin'), pending);
    clearGauntletReport('Rin', pending.meta.token);
    assert.equal(pendingGauntlet('Rin'), null);
});
test('Gauntlet payout confirmation requires a real versioned character, including recovered zero payouts', async () => {
    for (const body of [{}, { ryo: 500, fateShards: 0, boneCharms: 0 }]) {
        globalThis.fetch = async () => new Response(JSON.stringify(body));
        assert.equal(await reportGauntlet('sealed-run', [], 'Rin'), null);
    }
    const receipt = { ryo: 0, fateShards: 0, boneCharms: 0, character: { name: 'Rin', ryo: 0 }, balances: { ryo: 0, fateShards: 0, boneCharms: 0 }, _saveVersion: 7, score: null, rank: null };
    globalThis.fetch = async () => new Response(JSON.stringify(receipt));
    assert.deepEqual(await reportGauntlet('sealed-run', [], 'Rin'), receipt);
    globalThis.fetch = async () => new Response('{}', { status: 409 });
    assert.equal(await reportGauntlet('sealed-run', [], 'Rin'), null, 'an unconfirmed conflict keeps the report');
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'SAVE_VERSION_CONFLICT' }), { status: 409 });
    assert.equal(await reportGauntlet('sealed-run', [], 'Rin'), null, 'a save conflict is retryable, not expiry');
    globalThis.fetch = async () => Response.json({ code: 'GAUNTLET_MOVES_LOCKED' }, { status: 409 });
    assert.deepEqual(await reportGauntlet('sealed-run', [], 'Rin'), { locked: true });
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'GAUNTLET_REPORT_EXPIRED' }), { status: 409 });
    assert.deepEqual(await reportGauntlet('sealed-run', [], 'Rin'), { expired: true });
});

test('a lost entry reply retries the same admission; an accepted new run gets a fresh request', async () => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
    const requests: string[] = [];
    globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body)); requests.push(body.requestId);
        if (requests.length === 1) throw new Error('Entry reply lost');
        return Response.json({ runToken: body.requestId, draws: { 'shop:1:0': 42, 'relic:1:0': 43, 'enemy:1': 44 },
            weekKey: 'w12', rewardEligible: true, chargedRyo: 0, character: { name: 'EntryRin', ryo: 250 }, balances: { ryo: 250 }, _saveVersion: 1 });
    };
    assert.equal(await startGauntlet('EntryRin'), null);
    assert.ok(values.has('pet.gauntlet.entry.v1'));
    assert.ok(await startGauntlet('EntryRin'));
    assert.equal(requests[0], requests[1]);
    assert.equal(values.has('pet.gauntlet.entry.v1'), false);
    assert.ok(await startGauntlet('EntryRin'));
    assert.notEqual(requests[1], requests[2]);
});

test('an incomplete or unrelated paid entry stays retryable under the original admission', async () => {
    const player = 'HarborEntry';
    const ids: string[] = [];
    const receipt = (runToken: string) => ({
        runToken, weekKey: 'w14', rewardEligible: true, chargedRyo: 50,
        draws: { 'shop:1:0': 0, 'relic:1:0': 33, 'enemy:1': 55 },
        character: { name: player, ryo: 450 }, balances: { ryo: 450 }, _saveVersion: 6,
    });
    for (const partial of [
        { draws: {} }, { draws: { 'shop:1:0': 1, 'relic:1:0': 3 } }, { runToken: 'a-different-run' },
        { character: { name: 'Elsewhere', ryo: 450 } }, { _saveVersion: 0 }, { balances: { ryo: 440 } },
        { character: undefined }, { rewardEligible: 'yes' }, { chargedRyo: -1 }, { chargedRyo: 51 }, { weekKey: '' },
    ]) {
        globalThis.fetch = async (_url, init) => {
            const id = JSON.parse(String(init?.body)).requestId;
            ids.push(id);
            return Response.json({ ...receipt(id), ...partial });
        };
        assert.equal(await startGauntlet(player, 50), null);
    }
    globalThis.fetch = async (_url, init) => {
        const id = JSON.parse(String(init?.body)).requestId;
        ids.push(id);
        return Response.json(receipt(id));
    };
    const admitted = await startGauntlet(player, 50);
    assert.ok(admitted && 'runToken' in admitted);
    assert.equal(admitted?.runToken, ids[0]);
    assert.equal(new Set(ids).size, 1);
    assert.equal(startGauntletRun(admitted!.draws).status, 'drafting');
});

test('only the matching player and a complete, versioned reward can close a Gauntlet report', async () => {
    const balances = { ryo: 700, fateShards: 3, boneCharms: 1 };
    const receipt = { ryo: 90, fateShards: 1, boneCharms: 0, score: 9300, rank: 1,
        character: { name: 'River', ...balances }, balances, _saveVersion: 4 };
    for (const partial of [
        { character: { ...receipt.character, name: 'Other' } }, { _saveVersion: -1 },
        { ryo: -8 }, { fateShards: 2 }, { boneCharms: 0.5 }, { rank: -1 }, { score: -1 },
        { balances: { ...balances, boneCharms: 2 } }, { balances: undefined },
    ]) {
        globalThis.fetch = async () => Response.json({ ...receipt, ...partial });
        assert.equal(await reportGauntlet('oar', [], 'River'), null);
    }
    globalThis.fetch = async () => Response.json(receipt);
    assert.deepEqual(await reportGauntlet('oar', [], 'River'), receipt);
});

test('a resumed legacy entry can still use a complete local seed', async () => {
    globalThis.fetch = async (_url, init) => Response.json({
        runToken: JSON.parse(String(init?.body)).requestId, legacySeed: 0, draws: {},
        character: { name: 'Maple', ryo: 110 }, _saveVersion: 5, weekKey: 'w18',
        chargedRyo: 0, rewardEligible: false, balances: { ryo: 110 },
    });
    const resumed = await startGauntlet('Maple');
    assert.ok(resumed && 'runToken' in resumed);
    assert.equal(resumed?.legacySeed, 0);
    assert.equal(gauntletFightReady(startGauntletRun(0), true), true);
});

test('draft rerolls and battles wait for their exact reveal without changing an older roll', () => {
    const initial = { 'shop:1:0': 1, 'relic:1:0': 2, 'enemy:1': 3 };
    const run = startGauntletRun(initial);
    const reroll = { 'shop:1:1': 0, 'relic:1:1': 0xffffffff };
    for (const partial of [{ 'shop:1:1': 1 }, { ...reroll, 'enemy:1': 8 }, { ...reroll, 'shop:1:1': -1 },
        { ...reroll, 'relic:1:1': 2 ** 32 }, { ...reroll, 'relic:1:1': 0.3 }]) {
        assert.equal(revealedGauntletRun(run, 'reroll', partial), null);
    }
    const rolled = revealedGauntletRun(run, 'reroll', reroll);
    assert.deepEqual(rolled?.draws, { ...initial, ...reroll });
    assert.deepEqual(run.draws, initial);
    assert.equal(revealedGauntletRun(run, 'fight', { ['fight:1:' + (run.hearts - 1)]: 2 }), null);
    const move = { ['fight:1:' + run.hearts]: 0 };
    const ready = revealedGauntletRun(run, 'fight', move);
    assert.ok(ready);
    assert.equal(gauntletFightReady(ready, false), true);
    assert.equal(gauntletFightReady(ready, true), false);
    assert.equal(gauntletFightReady({ ...ready, round: run.maxRounds }, true), true);
    const complete = revealedGauntletRun(run, 'fight', { ...move, 'shop:2:0': 7, 'relic:2:0': 8, 'enemy:2': 9 });
    assert.ok(complete);
    assert.equal(gauntletFightReady(complete, true), true);
});

test('opening a tab caps entry at zero and a paid confirmation uses the shown price', async () => {
    const quotes: number[] = [];
    globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        quotes.push(body.maxChargeRyo);
        if (body.maxChargeRyo !== 300) return Response.json({
            code: 'GAUNTLET_ENTRY_PRICE', requiredRyo: 300, availableRyo: 800, rewardEligible: false,
        }, { status: 409 });
        return Response.json({
            runToken: body.requestId, draws: { 'shop:1:0': 2, 'relic:1:0': 4, 'enemy:1': 6 },
            character: { name: 'Coastal', ryo: 500 }, _saveVersion: 2, weekKey: 'w13',
            chargedRyo: 300, rewardEligible: true, balances: { ryo: 500 },
        });
    };
    assert.deepEqual(await startGauntlet('Coastal', 0), { requiredRyo: 300, availableRyo: 800, rewardEligible: false });
    const admitted = await startGauntlet('Coastal', 300);
    assert.ok(admitted && 'character' in admitted);
    assert.equal(admitted?.chargedRyo, 300);
    assert.deepEqual(quotes, [0, 300]);
});

test('the first entry after midnight UTC is free at every level, even with a run open', () => {
    for (const level of [1, 30, 69, 70, 100]) {
        const character = { level, petGauntletEntryCount: 3, petGauntletEntryDate: '2026-12-26' };
        assert.equal(gauntletEntryFeeToday(character, '2026-12-26'), gauntletNewRunFee(character));
        assert.equal(gauntletEntryFeeToday(character, '2026-12-27'), 0);
        assert.equal(gauntletEntryFeeToday({level}, '2026-12-26'), 0);
        for (const petGauntletEntryCount of [0, -2, 0.5, NaN, Infinity]) {
            assert.equal(gauntletEntryFeeToday({ ...character, petGauntletEntryCount }, '2026-12-26'), 0);
        }
    }
});

test('the weekly Gauntlet distinguishes empty weeks from an incomplete board or an outage', async () => {
    const row = { rank: 1, name: 'Tala', score: 7100, roundsCleared: 7, heartsLeft: 1 };
    const board = { weekKey: 'w48', total: 1, leaderboard: [row] };
    let data: unknown = board;
    globalThis.fetch = async (input, init) => {
        assert.equal(String(input), '/api/pet/gauntlet?top=25');
        assert.ok(init?.signal);
        return Response.json(data);
    };
    assert.deepEqual(await fetchGauntletLeaderboard(), { weekKey: board.weekKey, leaderboard: [row] });
    data = { ...board, total: 0, leaderboard: [] };
    assert.deepEqual(await fetchGauntletLeaderboard(), { weekKey: board.weekKey, leaderboard: [] });
    for (data of [{}, null, { ...board, weekKey: '' }, { ...board, total: 3 }, { ...board, leaderboard: [] },
        ...[{ rank: 2 }, { name: ' ' }, { roundsCleared: -1 }, { heartsLeft: 1.4 }, { score: null }, { village: {} }]
            .map(bad => ({ ...board, leaderboard: [{ ...row, ...bad }] }))]) {
        await assert.rejects(fetchGauntletLeaderboard(), /incomplete/);
    }
    globalThis.fetch = async () => Response.json(board, { status: 503 });
    await assert.rejects(fetchGauntletLeaderboard(), /unavailable/);
    globalThis.fetch = async () => { throw new Error('Offline'); };
    await assert.rejects(fetchGauntletLeaderboard(), /Offline/);
});
