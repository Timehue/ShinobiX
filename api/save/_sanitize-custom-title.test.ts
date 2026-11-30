import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCharacterSave } from './[name].js';
import { isServerCreditedTitle, isKnownEarnedTitle } from '../_titles-registry.js';
import { PLAY_GAMES_REWARD_PRODUCTS } from '../../shared/play-games-rewards.js';

type Char = Record<string, unknown>;
const sanitize = (incoming: Char, existing: Char | null) => sanitizeCharacterSave(
    { character: incoming }, existing ? { character: existing } : null,
).character as Record<string, unknown>;

const SERVER_TITLE = 'Eternal Duel Sovereign';
const ACH_TITLE = 'Season Champion';
const FREE_TITLE = 'Wandering Blade';

test('title registry still distinguishes strict, earned, and free-text titles', () => {
    assert.equal(isServerCreditedTitle(SERVER_TITLE), true);
    assert.equal(isKnownEarnedTitle(ACH_TITLE), true);
    assert.equal(isServerCreditedTitle(ACH_TITLE), false);
    assert.equal(isKnownEarnedTitle(FREE_TITLE), false);
});

test('generic saves preserve the committed title and paid cosmetics', () => {
    const existing = { customTitle: ACH_TITLE, customTitleStyle: 'ember', customTitleIcon: '⭐', earnedTitles: [ACH_TITLE] };
    const out = sanitize({ customTitle: FREE_TITLE, customTitleStyle: 'royal', customTitleIcon: '🔥' }, existing);
    assert.equal(out.customTitle, ACH_TITLE);
    assert.equal(out.customTitleStyle, 'ember');
    assert.equal(out.customTitleIcon, '⭐');
});

test('incoming ownership proofs cannot authorize a title change', () => {
    const out = sanitize({ customTitle: SERVER_TITLE, legacy: { titles: [SERVER_TITLE] }, serverTitles: [SERVER_TITLE] }, { customTitle: '' });
    assert.equal(out.customTitle, '');
});

test('generic saves cannot change a Play reward title, and preserve its server-owned vault', () => {
    const title = PLAY_GAMES_REWARD_PRODUCTS[0]!.title;
    const out = sanitize({ customTitle: title }, { customTitle: '', serverTitles: [title] });
    assert.equal(out.customTitle, '', 'profile-title API is the authorized title-change path');
    assert.deepEqual(out.serverTitles, [title]);
});

test('first save cannot bootstrap a custom title or paid cosmetics', () => {
    const out = sanitize({ customTitle: FREE_TITLE, customTitleStyle: 'ember', customTitleIcon: '⭐' }, null);
    assert.equal(out.customTitle, undefined);
    assert.equal(out.customTitleStyle, undefined);
    assert.equal(out.customTitleIcon, undefined);
});

test('storyTitle is server-granted: a generic save keeps the stored copy, a first save brings none (audit 2026-11-29)', () => {
    assert.equal(sanitize({ storyTitle: 'Forged Liberator' }, { storyTitle: 'Stormbreaker' }).storyTitle, 'Stormbreaker');
    assert.equal('storyTitle' in sanitize({ storyTitle: 'Forged Liberator' }, { customTitle: '' }), false);
    assert.equal('storyTitle' in sanitize({ storyTitle: 'Forged Liberator' }, null), false);
    // The client always sends "" for a player with no title; that stays absent.
    assert.equal('storyTitle' in sanitize({ storyTitle: '' }, {}), false);
});
test('Academy path gates are server-set: a generic save keeps the stored flags (audit 2026-11-29)', () => {
    const forged = { academyIncidentSeen: true, academySectorVisited: true, academyFieldSeal: true };
    const fresh = sanitize(forged, { customTitle: '' });
    for (const flag of Object.keys(forged)) assert.equal(flag in fresh, false, flag);
    const kept = sanitize({ academyIncidentSeen: false }, { academyIncidentSeen: true, academySectorVisited: true });
    assert.equal(kept.academyIncidentSeen, true);
    assert.equal(kept.academySectorVisited, true);
    assert.equal('academyFieldSeal' in kept, false);
});