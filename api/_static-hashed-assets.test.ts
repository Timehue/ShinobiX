import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHashedAssetTest, readEmittedAssets } from './_static-hashed-assets.js';

function fakeDist(manifest?: Record<string, unknown>) {
    const dir = mkdtempSync(join(tmpdir(), 'hashed-assets-'));
    if (manifest) { mkdirSync(join(dir, '.vite')); writeFileSync(join(dir, '.vite', 'manifest.json'), JSON.stringify(manifest)); }
    return dir;
}
const manifest = {
    'index.html': { file: 'assets/index-CQekNCrV.js', css: ['assets/index-BR6GyTI6.css'], assets: ['assets/i-Ab_cd-12.webp'] },
    'src/screens/X.tsx': { file: 'assets/c-B8PTP46p.js' },
};

test('fixed-name public art that merely looks hashed is not immutable', (t) => {
    const dir = fakeDist(manifest); t.after(() => rmSync(dir, { recursive: true, force: true }));
    const isHashed = createHashedAssetTest(dir);
    for (const name of ['awakening-aura-altar-v1.webp', 'fishing/kunai-steel-v3.webp', 'warfront/training-garden-v1-portrait.webp']) {
        assert.equal(isHashed(join(dir, 'assets', name)), false, name);
    }
});

test('Vite output stays immutable, workers included', (t) => {
    const dir = fakeDist(manifest); t.after(() => rmSync(dir, { recursive: true, force: true }));
    const isHashed = createHashedAssetTest(dir);
    for (const name of ['index-CQekNCrV.js', 'index-BR6GyTI6.css', 'c-B8PTP46p.js', 'i-Ab_cd-12.webp', 'pet-rite.worker-CWh6Xnf8.js']) {
        assert.equal(isHashed(join(dir, 'assets', name)), true, name);
    }
    assert.equal(isHashed(join(dir, 'index.html')), false);
});

test('without a manifest the name-only rule stands unchanged', (t) => {
    const dir = fakeDist(); t.after(() => rmSync(dir, { recursive: true, force: true }));
    assert.equal(readEmittedAssets(dir), null);
    assert.equal(createHashedAssetTest(dir)(join(dir, 'assets', 'kunai-steel-v3.webp')), true);
});

test('server.ts uses the emitted-file test for its immutable header', () => {
    const server = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');
    assert.match(server, /const isHashedAsset = createHashedAssetTest\(staticDir\);/);
    assert.match(server, /\} else if \(isHashedAsset\(filePath\)\) \{\s*res\.setHeader\('Cache-Control', 'public, max-age=31536000, immutable'\);/);
});

test('the blocking boot watchdog gets a short edge cache, never immutable (audit L7)', () => {
    const server = readFileSync('server.ts', 'utf8');
    const rule = /else if \(\/\[\\\\\/\]boot-watchdog\\\.js\$\/\.test\(filePath\)\) \{[\s\S]*?res\.setHeader\('Cache-Control', '([^']+)'\);/.exec(server);
    assert.ok(rule, 'server.ts must give boot-watchdog.js its own Cache-Control rule');
    assert.equal(rule[1], 'public, max-age=300, stale-while-revalidate=86400');
    // It must come before the hashed and media rules so neither can claim it.
    assert.ok(server.indexOf('boot-watchdog\\.js$/.test(filePath)') < server.indexOf('} else if (isHashedAsset(filePath)) {'));
});
