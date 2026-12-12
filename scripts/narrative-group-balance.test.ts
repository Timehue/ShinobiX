import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unlockGroupCases, unlockGroupSession } from './narrative-group-balance-audit.js';
import { GROUP_SCHOOLS, groupBalanceSave, pilotGroup } from './test-fixtures/narrative-group-balance.js';
import { STAT_KEYS, allocatedStatPoints, earnedForLevel, maxHpForLevel } from '../api/_xp-engine.js';
import { statCapForLevel } from '../api/combat-core/formulas.js';
import { narrativeGroupFor } from '../shared/narrative-groups.js';
import { applyAction } from '../api/towers/_engine.js';
import { makeRng } from '../api/towers/_sim.js';
import { GROUP_PLAYER_BODY_DAMAGE } from '../api/solo-pve/_group-combat.js';

test('balance fixtures use legal progression budgets, ordinary gear and learned catalog techniques', () => {
    for (const level of [1, 12, 15, 35, 37, 40, 50, 52, 65]) for (const school of GROUP_SCHOOLS) for (const focused of [false, true]) {
        const save = groupBalanceSave(level, school, focused), character = save.character;
        assert.equal(allocatedStatPoints(character.stats as never), earnedForLevel(level));
        assert.ok(STAT_KEYS.every(key => character.stats[key] <= statCapForLevel(level)));
        assert.equal(character.maxHp, maxHpForLevel(level));
        assert.ok(character.jutsuMastery.every(m => m.level <= 10));
        assert.ok(character.equippedJutsuIds.every(id => id.startsWith('starter-')));
        assert.ok(character.inventory.every(id => ['cloth-robe', 'leather-headband', 'reinforced-vest', 'padded-leggings', 'shinobi-boots', 'leather-belt'].includes(id)));
    }
});

for (const entry of unlockGroupCases) test(`${entry.key}${'wave' in entry ? ` wave ${entry.wave}` : ''}: ordinary builds in all four schools fight the sealed group at level ${entry.level}`, async () => {
    for (const school of GROUP_SCHOOLS) for (const focused of [false, true]) {
        const initial = await unlockGroupSession(entry, school, focused), untouched = structuredClone(initial);
        const result = pilotGroup(initial);
        const context = `${school}/${focused ? 'focused' : 'balanced'}`;
        // Retired 2026-12-10: owner ruled winning is not a gate (NPCs are real players of their level); see scripts/npc-player-body-balance.test.ts.
        // (Was: every build wins with HP left within 30 rounds; Stormveil 65 leaves <= 35% HP.)
        if (result.outcome === 'win') assert.equal(result.enemiesDefeated, result.enemies, context);
        assert.ok(Number.isFinite(result.hp) && Number.isFinite(result.rounds), context);
        assert.deepEqual(initial, untouched, 'offline simulation must not mutate its sealed starting fixture');
        if (initial.huntCombat!.purpose === 'narrative-group') {
            const group = narrativeGroupFor(initial.encounter.sourceId!, 'wave' in entry ? `goro-wave-${entry.wave}` : undefined, initial.enemy.name)!;
            const enemies = initial.huntCombat!.battle.actors.filter(a => a.side === 'enemy');
            const totalWeight = group.members.reduce((n, m) => n + m.weight, 0);
            for (const [i, enemy] of enemies.entries()) {
                // Player-body squads (2026-12-10) share one player's damage by weight;
                // the authored damageScale only shapes older bodies.
                const playerBody = Number.isFinite(Number(enemy.character.npcBodyLevel));
                const expected = playerBody ? GROUP_PLAYER_BODY_DAMAGE.value * group.members[i].weight / totalWeight : group.damageScale ?? 1;
                assert.ok(Math.abs(Number(enemy.character.towerDmgScale) - expected) < 1e-9, `${enemy.name}: ${enemy.character.towerDmgScale} vs ${expected}`);
            }
        }
    }
});

test('Goro carries health and resources between waves without restoring them', async () => {
    for (const school of GROUP_SCHOOLS) for (const focused of [false, true]) {
        let vitals: { hp: number; chakra: number; stamina: number } | undefined;
        for (const entry of unlockGroupCases.filter(c => c.key === 'qb-caravan')) {
            const initial = await unlockGroupSession(entry, school, focused, vitals);
            if (vitals) assert.equal(initial.huntCombat!.battle.actors[0].hp, vitals.hp);
            const result = pilotGroup(initial);
            // Retired 2026-12-10: owner ruled winning is not a gate (NPCs are real players of their level); see scripts/npc-player-body-balance.test.ts.
            // A lost wave ends the chain; a won wave hands its vitals on.
            if (result.outcome !== 'win') break;
            assert.ok(result.hp > 0);
            assert.equal(result.enemiesDefeated, result.enemies);
            vitals = { hp: result.hp, chakra: result.chakra, stamina: result.stamina };
        }
    }
});

test('formation damage is sealed on enemies only and the existing preview follows the real resolver', async () => {
    const entry = unlockGroupCases.find(c => c.key === 'story-frost-35')!;
    const initial = await unlockGroupSession(entry, 'Ninjutsu', false);
    const clientModule = '../shinobij.client/src/lib/tower-tactical-ui.js';
    const { estimateTowerActionDamage } = await import(clientModule);
    const hit = (scale: number) => {
        const battle = structuredClone(initial.huntCombat!.battle), enemy = battle.actors[1], player = battle.actors[0];
        assert.equal(player.character.towerDmgScale, undefined, 'the player never inherits formation attenuation');
        enemy.character.towerDmgScale = scale; enemy.pos = 63; player.pos = 62;
        battle.turnQueue = [enemy.id, player.id]; battle.activeIndex = 0; battle.activeAp = 100;
        const jutsu = (enemy.character.jutsu as Array<{ id: string; ap: number; effectPower: number; type: string }>).find(j => j.ap === 60)!;
        const expected = estimateTowerActionDamage({ attacker: enemy, target: player, actionId: jutsu.id, effectPower: jutsu.effectPower,
            ap: jutsu.ap, type: jutsu.type, biome: battle.map.biome, round: battle.round });
        const hp = player.hp;
        const result = applyAction(battle, battle.encounterFloor!, { type: 'jutsu', actorId: enemy.id, jutsuId: jutsu.id, targetId: player.id }, makeRng(1));
        assert.equal(result.applied, true, result.reason);
        const damage = hp - player.hp;
        assert.ok(Math.abs(damage - expected.hpDamage) <= 1, `preview ${expected.hpDamage}, actual ${damage}`);
        return damage;
    };
    const full = hit(1), group = hit(.5);
    assert.ok(full > 0); assert.ok(Math.abs(group - full * .5) <= 2);
});
