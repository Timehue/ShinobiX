import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

/*
 * /api/img misses (P9, full-game audit 2026-11-29). An id with no row of its own
 * used to read every multi-MB frozen legacy row of its category on EVERY request,
 * and anyone could ask. The memoised legacy id list now answers the miss; an id
 * the legacy rows really hold still serves from them.
 */
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
delete process.env.IMAGE_LEGACY_HASH_WRITE;

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body: unknown };

let kv: typeof import('./_storage.js').kv;
let imgHandler: Handler;
let legacyHashKey: (cat: string) => string, legacyBlobKey: (cat: string) => string;
let clearProcCache: () => void;

before(async () => {
    ({ kv } = await import('./_storage.js'));
    imgHandler = (await import('./img.js')).default as unknown as Handler;
    ({ legacyHashKey, legacyBlobKey } = await import('./images.js'));
    ({ __clearProcCache: clearProcCache } = await import('./_proc-cache.js'));
});
beforeEach(async () => {
    clearProcCache();
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

const png = (tag: string) => `data:image/png;base64,${Buffer.from(`image-${tag}`).toString('base64')}`;
async function get(id: string): Promise<Out> {
    const out: Out = { statusCode: 200, body: undefined };
    const res = {
        setHeader: () => res,
        status: (code: number) => { out.statusCode = code; return res; },
        json: (payload: unknown) => { out.body = payload; return res; },
        send: (payload: unknown) => { out.body = payload; return res; },
        end: () => res,
        redirect: (code: number) => { out.statusCode = code; return res; },
    };
    await imgHandler({ method: 'GET', query: { id }, headers: {}, socket: { remoteAddress: '10.71.0.1' } } as never, res as never);
    return out;
}

describe('/api/img on an id with no row of its own', () => {
    it('still serves an id the frozen legacy hash or blob holds', async () => {
        await kv.hset(legacyHashKey('avatar'), { 'avatar:old-hash': png('hash') });
        await kv.set(legacyBlobKey('avatar'), { 'avatar:old-blob': png('blob') });
        assert.equal((await get('avatar:old-hash')).statusCode, 200);
        assert.equal((await get('avatar:old-blob')).statusCode, 200);
    });

    it('answers repeated misses without reading the legacy rows again', async (t) => {
        await kv.hset(legacyHashKey('avatar'), { 'avatar:old-hash': png('hash') });
        assert.equal((await get('avatar:nobody-1')).statusCode, 404); // builds the memo
        const hgetall = t.mock.method(kv, 'hgetall'), read = t.mock.method(kv, 'get');
        for (let i = 2; i < 12; i++) assert.equal((await get(`avatar:nobody-${i}`)).statusCode, 404);
        const legacyReads = [...hgetall.mock.calls, ...read.mock.calls].map(c => String(c.arguments[0]))
            .filter(key => key === legacyHashKey('avatar') || key === legacyBlobKey('avatar'));
        assert.deepEqual(legacyReads, [], 'ten misses read no multi-MB legacy row');
    });

    it('serves an image uploaded after the memo was built (its own row comes first)', async () => {
        assert.equal((await get('avatar:late')).statusCode, 404);
        await kv.set('shared:img:avatar:late', png('late'));
        assert.equal((await get('avatar:late')).statusCode, 200);
    });
});
