import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mutateJutsuRyoTraining } from './jutsu-ryo-api';

const originalFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = originalFetch;
});

describe('jutsu ryo client mutation', () => {
    it('retries a transient save-lock response with the same idempotency key', async () => {
        const bodies: string[] = [];
        let calls = 0;
        globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
            calls += 1;
            bodies.push(String(init?.body ?? ''));
            if (calls === 1) {
                return new Response(JSON.stringify({ error: 'Your save is being updated. Retrying is safe.' }), {
                    status: 503,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            return new Response(JSON.stringify({ character: { name: 'Tester' }, activeJutsuTraining: null, _saveVersion: 4 }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }) as typeof fetch;

        const result = await mutateJutsuRyoTraining('Tester', 'complete', { serverToken: 'token' });

        assert.equal(calls, 2);
        assert.equal(bodies[0], bodies[1], 'retry must reuse the original requestId');
        assert.equal(result.character?.name, 'Tester');
        assert.equal(result._saveVersion, 4);
    });

    it('does not retry a permanent validation rejection', async () => {
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return new Response(JSON.stringify({ error: 'jutsu-at-training-cap' }), {
                status: 409,
                headers: { 'Content-Type': 'application/json' },
            });
        }) as typeof fetch;

        const result = await mutateJutsuRyoTraining('Tester', 'start', { jutsuId: 'fireball' });

        assert.equal(calls, 1);
        assert.equal(result.error, 'jutsu-at-training-cap');
    });

    it('waits out a short rate-limit hint before its one retry', async () => {
        const sentAt: number[] = [];
        globalThis.fetch = (async () => {
            sentAt.push(Date.now());
            return sentAt.length === 1
                ? new Response(JSON.stringify({ error: 'Rate limit exceeded.', retryAfterMs: 400 }), { status: 429 })
                : new Response(JSON.stringify({ character: { name: 'Tester' }, activeJutsuTraining: null, _saveVersion: 2 }), { status: 200 });
        }) as typeof fetch;

        const result = await mutateJutsuRyoTraining('Tester', 'advance', { serverToken: 'token' });

        assert.equal(sentAt.length, 2);
        assert.ok(sentAt[1] - sentAt[0] >= 400, `retried after ${sentAt[1] - sentAt[0]}ms, inside the window`);
        assert.equal(result.character?.name, 'Tester');
    });

    it('does not burn a retry on a long rate-limit hint and never shows the raw limiter text', async () => {
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return new Response(JSON.stringify({ error: 'Rate limit exceeded.', retryAfterMs: 42_000 }), { status: 429 });
        }) as typeof fetch;

        const result = await mutateJutsuRyoTraining('Tester', 'start', { jutsuId: 'fireball' });

        assert.equal(calls, 1);
        assert.equal(result.error, 'Jutsu training is busy. Try again in 42s.');
    });

    it('keeps the same request when a free unlock loses both replies and the player tries again', async () => {
        const orders: string[] = [];
        let spent = 0;
        globalThis.fetch = async (_path, init) => {
            const request = JSON.parse(String(init?.body));
            if (orders.length && !orders.includes(request.requestId)) spent += 3_000;
            orders.push(request.requestId);
            if (orders.length < 3) throw new Error('Lost after store');
            return Response.json({ ok: true, character: { name: 'Rain' }, _saveVersion: 2, replayed: true, activeJutsuTraining: null });
        };
        const start = () => mutateJutsuRyoTraining('Rain', 'start', { jutsuId: 'mist', expectedFromLevel: 0 });
        assert.ok((await start()).error);
        assert.equal((await start()).character?.name, 'Rain');
        assert.equal(orders.length, 3);
        assert.equal(new Set(orders).size, 1);
        assert.equal(spent, 0);
        await start();
        assert.notEqual(orders[3], orders[0], 'a confirmed order has been retired');
    });

    it('only a matching versioned lesson response can retire a pending order', async () => {
        const orders: string[] = [];
        const valid = { character: { name: 'Cedar' }, activeJutsuTraining: null, _saveVersion: 4 };
        let patch: object = {};
        globalThis.fetch = async (_path, init) => {
            orders.push(JSON.parse(String(init?.body)).requestId);
            return Response.json({ ...valid, ...patch });
        };
        const start = (expectedFromLevel = 0, payWith?: string) => mutateJutsuRyoTraining('Cedar', 'start', { jutsuId: 'firewall', expectedFromLevel, payWith });
        for (patch of [{ character: { name: 'Other' } }, { _saveVersion: 0 }, { _saveVersion: 1.5 }, { ok: false }, { error: 'not saved' }]) {
            assert.equal((await start()).character, undefined);
        }
        assert.equal(new Set(orders).size, 1);
        await start(1);
        await start(1, 'ryo');
        await start(1, 'honorSeals');
        assert.equal(new Set(orders).size, 4);
        patch = {};
        assert.equal((await start()).character?.name, 'Cedar');
        assert.equal(orders.at(-1), orders[0]);
    });

    it('respects a longer gateway wait without consuming the next retry or switching orders', async () => {
        const orders: string[] = [];
        globalThis.fetch = async (_path, init) => {
            orders.push(JSON.parse(String(init?.body)).requestId);
            return Response.json({ error: 'rate limited', retryAfterMs: 100 }, { status: 429, headers: { 'Retry-After': '32' } });
        };
        const remove = (queuedToken: string) => mutateJutsuRyoTraining('Branch', 'cancel-queue', { serverToken: 'same', queuedToken });
        assert.equal((await remove('first')).error, 'Jutsu training is busy. Try again in 32s.');
        await remove('second');
        await remove('first');
        assert.equal(orders.length, 3);
        assert.notEqual(orders[0], orders[1]);
        assert.equal(orders[0], orders[2]);
    });

    it('preserves an order after malformed JSON instead of accepting a success without a save', async () => {
        const orders: string[] = [];
        globalThis.fetch = async (_path, init) => {
            orders.push(JSON.parse(String(init?.body)).requestId);
            return orders.length === 1 ? new Response('{') : Response.json({ ok: true,
                character: { name: 'Crest' }, activeJutsuTraining: null, _saveVersion: 7 });
        };
        const finish = () => mutateJutsuRyoTraining('Crest', 'finish', { serverToken: 'held' });
        assert.ok((await finish()).error);
        assert.equal((await finish())._saveVersion, 7);
        assert.equal(orders.length, 2);
        assert.equal(orders[0], orders[1]);
    });
});
