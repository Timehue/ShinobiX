import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { checkedWarPetReplay } from './war-pet-replay';
import { resolveWarDuel } from '../../../api/_pet-showdown/war-duel';
import { replayFromOpposingSide } from '../../../api/_pet-showdown/_viewer-replay';
import type { Pet } from '../../../api/_pet-sim/pet-types';
import { clanWarPetState, clanWarPetWatch, submitClanWarPet } from './clan-war-pet-api';
import { joinSectorPet, sectorPetState, sectorPetWatch } from './village-war-map';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
function response(status: number, body: unknown) {
    globalThis.fetch = async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

for (const [host, state, watch] of [
    ['clan', () => clanWarPetState('war', 'challenge'), () => clanWarPetWatch('war', 'challenge')],
    ['sector', () => sectorPetState('player', 'war'), () => sectorPetWatch('player', 'war')],
] as const) {
    test(`${host}: an unopened pet table permits selection, but a failed read stays retryable`, async () => {
        response(404, { error: 'No pet battle session yet.' });
        assert.equal((await state()).session ?? null, null);
        response(503, { error: 'Temporarily unavailable' });
        await assert.rejects(state(), /Temporarily unavailable/);
        response(403, { error: 'Only participants may read this battle.' });
        await assert.rejects(state(), /Only participants/);
    });
    test(`${host}: a temporary replay failure is distinct from a retired replay`, async () => {
        response(503, { error: 'Replay service is recovering' });
        await assert.rejects(watch(), /Replay service is recovering/);
        response(409, { error: 'This pet battle has not been decided yet.' });
        await assert.rejects(watch(), /not been decided/);
        response(409, { error: 'This battle predates the new arena and cannot be replayed.' });
        const result = await watch();
        assert.equal(result && 'script' in result ? result.script : result, null);
    });
}

test('sector reads preserve the open battle identity and garrison flag', async () => {
    const calls: Record<string, unknown>[] = [];
    globalThis.fetch = async (_url, init) => {
        calls.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ session: null, script: { events: [] } }));
    };
    await sectorPetState('defender', 'war-a', false, 'open-a');
    await sectorPetWatch('attacker', 'war-b', true);
    assert.deepEqual(calls, [
        { action: 'state', playerName: 'defender', sectorWarId: 'war-a', engageId: 'open-a' },
        { action: 'watch', playerName: 'attacker', sectorWarId: 'war-b', garrison: true },
    ]);
});

test('a missing or foreign clan pet session keeps the team choice recoverable', async () => {
    const session = { warId: 'war', challengeId: 'duel', mode: 'pet1v1', seed: 1314, status: 'awaiting-pets',
        from: [{ name: 'Reed', pet: { name: 'Rill' } }], to: [] };
    response(200, { session });
    assert.deepEqual((await submitClanWarPet('war', 'duel', 'rill')).session, session);
    for (const invalid of [null, {}, { ...session, warId: 'different' }, { ...session, challengeId: 'other' },
        { ...session, status: 'done', winner: 'from-wins' }, { ...session, from: [{}] }]) {
        response(200, { session: invalid });
        await assert.rejects(clanWarPetState('war', 'duel'), /confirm/);
        await assert.rejects(submitClanWarPet('war', 'duel', 'rill'), /confirm/);
    }
});

test('a sector table cannot take a session from another sector, garrison or open battle', async () => {
    const session = { sectorWarId: 'war', status: 'awaiting-defender', p1: { name: 'Reed' } };
    response(200, { session });
    assert.deepEqual((await sectorPetState('Reed', 'war')).session, session);
    await assert.rejects(sectorPetState('Reed', 'war', true), /confirm/);
    await assert.rejects(sectorPetState('Reed', 'war', false, 'open'), /confirm/);
    await assert.rejects(joinSectorPet('Reed', 'elsewhere', 'rill'), /confirm/);
    response(200, { session: { ...session, status: 'done', seed: 2 } });
    await assert.rejects(sectorPetState('Reed', 'war'), /confirm/);
});

test('a replay must match the same table opening and the viewer’s recorded outcome', () => {
    const sessionId = 'sectorwar:ice-pass:9';
    const fighter = { hp: 1, maxHp: 1, moves: [] };
    const view = { sessionId, format: '2v2', finished: false, player: [{ ...fighter, id: 'a' }], enemy: [{ ...fighter, id: 'b' }] };
    const script = { initialState: view, finalState: { ...view, finished: true, outcome: 'win' }, events: [{ t: 'end', outcome: 'win' }] };
    assert.equal(checkedWarPetReplay(script as never, sessionId, 'win'), script);
    assert.equal(checkedWarPetReplay(null, sessionId), null);
    assert.throws(() => checkedWarPetReplay(script as never, sessionId, 'loss'), /recorded duel/);
    assert.throws(() => checkedWarPetReplay(script as never, 'sectorwar:ice-pass:10'), /recorded duel/);
    for (const patch of [{ events: [] }, { events: [{ t: 'end', outcome: 'loss' }] },
        { initialState: { ...view, sessionId: 'clanwar:9' } }, { finalState: { ...view, outcome: 'win' } }]) {
        assert.throws(() => checkedWarPetReplay({ ...script, ...patch } as never, sessionId), /recorded duel/);
    }
});

test('war replays accept both real seats and only one closing verdict on a playable pair of teams', () => {
    const team = (side: string) => [1, 2, 3, 4].map(i => ({
        id: side + i, name: side + i, rarity: 'standard', level: 30, hp: 610, attack: 100, speed: 54 + i,
        defense: 75, element: 'Fire', role: 'tracker', unlockedForPve: true, jutsus: [],
    } as unknown as Pet));
    for (const sessionId of ['sectorwar:pass:332', 'clanwar:332']) {
        const { script } = resolveWarDuel({ sessionId, seed: 332, fromName: 'Oak', toName: 'Shore',
            fromPets: team('moss'), toPets: team('sea'), rulesetVersion: 'progression-v3' });
        for (const seat of [script, replayFromOpposingSide(script, 'Oak')]) {
            const outcome = seat.finalState.outcome!;
            const verdict = seat.events.find(event => event.t === 'end')!;
            assert.equal(checkedWarPetReplay(seat, sessionId, outcome), seat);
            const short = { ...seat, events: [verdict] };
            assert.equal(checkedWarPetReplay(short, sessionId, outcome), short);
            const first = seat.initialState;
            for (const patch of [
                { events: [verdict, ...seat.events] }, { events: [verdict, { t: 'end', outcome: outcome === 'win' ? 'loss' : 'win' }] },
                { events: [verdict, { t: 'roundStart' }] }, { events: [null, ...seat.events] },
                { initialState: { ...first, finished: true } }, { initialState: { ...first, player: [null] } },
                { finalState: { ...seat.finalState, enemy: [{ id: 'missing-stats' }] } },
                { finalState: { ...seat.finalState, format: '1v1' } },
            ]) {
                assert.throws(() => checkedWarPetReplay({ ...seat, ...patch } as never, sessionId, outcome), /recorded duel/);
            }
        }
    }
});
