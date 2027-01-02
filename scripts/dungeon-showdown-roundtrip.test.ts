import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startAuthoredEncounter, submitShowdownTurn } from '../shinobij.client/src/lib/pet-showdown-api.js';
import { resolveDungeonStage } from '../shinobij.client/src/lib/dungeon-stage.js';
import type { Character } from '../shinobij.client/src/types/character.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'dungeon-pet-wire-roundtrip-local-only';

test('a lost guardian opening and win rejoin one battle, prove one seal and unlock the boss', async t => {
    const { kv } = await import('../api/_storage.js');
    const { issuePlayerToken } = await import('../api/_auth.js');
    const { default: handler } = await import('../api/pet/showdown.js');
    const name = 'sealsentinel';
    const key = 'save:' + name;
    const encounter = { kind: 'dungeon-seal', runToken: 'fireguardian001' } as const;
    const activeDungeonRun = {
        token: encounter.runToken, element: 'Fire', startedAt: 1, entry: 'key',
        cardAuthorityVersion: 1, cardLastOutcome: 'player', cardLastProofId: 'firecard0001',
        cardProofId: 'firecard0001', cardDefeated: true, cardSettledAt: 2, cardDefeatedAt: 2,
    } as const;
    const pet = {
        id: 'wave', name: 'Wave', element: 'Water', rarity: 'rare', level: 80, xp: 0, maxLevel: 100,
        hp: 10000, attack: 10000, defense: 10000, speed: 1000, unlockedForPve: true,
        jutsus: [{ name: 'Tidal Verdict', power: 500, cooldown: 1, currentCooldown: 0, kind: 'damage' }],
    };
    await kv.set(key, { _saveVersion: 1, character: { name, level: 80, ryo: 321, activeDungeonRun, pets: [pet] } });
    const saved = async () => (await kv.get<{ character: Character; _saveVersion: number }>(key))!;
    let droppedEntry = false, droppedWin = false;
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        assert.equal(url, '/api/pet/showdown');
        const body = JSON.parse(String(init.body));
        let status = 200;
        let data = '';
        const response = {
            setHeader() { return response; },
            status(code: number) { status = code; return response; },
            json(value: unknown) { data = JSON.stringify(value); return response; },
            end() { return response; },
        };
        await handler({
            method: 'POST', body, query: {},
            headers: { 'x-player-token': issuePlayerToken(name), 'content-type': 'application/json' },
            socket: { remoteAddress: '127.0.0.1' },
        } as never, response as never);
        if (status === 200 && body.action === 'encounter' && !droppedEntry) droppedEntry = true;
        else if (status === 200 && body.action === 'turn' && JSON.parse(data).state.finished && !droppedWin) droppedWin = true;
        else return new Response(data, { status });
        throw new Error('Committed reply lost');
    });
    assert.equal(resolveDungeonStage(activeDungeonRun), 'pet');
    assert.ok('error' in await startAuthoredEncounter(name, pet.id, encounter));
    const opened = await saved();
    const resumeSessionId = opened.character.activeDungeonRun?.petArenaSessionId;
    assert.ok(droppedEntry && resumeSessionId);
    const resume = () => startAuthoredEncounter(name, '', { ...encounter, resumeSessionId });
    const rejoined = await resume();
    assert.ok('state' in rejoined, JSON.stringify(rejoined));
    assert.equal(rejoined.state.sessionId, resumeSessionId);
    assert.equal(rejoined._saveVersion, opened._saveVersion);
    let state = rejoined.state;
    for (let n = 0; n < 30 && !droppedWin; n++) {
        const turn = await submitShowdownTurn(name, resumeSessionId, [
            { kind: 'move', petId: pet.id, moveIndex: 0, targetId: state.enemy[0].id },
        ], state.round);
        if (droppedWin) assert.equal(turn, null);
        else {
            assert.ok(turn && 'state' in turn, 'a live command returns a playable battle');
            state = turn.state;
        }
    }
    assert.ok(droppedWin);
    const won = await saved();
    assert.equal(won.character.activeDungeonRun?.petProofId, resumeSessionId);
    assert.equal(won.character.ryo, 321);
    const completed = await resume();
    assert.ok('completed' in completed, JSON.stringify(completed));
    assert.equal(completed._saveVersion, won._saveVersion);
    assert.equal(resolveDungeonStage((completed.character as Character).activeDungeonRun), 'boss');
    assert.deepEqual(await saved(), won);
});
