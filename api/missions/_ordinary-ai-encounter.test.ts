import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ordinaryAiProfile } from './_ordinary-ai-encounter.js';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { relevelAiProfile, type RelevelableProfile } from '../_ai-level-curves.js';
import { resolveAiProfileJutsu } from '../_ai-opponent-loadout.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { npcBodyLevel, npcBossHpMultiplier, npcPlayerBody } from '../_npc-player-body.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY } from '../solo-pve/_ai-turn-policy.js';
import { storyBossEnemyTemplate } from '../story/_authoritative-story-combat.js';
import { missionPlayerSave } from '../../scripts/mission-encounter-sim.js';
import { ORDINARY_PVE_ROLES, ORDINARY_PVE_DIFFICULTIES, type OrdinaryPveEncounter, type OrdinaryPveArchetype } from '../../shared/ordinary-pve-encounter.js';

function descriptor(level: number, archetype: OrdinaryPveArchetype = 'bruiser', difficulty: OrdinaryPveEncounter['difficulty'] = 'standard'): OrdinaryPveEncounter {
    return { version: 1, id: 'ordinary-d', sourceId: 'durability-fixture', displayName: ORDINARY_PVE_ROLES[archetype].name,
        level, difficulty, archetype, profileId: ORDINARY_PVE_ROLES[archetype].profileId, portraitKey: archetype, baseXp: 100, baseRyo: 75 };
}
function legacyProfile(encounter: OrdinaryPveEncounter) {
    const template = builtinAiProfile(encounter.profileId)!;
    return relevelAiProfile(structuredClone(template) as unknown as RelevelableProfile, encounter.level, 0, 0,
        resolveAiProfileJutsu(template.jutsuIds));
}
function seal(profile: Parameters<typeof buildSoloPveAiEncounter>[0]['profile']) {
    return buildSoloPveAiEncounter({ sessionId: 'ordinary-durability', playerName: 'fixture', save: missionPlayerSave(100),
        profile, now: 1, admin: null, difficultyMode: 'AI_FIGHT', aiTurnPolicy: STANDARD_PVE_AI_POLICY }).enemy;
}
// Player-body NPC (owner ruling 2026-12-10): HP is a player's for the body
// level (tier offset applied) times the boss multiplier; armor is the DR of the
// best legal gear a player of that level wears.
function playerBodyHp(enemy: ReturnType<typeof seal>, profile: Record<string, unknown>): number {
    const bodyLevel = Number(enemy.character.npcBodyLevel);
    assert.equal(bodyLevel, npcBodyLevel(Number(enemy.character.level), profile));
    return Math.max(50, Math.floor(maxHpForLevel(bodyLevel) * npcBossHpMultiplier(profile)));
}
function playerBodyArmor(enemy: ReturnType<typeof seal>, profile: Record<string, unknown>): number {
    return Number(npcPlayerBody({ seed: String(profile.pveTemplateId ?? profile.id), specialty: String(enemy.character.specialty),
        bodyLevel: Number(enemy.character.npcBodyLevel), authoredStats: {}, signature: [], bloodline: null }).character.armorRawDR);
}

test('advanced ordinary roles seal exact player-curve HP at every level despite subsequent band scaling', () => {
    for (let level = 36; level <= 100; level++) for (const archetype of Object.keys(ORDINARY_PVE_ROLES) as OrdinaryPveArchetype[]) {
        const profile = ordinaryAiProfile(descriptor(level, archetype));
        const enemy = seal(profile);
        assert.equal(enemy.maxHp, maxHpForLevel(level), `${archetype}@${level}: effective HP after the combat seal`);
        assert.equal(enemy.hp, enemy.maxHp);
        // Player-body NPC (2026-12-10): armor is a level-legal player's gear DR, not the old ordinary ceiling.
        assert.equal(Number(enemy.character.armorRawDR), playerBodyArmor(enemy, profile as unknown as Record<string, unknown>), `${archetype}@${level}: player gear armor`);
    }
});

test('all four ordinary difficulties seal a player body of their tier level at the 35/36 and 64/65 boundaries', () => {
    for (const level of [35, 36, 64, 65, 90, 95, 98, 100]) {
        // Player-body NPC (2026-12-10): a tier is a body-level offset (weaker -10,
        // dangerous +2, elite +4), so HP and armor follow the tier's body level.
        for (const difficulty of ORDINARY_PVE_DIFFICULTIES) {
            const profile = ordinaryAiProfile(descriptor(level, 'bruiser', difficulty)) as unknown as Record<string, unknown>;
            const enemy = seal(profile as Parameters<typeof seal>[0]);
            assert.equal(enemy.maxHp, playerBodyHp(enemy, profile), `${level} ${difficulty}: player HP of the tier body level`);
            assert.equal(Number(enemy.character.armorRawDR), playerBodyArmor(enemy, profile), `${level} ${difficulty}: player gear armor`);
        }
    }
    assert.equal(seal(ordinaryAiProfile(descriptor(36))).maxHp, maxHpForLevel(36));
    assert.equal(seal(ordinaryAiProfile(descriptor(64))).maxHp, maxHpForLevel(64));
    assert.equal(seal(ordinaryAiProfile(descriptor(65))).maxHp, maxHpForLevel(65));
    assert.equal(seal(ordinaryAiProfile(descriptor(98))).maxHp, maxHpForLevel(98));
});

test('ordinary levels through 35 retain their previous durability, stats, resources and authored kit', () => {
    for (const level of [1, 15, 16, 30, 35]) for (const archetype of Object.keys(ORDINARY_PVE_ROLES) as OrdinaryPveArchetype[]) {
        const encounter = descriptor(level, archetype);
        const current = ordinaryAiProfile(encounter), previous = legacyProfile(encounter);
        for (const field of ['hp', 'armorRawDR', 'stats', 'chakra', 'stamina', 'jutsuIds'] as const)
            assert.deepEqual(current[field], previous[field], `${archetype}@${level}.${field}`);
    }
});

test('ordinary durability adapter preserves legal combat budgets and leaves published/protected profiles intact', () => {
    const encounter = descriptor(100), templateBefore = structuredClone(builtinAiProfile(encounter.profileId));
    const previous = legacyProfile(encounter), ordinary = ordinaryAiProfile(encounter);
    for (const field of ['stats', 'chakra', 'stamina', 'jutsuIds'] as const) assert.deepEqual(ordinary[field], previous[field], field);
    assert.deepEqual(builtinAiProfile(encounter.profileId), templateBefore, 'published source remains unchanged');
    // Player-body NPC (2026-12-10): unclassified hosts and the story finale are
    // also sealed as a player body; neither goes through the ordinary adapter.
    const unclassified = seal(previous);
    assert.equal(unclassified.maxHp, playerBodyHp(unclassified, previous as unknown as Record<string, unknown>), 'unclassified authored hosts seal a player body');
    assert.equal(Number(unclassified.character.armorRawDR), playerBodyArmor(unclassified, previous as unknown as Record<string, unknown>));
    const finalProfile = storyBossEnemyTemplate({ village: 'Stormveil Village', progressIndex: 8 });
    const finalKage = seal(finalProfile);
    assert.equal(finalKage.maxHp, playerBodyHp(finalKage, finalProfile as unknown as Record<string, unknown>), 'story finale seals the Kage player body');
    assert.equal(Number(finalKage.character.armorRawDR), playerBodyArmor(finalKage, finalProfile as unknown as Record<string, unknown>));
});
