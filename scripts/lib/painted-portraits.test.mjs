import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

test('release assembly can verify portrait identities without installed packages', async (t) => {
    // The release job unpacks both builds into a checkout without running npm ci.
    const guard = registerHooks({
        resolve(specifier, context, nextResolve) {
            const resolved = nextResolve(specifier, context);
            assert(!resolved.url.includes('/node_modules/'), 'Release verification imported ' + specifier);
            return resolved;
        },
    });
    t.after(() => guard.deregister());

    const { checkIllustration, legacyCard, paintedModels } = await import('./painted-portraits.mjs');
    const book = new URL('../../shinobij.client/art-source/pet-portrait-refresh/production.json', import.meta.url);
    const { entries } = JSON.parse(readFileSync(book, 'utf8'));
    const starter = entries.find(entry => entry.id === 'starter-earth');
    const models = paintedModels();
    checkIllustration(starter, models);
    assert.equal(legacyCard(starter.id), 'pet-portraits/pebble-tortoise-chibi-v2.webp');
    models.set(starter.id, 'changed');
    assert.throws(() => checkIllustration(starter, models), /Stale art or model review/);
});
