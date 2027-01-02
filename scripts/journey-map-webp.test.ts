import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { journeyMapWebp } from '../api/_journey-map-webp';

test('First Pact delivers a compatible painting from a read-only asset directory', async t => {
    const root = await mkdtemp(join(tmpdir(), 'journey-map-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const dir = join(root, 'first-pact-plates');
    await mkdir(dir);
    const name = 'way-winch-door.avif';
    const file = join(dir, name);
    await copyFile(join('shinobij.client', 'public', 'first-pact-plates', name), file);
    await writeFile(join(dir, 'broken.avif'), 'unreadable');
    const serve = journeyMapWebp(root);
    const server = createServer((req, res) => serve(req, res, () => {
        res.writeHead(404);
        res.end();
    }));
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const base = 'http://127.0.0.1:' + address.port;
    const url = base + '/first-pact-plates/' + name;
    const webp = url + '.webp';

    await t.test('only named painting alternatives use the handler', async () => {
        for (const other of [url, base + '/first-pact-plates/absent.avif.webp', base + '/other/' + name + '.webp']) {
            assert.equal((await fetch(other)).status, 404);
        }
        assert.equal((await fetch(webp, { method: 'POST' })).status, 404);
    });

    await t.test('a broken source leaves the queue ready for the next map', async () => {
        const response = await fetch(base + '/first-pact-plates/broken.avif.webp');
        assert.equal(response.status, 503);
        assert.equal(response.headers.get('cache-control'), 'no-store');
    });

    await t.test('simultaneous visits preserve the original dimensions and transparency', async () => {
        const results = await Promise.all([webp, webp + '?v=2'].map(async src => {
            const response = await fetch(src);
            assert.equal(response.status, 200);
            assert.equal(response.headers.get('content-type'), 'image/webp');
            assert.match(response.headers.get('cache-control') ?? '', /public, max-age=604800/);
            return Buffer.from(await response.arrayBuffer());
        }));
        assert.deepEqual(results[0], results[1]);
        const before = sharp(file);
        const after = sharp(results[0]);
        const original = await before.metadata();
        const delivered = await after.metadata();
        assert.equal(delivered.format, 'webp');
        assert.equal(delivered.width, original.width);
        assert.equal(delivered.height, original.height);
        assert.equal(delivered.hasAlpha, original.hasAlpha);
        assert.deepEqual(await after.ensureAlpha().extractChannel('alpha').raw().toBuffer(),
            await before.ensureAlpha().extractChannel('alpha').raw().toBuffer());

        const head = await fetch(webp, { method: 'HEAD' });
        assert.equal(head.status, 200);
        assert.equal(Number(head.headers.get('content-length')), results[0].length);
        assert.equal((await head.arrayBuffer()).byteLength, 0);
    });
});
