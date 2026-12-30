import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { captureException, close, flush, init, withScope } from '@sentry/node';
import express, { type NextFunction, type Request, type Response } from 'express';
import { captureExpressException, safeRequestErrorContext, serverSentryDataCollection } from './_sentry-context.js';

describe('Sentry request correlation', () => {
    it('uses a route template and request id without raw path/query/body data', () => {
        const req = {
            id: 'req_abc-123',
            method: 'post',
            baseUrl: '/api',
            route: { path: '/save/:name' },
            path: '/save/VisiblePlayer',
            originalUrl: '/api/save/VisiblePlayer?token=secret',
            body: { password: 'secret' },
        } as never;
        assert.deepEqual(safeRequestErrorContext(req), {
            requestId: 'req_abc-123',
            method: 'POST',
            route: '/api/save/:name',
            subsystem: 'api',
        });
    });

    it('captures safely with bounded tags and no request object', () => {
        const calls: Array<[string, string]> = [];
        let captured: unknown;
        const sentry = {
            withScope(callback: (scope: { setTag(name: string, value: string): void; setTransactionName(name: string): void }) => void) {
                callback({
                    setTag: (name, value) => calls.push([name, value]),
                    setTransactionName: (value) => calls.push(['transaction', value]),
                });
            },
            captureException(error: unknown) { captured = error; },
        };
        const error = new Error('boom');
        assert.equal(captureExpressException(sentry, {
            id: 'req12345', method: 'GET', baseUrl: '', route: { path: '/missions/:id' },
        } as never, error), true);
        assert.equal(captured, error);
        assert.deepEqual(calls, [
            ['transaction', 'GET /missions/:id'],
            ['request_id', 'req12345'],
            ['route_template', '/missions/:id'],
            ['gameplay_subsystem', 'missions'],
        ]);
    });
});

it('SDK 11 reports a failed request once, without player or request data', async () => {
    const envelopes: unknown[] = [];
    // No beforeSend here: the collection policy has to hold on its own, before scrubbing.
    init({
        dsn: 'https://public@example.invalid/1',
        dataCollection: serverSentryDataCollection,
        tracesSampleRate: 0,
        transport: () => ({
            send: async (envelope) => { envelopes.push(envelope); return { statusCode: 200 }; },
            flush: async () => true,
        }),
    });
    const app = express();
    app.use(express.json());
    app.post('/save/:name', () => { throw new Error('save failed'); });
    app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
        captureExpressException({ withScope, captureException }, req, err);
        res.status(500).json({});
    });
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/save/Someone?token=private-query`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                cookie: 'sid=private-cookie',
                'x-player-password': 'private-header',
                'x-player-name': 'private-name',
            },
            body: JSON.stringify({ password: 'private-body' }),
        });
        assert.equal(await flush(2_000), true);
        const events = JSON.stringify(envelopes).match(/"value":"save failed"/g) ?? [];
        assert.equal(events.length, 1);
        assert.doesNotMatch(JSON.stringify(envelopes), /private-(?:query|cookie|header|name|body)/);
    } finally {
        await close(2_000);
        await new Promise((resolve) => server.close(resolve));
    }
});
