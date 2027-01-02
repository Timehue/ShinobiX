import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'message-delivery-test-secret-32b';

import type { DmMessage, InboxEntry } from './messages.js';

type Handler = (req: never, res: never) => Promise<unknown>;

let handler: Handler;
let threadKey: typeof import('./messages.js').threadKey;
let kv: typeof import('./_storage.js').kv;
let issuePlayerToken: typeof import('./_auth.js').issuePlayerToken;

const ME = 'fernwriter';
const OTHER = 'cloudreader';
const inbox = (name: string) => kv.get<InboxEntry[]>('dm:inbox:' + name);
const first = 'df98adac-092b-49fe-bd38-6790ff958357';
const second = '4bcf04be-faa6-42e5-85b5-c3de32da1181';

before(async () => {
    ({ kv } = await import('./_storage.js'));
    ({ issuePlayerToken } = await import('./_auth.js'));
    const messages = await import('./messages.js');
    handler = messages.default as unknown as Handler;
    threadKey = messages.threadKey;
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

async function call(name: string, method: string, to: string, text = '', requestId?: string): Promise<{ status: number; body: unknown }> {
    const out = { status: 200, body: undefined as unknown };
    const res = {
        setHeader: () => res,
        status: (code: number) => { out.status = code; return res; },
        json: (body: unknown) => { out.body = body; return res; },
        end: () => res,
    };
    await handler({
        method, query: { with: to }, body: { to, text, requestId },
        headers: { 'x-player-name': name, 'x-player-token': issuePlayerToken(name)! },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return out;
}

beforeEach(async () => {
    for (const name of [ME, OTHER]) {
        await kv.set('save:' + name, { character: { name, level: 30 } });
        await kv.del('dm:inbox:' + name);
        await kv.del('dm:deleted-at:' + name + '|' + (name === ME ? OTHER : ME));
    }
    await kv.del(threadKey(ME, OTHER));
});

describe('Courier Desk delivery', { concurrency: false }, () => {
    it('accepts repeated letters but delivers one send attempt only once', async () => {
        const send = () => call(ME, 'POST', OTHER, 'At the gate.', first);
        const replies = await Promise.all([send(), send()]);
        assert.deepEqual(replies.map(r => r.status), [200, 200]);
        assert.deepEqual(replies[0].body, replies[1].body);
        const lines = replies[0].body as (DmMessage & { requestId?: string })[];
        assert.equal(lines.length, 1);
        assert.equal(lines[0].requestId, first);
        assert.equal((await inbox(OTHER))![0].unread, 1);
        assert.equal((await call(ME, 'POST', OTHER, 'Elsewhere.', first)).status, 409);
        assert.equal((await call(ME, 'POST', OTHER, 'At the gate.', second)).status, 200);
        assert.equal((await inbox(OTHER))![0].unread, 2);
        const received = (await call(OTHER, 'GET', ME)).body as DmMessage[];
        assert.equal(received.length, 2);
        assert.equal('requestId' in received[0], false);
        await send();
        assert.equal((await inbox(OTHER))![0].unread, 0);
    });

    it('keeps both copies correctly ordered during one clock tick', async t => {
        const now = Date.now();
        t.mock.method(Date, 'now', () => now);
        const send = () => call(ME, 'POST', OTHER, 'On my way.', first);
        assert.equal((await send()).status, 200);
        assert.equal((await call(OTHER, 'POST', ME, 'I can wait.', first)).status, 200);
        const replay = (await send()).body as DmMessage[];
        assert.deepEqual(replay.map(m => m.text), ['On my way.', 'I can wait.']);
        assert.ok(replay[1].ts > replay[0].ts);
        assert.equal((await inbox(ME))![0].lastText, replay[1].text);
        assert.equal((await inbox(ME))![0].unread, 1);
        assert.equal((await inbox(OTHER))![0].unread, 0);
        assert.equal((await call(OTHER, 'DELETE', ME)).status, 200);
        assert.deepEqual((await call(OTHER, 'GET', ME)).body, []);
        await send();
        assert.deepEqual(await inbox(OTHER), []);
        assert.equal((await call(ME, 'POST', OTHER, 'Here.', second)).status, 200);
        const fresh = (await call(OTHER, 'GET', ME)).body as DmMessage[];
        assert.deepEqual(fresh.map(m => m.text), ['Here.']);
        assert.equal(((await call(ME, 'GET', OTHER)).body as DmMessage[]).length, 3);
    });

    it('repairs a missing summary on retry without another unread bump', async t => {
        const originalSet = kv.set.bind(kv);
        let cut = true;
        t.mock.method(console, 'error', () => {});
        kv.set = (async (key: string, ...rest: unknown[]) => {
            if (key === 'dm:inbox:' + ME && cut) {
                cut = false;
                throw new Error('Interrupted while updating sender.');
            }
            return (originalSet as (...args: unknown[]) => unknown)(key, ...rest);
        }) as typeof kv.set;
        const send = () => call(ME, 'POST', OTHER, 'Good luck.', first);
        try {
            assert.equal((await send()).status, 500);
            assert.equal(cut, false);
            assert.equal((await inbox(OTHER))![0].unread, 1);
            assert.equal((await inbox(ME))?.length ?? 0, 0);
            const reply = await send();
            assert.equal(reply.status, 200);
            assert.equal((reply.body as DmMessage[]).length, 1);
            assert.equal((await inbox(OTHER))![0].unread, 1);
            assert.equal((await inbox(ME))![0].lastText, 'Good luck.');
        } finally {
            kv.set = originalSet as typeof kv.set;
        }
    });

    it('shares delivery receipts across a player name and their existing inbox entry', async () => {
        const alias = 'readingcloud';
        await kv.set('account-name:' + alias, OTHER);
        await kv.set('save:' + OTHER, { character: { name: OTHER, accountName: alias, level: 30 } });
        const send = (to: string) => call(ME, 'POST', to, 'Safe travels.', '1798610548676-4271');
        assert.equal((await send('Reading Cloud')).status, 200);
        const retry = await send(OTHER);
        assert.equal(retry.status, 200);
        assert.equal((retry.body as DmMessage[]).length, 1);
        assert.equal((await inbox(OTHER))![0].unread, 1);
        assert.equal((await inbox(ME))![0].with, OTHER);
        assert.equal((await call(ME, 'DELETE', alias)).status, 200);
        assert.deepEqual((await send(alias)).body, []);
        assert.deepEqual(await inbox(ME), []);
        assert.equal((await inbox(OTHER))![0].unread, 1);
    });

    it('accepts legacy sends and rejects malformed identifiers without writing', async () => {
        assert.equal((await call(ME, 'POST', OTHER, 'Hello.', 'not an identifier')).status, 400);
        assert.equal((await inbox(OTHER))?.length ?? 0, 0);
        assert.equal((await call(ME, 'POST', OTHER, 'Hello.')).status, 200);
        const messages = (await call(ME, 'POST', OTHER, 'Hello.')).body as DmMessage[];
        assert.equal(messages.length, 2);
        assert.deepEqual(Object.keys(messages[0]).sort(), ['from', 'text', 'ts']);
    });
});
