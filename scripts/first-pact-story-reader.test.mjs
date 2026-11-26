import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the production handoff includes every playable visual novel and its current pages', async () => {
    const readBook = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
    const [game, handoff] = await Promise.all([
        readBook('../shared/first-pact-scenes.json'),
        readBook('../docs/first-pact-journey-scenes.json'),
    ]);
    assert.deepEqual(handoff.map(scene => scene.id), game.map(scene => scene.id));
    for (const [index, scene] of game.entries()) assert.deepEqual(handoff[index], scene, scene.id);
});
