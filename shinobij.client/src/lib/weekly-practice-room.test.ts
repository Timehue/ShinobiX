import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TowerSession } from './towers-api';
import { practiceFight, weeklyPracticeRoom } from './weekly-practice-room';

const me = { slug: 'rose', displayName: 'Rose', ready: false };
const guest = { slug: 'leaf', displayName: 'Leaf', ready: true };
const party = { id: 'green', version: 4, host: 'rose', invited: [], members: [me, guest], status: 'forming' };
const snapshot = { me: 'rose', spawnId: 'winter', party, invitations: [] };
const read = (body?: { action: string; partyId: string; version: number }) => weeklyPracticeRoom('Rose', 'winter', new AbortController().signal, body);

test('practice accepts only a confirmed room for the current spawn and member on reads and writes', async t => {
    let value: unknown = snapshot;
    let posted: Record<string, unknown> | undefined;
    t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
        posted = options.body ? JSON.parse(String(options.body)) : undefined;
        return Response.json(value);
    });
    assert.deepEqual(await read(), snapshot);
    assert.equal(posted, undefined);
    const change = { action: 'ready', partyId: party.id, version: party.version };
    assert.deepEqual(await read(change), snapshot);
    const request = posted as Record<string, unknown> | undefined;
    assert.ok(request);
    assert.equal(typeof request.requestId, 'string');
    assert.equal(request.spawnId, 'winter');
    assert.equal(request.version, party.version);
    const invite = { id: 'green', host: 'Leaf', memberCount: 1 };
    value = { ...snapshot, party: null, invitations: [invite] };
    assert.deepEqual(await read(), value);
    value = { ...snapshot, party: { ...party, status: 'active', runId: 'practice-01' } };
    assert.deepEqual(await read(), value);
    const badRooms = [null, {}, { ...snapshot, spawnId: 'fall' }, { ...snapshot, me: 'leaf' },
        { ...snapshot, invitations: [null] }, { ...snapshot, invitations: [invite, invite] },
        { ...snapshot, invitations: [{ ...invite, memberCount: -1 }] },
        ...[{ members: [null] }, { members: [guest] }, { members: [me, me] }, { host: 'lily' }, { version: -1 },
            { invited: [{}] }, { status: 'active' }, { runId: 'wrong' }].map(bad => ({ ...snapshot, party: { ...party, ...bad } }))];
    for (value of badRooms) {
        await assert.rejects(read(), /weekly boss changed|confirm the practice room/);
        await assert.rejects(read(change), /weekly boss changed|confirm the practice room/);
    }
});

test('leaving practice cancels even a stalled room read', async t => {
    const controller = new AbortController();
    t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
    const pending = weeklyPracticeRoom('Rose', 'winter', controller.signal);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
});

test('only practice boards can open from the practice tracker', () => {
    const fight = { towerId: 'weekly-practice' } as TowerSession;
    assert.equal(practiceFight(fight), fight);
    assert.throws(() => practiceFight({ ...fight, towerId: 'story' }), /practice room/);
});
