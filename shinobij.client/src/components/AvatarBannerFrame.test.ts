import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVATAR_BANNERS } from '../../../shared/avatar-banners.js';

test('every earned banner has its own painted fitting and no stray art ships beside them', () => {
    const folder = new URL('../../public/ui/avatar-banners/', import.meta.url);
    const seen = new Set<string>();
    for (const banner of AVATAR_BANNERS) {
        const art = readFileSync(new URL(`${banner.id}.webp`, folder));
        assert.equal(art.subarray(0, 4).toString('latin1'), 'RIFF', banner.name);
        assert.equal(art.subarray(8, 12).toString('latin1'), 'WEBP', banner.name);
        // A frame needs see-through pixels: lossy WebP keeps them in a VP8X file with the alpha flag.
        assert.equal(art.subarray(12, 16).toString('latin1'), 'VP8X', banner.name);
        assert.ok(art[20] & 0x10, `${banner.name} has no transparency`);
        assert.ok(art.length < 60_000, `${banner.name} is ${art.length} bytes`);
        const print = art.toString('base64');
        assert.ok(!seen.has(print), `${banner.name} repeats another banner's art`);
        seen.add(print);
    }
    assert.deepEqual(readdirSync(folder).sort(), AVATAR_BANNERS.map(banner => `${banner.id}.webp`).sort());
});

test('the title charms in the ornament sheet are unique and every reference resolves', () => {
    const svg = readFileSync(new URL('../assets/avatar-banners.svg', import.meta.url), 'utf8');
    const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const charm of ['swords', 'moon', 'fire', 'snow', 'leaf', 'crown', 'wolf', 'star']) {
        assert.ok(ids.includes('title-' + charm), charm);
    }
    // The frames themselves are painted files; none may return to this sheet as a drawn shape.
    for (const banner of AVATAR_BANNERS) assert.ok(!ids.includes(banner.id), banner.name);
    for (const match of svg.matchAll(/(?:href="|url\()#([\w-]+)/g)) {
        assert.ok(ids.includes(match[1]), match[1]);
    }
    assert.doesNotMatch(svg, /<script\b|href="(?!#)/);
});
