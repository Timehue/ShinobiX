import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { PROVIDER_PACKAGE_IDS } from '../shared/shard-packages.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'local-report-fixture';
delete process.env.SESSION_SECRET;

type Json = Record<string, unknown>;
type Handler = (req: never, res: never) => unknown;
let kv: typeof import('./_storage.js').kv;
before(async () => { ({ kv } = await import('./_storage.js')); });

async function get(endpoint: Handler | { default: Handler }, query: Json = {}, status = 200, staff = true) {
    const out = { status: 200, body: {} as Json };
    const res = {
        setHeader: () => res,
        status(code: number) { out.status = code; return res; },
        json(value: Json) { out.body = value; return res; },
        end: () => res,
    };
    const handler = typeof endpoint === 'function' ? endpoint : endpoint.default;
    await handler({ method: 'GET', query, headers: staff ? { 'x-admin-password': process.env.ADMIN_PASSWORD } : {},
        socket: { remoteAddress: '127.0.0.84' } } as never, res as never);
    assert.equal(out.status, status, JSON.stringify(out.body));
    return out.body;
}

test('support reports read the correct battle receipt and show an idle world event', async () => {
    const receipts = (await import('./admin/battle-receipts.js')).default;
    const events = (await import('./admin/world-boss-event.js')).default;
    const { receiptKey } = await import('./_receipts.js');
    const battleId = 'report-battle';
    await get(receipts, { battleId }, 404);
    const row = { battleId, outcome: 'win' };
    await kv.set(receiptKey(battleId), row);
    assert.deepEqual((await get(receipts, { battleId })).receipt, row);
    assert.deepEqual(await get(events), { event: null, active: false });
});

test('asset reports group duplicate artwork and the player health scan excludes clan records', async () => {
    const assets = (await import('./admin/asset-report.js')).default;
    const health = (await import('./admin/player-index-health.js')).default;
    const { assetMetaKey } = await import('./_asset-registry.js');
    for (const id of ['test-icon-a', 'test-icon-b']) {
        await kv.set(assetMetaKey(id), { id, category: 'jutsu', contentHash: 'same-art', hidden: id.endsWith('b') });
    }
    const report = await get(assets);
    assert.equal(report.total, 2);
    assert.deepEqual(report.byCategory, { jutsu: 2 });
    assert.deepEqual(report.hidden, ['test-icon-b']);
    assert.equal((report.duplicates as Json[]).length, 1);
    await kv.set('save:reportqa', { character: { name: 'ReportQA', level: 7 } });
    await kv.set('save:clan-quartzlake', { members: [] });
    const scan = (await get(health, { scan: '1' })).health as Json;
    assert.equal(scan.scannedSaves, true);
    assert.equal(scan.saveKeyCount, 1);
});

test('the shop falls back while unconfigured or unavailable, then caches a valid quote', async (t) => {
    const catalogue = (await import('./tebex/catalogue.js')).default;
    const original = process.env.TEBEX_PUBLIC_TOKEN;
    const originalIds = PROVIDER_PACKAGE_IDS.tebex;
    const shop = () => get(catalogue, {}, 200, false);
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        if (calls === 1) return new Response(null, { status: 503 });
        return Response.json({ data: [
            { id: 123, total_price: 4.25, currency: 'eur' },
            { id: 456, total_price: 99, currency: 'usd' },
        ] });
    });
    try {
        delete process.env.TEBEX_PUBLIC_TOKEN;
        assert.deepEqual(await shop(), { ok: true, prices: [], reason: 'unconfigured' });
        assert.equal(calls, 0);
        process.env.TEBEX_PUBLIC_TOKEN = 'fixture-only';
        PROVIDER_PACKAGE_IDS.tebex = { starter: '123' } as typeof originalIds;
        assert.deepEqual(await shop(), { ok: true, prices: [], reason: 'upstream' });
        const quote = await shop();
        assert.deepEqual(quote.prices, [{ packageId: 'starter', tebexId: '123', amount: 4.25, currency: 'EUR' }]);
        assert.deepEqual(await shop(), { ...quote, cached: true });
        assert.equal(calls, 2);
    } finally {
        if (original === undefined) delete process.env.TEBEX_PUBLIC_TOKEN;
        else process.env.TEBEX_PUBLIC_TOKEN = original;
        PROVIDER_PACKAGE_IDS.tebex = originalIds;
    }
});
