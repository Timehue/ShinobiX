import assert from 'node:assert/strict';
import test from 'node:test';
import { buyHollowGateAttunementServer } from './hollow-gate-attunement-api';
import { startHollowGateCardAmbush, settleHollowGateCardAmbush } from './hollow-gate-card-api';
import { settleHollowGateCombat, startHollowGateCombat } from './hollow-gate-combat-api';
import { befriendHollowGatePetServer } from './hollow-gate-locked-door-api';

const playerName = 'Sleet', token = 'gate-tide', nodeId = 'floor:1:tile:8';
const character = { name: playerName, hollowGateRun: { runToken: token } };
const saved = { ok: true, character, _saveVersion: 19 };
const runId = 'reef-battle';

test('a purchased rank must appear on the returned player and a higher replay is safe', async t => {
    const id = 'seasoned-delver';
    const bought = { ...saved, rank: 1, character: { ...character, hollowGateAttunement: { [id]: 1 } } };
    let reply: unknown = bought;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const buy = () => buyHollowGateAttunementServer(playerName, id, 1);
    assert.deepEqual((await buy()).character, bought.character);
    for (reply of [saved, { ...bought, ok: false }, { ...bought, rank: 2 }, { ...bought, _saveVersion: undefined },
        { ...bought, character: { ...bought.character, name: 'Other' } }]) {
        assert.equal((await buy()).character, undefined);
    }
    reply = { ...bought, replayed: true, rank: 2, character: { ...character, hollowGateAttunement: { [id]: 2 } } };
    assert.equal((await buy()).replayed, true);
});

test('pet recruitment distinguishes a saved placement from a token that already paid', async t => {
    const found = { ...saved, replayed: false, destination: 'roster', pet: { id: 'reef' } };
    let reply: unknown = found;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const recruit = () => befriendHollowGatePetServer(playerName, token);
    assert.equal((await recruit()).destination, 'roster');
    for (reply of [saved, { ...found, ok: false }, { ...found, character: { name: 'Other' } },
        { ...found, pet: null }, { ...found, destination: 'unknown' }, { ...found, _saveVersion: -1 }]) {
        assert.ok((await recruit()).error);
    }
    reply = { ...saved, replayed: true, destination: null, pet: null };
    assert.equal((await recruit()).saveVersion, 19);
});

test('the gate only opens the requested fight and accepts a settlement for this player', async t => {
    const params = { playerName, token, floor: 1, nodeId, kind: 'battle' as const };
    const fighter = (name: string) => ({ name, character: { name }, hp: 100, maxHp: 100, pos: 33, statuses: [] });
    const metadata = { floor: 1, nodeId, combatKind: 'battle' };
    const session = { runtime: 'solo-pve', schemaVersion: 1, version: 1, status: 'active', ownerSlug: 'sleet', sessionId: runId,
        encounter: { kind: 'hollow-gate', bindingId: runId, metadata },
        player: fighter('Sleet'), enemy: fighter('Warden'), activeSide: 'player',
        ap: { player: 100 }, cooldowns: { player: {}, enemy: {} },
        environment: { blockedTiles: [] }, groundEffects: [], events: [], log: [] };
    const fight = { ok: true, runId, combatMode: 'solo-pve', session };
    const duel = { ok: true, runId, combatMode: 'pet' };
    let reply: unknown = fight;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    assert.deepEqual(await startHollowGateCombat(params), fight);
    reply = duel;
    assert.deepEqual(await startHollowGateCombat({ ...params, mode: 'pet' }), duel);
    for (reply of [duel, { ...fight, ok: false }, { ...fight, session: undefined },
        { ...fight, session: { ...session, ownerSlug: 'someone' } },
        { ...fight, session: { ...session, enemy: undefined } },
        { ...fight, session: { ...session, encounter: { ...session.encounter, bindingId: 'different' } } },
        { ...fight, session: { ...session, encounter: { ...session.encounter, kind: 'road' } } },
        ...[{ nodeId: 'floor:1:tile:2' }, { floor: 2 }, { combatKind: 'boss' }].map(change => ({
            ...fight, session: { ...session, encounter: { ...session.encounter, metadata: { ...metadata, ...change } } },
        })),
        { ...fight, session: { ...session, sessionId: 'elsewhere' } }]) {
        await assert.rejects(startHollowGateCombat(params));
    }
    const settle = () => settleHollowGateCombat({ playerName, token, runId });
    reply = { ...saved, won: true, alreadyReported: true, character: { ...character, hollowGateRun: { runToken: 'other' } } };
    await assert.rejects(settle(), /saved run changed/);
    reply = { ...saved, won: false };
    assert.equal((await settle()).won, false);
    for (reply of [{ ok: true, won: true }, { ...saved, won: 1 }, { ...saved, won: true, character: { name: 'Other' } }]) {
        await assert.rejects(settle());
    }
});

test('a card ambush requires a match or a paid result from this run', async t => {
    let reply: unknown = { ok: true, matchId: 'duel' };
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    const open = () => startHollowGateCardAmbush(playerName, token, nodeId);
    assert.equal((await open()).matchId, 'duel');
    reply = { ...saved, resolved: true, won: true };
    assert.equal((await open()).resolved, true);
    for (reply of [{ ok: true }, { ok: true, matchId: 4 }, { ...saved, resolved: true, _saveVersion: undefined },
        { ...saved, resolved: true, character: { ...character, hollowGateRun: { runToken: 'other' } } }]) {
        assert.equal((await open()).ok, false);
    }
    reply = { ...saved, won: true };
    assert.equal((await settleHollowGateCardAmbush(playerName, token, 'duel')).won, true);
    for (reply of [saved, { ...saved, won: true, _saveVersion: undefined }, { ...saved, won: true, character: { name: 'Other' } }]) {
        assert.equal((await settleHollowGateCardAmbush(playerName, token, 'duel')).ok, false);
    }
});


test('a stalled Chronicle request releases the ambush and keeps retries on the same match', async t => {
    const timedOut = AbortSignal.abort(new DOMException('stalled', 'TimeoutError'));
    const deadlines: number[] = [];
    const bodies: unknown[] = [];
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
        deadlines.push(ms);
        return deadlines.length % 2 ? timedOut : new AbortController().signal;
    });
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
        bodies.push(JSON.parse(String(options.body)));
        options.signal?.throwIfAborted();
        return Response.json(url.endsWith('start') ? { ok: true, matchId: 'duel' } : { ...saved, won: false });
    });
    const open = () => startHollowGateCardAmbush(playerName, token, nodeId);
    const close = () => settleHollowGateCardAmbush(playerName, token, 'duel');
    assert.equal((await open()).ok, false);
    assert.equal((await open()).matchId, 'duel');
    assert.equal((await close()).ok, false);
    assert.equal((await close()).won, false);
    assert.equal(deadlines.length, 4);
    assert.ok(deadlines.every(n => n > 0 && n <= 30_000));
    assert.deepEqual(bodies[1], bodies[0]);
    assert.deepEqual(bodies[3], bodies[2]);
});

test('combat opening and settlement both release a stalled request and preserve its identity', async t => {
    const params = { playerName, token, floor: 1, nodeId, kind: 'battle' as const, mode: 'pet' as const };
    const timeout = AbortSignal.abort(new DOMException('stalled', 'TimeoutError'));
    const deadlines: number[] = [];
    const bodies: unknown[] = [];
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
        deadlines.push(ms);
        return deadlines.length % 2 ? timeout : new AbortController().signal;
    });
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
        bodies.push(JSON.parse(String(options.body)));
        options.signal?.throwIfAborted();
        return Response.json(url.endsWith('start') ? { ok: true, runId, combatMode: 'pet' } : { ...saved, won: false });
    });
    const settle = () => settleHollowGateCombat({ playerName, token, runId, petReceipt: 'signed-result' });
    await assert.rejects(startHollowGateCombat(params));
    assert.equal((await startHollowGateCombat(params)).runId, runId);
    await assert.rejects(settle());
    assert.equal((await settle()).won, false);
    assert.equal(deadlines.length, 4);
    assert.ok(deadlines.every(ms => ms > 0 && ms <= 30_000));
    assert.deepEqual(bodies[1], bodies[0]);
    assert.deepEqual(bodies[3], bodies[2]);
});
