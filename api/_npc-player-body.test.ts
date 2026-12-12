import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    NPC_BOSS_HP_MULTIPLIER, NPC_WEAKER_MASTERY_FRACTION, bestLegalGear, equipNpcPlayerPouch, npcBodyLevel, npcBossHpMultiplier, npcJutsuMastery,
    npcCatalogFill, npcElementsForBody, npcPlayerBody, npcStatWeights, npcStatsForBudget,
} from './_npc-player-body.js';
import { NPC_BLOODLINE_KITS } from './_npc-bloodlines.js';
import { NPC_VILLAGE_ROSTER, npcStatsForLevel } from '../shared/npc-village-roster.js';
import { ITEM_CATALOG } from './pvp/_item-catalog.js';
import { JUTSU_CATALOG } from './pvp/_jutsu-catalog.js';
import { allocatedStatPoints, earnedForLevel, maxHpForLevel } from './_xp-engine.js';
import { statCapForLevel } from './combat-core/formulas.js';
import { LOADOUT_CAP_BASE } from './_entitlements.js';
import { effectiveItemLevelReq } from '../shared/item-level-gate.js';

test('stats spend exactly the level budget, by the same algorithm as Cinderhold', () => {
    for (const npc of NPC_VILLAGE_ROSTER.slice(0, 6)) for (const level of [1, 12, 30, 55, 80, 100]) {
        assert.deepEqual(npcStatsForBudget(npc.stats as Record<string, number>, level), npcStatsForLevel(npc, level), `${npc.id}@${level}`);
    }
    for (const level of [5, 20, 45, 70, 99]) for (const school of ['Ninjutsu', 'Taijutsu', 'Genjutsu', 'Bukijutsu']) {
        const stats = npcStatsForBudget(npcStatWeights({}, school), level);
        const room = Math.min(statCapForLevel(level), 2500);
        const capped = Object.values(stats).every((value) => value === room);
        if (!capped) assert.equal(allocatedStatPoints(stats as never), earnedForLevel(level), `${school}@${level}`);
        assert.ok(Object.values(stats).every((value) => value <= room));
    }
});

test('authored stat proportions decide the build', () => {
    const brute = npcStatsForBudget(npcStatWeights({ strength: 50, taijutsuOffense: 50, speed: 10 }, 'Taijutsu'), 12);
    assert.ok(brute.strength! > brute.speed! && brute.speed! > brute.ninjutsuOffense! && brute.taijutsuOffense! > brute.ninjutsuOffense!);
    for (const level of [12, 40, 70]) assert.equal(allocatedStatPoints(npcStatsForBudget(npcStatWeights({ strength: 50, speed: 10 }, 'Taijutsu'), level) as never), earnedForLevel(level));
});

test('gear is legal for the level, of the school, and the best of what is legal', () => {
    for (const level of [1, 10, 25, 40, 55, 100]) for (const school of ['Ninjutsu', 'Taijutsu', 'Genjutsu', 'Bukijutsu']) {
        const gear = bestLegalGear(school, level, 'seed');
        const offense = `${school.toLowerCase()}Offense`;
        for (const id of Object.values(gear)) {
            const item = ITEM_CATALOG[id]!;
            assert.ok(item && Number(item.levelReq) <= level, `${id} at ${level}`);
            assert.ok(!/-s\d+$/.test(id) && !id.startsWith('ranked-format'));
        }
        if (gear.hand) {
            const best = Math.max(...Object.values(ITEM_CATALOG).filter((item) => item.slot === 'hand' && effectiveItemLevelReq(item) <= level
                && !/-s\d+$/.test(item.id) && !item.id.startsWith('ranked-format')).map((item) => Number(item.bonuses?.[offense]) || 0));
            assert.equal(Number(ITEM_CATALOG[gear.hand]!.bonuses?.[offense]), best);
        }
    }
    assert.deepEqual(bestLegalGear('Taijutsu', 60, 'a'), bestLegalGear('Taijutsu', 60, 'a'), 'deterministic');
});

test('tier offsets and boss HP', () => {
    assert.equal(npcBodyLevel(50, { pveDifficulty: 'weaker' }), 40);
    assert.equal(npcBodyLevel(50, { pveDifficulty: 'elite' }), 54);
    assert.equal(npcBodyLevel(50, { pveDifficulty: 'elite', boss: true }), 50, 'bosses use the fight level');
    assert.equal(npcBodyLevel(2, { pveDifficulty: 'weaker' }), 1);
    assert.equal(npcBodyLevel(99, { pveDifficulty: 'elite' }), 100);
    assert.equal(npcBossHpMultiplier({}), 1);
    assert.equal(npcBossHpMultiplier({ isBossAi: true }), NPC_BOSS_HP_MULTIPLIER.boss);
    assert.equal(npcBossHpMultiplier({ pveDifficulty: 'final-kage' }), NPC_BOSS_HP_MULTIPLIER.kage);
    assert.equal(npcBossHpMultiplier({ isBossAi: true, missionTactics: true }), NPC_BOSS_HP_MULTIPLIER.mission,
        'an authored mission kit already fights with a full planner');
    assert.ok(NPC_BOSS_HP_MULTIPLIER.boss > 1 && NPC_BOSS_HP_MULTIPLIER.kage > 1);
});

test('jutsu levels are a player of the body level: the cap, or half of it for the weaker tier', () => {
    for (const [level, cap] of [[10, 10], [15, 20], [30, 30], [49, 30], [50, 50], [100, 50]] as const) {
        assert.equal(npcJutsuMastery(level, {}), cap, `standard @${level}`);
        assert.equal(npcJutsuMastery(level, { pveDifficulty: 'elite' }), cap);
        assert.equal(npcJutsuMastery(level, { pveDifficulty: 'weaker' }), Math.floor(cap * NPC_WEAKER_MASTERY_FRACTION), `weaker @${level}`);
        assert.equal(npcJutsuMastery(level, { pveDifficulty: 'weaker', boss: true }), cap, 'a boss is never under-trained');
    }
});

test('elements follow the awakening rule and the NPC kit', () => {
    assert.deepEqual(npcElementsForBody([], 1, 'x'), []);
    assert.equal(npcElementsForBody([], 5, 'x').length, 1);
    assert.deepEqual(npcElementsForBody([{ id: 'a', element: 'Fire' }, { id: 'b', element: 'Fire' }, { id: 'c', element: 'Earth' }], 30, 'x'), ['Fire', 'Earth']);
    const fill = npcCatalogFill('Genjutsu', ['Water'], new Set(), 6);
    assert.equal(fill.length, 6);
    assert.ok(fill.every((id) => ['None', 'Water'].includes(String(JUTSU_CATALOG[id]!.element ?? 'None'))));
});

test('the body is a sealed player of its level with the bloodline multiplier and a full loadout', () => {
    for (const [rank, mult] of [['B Rank', 1.10], ['A Rank', 1.15], ['S Rank', 1.20]] as const) {
        const kit = NPC_BLOODLINE_KITS[rank][0]!;
        const signature = [{ id: 'sig-1', element: 'Fire' }, { id: 'sig-2', element: 'Fire' }];
        const authored = { strength: 5, taijutsuOffense: 9 };
        const before = structuredClone(authored);
        const body = npcPlayerBody({ seed: 'npc', specialty: 'Taijutsu', bodyLevel: 60, authoredStats: authored, signature, bloodline: kit });
        assert.deepEqual(authored, before, 'never mutates the profile');
        assert.equal(body.character.bloodlineMult, mult);
        assert.equal(body.maxHp, maxHpForLevel(60));
        assert.equal((body.character.jutsu as unknown[]).length, LOADOUT_CAP_BASE - signature.length - kit.jutsu.length);
        assert.ok(Number(body.character.armorRawDR) > 0, 'armor counts');
        assert.ok((body.character.pvpItems as Array<{ slot: string }>).some((item) => item.slot === 'hand'), 'weapon counts');
    }
    const beast = npcPlayerBody({ seed: 'beast', specialty: 'Taijutsu', bodyLevel: 60, authoredStats: {}, signature: [], bloodline: null, beast: true });
    assert.ok(!(beast.character.pvpItems as Array<{ slot: string }>).some((item) => item.slot === 'hand'));
    assert.equal(beast.character.bloodlineMult, 1);
});

test('the pouch unlocks by level in a prepared player\'s numbers', () => {
    const low: Record<string, unknown> = {}; equipNpcPlayerPouch(low, 5);
    assert.deepEqual(low.inventory, Array(5).fill('thrown-shuriken'));
    const high: Record<string, unknown> = {}; equipNpcPlayerPouch(high, 60);
    const count = (id: string) => (high.inventory as string[]).filter((entry) => entry === id).length;
    assert.deepEqual([count('thrown-shuriken'), count('item-attack-pill'), count('item-defense-pill'), count('item-smoke-bomb')], [5, 3, 3, 2]);
});
