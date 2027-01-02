import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import type { ShowdownStateView } from '../../shared/pet-showdown-contract.js';
import { academyAmbushKey } from './_academy-ambush.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'intro-encounter-local-fixture';

test('an Academy turn replays once and delayed commands cannot change a replacement ambush', async () => {
    const handler = (await import('./academy-ambush.js')).default as unknown as (req: ApiRequest, res: ApiResponse) => Promise<unknown>;
    const { kv } = await import('../_storage.js');
    const { issuePlayerToken } = await import('../_auth.js');
    const playerName = 'rivertutorial';
    const pet = { id: 'buddy', name: 'Quill', element: 'Fire', role: 'assassin', rarity: 'standard', level: 1,
        hp: 400, attack: 50, defense: 30, speed: 35, jutsus: [{ name: 'Ember Jab', power: 90, kind: 'damage' }] };
    const character = { name: playerName, onboardingStep: 'sectorReturn', pets: [pet], activePetId: pet.id, ryo: 120 };
    await kv.set(`save:${playerName}`, { character, _saveVersion: 3 });
    type Reply = { state: ShowdownStateView; character?: { academyAmbushCleared?: boolean; ryo: number }; events?: unknown[]; _saveVersion?: number };
    async function send(action: string, fields = {}, expected = 200) {
        const req = { method: 'POST', body: { playerName, action, ...fields }, headers: { 'x-player-token': issuePlayerToken(playerName) },
            socket: { remoteAddress: '198.51.100.66' } };
        let status = 200;
        let body: unknown;
        const res = { setHeader() { return this; }, status(code: number) { status = code; return this; },
            json(value: unknown) { body = value; return this; }, end() { return this; } };
        await handler(req as unknown as ApiRequest, res as unknown as ApiResponse);
        assert.equal(status, expected, action + ' ' + JSON.stringify(body).slice(0, 130));
        return body as Reply;
    }
    const initial = (await send('start')).state;
    assert.equal(initial.sessionId, (await send('start')).state.sessionId);
    const order = { sessionId: initial.sessionId, expectedRound: initial.round, commands: [{ petId: pet.id, kind: 'guard' }] };
    const first = await send('turn', order);
    assert.equal(first.state.round, initial.round + 1);
    const replay = await send('turn', order);
    assert.deepEqual(replay.state, first.state);
    assert.deepEqual(replay.events, []);
    await kv.del(academyAmbushKey(playerName));
    await send('turn', order, 404);
    const fresh = (await send('start')).state;
    assert.notEqual(fresh.sessionId, initial.sessionId);
    await send('turn', order, 409);
    await send('leave', { sessionId: initial.sessionId }, 409);
    assert.deepEqual((await send('state')).state, fresh);
    const finished = await send('leave', { sessionId: fresh.sessionId });
    assert.equal(finished.state, null);
    assert.equal(finished.character?.academyAmbushCleared, true);
    assert.equal(finished.character?.ryo, character.ryo);
    assert.equal(finished._saveVersion, 4);
    assert.equal((await send('leave', { sessionId: fresh.sessionId }))._saveVersion, 4);
    await send('start', {}, 409);
});
