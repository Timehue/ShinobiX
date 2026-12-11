import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pveChallengeWeapon } from './_pve-challenge-weapon.js';
import { ITEM_CATALOG } from './pvp/_item-catalog.js';
import { effectiveItemLevelReq } from '../shared/item-level-gate.js';
import { buildSoloPveAiEncounter } from './solo-pve/_ai-encounter.js';
import { CATALOG_CHALLENGE_WEAPON_POLICY, STANDARD_PVE_AI_POLICY } from './solo-pve/_ai-turn-policy.js';
import { ordinaryAiProfile } from './missions/_ordinary-ai-encounter.js';
import { worldRuntimeAiProfile } from './missions/_world-ai-fight.js';
import { aiStatsForLevel } from './_ai-level-curves.js';
import { resolveAiProfileJutsu } from './_ai-opponent-loadout.js';
import { storyBossEnemyTemplate } from './story/_authoritative-story-combat.js';
import { bestLegalGear, npcBodyLevel, npcBossHpMultiplier, NPC_BOSS_HP_MULTIPLIER } from './_npc-player-body.js';
import { maxHpForLevel } from './_xp-engine.js';
import { LOADOUT_CAP_BASE } from './_entitlements.js';

test('challenge weapons are fixed legal catalog equipment, scoped away from weak/early/unclassified hosts', () => {
    for (let level = 1; level <= 100; level++) {
        for (const difficulty of ['standard', 'dangerous', 'elite', 'final-kage']) {
            const item = pveChallengeWeapon(level, difficulty, true);
            assert.equal(!!item, level >= 61);
            if (item) { assert.deepEqual(item, ITEM_CATALOG[item.id]); assert.ok(effectiveItemLevelReq(item) <= level); }
            assert.equal(pveChallengeWeapon(level, difficulty, false), null);
        }
        assert.equal(pveChallengeWeapon(level, 'weaker', true), null);
        assert.equal(pveChallengeWeapon(level, undefined, true), null);
    }
});

const build = (profile: Parameters<typeof buildSoloPveAiEncounter>[0]['profile'], planner = true) => buildSoloPveAiEncounter({
    sessionId: 'scope', playerName: 'a', now: 1, admin: null,
    save: { character: { name: 'A', level: 100, stats: {}, hp: 10000, maxHp: 10000, equipment: {} } }, profile,
    ...(planner ? { aiTurnPolicy: STANDARD_PVE_AI_POLICY } : {}),
});
type Built = ReturnType<typeof build>;
const hand = (character: Record<string, unknown>) => (character.equipment as Record<string, unknown>)?.hand;
/**
 * Player-body NPC (owner ruling 2026-12-10): the weapon is the best legal
 * catalog weapon of the NPC's school for its body level (pveChallengeWeapon is
 * no longer used for these NPCs), sealed with the catalog weapon policy.
 */
function assertPlayerBodyWeapon(s: Built, profile: Record<string, unknown>, label: string): void {
    const bodyLevel = Number(s.enemy.character.npcBodyLevel);
    assert.equal(bodyLevel, npcBodyLevel(Number(s.enemy.character.level), profile), label);
    const expected = bestLegalGear(String(s.enemy.character.specialty), bodyLevel, String(profile.pveTemplateId ?? profile.id)).hand;
    assert.ok(expected, `${label}: a player of level ${bodyLevel} has a weapon`);
    assert.equal(hand(s.enemy.character), expected, label);
    assert.ok(effectiveItemLevelReq(ITEM_CATALOG[expected!]!) <= bodyLevel, `${label}: weapon is legal for the body level`);
    assert.equal(s.enemy.character.pveWeaponPolicy, CATALOG_CHALLENGE_WEAPON_POLICY, label);
}
const playerBodyHp = (s: Built, profile: Record<string, unknown>) =>
    Math.max(50, Math.floor(maxHpForLevel(Number(s.enemy.character.npcBodyLevel)) * npcBossHpMultiplier(profile)));

test('server classification seals player-body gear without altering identities', () => {
    const descriptor = { version: 1 as const, id: 'receipt', sourceId: 'explore', displayName: 'Specialist', level: 94,
        archetype: 'elementalist' as const, profileId: 'builtin-ai-frost-sealer', portraitKey: 'elementalist', baseXp: 0, baseRyo: 0 };
    const standardProfile = ordinaryAiProfile({ ...descriptor, difficulty: 'standard' });
    const weakerProfile = ordinaryAiProfile({ ...descriptor, difficulty: 'weaker' });
    const standard = build(standardProfile);
    const weaker = build(weakerProfile);
    // Player-body NPC (2026-12-10): a tier is a body-level offset, so the weaker body has a weaker player's HP.
    assert.equal(standard.enemy.maxHp, playerBodyHp(standard, standardProfile as unknown as Record<string, unknown>));
    assert.equal(weaker.enemy.maxHp, playerBodyHp(weaker, weakerProfile as unknown as Record<string, unknown>));
    assert.ok(weaker.enemy.maxHp < standard.enemy.maxHp);
    assert.equal(standard.enemy.name, 'Specialist');
    assertPlayerBodyWeapon(standard, standardProfile as unknown as Record<string, unknown>, 'standard');
    assertPlayerBodyWeapon(weaker, weakerProfile as unknown as Record<string, unknown>, 'weaker');
    const unclassified = { ...standardProfile, pveDifficulty: undefined };
    assertPlayerBodyWeapon(build(unclassified), unclassified as unknown as Record<string, unknown>, 'unclassified');
    assertPlayerBodyWeapon(build(standardProfile, false), standardProfile as unknown as Record<string, unknown>, 'no planner');
    assert.ok((standard.enemy.character.jutsu as unknown[]).length <= LOADOUT_CAP_BASE, 'a player loadout of at most 14');
});

test('named source opt-in restores specialty allocation and preserves low-level and nonchallenge construction', () => {
    const original = worldRuntimeAiProfile('world-ambush-a-0', 'A', 75, 0, 'bruiser');
    const challenge = worldRuntimeAiProfile('world-ambush-a-3', 'Warlord', 75, 0, 'bruiser', true);
    assert.equal(challenge.name, 'Warlord');
    assert.ok(Number(challenge.hp) < Number(original.hp), 'full rotations replace the old attrition shell');
    assert.equal(challenge.armorRawDR, Math.min(Number(original.armorRawDR), .35));
    assert.equal(challenge.pveNamedChallenge, true);
    assert.equal(challenge.pveDifficulty, 'elite');
    assert.equal(original.pveNamedChallenge, undefined);
    assert.deepEqual(challenge.stats, aiStatsForLevel(75, resolveAiProfileJutsu(['starter-tai-water-2'])));
    assert.deepEqual(worldRuntimeAiProfile('world-low', 'Low', 17, 0, 'boss', true), worldRuntimeAiProfile('world-low', 'Low', 17, 0, 'boss'));
    assertPlayerBodyWeapon(build(challenge), challenge as unknown as Record<string, unknown>, 'named challenge');
});

test('each final Kage keeps its exclusive policy, legal full rotation and a Kage player-body HP', () => {
    for (const village of ['Stormveil Village', 'Ashen Leaf Village', 'Frostfang Village', 'Moonshadow Village']) {
        const profile = storyBossEnemyTemplate({ village, progressIndex: 8 });
        const s = build(profile);
        // Player-body NPC (2026-12-10): a player's HP for the level times the Kage multiplier.
        assert.equal(s.enemy.maxHp, playerBodyHp(s, profile as unknown as Record<string, unknown>));
        assert.equal(npcBossHpMultiplier(profile as unknown as Record<string, unknown>), NPC_BOSS_HP_MULTIPLIER.kage);
        assert.equal(profile.pveDifficulty, 'final-kage');
        assert.equal(s.enemy.character.masterAi, true);
        const loadout = (s.enemy.character.jutsu as Array<{ id: string }>).map((jutsu) => jutsu.id);
        assert.ok(loadout.length >= 12 && loadout.length <= LOADOUT_CAP_BASE, `the authored rotation plus fill, at most 14: ${loadout.length}`);
        assert.ok(loadout.includes('starter-universal-flicker'), 'the rotation still includes shared Flicker');
        assertPlayerBodyWeapon(s, profile as unknown as Record<string, unknown>, village);
    }
});
