import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANBU_APPEARANCES, FIGURE_LIGHTING, styleWrap } from '../shinobij.client/scripts/figure-art.mjs';

test('character art retains yellow material colors without a warm outline', () => {
    assert.match(FIGURE_LIGHTING, /white-balanced/);
    assert.match(FIGURE_LIGHTING, /No yellow cast, gold rim light, bright fringe or halo/);
    for (const kind of ['avatar', 'pet', 'ai', 'leader']) {
        const prompt = styleWrap('Gold thread on an indigo sleeve', kind + ':harbor');
        assert.ok(prompt.includes(FIGURE_LIGHTING));
        assert.match(prompt, /Gold thread on an indigo sleeve/);
        assert.doesNotMatch(prompt, /dramatic lighting/);
    }
    const shrine = styleWrap('A lantern on basalt steps', 'shrine:wharf');
    assert.match(shrine, /dramatic lighting/);
    assert.ok(!shrine.includes(FIGURE_LIGHTING));
});

test('each village Anbu remains identifiable without a lighting effect', () => {
    const masks = { moonshadow: 'owl', stormveil: 'hawk', ashenleaf: 'fox', frostfang: 'wolf' };
    for (const [village, mask] of Object.entries(masks)) {
        const description = ANBU_APPEARANCES[village];
        assert.ok(description.includes(mask + ' mask'));
        assert.match(description, /cloak/);
        assert.doesNotMatch(description, /rim light|glow|halo|aura/i);
    }
});
