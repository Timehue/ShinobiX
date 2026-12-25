import { before, test } from 'node:test';
import { routeFurnace } from '../../shared/fox-furnace.test-helper.js';
import { bellShrine, crossing, shrineRounds } from '../../shared/bell-shrine.js';
import { galeTrials, monastery, mountainRoute } from '../../shared/gale-monastery.js';
import { stoneVault, vaultRoute, vaultTrials } from '../../shared/stone-vault.js';
import { stormTemple, stormRoute, stormTrials } from '../../shared/storm-temple.js';
import assert from 'node:assert/strict';
import { dungeonPattern, elementalDungeonFloor } from '../../shared/elemental-dungeon-floor.js';
import type { RelayActivity } from '../../shared/seal-relay.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'isolated-shared-trail-entry-test';
type Handler = (req: never, res: never) => Promise<unknown>;
type Body = Record<string, unknown>;
let dungeon: Handler, hollow: Handler, step: Handler;
let auth: typeof import('../_auth.js').issuePlayerToken;
let kv: typeof import('../_storage.js').kv;
let relay: typeof import('./_seal-relay.js').sealRelay;
let key: typeof import('../hollow-gate/_run-token.js').hollowGateRunKey;
let mapKey: typeof import('./_ward.js').dungeonMapKey;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    assert.equal((await import('../_storage.js')).saveStoreKind, 'memory-qa');
    ({ issuePlayerToken: auth } = await import('../_auth.js'));
    ({ sealRelay: relay } = await import('./_seal-relay.js'));
    ({ hollowGateRunKey: key } = await import('../hollow-gate/_run-token.js'));
    ({ dungeonMapKey: mapKey } = await import('./_ward.js'));
    dungeon = (await import('./run.js')).default as unknown as Handler;
    hollow = (await import('../hollow-gate/start.js')).default as unknown as Handler;
    step = (await import('./step.js')).default as unknown as Handler;
});

async function post(handler: Handler, playerName: string, body: Body) {
    const out = { status: 200, body: {} as Body };
    const res = {
        setHeader: () => res, end: () => res, status: (s: number) => { out.status = s; return res; },
        json: (value: Body) => { out.body = value; return res; },
    };
    await handler({ method: 'POST', headers: { 'x-player-token': auth(playerName) },
        socket: { remoteAddress: '127.0.0.1' }, body: { playerName, ...body } } as never, res as never);
    return out;
}

async function keys(name: string) {
    const row = await kv.get<{ character: { itemStacks: { count: number }[] } }>('save:' + name);
    return row!.character.itemStacks[0]?.count ?? 0;
}

test('only the current Fire run earns the Keeper record, once and independently of party shortcuts', async () => {
    const name = 'kilnscout', runToken = '3'.repeat(32);
    const floor = elementalDungeonFloor(runToken, 2, true, undefined, true);
    const request = (phase: number, turns = routeFurnace(runToken, phase)) =>
        post(step, name, { runToken, action: 'furnace', phase, turns });
    const journal = async () => (await post(step, name, { action: 'journal' })).body.keeper;
    const place = async (position: number) => kv.set(mapKey(name), { token: runToken, position, shortcut: true, recent: [], visited: '' });
    const start = async (element: string, floorVersion: number) => kv.set('save:' + name, { character: {
        activeDungeonRun: { element, floorVersion, token: runToken },
    } });
    await place(floor.spawn);
    await start('Water', 2);
    assert.equal((await request(0)).status, 409);
    await start('Fire', 1);
    assert.equal((await request(0)).status, 409);
    await start('Fire', 2);
    assert.equal((await request(0, [])).status, 409);
    assert.equal((await request(0)).body.kilnPhase, 1);
    assert.equal((await request(1)).status, 409);
    const delta = Math.sign(floor.forge!.anchor - floor.spawn);
    for (let from = floor.spawn; from !== floor.forge!.anchor; from += delta) {
        assert.equal((await post(step, name, { runToken, from, to: from + delta, requestId: 'kiln-step-' + from })).status, 200);
    }
    assert.equal((await request(3)).status, 409);
    for (const phase of [1, 2, 3]) {
        assert.equal(await journal(), false);
        assert.equal((await request(phase)).body.kilnPhase, phase + 1);
        assert.equal((await request(phase)).status, 409);
        const resumed = await post(step, name, { action: 'resume', runToken });
        assert.equal(resumed.body.kilnPhase, phase + 1);
        assert.equal(resumed.body.sanctumOpen, false);
    }
    await start('Earth', 2);
    assert.equal(await journal(), true);
    assert.equal((await post(step, 'otherseer', { action: 'journal' })).body.keeper, false);
});

test('the Heron checks room, tide, order and run ownership on a paid shared layout', async () => {
    const name = 'reedboat', runToken = '4'.repeat(32);
    const floor = elementalDungeonFloor(runToken, 2, true, 17, 'shrine');
    const setRun = async (element: string, floorVersion = 2) => kv.set('save:' + name, { character: {
        activeDungeonRun: { element, floorVersion, token: runToken, entry: 'key', partyPattern: 17 },
    } });
    const submit = (phase: number, turns = crossing(bellShrine(runToken, phase))) =>
        post(step, name, { runToken, action: 'tide', phase, turns });
    const record = async () => (await post(step, name, { action: 'journal' })).body;
    await setRun('Fire');
    assert.equal((await submit(0)).status, 409);
    await setRun('Water', 1);
    assert.equal((await submit(0)).status, 409);
    await setRun('Water');
    await kv.set(mapKey(name), { token: runToken, position: floor.spawn, shortcut: true, recent: [], visited: '' });
    assert.equal((await submit(0, ['south'])).status, 409);
    assert.equal((await submit(0)).body.tidePhase, 1);
    assert.equal((await submit(1)).status, 409);
    const path = floor.secretPath!;
    for (let i = 1; i < path.length; i++) {
        const result = await post(step, name, { runToken, from: path[i-1], to: path[i], requestId: 'shrine-step-' + i });
        assert.equal(result.status, 200);
    }
    assert.equal((await submit(3)).status, 409);
    for (let phase = 1; phase < shrineRounds; phase++) {
        assert.equal((await record()).heron, false);
        assert.equal((await submit(phase)).body.tidePhase, phase + 1);
        assert.equal((await submit(phase)).status, 409);
        const resumed = await post(step, name, { runToken, action: 'resume' });
        assert.equal(resumed.body.tidePhase, phase + 1);
        assert.equal(resumed.body.sanctumOpen, false);
    }
    await setRun('Wind');
    assert.deepEqual(await record(), { keeper: false, heron: true, abbot: false, mason: false, lynx: false });
    assert.equal((await post(step, 'otherseer', { action: 'journal' })).body.heron, false);
});

test('the Abbot requires an active Wind run, a real crossing and each climb in order', async () => {
    const name = 'pinewalker', runToken = '6'.repeat(32);
    const path = elementalDungeonFloor(runToken, 2, true, 12, 'monastery').secretPath!;
    const start = async (element: string, floorVersion = 2) => kv.set('save:' + name, { character: {
        activeDungeonRun: { element, floorVersion, token: runToken, entry: 'key', partyPattern: 12 },
    } });
    const submit = (phase: number, turns = mountainRoute(monastery(runToken, phase))) =>
        post(step, name, { runToken, action: 'gale', phase, turns });
    const record = async () => (await post(step, name, { action: 'journal' })).body;
    await start('Earth');
    assert.equal((await submit(0)).status, 409);
    await start('Wind', 1);
    assert.equal((await submit(0)).status, 409);
    await start('Wind');
    await kv.set(mapKey(name), { token: runToken, position: path[0], shortcut: true, recent: [], visited: '' });
    assert.equal((await submit(0, [0])).status, 409);
    assert.equal((await submit(0)).body.galePhase, 1);
    assert.equal((await submit(1)).status, 409);
    for (let i = 1; i < path.length; i++) {
        const result = await post(step, name, { runToken, from: path[i-1], to: path[i], requestId: 'rope-step-' + i });
        assert.equal(result.status, 200);
    }
    assert.equal((await submit(3)).status, 409);
    for (let phase = 1; phase < galeTrials.length; phase++) {
        assert.equal((await record()).abbot, false);
        assert.equal((await submit(phase)).body.galePhase, phase + 1);
        assert.equal((await submit(phase)).status, 409);
        const resumed = await post(step, name, { runToken, action: 'resume' });
        assert.equal(resumed.body.galePhase, phase + 1);
        assert.equal(resumed.body.sanctumOpen, false);
    }
    await start('Water');
    assert.deepEqual(await record(), { keeper: false, heron: false, abbot: true, mason: false, lynx: false });
    assert.equal((await post(step, 'otherseer', { action: 'journal' })).body.abbot, false);
});

test('the Mason refuses old floors, different elements, stale steps and out-of-order plates', async () => {
    const name = 'slate', runToken = 'a'.repeat(32);
    const start = (element: string, floorVersion = 2) => kv.set('save:' + name, { character: {
        activeDungeonRun: { element, token: runToken, floorVersion, entry: 'key' },
    } });
    const submit = (phase: number, extra: Body = {}) => post(step, name, {
        runToken, action: 'vault', phase, turns: vaultRoute(stoneVault(runToken, phase)), ...extra,
    });
    await start('Wind');
    assert.equal((await submit(0)).status, 409);
    await start('Earth', 1);
    assert.equal((await submit(0)).status, 409);
    await start('Earth');
    assert.equal((await submit(0, { runToken: 'b'.repeat(32) })).status, 409);
    assert.equal((await submit(0, { turns: ['1'], vaultPhase: 4 })).status, 409);
    assert.equal((await submit(3)).status, 409);
    assert.equal((await submit(0)).body.vaultPhase, 1);
    assert.equal((await submit(0)).status, 409);
    assert.equal((await submit(1)).status, 409);
    assert.equal((await post(step, name, { action: 'journal' })).body.mason, false);
});

test('the Lynx rejects old, foreign, forged, out-of-order and misplaced circuits', async () => {
    const name = 'drummer', runToken = '7'.repeat(32);
    const start = (element: string, floorVersion = 2) => kv.set('save:' + name, { character: {
        activeDungeonRun: { element, token: runToken, floorVersion, entry: 'key' },
    } });
    const send = (phase: number, extra: Body = {}) => post(step, name, {
        runToken, action: 'storm', phase, turns: stormRoute(stormTemple(runToken, phase)), ...extra,
    });
    await start('Earth');
    assert.equal((await send(0)).status, 409);
    await start('Lightning', 1);
    assert.equal((await send(0)).status, 409);
    await start('Lightning');
    assert.equal((await send(0, { runToken: '0'.repeat(32) })).status, 409);
    assert.equal((await send(0, { turns: [1], stormPhase: 4 })).status, 409);
    assert.equal((await send(3)).status, 409);
    assert.equal((await send(0)).body.stormPhase, 1);
    assert.equal((await send(1)).status, 409);
    assert.equal((await post(step, name, { action: 'journal' })).body.lynx, false);
});

const circuits = [
    { element: 'Wind', room: 'monastery', record: 'abbot', action: 'gale', rounds: galeTrials, solve: (t: string, p: number) => mountainRoute(monastery(t, p)) },
    { element: 'Earth', room: 'vault', record: 'mason', action: 'vault', rounds: vaultTrials, solve: (t: string, p: number) => vaultRoute(stoneVault(t, p)) },
    { element: 'Lightning', room: 'temple', record: 'lynx', action: 'storm', rounds: stormTrials, solve: (t: string, p: number) => stormRoute(stormTemple(t, p)) },
] as const;
for (const { element, room, record, action, rounds, solve } of circuits) for (const seats of [2, 3]) {
    test(`${element} party of ${seats} shares a path but each player pays and earns the portrait`, async () => {
        const party: { name: string; runToken: string }[] = [];
        let relayCode: string | undefined;
        for (const role of ['guide', 'scout', 'climber'].slice(0, seats)) {
            const name = action + (seats === 2 ? 'a' : 'b') + role;
            await kv.set('save:' + name, { _saveVersion: 1, character: {
                name, hp: 500, maxHp: 500, level: 50, inventory: [], pets: [{ id: 'pet-1' }],
                itemStacks: [{ itemId: 'dungeon-key', count: 2 }],
            } });
            if (relayCode) await relay(party[0]!.name, party[0]!.runToken, { activity: 'dungeon', op: 'invite', code: relayCode, target: name });
            const run = await post(dungeon, name, {
                action: 'start', requestId: 'hall-' + name, presentationEventId: 'relic-dungeon-' + element.toLowerCase(), relayCode,
            });
            assert.equal(run.status, 200, JSON.stringify(run.body));
            const runToken = String(run.body.token);
            assert.equal(await keys(name), 1);
            if (!relayCode) {
                const host = await relay(name, runToken, { activity: 'dungeon', op: 'host' });
                assert.ok('relay' in host && host.relay);
                relayCode = host.relay.code;
            }
            party.push({ name, runToken });
        }

        const path = elementalDungeonFloor(party[0]!.runToken, 2, true, undefined, room).secretPath!;
        for (const { name, runToken } of party) {
            const act = (body: Body) => post(step, name, { runToken, ...body });
            const journal = async () => (await act({ action: 'journal' })).body[record];
            assert.equal(await journal(), false);
            for (let phase = 0; phase < rounds.length; phase++) {
                const turns = solve(runToken, phase);
                const result = await act({ action, phase, turns });
                assert.equal(result.body[action + 'Phase'], phase + 1, JSON.stringify(result.body));
                assert.equal(result.body.sanctumOpen, false);
                assert.equal((await act({ action, phase, turns })).status, 409);
                assert.equal((await act({ action: 'resume' })).body[action + 'Phase'], phase + 1);
                if (phase + 1 < rounds.length) assert.equal(await journal(), false);
                if (phase !== 0) continue;
                for (let i = 1; i < path.length; i++) {
                    const moved = await act({ from: path[i - 1], to: path[i], requestId: 'span-step-' + i });
                    assert.equal(moved.body.position, path[i]);
                }
            }
            assert.equal(await journal(), true);
            assert.equal(await keys(name), 1);
        }
    });
}

for (const activity of ['dungeon', 'hollow'] as RelayActivity[]) {
    test(activity + ' pays per seat, shares geometry and scouting, rejects stale invites and a fourth player', async () => {
        const host = activity + 'guide', guest = activity + 'scout', third = activity + 'sun', fourth = activity + 'moon';
        const dive = activity === 'hollow';
        for (const name of [host, guest, third, fourth]) {
            await kv.set('save:' + name, { _saveVersion: 1, character: {
                name, hp: 500, maxHp: 500, level: 50, inventory: [], pets: [{ id: 'pet-1' }],
                itemStacks: [{ itemId: dive ? 'hollow-gate-key' : 'dungeon-key', count: 2 }],
            } });
        }
        const start = (name: string, relayCode?: string, extra?: Body) => post(dive ? hollow : dungeon, name, {
            action: 'start', requestId: 'gate-request-' + name, presentationEventId: 'relic-dungeon-fire', relayCode, ...extra,
        });
        const h = await start(host);
        assert.equal(h.status, 200, JSON.stringify(h.body));
        const token = String(h.body.token);
        const prepare = async (name: string, id: string) => {
            const runKey = key(name, id);
            const run = await kv.get<Body>(runKey);
            await kv.set(runKey, { ...run, chosenAugmentId: 'ward', position: { x: 2, y: 0 },
                floorManifests: { '1': { width: 31, height: 21 } }, visitedTiles: { '1': '001' + '0'.repeat(648) } });
        };
        if (dive) await prepare(host, token);
        const created = await relay(host, token, { activity, op: 'host' });
        assert.ok('relay' in created && created.relay, JSON.stringify(created));
        const { code } = created.relay;
        assert.equal((await start(guest, 'ffffffffffff')).status, 409);
        const invite = (target: string) => relay(host, token, { activity, code, op: 'invite', target });
        assert.equal((await start(guest, code)).status, 409, 'knowing the room alone gives no seat');
        await invite(guest);
        await relay(host, token, { activity, code, op: 'revoke-invite', target: guest });
        assert.equal((await start(guest, code)).status, 409);
        await invite(guest);
        if (!dive) assert.equal((await start(guest, code, { presentationEventId: 'relic-dungeon-water' })).status, 409);
        assert.equal(await keys(guest), 2);
        const g = await start(guest, code);
        assert.equal(g.status, 200, JSON.stringify(g.body));
        const id = String(g.body.token);
        assert.notEqual(id, token);
        assert.equal((await start(guest, code)).body.token, id);
        assert.equal(await keys(guest), 1);
        assert.equal(await keys(host), 1);
        if (dive) {
            assert.ok(g.body.seed && g.body.seed === h.body.seed);
            await prepare(guest, id);
            assert.equal((await kv.get<Body>(key(host, token)))?.patrolRoom, code);
            assert.equal((await kv.get<Body>(key(guest, id)))?.patrolRoom, code);
        } else {
            const spot = await post(step, guest, { action: 'resume', runToken: id });
            assert.equal(spot.body.pattern, dungeonPattern(token));
            const board = elementalDungeonFloor(token, 2);
            assert.equal(spot.body.position, board.spawn);
            await kv.set(mapKey(guest), { token: id, position: board.spawn, visited: '001' + '0'.repeat(board.tiles.length - 3) });
        }
        await relay(guest, id, { activity, code, op: 'help', tile: 9999, emblem: 4 });
        const poll = await relay(host, token, { activity, code, op: 'poll' });
        assert.ok('relay' in poll && poll.relay);
        assert.equal(poll.relay.members[1]?.trail?.call, 'help');
        assert.equal(poll.relay.members[1]?.title, undefined);
        assert.equal(poll.relay.members[1]?.trail?.tile, dive ? 2 : elementalDungeonFloor(token, 2).spawn);
        assert.equal(poll.relay.explored?.[2], '1');
        assert.ok(!JSON.stringify(poll).includes(id));
        const summon = () => relay(host, token, { activity, code, op: 'summon' });
        const battle = await summon();
        assert.ok('relay' in battle && battle.relay?.battle);
        const move = { activity, code, op: 'move', sign: 0, turn: 1, battleId: battle.relay.battle.id };
        assert.ok('error' in await relay(host, token, { ...move, op: 'answer', round: 1 }));
        assert.ok('relay' in await relay(host, token, move));
        assert.ok('error' in await relay(host, token, move));
        const next = await relay(guest, id, move);
        assert.ok('relay' in next && next.relay?.battle?.turn === 2);
        assert.ok('error' in await relay(guest, id, move));
        assert.ok('error' in await relay(guest, id, { ...move, op: 'retreat', turn: 2 }));
        assert.ok('relay' in await relay(host, token, { ...move, op: 'retreat', turn: 2 }));
        assert.ok('error' in await relay(guest, id, { activity, code, op: 'claim' }));
        if (dive) {
            const runKey = key(guest, id);
            const target = { kind: 'battle', floor: 1, nodeId: 'floor:1:tile:22', runId: 'private-session' };
            await kv.set(runKey, { ...await kv.get<Body>(runKey), activeEncounter: target,
                wanderers: { '1': [{ nodeId: target.nodeId, role: 'bandit', tile: 3 }] } });
            const fighting = await relay(host, token, { activity, code, op: 'poll' });
            assert.ok('relay' in fighting && fighting.relay);
            assert.deepEqual(fighting.relay.members[1]?.trail?.foe, { node: target.nodeId, name: 'Cavern Bandit' });
            assert.ok(!JSON.stringify(fighting).includes(target.runId));
            await kv.set(runKey, { ...await kv.get<Body>(runKey), currentFloor: 2, floorManifests: { '2': { width: 31 } } });
            const moved = await relay(host, token, { activity, code, op: 'poll' });
            assert.ok('relay' in moved && moved.relay);
            assert.equal(moved.relay.members[1]?.trail?.tile, undefined);
            assert.equal(moved.relay.members[1]?.trail?.foe, undefined);
            assert.equal(moved.relay.explored, undefined);
            assert.ok('error' in await summon());
        }
        await invite(third);
        await invite(fourth);
        const race = await Promise.all([start(third, code), start(fourth, code)]);
        assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
        assert.equal(await keys(third) + await keys(fourth), 3);
        const loser = race[0]!.status === 409 ? third : fourth;
        assert.equal((await start(loser, code)).status, 409);
        assert.equal(await keys(loser), 2);
        if (dive) assert.equal(Number(await kv.get('hg-runs:' + loser + ':' + new Date().toISOString().slice(0, 10))), 0);
    });
}
