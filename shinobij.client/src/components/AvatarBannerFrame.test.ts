import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVATAR_BANNERS } from '../../../shared/avatar-banners.js';

test('every earned banner has a unique fitting and all in-sprite references resolve', () => {
    const svg = readFileSync(new URL('../assets/avatar-banners.svg', import.meta.url), 'utf8');
    const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const banner of AVATAR_BANNERS) {
        assert.ok(svg.includes(`<g id="${banner.id}"`), banner.name);
    }
    for (const charm of ['swords', 'moon', 'fire', 'snow', 'leaf', 'crown', 'wolf', 'star']) {
        assert.ok(ids.includes('title-' + charm), charm);
    }
    for (const match of svg.matchAll(/(?:href="|url\()#([\w-]+)/g)) {
        assert.ok(ids.includes(match[1]), match[1]);
    }
    assert.doesNotMatch(svg, /<script\b|href="(?!#)/);
});
