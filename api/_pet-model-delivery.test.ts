import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { petModelDelivery } from './_pet-model-delivery.js';

test('full and battle GLBs keep their versioned URL and bytes across HTTP encodings', async t => {
    const root = await mkdtemp(join(tmpdir(), 'companion-model-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const bytes = Buffer.from('glTF' + 'painted sample'.repeat(512));
    const compressed = gzipSync(bytes);
    const models = ['starter-wind', 'roster/rare-2', 'showdown-v2/standard-1', 'warfront-lod/roster/rare-2'];
    for (const file of models) {
        const path = join(root, 'pet-models', file + '.glb.gz');
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, compressed);
    }
    await writeFile(join(root, 'outside.glb.gz'), compressed);
    const serve = petModelDelivery(root);
    const server = createServer((req, res) => {
        res.setHeader('Vary', 'Origin');
        void serve(req, res, error => {
            res.statusCode = error ? 500 : 404;
            res.end();
        });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    const { port } = addr;
    async function request(path: string, encoding?: string, method = 'GET') {
        const headers = encoding ? { 'Accept-Encoding': encoding } : {};
        const res = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
            get({ host: '127.0.0.1', port, path, headers, method }, resolve).on('error', reject);
        });
        const parts: Buffer[] = [];
        for await (const chunk of res) parts.push(chunk);
        return { status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) };
    }

    for (const model of models) {
        const path = '/pet-models/' + model + '.glb?v=painted';
        const gz = await request(path, 'br, GZip, deflate');
        assert.equal(gz.status, 200);
        assert.equal(gz.headers['content-encoding'], 'gzip');
        assert.equal(gz.headers['content-type'], 'model/gltf-binary');
        assert.match(gz.headers.vary!, /Origin, Accept-Encoding/);
        assert.match(gz.headers['cache-control']!, /max-age=604800/);
        assert.equal(Number(gz.headers['content-length']), compressed.length);
        assert.deepEqual(gz.bytes, compressed);
        assert.deepEqual(gunzipSync(gz.bytes), bytes);
        const head = await request(path, 'gzip', 'HEAD');
        assert.equal(head.status, 200);
        assert.equal(head.headers['content-encoding'], 'gzip');
        assert.equal(head.headers['content-length'], gz.headers['content-length']);
        assert.equal(head.bytes.length, 0);
        for (const header of [undefined, 'identity', 'br', 'gzip;q=0, *;q=1', 'identity, gzip;q=0.5']) {
            const plain = await request(path, header);
            assert.equal(plain.status, 200);
            assert.equal(plain.headers['content-encoding'], undefined);
            assert.equal(Number(plain.headers['content-length']), bytes.length);
            assert.deepEqual(plain.bytes, bytes);
        }
        assert.equal((await request(path, 'gzip;q=0, identity;q=0')).status, 406);
        assert.equal((await request(path, 'gzip', 'POST')).status, 404);
    }
    for (const path of ['outside', 'pet-models/../outside', 'pet-models/%2e%2e/outside', 'pet-models/no-file']) {
        assert.equal((await request('/' + path + '.glb', 'gzip')).status, 404);
    }
});
