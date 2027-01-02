import assert from 'node:assert/strict';
import { afterEach, before, test } from 'node:test';
import { drainBackgroundWork } from '../_background-work.js';

const key = 'presence:snapshot';
let kv: typeof import('../_storage.js').kv;
let online: typeof import('./online-store.js');
let snapshots: typeof import('./presence-snapshot.js');

before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    ({ kv } = await import('../_storage.js'));
    online = await import('./online-store.js');
    snapshots = await import('./presence-snapshot.js');
});

afterEach(async () => {
    snapshots.stopPresenceSnapshots();
    await drainBackgroundWork();
    for (const player of online.onlineStore.list()) online.onlineStore.remove(player.name);
    await kv.del(key);
});

test('a restart restores only fresh display rows and keeps a newer heartbeat', async () => {
    const { onlineStore, OFFLINE_AFTER_MS } = online;
    const now = Date.now();
    const row = { name: 'rill', displayName: 'Rill', sector: 12, lastSeenAt: now, connectedAt: now - 30_000 };
    await kv.set(key, { at: now, rows: [
        row,
        { ...row, name: 'live' },
        { ...row, name: 'left', lastSeenAt: now - OFFLINE_AFTER_MS - 1 },
        { ...row, name: 'invalid', lastSeenAt: 'Infinity' },
        { ...row, name: 'future', lastSeenAt: now + 86_400_000 },
    ] });
    onlineStore.upsert({ name: 'live', sector: 18, character: { level: 10 } });
    assert.equal(await snapshots.restorePresenceSnapshot(), 1);
    assert.equal(await snapshots.restorePresenceSnapshot(), 0);
    assert.deepEqual(onlineStore.listSector(12).map(p => p.name), ['rill']);
    assert.equal(onlineStore.get('rill'), null);
    assert.equal(onlineStore.get('live')?.sector, 18);
    onlineStore.upsert({ name: 'rill', sector: 16, character: { level: 5 } });
    assert.equal(onlineStore.listSector(12).length, 0);
    assert.equal(onlineStore.get('rill')?.sector, 16);
});

test('one periodic checkpoint writes identity only, stops cleanly and clears an empty roster', async t => {
    const { onlineStore } = online;
    onlineStore.upsert({ name: 'reed', sector: 10, character: { level: 22 } });
    t.mock.timers.enable({ apis: ['setInterval'] });
    const writes = t.mock.method(kv, 'set');
    snapshots.startPresenceSnapshots();
    snapshots.startPresenceSnapshots();
    t.mock.timers.tick(30_000);
    await drainBackgroundWork();
    assert.equal(writes.mock.callCount(), 1);
    const stored = await kv.get<{ rows: object[] }>(key);
    assert.deepEqual(Object.keys(stored!.rows[0]!).sort(), ['connectedAt', 'displayName', 'lastSeenAt', 'name', 'sector']);
    snapshots.stopPresenceSnapshots();
    t.mock.timers.tick(60_000);
    await drainBackgroundWork();
    assert.equal(writes.mock.callCount(), 1);
    onlineStore.remove('reed');
    assert.equal(await snapshots.savePresenceSnapshot(), 0);
    assert.equal(await kv.get(key), null);
});

test('an unreadable or unavailable checkpoint never interrupts live presence', async t => {
    const { onlineStore } = online;
    onlineStore.upsert({ name: 'sora', sector: 32, character: null });
    await kv.set(key, { rows: false });
    assert.equal(await snapshots.restorePresenceSnapshot(), 0);
    const unavailable = async () => { throw new Error('storage unavailable'); };
    t.mock.method(kv, 'get', unavailable);
    t.mock.method(kv, 'set', unavailable);
    assert.equal(await snapshots.restorePresenceSnapshot(), 0);
    assert.equal(await snapshots.savePresenceSnapshot(), 0);
    assert.equal(onlineStore.get('sora')?.sector, 32);
});
