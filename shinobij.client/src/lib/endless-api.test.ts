import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mutateEndlessRun, startEndlessWave } from './endless-api';

const run = { runToken: 'trip', wave: 3, bankedRyo: 200, bankedXp: 0, startedAt: 1 };
const character = { name: 'Cedar', endlessTowerRun: run };
const saved = { ok: true, _saveVersion: 4, character, run };
const fighter = { name: 'Cedar', character: { name: 'Cedar' }, statuses: [], hp: 9, maxHp: 10, pos: 8 };
const session = {
    runtime: 'solo-pve', schemaVersion: 1, sessionId: 'wave-three', ownerSlug: 'cedar',
    encounter: { kind: 'endless-wave', id: 'trip:3', bindingId: 'wave-three' },
    player: fighter, enemy: { ...fighter, name: 'Rook', pos: 90 }, version: 1, status: 'active',
    cooldowns: { player: {}, enemy: {} }, activeSide: 'player', ap: { player: 100, enemy: 0 }, round: 1,
    environment: { biome: 'central', blockedTiles: [] }, groundEffects: [], events: [], log: [],
};
const wave = { ok: true, wave: 3, runId: 'wave-three', session };

test('a stale owner, broken start, missing payout or damaged win never replaces the tower save', async t => {
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [{}, { ...saved, ok: false }, { ...saved, character: { ...character, name: 'Reed' } },
        { ...saved, _saveVersion: 0 }, { ...saved, run: { ...run, runToken: 'another' } }]) {
        assert.ok((await mutateEndlessRun('Cedar', 'start')).error);
    }
    reply = saved;
    assert.deepEqual(await mutateEndlessRun('Cedar', 'start'), saved);
    for (reply of [saved, { ...saved, creditedRyo: -1, creditedXp: 0 }]) {
        assert.ok((await mutateEndlessRun('Cedar', 'cashout', { runToken: 'trip' })).error);
    }
    reply = { ...saved, outcome: 'win' };
    assert.ok((await mutateEndlessRun('Cedar', 'settle', { runToken: 'trip', waveRunId: 'wave-two' })).error);
    reply = { ...saved, outcome: 'win', reward: { ryo: 100, xp: 0 } };
    assert.deepEqual(await mutateEndlessRun('Cedar', 'settle', { runToken: 'trip', waveRunId: 'wave-two' }), reply);
});

test('a lost bank reply retries the same tower run and accepts a confirmed zero', async t => {
    const attempts: string[] = [];
    const receipt = { ok: true, _saveVersion: 5, character: { name: 'Cedar' }, creditedRyo: 0, creditedXp: 0, replayed: true };
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        attempts.push(String(init.body));
        if (attempts.length === 1) throw new Error('offline');
        return Response.json(receipt);
    });
    const result = await mutateEndlessRun('Cedar', 'cashout', { runToken: 'trip' });
    assert.deepEqual(result, receipt);
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
});

test('a tower wave must match the player, sealed encounter and playable session', async t => {
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [{ ...wave, ok: false }, { ...wave, runId: 'another' }, { ...wave, wave: 4 },
        ...[{ environment: null }, { ownerSlug: 'reed' }, { log: null }, { player: null }, { cooldowns: {} }, { groundEffects: null },
            { encounter: { ...session.encounter, kind: 'mission' } }].map(patch => ({ ...wave, session: { ...session, ...patch } })),
    ]) {
        await assert.rejects(startEndlessWave('Cedar', 'trip'));
    }
    reply = wave;
    await assert.rejects(startEndlessWave('Cedar', 'different'));
    assert.deepEqual(await startEndlessWave('Cedar', 'trip'), wave);
});
