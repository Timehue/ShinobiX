// Run node scripts/gen-shop-thumbnails.mjs from the client directory.
// Only shelf art is resized. Detail views and item records keep their full-resolution URLs.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shopThumbnail } from '../src/lib/shop-thumbnail.ts';

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const items = path.join(client, 'public/items');
export const thumbnails = path.join(client, 'public/ui/stock-v1');
export const manifest = path.join(client, 'src/generated/shop-thumbnails.json');
// The largest shop header is 72 CSS pixels. Leave room for a 2x display.
export const size = 160;

export function sources() {
    return fs.readdirSync(items).filter(name => shopThumbnail('/items/' + name)).sort();
}

export const artKey = data => createHash('sha256').update(data).digest('hex').slice(0, 16);

async function generate() {
    const { default: sharp } = await import('sharp');
    sharp.concurrency(1);
    const files = {};
    let originalBytes = 0;
    let shelfBytes = 0;
    fs.mkdirSync(thumbnails, { recursive: true });
    for (const name of sources()) {
        const source = fs.readFileSync(path.join(items, name));
        const key = artKey(source);
        const shelf = await sharp(source)
            .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 84, alphaQuality: 92, smartSubsample: true, effort: 6 })
            .toBuffer();
        if (shelf.length >= source.length) throw new Error('No saving for ' + name);
        files['/items/' + name] = key;
        originalBytes += source.length;
        shelfBytes += shelf.length;
        fs.writeFileSync(path.join(thumbnails, name), shelf);
    }
    fs.writeFileSync(manifest, JSON.stringify(files, null, 2) + '\n');
    console.log({ images: Object.keys(files).length, originalBytes, shelfBytes });
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await generate();
