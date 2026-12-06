import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

/*
 * Every player downloads both admin content slots on each login. The shared view
 * of those two records may be kept by the browser as long as it asks the server
 * every time (`private, no-cache`), so an unchanged slot costs a 304 and no
 * body. Every other save response stays `no-store`, and a 304 never skips auth.
 */

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'admin-slot-revalidation-secret-with-entropy';
process.env.ADMIN_PASSWORD = 'admin-slot-revalidation-password';
process.env.ENABLE_LEGACY = '0';

const READER = 'slotcachereader';
const OTHER = 'slotcacheother';

let kv: typeof import('../_storage.js').kv;
let server: Server;
let port: number;
let token: string;

const record = (name: string, extra: Record<string, unknown> = {}) => ({
    _saveVersion: 1,
    character: { name, level: 5, village: '', hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100 },
    ...extra,
});

// node:http, not fetch: fetch may add its own Cache-Control to a conditional
// request, which makes Express treat the cached copy as never fresh.
function get(name: string, headers: Record<string, string>): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
    return new Promise((resolve, reject) => {
        const req = httpRequest({ host: '127.0.0.1', port, path: `/api/save/${name}`, headers }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
        });
        req.on('error', reject);
        req.end();
    });
}

const asReader = () => ({ 'x-player-name': READER, 'x-player-token': token });

before(async () => {
    ({ kv } = await import('../_storage.js'));
    const { issuePlayerToken } = await import('../_auth.js');
    const handler = (await import('./[name].js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    token = issuePlayerToken(READER)!;
    await kv.set(`save:${READER}`, record(READER));
    await kv.set(`save:${OTHER}`, record(OTHER));
    await kv.set('save:admin1', record('admin1', { creatorItems: [{ id: 'first', name: 'First' }] }));
    const app = express();
    app.get('/api/save/:name', (req, res) => {
        const query = { ...req.query, name: req.params.name };
        Object.defineProperty(req, 'query', { value: query, configurable: true });
        void handler(req as never, res as never);
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    port = (server.address() as AddressInfo).port;
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const key of ['save:admin1', `save:${READER}`, `save:${OTHER}`]) await kv.del(key);
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

test('a player may revalidate an admin content slot, and an unchanged one is a 304', async () => {
    const first = await get('admin1', asReader());
    assert.equal(first.status, 200, first.body);
    assert.equal(first.headers['cache-control'], 'private, no-cache');
    const etag = String(first.headers.etag ?? '');
    assert.ok(etag, 'the reply must carry an ETag');

    const again = await get('admin1', { ...asReader(), 'if-none-match': etag });
    assert.equal(again.status, 304);
    assert.equal(again.body, '');

    const anonymous = await get('admin1', { 'if-none-match': etag });
    assert.equal(anonymous.status, 401, 'a matching ETag must not skip authentication');
    assert.equal(anonymous.headers['cache-control'], 'no-store');

    await kv.set('save:admin1', record('admin1', { creatorItems: [{ id: 'second', name: 'Second' }] }));
    const edited = await get('admin1', { ...asReader(), 'if-none-match': etag });
    assert.equal(edited.status, 200, 'an edited slot is sent again');
    assert.match(edited.body, /second/);
});

test('every other save response stays no-store', async () => {
    const cases: Array<[string, Record<string, string>, number]> = [
        [READER, asReader(), 200],
        [OTHER, asReader(), 200],
        ['admin2', asReader(), 404],
        ['admin1', { 'x-admin-password': process.env.ADMIN_PASSWORD! }, 200],
    ];
    for (const [name, headers, status] of cases) {
        const reply = await get(name, headers);
        assert.equal(reply.status, status, `${name}: ${reply.body}`);
        assert.equal(reply.headers['cache-control'], 'no-store', name);
    }
});
