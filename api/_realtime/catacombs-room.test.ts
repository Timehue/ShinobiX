import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catacombsRoom } from '../../shared/catacombs.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

test('signals stay in the member’s room, ignore spoofed positions and stop on exit or settlement', async () => {
    const { kv } = await import('../_storage.js');
    const { wireCatacombsRoom } = await import('./catacombs-room.js');
    const { catacombsRunKey, catacombsMemberKey } = await import('../catacombs/_run.js');
    const runId = 'tower-' + 'a'.repeat(32);
    const room = catacombsRoom(runId);
    const slug = 'caller';
    const run = { status: 'active', members: [{ slug }], endsAt: Date.now() + 100000 };
    const member = { slug, x: 3, y: 7, floor: 2 };
    await kv.set(catacombsRunKey(runId), run);
    await kv.set(catacombsMemberKey(runId, slug), member);
    const received: unknown[] = [];
    const connect = (name: string, subscribed = true) => {
        const handlers = new Map<string, (body: unknown) => Promise<void>>();
        wireCatacombsRoom({
            data: { name }, rooms: new Set(subscribed ? [room] : []),
            on: (event: string, handler: (body: unknown) => Promise<void>) => handlers.set(event, handler),
            to: (channel: string) => ({ emit: (event: string, data: unknown) => received.push({ channel, event, data }) }),
        } as never);
        return handlers.get('catacombs:signal')!;
    };
    const send = connect(slug);
    const input = { runId, kind: 'help', slug: 'someoneelse', x: 99, y: 97, floor: 4, text: 'ignored' };
    await connect(slug, false)(input);
    await connect('outsider')(input);
    await send({ ...input, kind: 'custom' });
    assert.equal(received.length, 0);
    await send(input);
    await send({ ...input, kind: 'danger' });
    assert.deepEqual(received, [{ channel: room, event: 'catacombs:signal', data: { runId, kind: 'help', ...member } }]);
    await kv.set(catacombsMemberKey(runId, slug), { ...member, leftAt: Date.now() });
    await connect(slug)(input);
    await kv.set(catacombsMemberKey(runId, slug), member);
    await kv.set(catacombsRunKey(runId), { ...run, status: 'settled' });
    await connect(slug)(input);
    assert.equal(received.length, 1);
});
