import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// End to end over real Socket.IO: a crowd's world moves reach a current client
// as one `presence:worlds` frame per batch window (newest position per walker),
// and a tab on an older bundle as the per-move `presence:world` frames it knows.

type Json = Record<string, unknown>;
const WATCHER = 'worldbatchwatcher', LEGACY = 'worldbatchlegacy';
let kv: typeof import('../_storage.js').kv;
let tokens: Record<string, string>;

before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'world-move-batch-integration-secret-with-enough-entropy';
    ({ kv } = await import('../_storage.js'));
    const auth = await import('../_auth.js');
    tokens = Object.fromEntries([WATCHER, LEGACY].map((name) => [name, auth.issuePlayerToken(name)!]));
    for (const name of [WATCHER, LEGACY]) {
        await kv.set(`save:${name}`, { _saveVersion: 1, _saveAt: Date.now(), worldGeoV: 2, currentSector: 21, currentTile: 5,
            character: { name, level: 7, hp: 100, maxHp: 100 } });
    }
});

test('world moves arrive batched (current) or per move (older tab)', { timeout: 30_000 }, async (t) => {
    const sockets = await import('./socket.js');
    const { pushWorldMovement } = await import('./notify.js');
    const { WORLD_MOVE_BATCH_MS } = await import('./world-move-batch.js');
    const { worldPositionModel } = await import('../../shared/continuous-world-layout.js');
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    t.after(async () => { await sockets.closeSocketServer(); if (server.listening) await new Promise<void>((done) => server.close(() => done())); });
    sockets.attachSocketServer(server);
    for (let attempt = 0; !sockets.getIo() && attempt < 200; attempt++) await delay(5);
    assert.ok(sockets.getIo());
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const { io } = createRequire(resolve('shinobij.client/package.json'))('socket.io-client');

    const clients: Array<{ connected: boolean; once: (e: string, f: () => void) => void; close: () => void }> = [];
    t.after(async () => {
        for (const client of clients) {
            if (!client.connected) { client.close(); continue; }
            await new Promise<void>((done) => { client.once('disconnect', () => done()); client.close(); });
        }
    });
    const events: Record<string, Array<[string, Json]>> = { [WATCHER]: [], [LEGACY]: [] };
    const connect = async (name: string, worldBatch: boolean) => {
        const client = io(`http://127.0.0.1:${address.port}`, { transports: ['websocket'], reconnection: false, autoConnect: false,
            auth: { 'x-player-name': name, 'x-player-token': tokens[name], presenceBatch: 1, ...(worldBatch ? { worldBatch: 1 } : {}) } });
        clients.push(client);
        client.onAny((event: string, payload: Json) => events[name].push([event, payload]));
        await new Promise<void>((done, fail) => { client.once('connect', done); client.once('connect_error', fail); client.connect(); });
        const placed = new Promise<void>((done) => client.once('presence:sector', () => done()));
        client.emit('presence', { sector: 21, displayName: name, character: { name, level: 7, hp: 100, maxHp: 100 } });
        await placed;
    };
    await connect(WATCHER, true);
    await connect(LEGACY, false);
    await delay(700);
    for (const list of Object.values(events)) list.length = 0;

    // Three walkers, two steps each, inside one batch window.
    const position = worldPositionModel().fallback(21, 5)!;
    for (const [i, walker] of ['walkera', 'walkerb', 'walkerc'].entries()) {
        pushWorldMovement(21, walker, 5, 10 + i, position);
        pushWorldMovement(21, walker, 5, 20 + i, position);
    }
    // A busy event loop can run both the 100 ms flush and a later timer
    // before the client sockets get any I/O. Observe delivery, then keep
    // watching for a duplicate frame across the next batch boundary.
    const frames = (name: string) => events[name].filter(([event]) => event === 'presence:worlds' || event === 'presence:world');
    const deadline = Date.now() + 5_000;
    while ((frames(WATCHER).length < 1 || frames(LEGACY).length < 6) && Date.now() < deadline) await delay(10);
    await delay(WORLD_MOVE_BATCH_MS * 2);

    const batched = frames(WATCHER);
    assert.deepEqual(batched.map(([event]) => event), ['presence:worlds'], 'six steps from three walkers: one frame');
    const moves = batched[0][1].moves as Json[];
    assert.deepEqual(moves.map((m) => [m.name, m.sequence, m.sector]).sort(), [['walkera', 20, 21], ['walkerb', 21, 21], ['walkerc', 22, 21]],
        'only each walker\'s newest step, naming the mover\'s sector');

    const legacy = frames(LEGACY);
    assert.equal(legacy.length, 6, 'an older tab still gets every step, one frame each');
    assert.ok(legacy.every(([event]) => event === 'presence:world'));
    assert.deepEqual(legacy.map(([, move]) => [move.name, move.sequence, move.sector]), [
        ['walkera', 10, 21], ['walkera', 20, 21], ['walkerb', 11, 21],
        ['walkerb', 21, 21], ['walkerc', 12, 21], ['walkerc', 22, 21],
    ]);
});

test('the client opts in and unpacks a batch through the same world-move handlers', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync('shinobij.client/src/lib/presence-socket.ts', 'utf8');
    assert.match(source, /auth\.worldBatch = 1;/);
    // Both events go through the one validating `worldMove` (each batch entry checked on its own).
    assert.match(source, /socket\.on\('presence:world', worldMove\);/);
    assert.match(source, /socket\.on\('presence:worlds', [\s\S]*?data\.moves\.forEach\(worldMove\)/);
});
