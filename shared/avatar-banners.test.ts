import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVATAR_BANNERS, avatarBannerById, bannerProgress, equippedAvatarBanner } from './avatar-banners.js';

test('new and old saves have a free choice, with no change to their existing portrait', () => {
    assert.equal(equippedAvatarBanner({}), '');
    assert.deepEqual(AVATAR_BANNERS.filter(b => bannerProgress(b, {}) === b.goal).map(b => b.id), ['lantern']);
    assert.equal(new Set(AVATAR_BANNERS.map(b => b.id)).size, AVATAR_BANNERS.length);
    for (const value of ['unknown', 'constructor', '__proto__', '', null, ['crown']]) {
        assert.equal(avatarBannerById(value), undefined);
        assert.equal(equippedAvatarBanner({ avatarBanner: value, rankedSeasonsWon: 1 }), '');
    }
});

test('all unlocks use cumulative verified facts and survive a rating reset', () => {
    const weeklyBossKills = Object.fromEntries(Array.from({ length: 5 }, (_, i) => ['2026-W' + (10 + i), 'guardian']));
    const proofs = {
        lantern: {}, 'first-light': { storyProgress: 1 }, daybreak: { storyProgress: 9 },
        pact: { serverTitles: ['Pactbound'] }, 'sunken-court': { serverTitles: ['Chronicler of the Sunken Court'] },
        fang: { weeklyBossKills: { '2026-W12': 'guardian' } }, hunt: { weeklyBossKills },
        steel: { rankedWins: 1 }, wild: { petRankedWins: 1 }, crown: { rankedSeasonsWon: 1 },
    };
    for (const { id } of AVATAR_BANNERS) {
        assert.equal(equippedAvatarBanner({ avatarBanner: id, ...proofs[id] }), id);
    }
    assert.equal(equippedAvatarBanner({ avatarBanner: 'steel', ranked2v2Wins: 1 }), 'steel');
    assert.equal(equippedAvatarBanner({ avatarBanner: 'daybreak', storyProgress: 8 }), '');
    const hunt = avatarBannerById('hunt')!;
    assert.equal(bannerProgress(hunt, { weeklyBossKills: { ...weeklyBossKills, '2026-W10': '' } }), 4);
    assert.equal(bannerProgress(hunt, { weeklyBossKills: ['x', 'x', 'x', 'x', 'x'] }), 0);
    assert.equal(bannerProgress(hunt, { weeklyBossKills: { ...weeklyBossKills, '2026-W15': 'guardian' } }), 5);
    for (const value of [true, '9', Infinity, -1, 1.5, {}, null]) {
        assert.equal(equippedAvatarBanner({ avatarBanner: 'first-light', storyProgress: value }), '');
    }
});
