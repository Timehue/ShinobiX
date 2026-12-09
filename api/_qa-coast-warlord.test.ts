import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import handler, { coastWarlordQaEnabled } from './_qa-coast-warlord.js';

function call(headers: Record<string, string> = {}) {
    let status = 0, body: unknown;
    const res = {
        setHeader() { return res; },
        status(code: number) { status = code; return res; },
        json(value: unknown) { body = value; return res; },
        end() { return res; },
    };
    return { res, req: { method: 'POST', headers, body: { action: 'seed', playerName: 'nobody', stamps: [1], trials: [] } }, result: () => ({ status, body }) };
}

describe('the test-only warlord seed route', () => {
    it('is on only under NODE_ENV=test with the disposable memory store', () => {
        assert.equal(coastWarlordQaEnabled({ NODE_ENV: 'test', SHINOBIX_QA_MEMORY_KV: '1' }), true);
        assert.equal(coastWarlordQaEnabled({ NODE_ENV: 'production', SHINOBIX_QA_MEMORY_KV: '1' }), false);
        assert.equal(coastWarlordQaEnabled({ NODE_ENV: 'test' }), false);
        assert.equal(coastWarlordQaEnabled({}), false);
    });

    it('answers 404 when it is off, whoever asks', async () => {
        const saved = { NODE_ENV: process.env.NODE_ENV, kv: process.env.SHINOBIX_QA_MEMORY_KV };
        process.env.NODE_ENV = 'production';
        try {
            const { req, res, result } = call({ 'x-admin-password': 'anything' });
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await handler(req as any, res as any);
            assert.equal(result().status, 404);
        } finally {
            if (saved.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.NODE_ENV;
            if (saved.kv === undefined) delete process.env.SHINOBIX_QA_MEMORY_KV; else process.env.SHINOBIX_QA_MEMORY_KV = saved.kv;
        }
    });

    it('refuses anyone who is not a full admin', async () => {
        const saved = { NODE_ENV: process.env.NODE_ENV, kv: process.env.SHINOBIX_QA_MEMORY_KV };
        process.env.NODE_ENV = 'test';
        process.env.SHINOBIX_QA_MEMORY_KV = '1';
        try {
            const { req, res, result } = call({ 'x-player-name': 'nobody' });
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await handler(req as any, res as any);
            assert.equal(result().status, 403);
        } finally {
            if (saved.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.NODE_ENV;
            if (saved.kv === undefined) delete process.env.SHINOBIX_QA_MEMORY_KV; else process.env.SHINOBIX_QA_MEMORY_KV = saved.kv;
        }
    });
});
