import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankedPetReplayForViewer, resolveRankedPetDuel } from '../../../api/pet/_ranked-duel';
import type { RankedPetMatchToken } from '../../../api/pet/_ranked-authority';
import { resolvePvpPetDuel, type PvpPetDuelSeal } from '../../../api/pet/_pvp-duel';
import { replayFromOpposingSide } from '../../../api/_pet-showdown/_viewer-replay';
import { readPlayerPetReplay } from './war-pet-replay';
import { fetchRankedPetDuel } from './pet-ranked-watch-api';

const pet = (id: string) => ({
    id, name: id, rarity: 'standard', element: 'Fire', role: 'tracker', level: 40,
    hp: 900, attack: 120, defense: 70, speed: 85, jutsus: [],
});
const token: RankedPetMatchToken = {
    authority: 'pet-ranked-queue-v1', pairId: '00000000-0000-4000-8000-000000000010',
    a: 'tidepool', b: 'rain-crest', aPet: pet('moss'), bPet: pet('elm'),
    aRating: 1000, bRating: 1000, seed: 1234, createdAt: 1,
};
const match = '00000000-0000-4000-8000-000000000111';

test('ranked playback follows the server winner from both seats for display names and stored keys', async t => {
    let body: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    const { script, winnerName } = resolveRankedPetDuel(token);
    for (const [viewer, opponent, display] of [[token.a, token.b, 'Tide Pool'], [token.b, token.a, 'Rain-Crest']]) {
        const oriented = rankedPetReplayForViewer(token, script, viewer);
        body = { ok: true, winnerName, script: oriented };
        const watch = await fetchRankedPetDuel(match, display, opponent);
        assert.ok(watch);
        assert.equal(watch.outcome, winnerName === viewer ? 'win' : 'loss');
        assert.equal(watch.outcome, oriented.finalState.outcome);
        assert.deepEqual(watch.script, oriented);
        body = { ok: true, winnerName, script: { ...oriented, events: oriented.events.filter(e => e.t === 'end') } };
        assert.equal((await fetchRankedPetDuel(match, display, opponent))?.outcome, watch.outcome);
        assert.equal(await fetchRankedPetDuel(match, opponent, viewer), null);
    }
});

test('broken, unrelated or contradictory ranked replies stay retryable', async t => {
    const resolved = resolveRankedPetDuel(token);
    const script = rankedPetReplayForViewer(token, resolved.script, token.a);
    const valid = { ok: true, winnerName: resolved.winnerName, script };
    const other = valid.winnerName === token.a ? token.b : token.a;
    let body: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    for (const patch of [
        { ok: false }, { winnerName: '' }, { winnerName: 'someoneelse' }, { winnerName: other },
        { script: {} }, { script: [] }, { script: { ...script, events: [] } },
        { script: { ...script, events: [null, ...script.events] } },
        { script: { ...script, events: [...script.events, ...script.events] } },
        { script: { ...script, events: [...script.events, script.events.find(e => e.t === 'action')] } },
        { script: { ...script, initialState: { ...script.initialState, sessionId: 'pet-ranked:other' } } },
        { script: { ...script, initialState: { ...script.initialState, player: [null] } } },
        { script: { ...script, finalState: { ...script.finalState, enemy: [] } } },
        { script: { ...script, finalState: { ...script.finalState, finished: false } } },
    ]) {
        body = { ...valid, ...patch };
        assert.equal(await fetchRankedPetDuel(match, token.a, token.b), null);
    }
    body = valid;
    assert.ok(await fetchRankedPetDuel(match, token.a, token.b));
});

test('casual replays belong to the accepted challenge, format, opponent and verdict', () => {
    const petTeam = (ids: string[]) => ids.map(pet) as unknown as PvpPetDuelSeal['aPets'];
    for (const mode of ['1v1', '2v2'] as const) {
        const seal: PvpPetDuelSeal = {
            challengeId: 'tide-path', a: token.a, b: token.b, format: mode, seed: token.seed, sealedAt: 1,
            aPets: petTeam(mode === '1v1' ? ['moss'] : ['moss', 'foam']),
            bPets: petTeam(mode === '1v1' ? ['elm'] : ['elm', 'root']),
        };
        const { script, winnerName } = resolvePvpPetDuel(seal);
        for (const otherSeat of [true, false]) {
            const replay = otherSeat ? replayFromOpposingSide(script, seal.a) : script;
            const foe = otherSeat ? seal.a : seal.b;
            const verdict = winnerName === foe ? 'loss' : 'win';
            const challenge = { id: seal.challengeId, mode };
            assert.equal(readPlayerPetReplay(replay, foe, verdict, challenge), replay);
            assert.equal(readPlayerPetReplay(replay, foe, verdict, { ...challenge, id: 'other' }), null);
            assert.equal(readPlayerPetReplay(replay, foe, verdict, { ...challenge, mode: mode === '1v1' ? '2v2' : '1v1' }), null);
            assert.equal(readPlayerPetReplay(replay, 'other', verdict, challenge), null);
            assert.equal(readPlayerPetReplay(replay, foe, verdict === 'win' ? 'loss' : 'win', challenge), null);
            assert.equal(readPlayerPetReplay(replay, foe, verdict), null);
        }
    }
});
