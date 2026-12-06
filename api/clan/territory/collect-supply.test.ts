import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'collect-supply-case-test';

/*
 * Membership is checked by slug, so the body may spell the clan in any case.
 * Sector ownership used to be compared against that raw spelling, so
 * "storm petals" passed the gate and then matched no sector: 0 collected.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../../_storage.js').kv;
let handler: Handler;

before(async () => {
    ({ kv } = await import('../../_storage.js'));
    handler = (await import('./collect-supply.js')).default as unknown as Handler;
});

test('collects the clan\'s sectors whatever case the request spells its name in', async () => {
    const now = Date.now();
    await kv.set('save:clan-stormpetals', { name: 'Storm Petals', founderName: 'Kaze', members: [{ name: 'Kaze' }], treasury: { warSupply: 0 } });
    await kv.set('world:territory:5', { sector: 5, ownerClan: 'Storm Petals', warSupply: 40, lastSupplyAt: now, updatedAt: now });

    const out = { status: 0, body: {} as Record<string, unknown> };
    const res = {
        setHeader() { return res; },
        status(code: number) { out.status = code; return res; },
        json(body: Record<string, unknown>) { out.body = body; return res; },
        end() { return res; },
    };
    await handler({
        method: 'POST', body: { playerName: 'kaze', clan: 'storm petals' }, query: {},
        headers: { 'x-admin-password': process.env.ADMIN_PASSWORD! }, socket: { remoteAddress: '127.0.0.61' },
    } as never, res as never);

    assert.equal(out.status, 200, JSON.stringify(out.body));
    const clan = await kv.get<{ treasury?: { warSupply?: number } }>('save:clan-stormpetals');
    assert.equal(clan?.treasury?.warSupply, 40);
    assert.equal((await kv.get<{ warSupply?: number }>('world:territory:5'))?.warSupply, 0);
});
