import { before, after, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CONTINUOUS_WORLD_SPACE, WORLD_LAYOUT_VERSION, worldPositionModel } from '../../shared/continuous-world-layout.js';
import { buildWorldNavigation } from '../../shared/continuous-world-navigation.js';
import type { WorldPosition } from '../../shared/world-position.js';
import { WORLD_RUN_MS, WORLD_RUN_REFILL_MS } from '../../shared/world-run.js';

let clock = Date.now(), serial = 0;
let kv: typeof import('../_storage.js').kv;
let store: typeof import('../_realtime/online-store.js').onlineStore;
let sockets: typeof import('../_realtime/socket.js');
const clientRequire = createRequire(resolve(process.cwd(), 'shinobij.client/package.json'));
const connect = clientRequire('socket.io-client').io;
let service: typeof import('../_realtime/world-movement-service.js');
let travel: typeof import('../_realtime/travel-lease.js');
let handler: typeof import('./world-move.js').default;
let tokenFor: typeof import('../_auth.js').issuePlayerToken;
const model = worldPositionModel(), nodes = buildWorldNavigation(CONTINUOUS_WORLD_SPACE).nodes;
const byId = new Map(nodes.map(n => [n.id, n]));
const a = nodes.find(n => n.neighbors.some(id => byId.get(id)!.sector !== n.sector))!;
const b = byId.get(a.neighbors.find(id => byId.get(id)!.sector !== a.sector)!)!;
const origin: WorldPosition = { layoutVersion: WORLD_LAYOUT_VERSION, from: a.id, to: b.id, progress: .49 };
const destination = { ...origin, progress: .6 };

before(async () => {
    process.env.NODE_ENV = 'test'; process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'continuous-world-integration-test-secret-only';
    mock.method(Date, 'now', () => clock);
    ({ kv } = await import('../_storage.js'));
    ({ onlineStore: store } = await import('../_realtime/online-store.js'));
    service = await import('../_realtime/world-movement-service.js');
    sockets = await import('../_realtime/socket.js');
    travel = await import('../_realtime/travel-lease.js');
    handler = (await import('./world-move.js')).default as unknown as typeof handler;
    ({ issuePlayerToken: tokenFor } = await import('../_auth.js'));
});
after(() => mock.restoreAll());

test('nearby presentation is bounded by distance and count without changing sector membership', t => {
    const names: string[] = [];
    t.after(() => { for (const name of names) store.remove(name); });
    for (let i = 0; i < 1000; i++) {
        const name = `nearbyqa${i}`; names.push(name);
        store.upsert({ name, sector: i < 30 ? a.sector : 65, tile: 78, character: null,
            ...(i < 30 ? { restoredWorldPosition: origin } : {}) });
    }
    const viewer = store.get(names[0]!)!, start = performance.now();
    const peers = service.nearbyWorldPlayers(viewer), elapsed = performance.now() - start;
    assert.equal(peers.length, 24); assert(peers.every(p => p.name !== viewer.name));
    assert(peers.every(p => model.distanceWithin(origin, p.worldPosition, 10) !== null));
    assert.equal(store.get(viewer.name)?.sector, a.sector);
    assert(elapsed < 100, `1000-player bounded visibility took ${elapsed.toFixed(1)} ms`);
    console.log(`[continuous-world] nearby 1000 players: ${elapsed.toFixed(2)} ms, ${Buffer.byteLength(JSON.stringify(peers))} B for ${peers.length} peers`);
});

test('later close peers displace only the last ties on the viewer’s map', t => {
    const name = 'nearbyview';
    t.after(() => { store.remove(name); });
    store.upsert({ name, sector: a.sector, tile: 78, character: null, restoredWorldPosition: origin });
    const viewer = store.get(name)!;
    const tied = Array.from({ length: 30 }, (_, i) => ({ ...viewer, name: 'nearbytie' + i, displayName: 'NearbyTie' + i, worldPosition: destination }));
    const closest = { ...viewer, name: 'nearestpeer', displayName: 'NearestPeer', worldPosition: origin, movementSeq: 81 };
    t.mock.method(store, 'list', () => [
        viewer,
        { ...viewer, name: 'farcoast', sector: 101 },
        { ...viewer, name: 'intransit', travelingUntil: clock + 1 },
        ...tied, closest,
    ]);
    const peers = service.nearbyWorldPlayers(viewer);
    assert.deepEqual(peers.map(p => p.name), [closest.displayName, ...tied.slice(0, 23).map(p => p.displayName)]);
    assert.equal(peers[0]!.movementSequence, 81);
});

async function actor() {
    const name = `worldwalker${++serial}`, location = model.location(origin);
    await kv.set(`save:${name}`, { _saveVersion: 4, worldGeoV: 2, currentSector: a.sector, currentTile: location.tile,
        character: { name, level: 20, hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100 } });
    store.upsert({ name, ...location, character: null, restoredWorldPosition: origin });
    const initial = await service.applyWorldMovement(name, { worldPosition: origin, expectedSequence: 0 });
    assert(initial.ok); assert.equal(initial.sequence, 0, 'stationary startup acknowledges without moving'); clock += 30;
    return { name, sequence: initial.sequence };
}

async function request(name: string, method: string, body: unknown = {}, authenticated = true) {
    const result: { status: number; body?: Record<string, unknown> } = { status: 200 };
    const response = { setHeader() {}, status(code: number) { result.status = code; return response; },
        json(value: Record<string, unknown>) { result.body = value; return response; }, end() { return response; } };
    await handler({ method, body, headers: authenticated ? { 'x-player-name': name, 'x-player-token': tokenFor(name), 'x-forwarded-for': '10.80.0.1' } : {},
        socket: { remoteAddress: '10.80.0.1' } } as never, response as never);
    return result;
}

test('HTTP movement requires authentication and returns the same admitted cursor', async () => {
    const { name, sequence } = await actor();
    assert.equal((await request(name, 'GET', {}, false)).status, 401);
    const snapshot = await request(name, 'GET'); assert.equal(snapshot.status, 200);
    assert.deepEqual(snapshot.body?.worldPosition, origin);
    assert.equal(snapshot.body?.sequence, sequence);
    const moved = await request(name, 'POST', { worldPosition: destination, expectedSequence: sequence });
    assert.equal(moved.status, 200); assert.equal(moved.body?.sector, b.sector);
    assert.equal(moved.body?.sequence, sequence + 1);
    assert.deepEqual(store.get(name)!.worldPosition, destination);
    assert.deepEqual((await travel.getTravelLease(name))?.worldPosition, destination);
    assert(await travel.settleTravelLease(name, undefined, clock));
    assert.deepEqual((await kv.get<Record<string, unknown>>(`save:${name}`))?.worldPosition, destination);
});

test('map startup adopts the server cursor in one request and trusts nothing in the body', async () => {
    const name = `worldadopter${++serial}`, location = model.location(origin);
    await kv.set(`save:${name}`, { _saveVersion: 4, worldGeoV: 2, currentSector: a.sector, currentTile: location.tile,
        character: { name, level: 20, hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100 } });
    store.upsert({ name, ...location, character: null, restoredWorldPosition: origin });
    assert.equal((await request(name, 'POST', { action: 'adopt' }, false)).status, 401);
    const far = { ...origin, progress: 1 };
    const adopted = await request(name, 'POST', { action: 'adopt', worldPosition: far, expectedSequence: 99 });
    assert.equal(adopted.status, 200);
    assert.equal(adopted.body?.ok, true); assert.equal(adopted.body?.adopted, true);
    assert.deepEqual(adopted.body?.worldPosition, origin, 'the server keeps its own cursor');
    assert.equal(adopted.body?.sequence, 0, 'adoption is not movement');
    assert.equal(adopted.body?.sector, a.sector);
    assert.ok(adopted.body?.run, 'the run window rides along, as it did on the GET');
    assert.deepEqual(store.get(name)!.worldPosition, origin);
    clock += 30;
    // The adoption started the speed clock: the first step goes through exactly as after GET + POST.
    const moved = await request(name, 'POST', { worldPosition: destination, expectedSequence: 0 });
    assert.equal(moved.status, 200); assert.equal(moved.body?.sequence, 1);
    // A player who is still locked (here, in a fight) is refused, as the old adopting POST was.
    store.setInBattle(name, true);
    const locked = await request(name, 'POST', { action: 'adopt' });
    assert.equal(locked.status, 409); assert.equal(locked.body?.adopted, false); assert.equal(locked.body?.reason, 'locked');
    store.setInBattle(name, false);
});

test('a run expires after 15 seconds, survives reconnect, and refills after 20 seconds', async t => {
    const artBase = process.env.R2_PUBLIC_BASE;
    process.env.R2_PUBLIC_BASE = 'https://art.example.invalid';
    t.after(() => { if (artBase === undefined) delete process.env.R2_PUBLIC_BASE; else process.env.R2_PUBLIC_BASE = artBase; });
    const { name, sequence } = await actor();
    const start = clock, endsAt = start + WORLD_RUN_MS, readyAt = endsAt + WORLD_RUN_REFILL_MS;
    assert.equal((await request(name, 'POST', { action: 'start-run' }, false)).status, 401);
    const started = await request(name, 'POST', { action: 'start-run' });
    assert.equal(started.status, 200);
    assert.deepEqual(started.body?.run, { serverTime: start, endsAt, readyAt });
    assert.equal((await request(name, 'POST', { action: 'start-run' })).status, 409);
    clock = endsAt - 1;
    store.remove(name);
    store.upsert({ name, ...model.location(origin), character: null, restoredWorldPosition: origin });
    assert.deepEqual((await request(name, 'GET')).body?.run, { serverTime: clock, endsAt, readyAt });
    clock = endsAt;
    assert.equal((await request(name, 'POST', { worldPosition: destination, expectedSequence: sequence,
        gaitPresentation: { gait: 'run', style: 'C' } })).status, 200);
    assert.deepEqual(store.get(name)?.gaitPresentation, { gait: 'walk', style: 'C' });
    clock = readyAt - 1;
    assert.equal((await request(name, 'POST', { action: 'start-run' })).status, 409);
    clock = readyAt;
    assert.equal((await request(name, 'POST', { action: 'start-run' })).status, 200);
    clock += 1_000;
    const stopped = await request(name, 'POST', { action: 'stop-run' });
    assert.equal(stopped.status, 200);
    assert.deepEqual(stopped.body?.run, { serverTime: clock, endsAt: clock, readyAt: clock + WORLD_RUN_REFILL_MS });
});

test('failed durable admission moves neither the sector nor cursor', async t => {
    const { name, sequence } = await actor(), original = kv.set.bind(kv);
    t.mock.method(kv, 'set', async (key: string, value: unknown, options?: never) => {
        if (key === travel.travelLeaseKey(name)) throw new Error('injected durable failure');
        return original(key, value, options);
    });
    const result = await service.applyWorldMovement(name, { worldPosition: destination, expectedSequence: sequence });
    assert.equal(result.ok, false); assert.equal(store.get(name)!.sector, a.sector);
    assert.equal(result.reason, 'unavailable', 'the durable write failure must be reached');
    assert.deepEqual(store.get(name)!.worldPosition, origin);
});

test('a battle acquired during admission prevents publication and clears only that lease', async t => {
    const { name, sequence } = await actor(), original = kv.set.bind(kv);
    t.mock.method(kv, 'set', async (key: string, value: unknown, options?: never) => {
        const result = await original(key, value, options);
        if (key === travel.travelLeaseKey(name)) store.setInBattle(name, true);
        return result;
    });
    const result = await service.applyWorldMovement(name, { worldPosition: destination, expectedSequence: sequence });
    assert.equal(result.ok, false); assert.equal(store.get(name)!.sector, a.sector);
    assert.equal(result.reason, 'superseded', 'the battle acquired during durable admission must be reached');
    assert.equal(await travel.getTravelLease(name), null);
});

test('HTTP and an actual authenticated socket share sequence and zone authority', { timeout: 15000 }, async t => {
    const artBase = process.env.R2_PUBLIC_BASE;
    process.env.R2_PUBLIC_BASE = 'https://art.example.invalid';
    t.after(() => { if (artBase === undefined) delete process.env.R2_PUBLIC_BASE; else process.env.R2_PUBLIC_BASE = artBase; });
    const { name, sequence } = await actor(), server = createServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await sockets.closeSocketServer(); if (server.listening) await new Promise<void>(resolve => server.close(() => resolve())); });
    sockets.attachSocketServer(server);
    for (let attempt = 0; !sockets.getIo() && attempt < 200; attempt++) await delay(5);
    assert(sockets.getIo());
    const address = server.address(); assert(address && typeof address !== 'string');
    const client = connect(`http://127.0.0.1:${address.port}`, {
        transports: ['websocket'], reconnection: false, autoConnect: false,
        auth: { 'x-player-name': name, 'x-player-token': tokenFor(name) },
    });
    t.after(async () => {
        if (!client.connected) { client.close(); return; }
        await new Promise<void>(resolve => { client.once('disconnect', () => resolve()); client.close(); });
    });
    await new Promise<void>((resolve, reject) => { client.once('connect', resolve); client.once('connect_error', reject); client.connect(); });
    assert.equal((await request(name, 'POST', { action: 'start-run' })).status, 200);
    const gaitPresentation = { gait: 'run', style: 'C' };
    const result = await new Promise<Record<string, unknown>>(resolve => client.emit('world:move', {
        worldPosition: destination, expectedSequence: sequence, gaitPresentation: { ...gaitPresentation, speed: 999 },
    }, resolve));
    assert.equal(result.ok, true); assert.equal(result.sector, b.sector); assert.equal(result.sequence, sequence + 1);
    const stale = await request(name, 'POST', { worldPosition: origin, expectedSequence: sequence });
    assert.equal(stale.status, 409); assert.equal(stale.body?.reason, 'sequence');
    assert.deepEqual(stale.body?.worldPosition, destination);
    const viewer = await actor();
    const peer = () => service.nearbyWorldPlayers(store.get(viewer.name)!).find(p => p.name === name);
    assert.deepEqual(peer()?.gaitPresentation, gaitPresentation);
    store.upsert({ name, sector: b.sector, character: null });
    assert.deepEqual(peer()?.gaitPresentation, gaitPresentation);
    clock += 500;
    const legacy = await request(name, 'POST', { worldPosition: { ...destination, progress: .7 },
        expectedSequence: sequence + 1, gaitPresentation: { gait: 'warp', style: '../private' } });
    assert.equal(legacy.status, 200);
    assert.equal(peer()?.gaitPresentation, undefined);
});
