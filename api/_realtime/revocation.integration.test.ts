import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Warm the module cache outside the socket test. The suite shares the CPU
// across workers, so the test budget covers all five real handshakes.
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let rotatePlayerSessionEpoch: typeof import('../_auth.js').rotatePlayerSessionEpoch;
let sockets: typeof import('./socket.js');
let kv: typeof import('../_storage.js').kv;
let disconnectPlayerSockets: typeof import('./notify.js').disconnectPlayerSockets;
// socket.io-client lives in the client package, so it is loaded untyped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let io: (url: string, options: Record<string, unknown>) => any;

before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'revocation-integration-test-secret';
    ({ issuePlayerToken, rotatePlayerSessionEpoch } = await import('../_auth.js'));
    sockets = await import('./socket.js');
    // attachSocketServer imports socket.io itself; warming the module cache here
    // keeps that ~2 s load out of the timed test too.
    await import('socket.io');
    ({ kv } = await import('../_storage.js'));
    ({ disconnectPlayerSockets } = await import('./notify.js'));
    ({ io } = createRequire(resolve('shinobij.client/package.json'))('socket.io-client'));
});

test('epoch rotation reconnects the current device and rejects an old token over real Socket.IO', { timeout: 60_000 }, async (t) => {
    const server = createServer();
    const clients: Array<{ close(): void }> = [];
    t.after(async () => {
        clients.forEach(client => client.close());
        await sockets.closeSocketServer();
        // Upgraded websocket connections would otherwise hold close() open.
        server.closeAllConnections();
        if (server.listening) await new Promise<void>(done => server.close(() => done()));
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    sockets.attachSocketServer(server);
    for (let i = 0; !sockets.getIo() && i < 200; i++) await delay(5);
    assert.ok(sockets.getIo());
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const oldToken = issuePlayerToken('revokeddevice')!;
    let currentToken = oldToken;
    const makeClient = (token: () => string) => {
        const client = io(`http://127.0.0.1:${address.port}`, {
            transports: ['websocket'], autoConnect: false, reconnection: true,
            reconnectionDelay: 20, reconnectionDelayMax: 20, randomizationFactor: 0,
            auth: (cb: (auth: Record<string, string>) => void) => cb({
                'x-player-name': 'revokeddevice', 'x-player-token': token(),
            }),
        });
        clients.push(client);
        return client;
    };
    const current = makeClient(() => currentToken);
    const stale = makeClient(() => oldToken);
    // Observe the first outcome of each handshake. A successful connection on
    // either rejected path is a failure even if a later attempt is refused.
    const nextHandshake = (client: ReturnType<typeof makeClient>) => new Promise<string>(done => {
        const connected = () => { client.off('connect_error', refused); done('connected'); };
        const refused = (error: Error) => { client.off('connect', connected); done(error.message); };
        client.once('connect', connected);
        client.once('connect_error', refused);
    });
    const opened = Promise.all([nextHandshake(current), nextHandshake(stale)]);
    current.connect();
    stale.connect();
    assert.deepEqual(await opened, ['connected', 'connected']);
    assert.equal(sockets.getIo()!.sockets.adapter.rooms.get('user:revokeddevice')?.size, 2);

    let currentDisconnect = '';
    current.once('disconnect', (reason: string) => { currentDisconnect = reason; });
    const renewed = Promise.all([nextHandshake(current), nextHandshake(stale)]);
    const epoch = await rotatePlayerSessionEpoch('revokeddevice');
    currentToken = issuePlayerToken('revokeddevice', undefined, epoch)!;
    assert.deepEqual(await renewed, ['connected', 'unauthorized'], `disconnect reason: ${currentDisconnect}`);
    assert.ok(currentDisconnect);
    assert.equal(current.connected, true);
    assert.equal(stale.connected, false);
    assert.equal(sockets.getIo()!.sockets.adapter.rooms.get('user:revokeddevice')?.size, 1);
    await kv.set('mod:ban:revokeddevice', { until: Date.now() + 60_000, reason: 'test', by: 'test', at: Date.now() });
    const banned = nextHandshake(current);
    disconnectPlayerSockets('revokeddevice');
    assert.equal(await banned, 'unauthorized');
    assert.equal(current.connected, false, 'a valid token cannot reconnect after a ban');
});
