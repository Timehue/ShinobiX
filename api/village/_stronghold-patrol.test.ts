import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { strongholdPatrol } from './_stronghold-patrol.js';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';

const actorArt = readFileSync('shinobij.client/src/lib/battlefield-actor-art.ts', 'utf8');
const patrols = [false, true].flatMap(obsidian => [25, 50, 75, 100].map(steps => strongholdPatrol(steps, obsidian)));

test('every stronghold patrol has a matched portrait and battle sprite of one role', () => {
    for (const patrol of patrols) {
        assert.equal(patrol.avatarImage, `/portraits/pve/${patrol.visual}.webp`);
        assert.ok(existsSync(`shinobij.client/public${patrol.avatarImage}`), `${patrol.name} has no portrait`);
        // The client draws an ordinary role from ORDINARY_PVE_SPRITES.
        assert.match(actorArt, new RegExp(`\\b${patrol.visual}: pve\\w+Sprite`), `${patrol.name} has no battle sprite`);
    }
});

test('patrols rotate as before and keep their profiles', () => {
    assert.deepEqual([25, 50, 75, 100].map(steps => strongholdPatrol(steps, false).name),
        ['Stronghold Sentry', 'Stronghold Skirmisher', 'Stronghold Sealkeeper', 'Stronghold Sentry']);
    assert.deepEqual([25, 50, 75].map(steps => strongholdPatrol(steps, true).name),
        ['Cinder Sentry', 'Ash Stalker', 'Obsidian Warden']);
    assert.deepEqual([25, 50, 75].map(steps => strongholdPatrol(steps, false).profileId),
        ['story-ai-ashen-leaf-village-15', 'story-ai-stormveil-village-15', 'story-ai-frostfang-village-25']);
});

test('the sealed patrol fights as its guard, not the borrowed story actor', () => {
    for (const patrol of patrols) {
        const profile = builtinAiProfile(patrol.profileId);
        assert.ok(profile);
        const session = buildSoloPveAiEncounter({
            sessionId: 'patrol', playerName: 'a', now: 1, admin: null,
            save: { character: { name: 'A', level: 40, stats: {}, hp: 5000, maxHp: 5000, equipment: {} } },
            profile: { ...profile, name: patrol.name, visual: patrol.visual, avatarImage: patrol.avatarImage },
            scaling: { level: 30 },
        });
        assert.equal(session.enemy.name, patrol.name);
        assert.equal(session.enemy.character.visual, patrol.visual);
        assert.equal(session.enemy.character.avatarImage, patrol.avatarImage);
    }
});
