import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { shopThumbnail } from '../src/lib/shop-thumbnail.ts';
import { artKey, items, manifest, size, sources, thumbnails } from './gen-shop-thumbnails.mjs';

test('only local item paintings have alternatives on the shelf', () => {
    for (const path of ['https://example.org/items/shop-helm.webp', '/items/shop-helm.svg', '/items/shop-../unknown.webp', '/items/crest.webp', '/items/shop-helm.webp?preview=1']) {
        assert.equal(shopThumbnail(path), undefined, path);
    }
});

test('store shelf images cover their paintings and stay current, legible and smaller', async () => {
    const index = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    const names = sources();
    assert.ok(names.length >= 144);
    assert.deepEqual(Object.keys(index).sort(), names.map(name => '/items/' + name));
    const files = new Set();
    let shelfBytes = 0, sourceBytes = 0;
    for (const name of names) {
        const source = fs.readFileSync(path.join(items, name));
        const key = index['/items/' + name];
        assert.equal(key, artKey(source), 'Regenerate shelf art after changing ' + name);
        assert.equal(shopThumbnail('/items/' + name), '/ui/stock-v1/' + name);
        files.add(name);
        const shelf = fs.readFileSync(path.join(thumbnails, name));
        const original = await sharp(source).metadata();
        const art = await sharp(shelf).metadata();
        assert.equal(art.format, 'webp');
        assert.equal(art.width, size, name);
        assert.equal(art.height, size, name);
        assert.equal(art.hasAlpha, original.hasAlpha, name);
        assert.ok(shelf.length < source.length, name);
        shelfBytes += shelf.length;
        sourceBytes += source.length;
    }
    assert.deepEqual(fs.readdirSync(thumbnails).sort(), [...files].sort());
    assert.ok(shelfBytes < sourceBytes * 0.5, 'Keep total shelf art under half of the original size');
});
