// The client gzips large player-save POST bodies (shinobij.client/src/lib/
// save-request-body.ts) so a ~500 KB save does not have to upload in full over
// a weak mobile connection. That relies on two things about the server's save
// parser, pinned here:
//   1. Express's JSON parser inflates a `Content-Encoding: gzip` body.
//   2. Its 1 MB limit still applies to the INFLATED JSON, so compression is no
//      way around the save size cap.
// And that server.ts keeps building the save parser that way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import express from 'express';

async function withSaveParser(run: (url: string) => Promise<void>) {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.post('/save', (req, res) => { res.json({ keys: Object.keys(req.body ?? {}).length, size: JSON.stringify(req.body).length }); });
    app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        res.status(err.status ?? 500).json({ error: 'parse' });
    });
    const server = app.listen(0);
    await new Promise<void>(resolve => server.once('listening', () => resolve()));
    try {
        await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/save`);
    } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
}

function saveLike(chars: number): string {
    const battleHistory: unknown[] = [];
    let json = '';
    for (let i = 0; json.length < chars; i += 1) {
        battleHistory.push({ id: `battle-${i}`, opponent: `Rogue ${i % 37}`, won: i % 3 !== 0, at: 1797300000000 + i * 61_000 });
        if (i % 200 === 0) json = JSON.stringify({ character: { name: 'Tester', battleHistory } });
    }
    return JSON.stringify({ character: { name: 'Tester', battleHistory } });
}

test('a gzip-encoded save body is inflated and parsed by the save parser', async () => {
    const json = saveLike(450_000);
    const gz = gzipSync(json);
    assert.ok(gz.length < json.length / 4, `expected strong compression, got ${gz.length} of ${json.length}`);
    await withSaveParser(async (url) => {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body: gz });
        assert.equal(res.status, 200);
        const body = await res.json() as { keys: number; size: number };
        assert.equal(body.keys, 1);
        assert.equal(body.size, json.length);
    });
});

test('the 1 MB save limit applies to the inflated body, not the compressed upload', async () => {
    const json = saveLike(1_200_000);
    const gz = gzipSync(json);
    assert.ok(gz.length < 1_000_000, 'compressed upload itself is under the cap');
    await withSaveParser(async (url) => {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body: gz });
        assert.equal(res.status, 413);
    });
});

test('server.ts builds the save parser with the default inflate behaviour and a 1 MB limit', () => {
    const source = readFileSync('server.ts', 'utf8');
    assert.match(source, /const jsonSave = express\.json\(\{ limit: '1mb' \}\);/);
    assert.doesNotMatch(source, /inflate:\s*false/);
});
