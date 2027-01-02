import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LATE_STORY_LEVELS, LATE_STORY_VILLAGES, LATE_STORY_FIELD_SECTORS, lateStorySave, lateStorySession } from './story-late-balance-audit.js';
import { GROUP_SCHOOLS, pilotGroup } from './test-fixtures/narrative-group-balance.js';
import { allocatedStatPoints, earnedForLevel, maxHpForLevel, MAX_STAT, STAT_KEYS } from '../api/_xp-engine.js';
import { npcBodyLevel, npcBossHpMultiplier, npcStatsForBudget, npcStatWeights } from '../api/_npc-player-body.js';
import { LOADOUT_CAP_BASE } from '../api/_entitlements.js';
import { effectiveItemLevelReq } from '../shared/item-level-gate.js';
import { ITEM_CATALOG } from '../api/pvp/_item-catalog.js';
import { JUTSU_CATALOG } from '../api/pvp/_jutsu-catalog.js';
import { jutsuLevelCapForLevel, statCapForLevel } from '../api/combat-core/formulas.js';
import { storyBossEnemyTemplate } from '../api/story/_authoritative-story-combat.js';
import { STANDARD_PVE_AI_POLICY, enemyTurnPolicyForEncounter } from '../api/solo-pve/_ai-turn-policy.js';
import { escalationCandidate } from './story-escalation-balance-audit.js';
import { NARRATIVE_GROUPS } from '../shared/narrative-groups.js';

test('late-story builds conserve progression, own every nature, meet gear gates and fit the free loadout capacity', () => {
    for (const level of LATE_STORY_LEVELS) for (const school of GROUP_SCHOOLS) for (const focused of [false, true]) {
        const c = lateStorySave(level, school, focused).character;
        assert.equal(allocatedStatPoints(c.stats), earnedForLevel(level));
        assert.equal(c.earnedStatPoints, earnedForLevel(level));
        assert.ok(Object.values(c.stats).every(n => n <= statCapForLevel(level)));
        assert.deepEqual(c.elements, ['Earth', 'Wind']);
        assert.equal(c.equippedJutsuIds.length, 12, 'retain the fixed balance control');
        assert.ok(c.equippedJutsuIds.length <= LOADOUT_CAP_BASE);
        assert.equal(new Set(c.equippedJutsuIds).size, c.equippedJutsuIds.length);
        for (const id of c.equippedJutsuIds) {
            const j = JUTSU_CATALOG[id];
            assert.ok(j, id);
            assert.ok(['None', ...c.elements].includes(j.element ?? 'None'), id);
            assert.ok(c.jutsuMastery.some(m => m.jutsuId === id && m.level <= jutsuLevelCapForLevel(level)));
        }
        for (const id of Object.values(c.equipment)) {
            assert.ok(ITEM_CATALOG[id], id);
            assert.equal(ITEM_CATALOG[id].rarity, 'rare');
            assert.ok(effectiveItemLevelReq(ITEM_CATALOG[id]) <= level);
        }
        const s = lateStorySession('Stormveil Village', level, school, focused);
        assert.equal(s.player.character.bloodlineMult, 1, 'no hidden bloodline advantage');
        assert.equal(s.companion, undefined, 'no pet advantage');
    }
});

for (const village of LATE_STORY_VILLAGES)
test(`${village}: late story fights play out from a sealed, untouched snapshot`, async t => {
    for (const level of LATE_STORY_LEVELS) await t.test(`level ${level}: every prepared reference build fights the sealed boss`, () => {
        for (const school of GROUP_SCHOOLS) for (const focused of [false, true]) {
            const initial = lateStorySession(village, level, school, focused), untouched = structuredClone(initial);
            const result = pilotGroup(initial, true, false, .55, true, true);
            const context = `${school}/${focused ? 'focused' : 'balanced'}`;
            // Retired 2026-12-10: owner ruled winning is not a gate (NPCs are real players of their level); see scripts/npc-player-body-balance.test.ts.
            // (Was: every build wins within 25 rounds, plus the 75 -> 85 -> finale player-HP pressure bands.)
            if (result.outcome === 'win') assert.equal(result.enemiesDefeated, 1, 'a round-cap score is not a defeated story boss');
            assert.ok(Number.isFinite(result.hp) && Number.isFinite(result.rounds), context);
            assert.deepEqual(initial, untouched, 'never edit the sealed starting stats or resources');
        }
    });
});

// Both balance snapshots predate the corrected finale instructions. Pin the
// displayed text independently and keep every other field from each snapshot.
const finaleGuidance = new Map([
    ['Stormveil Village', 'Voltaic Surge Focus raises damage and general stats. Use Clear while the boost is active.'],
    ['Ashen Leaf Village', 'Ash Cloud Breaker raises damage and reflects attacks. Clear Reflect or let it expire before striking.'],
    ['Frostfang Village', 'Thunderpulse Overdrive raises damage and general stats. Clear the boost or keep your distance.'],
    ['Moonshadow Village', 'Drowning Reflection raises damage and drains HP and chakra. Use Cleanse before your turn ends to stop Drain.'],
]);
const recoveryGuidance = 'The setup costs 40 AP. Each of six signature attacks costs 60 AP and recovers separately after seven rounds. Watch for two Bloodline techniques too.';

function expectedStoryProfile<T extends { level: number; tacticalTell?: string }>(recorded: T, village: string): T {
    const profile = structuredClone(recorded);
    if (profile.level === 100) {
        const guidance = finaleGuidance.get(village);
        assert.ok(guidance);
        profile.tacticalTell = guidance + ' ' + recoveryGuidance;
    }
    return profile;
}

test('the escalation pass changes only three 85 signatures and final HP/stats, preserving Moonshadow85, 75 and every earlier encounter', () => {
    const baseline = JSON.parse(readFileSync(new URL('./test-fixtures/story-escalation-template-baseline.json', import.meta.url), 'utf8'));
    let unchanged = 0, tuned = 0;
    for (const entry of baseline.profiles) {
        const actual = JSON.parse(JSON.stringify(storyBossEnemyTemplate(entry)));
        const expected = expectedStoryProfile(entry.profile, entry.village);
        if (expected.level === 85 && entry.village !== 'Moonshadow Village') {
            assert.ok(actual.jutsu[0].effectPower > expected.jutsu[0].effectPower);
            expected.jutsu[0].effectPower = actual.jutsu[0].effectPower;
            tuned++;
        } else if (expected.level === 100) {
            assert.ok(actual.hp > expected.hp);
            assert.ok(Object.entries(actual.stats).every(([key, value]) => Number(value) > expected.stats[key] && Number(value) <= statCapForLevel(100)));
            expected.hp = actual.hp;
            expected.stats = actual.stats;
            tuned++;
        } else unchanged++;
        assert.deepEqual(actual, expected, `${entry.village}/${expected.level}: preserve identity, kit, AP, costs, cadence, resources and all other tiers`);
        if (expected.level >= 85) assert.deepEqual(actual,
            JSON.parse(JSON.stringify(escalationCandidate(expectedStoryProfile(entry.profile, entry.village), entry.village, 'accepted'))),
            'the promoted profile matches the tested candidate exactly');
    }
    assert.equal(unchanged, 29);
    assert.equal(tuned, 7);
    assert.deepEqual(NARRATIVE_GROUPS, baseline.groups, 'all group rosters, budgets and the level-65 easing stay intact');
});

test('every late-story boss carries each field biome into the sealed fight', () => {
    for (const level of LATE_STORY_LEVELS) for (const village of LATE_STORY_VILLAGES)
    for (const place of LATE_STORY_FIELD_SECTORS) {
        for (const school of GROUP_SCHOOLS) {
            const results = [false,true].map(focused => {
                const initial = lateStorySession(village, level, school, focused, undefined, place.id);
                assert.equal(initial.environment.biome, place.biome);
                return pilotGroup(initial, true, false, .55, true, true);
            });
            // Retired 2026-12-10: owner ruled winning is not a gate (NPCs are real players of their level); see scripts/npc-player-body-balance.test.ts.
            // (Was: a surviving clear in every school and >= 7/8 clears per biome.)
            for (const r of results) if (r.outcome === 'win') assert.equal(r.enemiesDefeated, 1);
        }
    }
});

test('the late-story pass preserves earlier profiles outside the subsequent level-65 follow-up, plus every later identity and kit', () => {
    const baseline = JSON.parse(readFileSync(new URL('./test-fixtures/story-late-template-baseline.json', import.meta.url), 'utf8'));
    let unchanged = 0, tuned = 0;
    const strip = (p: any) => {
        const { hp, stats, jutsu, ...rest } = p;
        return { ...rest, ...(jutsu ? { jutsu: jutsu.map(({ effectPower, cooldown, ...move }: any) => move) } : {}) };
    };
    for (const entry of baseline) {
        const actual = JSON.parse(JSON.stringify(storyBossEnemyTemplate(entry)));
        // The subsequent two-nature level-65 pass owns Moonshadow's small
        // signature reduction. Its fresh baseline guards every later profile.
        if (entry.profile.level === 65 && entry.village === 'Moonshadow Village') continue;
        if (entry.profile.level <= 65) { assert.deepEqual(actual, entry.profile); unchanged++; }
        else { assert.deepEqual(strip(actual), strip(expectedStoryProfile(entry.profile, entry.village))); tuned++; }
    }
    assert.equal(unchanged, 23);
    assert.equal(tuned, 12);
});

test('late story starts seal exact authored HP/stats on Solo, with unchanged final Apex policy and mastery', () => {
    for (const level of LATE_STORY_LEVELS) for (const village of LATE_STORY_VILLAGES) {
        const initial = lateStorySession(village, level, 'Ninjutsu', false);
        const profile = storyBossEnemyTemplate({ village, progressIndex: level === 75 ? 6 : level === 85 ? 7 : 8 });
        assert.equal(initial.huntCombat, undefined, 'no inherited Tower roster or floor');
        // Player-body rule (2026-12-10): the boss is a player of its body level —
        // that level's HP x the boss multiplier, and that level's stat budget split
        // by the authored proportions, with its legal gear's flat bonuses folded in.
        const bodyLevel = npcBodyLevel(level, profile);
        assert.equal(initial.enemy.character.npcBodyLevel, bodyLevel);
        assert.equal(initial.enemy.maxHp, Math.floor(maxHpForLevel(bodyLevel) * npcBossHpMultiplier(profile)));
        const completeStats = Object.fromEntries(STAT_KEYS.map(key => [key, profile.stats[key] ?? 0]));
        const gear: Record<string, number> = {};
        for (const id of Object.values((initial.enemy.character.equipment ?? {}) as Record<string, string>)) {
            assert.ok(ITEM_CATALOG[id] && effectiveItemLevelReq(ITEM_CATALOG[id]) <= bodyLevel, `legal NPC gear ${id}`);
            for (const [key, value] of Object.entries(ITEM_CATALOG[id].bonuses ?? {})) gear[key] = (gear[key] ?? 0) + (Number(value) || 0);
        }
        // Hydration folds gear in under the global stat ceiling, as it does for a player.
        const budget = npcStatsForBudget(npcStatWeights(completeStats, String(profile.specialty)), bodyLevel);
        assert.deepEqual(initial.enemy.character.stats, Object.fromEntries(STAT_KEYS.map(key => [key, Math.min(MAX_STAT, budget[key] + (gear[key] ?? 0))])));
        assert.equal(initial.enemy.character.aiTurnPolicy, STANDARD_PVE_AI_POLICY);
        assert.equal(initial.encounter.sourceId, profile.id);
        if (level === 100) {
            assert.equal(enemyTurnPolicyForEncounter({level,kind:'story-boss',masterAi:true,difficulty:profile.pveDifficulty}).tier, 'apex');
            assert.ok((initial.enemy.character.jutsuMastery as Array<{level:number}>).every(m => m.level === jutsuLevelCapForLevel(100)));
        }
    }
});
