import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

test('the production handoff includes every playable visual novel and its current pages', async () => {
    const readBook = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
    const [game, handoff] = await Promise.all([
        readBook('../shared/first-pact-scenes.json'),
        readBook('../docs/first-pact-journey-scenes.json'),
    ]);
    assert.deepEqual(handoff.map(scene => scene.id), game.map(scene => scene.id));
    for (const [index, scene] of game.entries()) assert.deepEqual(handoff[index], scene, scene.id);
});

test('every visible First Pact speaker has a transparent portrait sized for the stage', async () => {
    const scenes = JSON.parse(await readFile(new URL('../shared/first-pact-scenes.json', import.meta.url), 'utf8'));
    const checked = new Set();
    for (const scene of scenes) for (const page of scene.vnPages) {
        if (page.offscreenVoices || ['Narrator', 'Player'].includes(page.speaker)) continue;
        const label = `${scene.id} · ${page.speaker}`;
        assert.equal(page.rightName, page.speaker, label);
        assert.match(page.rightImage ?? '', /^\/portraits\/.+\.webp$/, label);
        if (checked.has(page.rightImage)) continue;
        checked.add(page.rightImage);
        const art = sharp(fileURLToPath(new URL(`../shinobij.client/public${page.rightImage}`, import.meta.url)));
        const { width, height, hasAlpha } = await art.metadata();
        assert.ok(hasAlpha && width / height < .78, label);
        const alpha = (await art.stats()).channels[3];
        assert.ok(alpha.min === 0 && alpha.max > 240, label);
    }
});
