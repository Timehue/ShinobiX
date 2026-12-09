import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { worldArtWebp } from './world-art-webp.mjs';

test('a painted cutout has a static WebP at the same size with the same silhouette', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'sector-art-format-'));
    try {
        const dir = path.join(root, 'public/sector-map/goatstone-terraces');
        await mkdir(dir, {recursive: true});
        const rgba = Buffer.from([20, 30, 40, 0, 70, 80, 90, 96, 95, 80, 60, 255]);
        const source = await sharp(rgba, {raw: {width: 3, height: 1, channels: 4}}).avif({lossless: true}).toBuffer();
        await writeFile(path.join(dir, 'ledge.avif'), source);
        const neighbor = path.join(root, 'public/sector-map/falls-overlook');
        await mkdir(neighbor, {recursive: true});
        await writeFile(path.join(neighbor, 'platform.avif'), source);
        const existing = await sharp(source).webp().toBuffer();
        await writeFile(path.join(dir, 'shadow.webp'), existing);
        const emitted = [];
        await worldArtWebp(root, 'sector-map/goatstone-terraces').generateBundle.call({emitFile: asset => emitted.push(asset)});
        assert.deepEqual(emitted.map(asset => asset.fileName), ['sector-map/goatstone-terraces/ledge.avif.webp']);
        const result = sharp(emitted[0].source);
        const {format, width, height} = await result.metadata();
        assert.deepEqual({format, width, height}, {format: 'webp', width: 3, height: 1});
        assert.deepEqual(await result.extractChannel('alpha').raw().toBuffer(),
            await sharp(source).extractChannel('alpha').raw().toBuffer());
        const inventory = [];
        await worldArtWebp(root).generateBundle.call({emitFile: asset => inventory.push(asset.fileName)});
        assert.deepEqual(inventory.sort(), ['sector-map/falls-overlook/platform.avif.webp', 'sector-map/goatstone-terraces/ledge.avif.webp']);
    } finally {
        await rm(root, {recursive: true, force: true});
    }
});
