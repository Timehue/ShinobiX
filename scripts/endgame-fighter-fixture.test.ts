import test from 'node:test';
import assert from 'node:assert/strict';
import { jutsuLevelCapForLevel, statCapForLevel } from '../api/combat-core/formulas.js';
import { earnedForLevel, STAT_KEYS } from '../api/_xp-engine.js';
import { sealTowerFighter } from '../api/towers/_seal.js';
import {
    ENDGAME_ARCHETYPES, ENDGAME_LOADOUT, ENDGAME_RELICS, ENDGAME_SCHOOLS,
    endgameFighter, endgameSave, endgameSquad, endgameStats, type EndgameJutsuBuild,
} from './endgame-fighter-fixture.js';

const BUILDS: EndgameJutsuBuild[] = ['best', 'typical'];

test('Every endgame fighter seals 15 legal jutsu, mostly 60-AP hits and 40-AP utilities', () => {
    for (const school of ENDGAME_SCHOOLS) for (const archetype of ENDGAME_ARCHETYPES[school]) for (const build of BUILDS) {
        const { character } = endgameFighter({ school, archetype, build });
        const jutsu = character.jutsu as Array<{ ap: number; effectPower: number }>;
        const label = `${school} ${archetype} ${build}`;
        assert.equal(jutsu.length, ENDGAME_LOADOUT, label);
        assert.ok(jutsu.every((j) => [20, 40, 60].includes(Number(j.ap))), `${label}: ${jutsu.map((j) => j.ap)}`);
        assert.ok(jutsu.filter((j) => Number(j.ap) === 60).length >= 7, `${label} hits`);
        assert.ok(jutsu.filter((j) => Number(j.ap) === 40).length >= 4, `${label} utilities`);
        assert.ok(jutsu.filter((j) => Number(j.ap) === 20).length <= 1, `${label} 20-AP`);
        assert.equal(character.bloodlineMult, 1.15, `${label} is A rank`);
    }
});

test('Stats spend exactly the earned points, capping the school and the generals first', () => {
    for (const school of ENDGAME_SCHOOLS) {
        const stats = endgameStats(school);
        const total = Object.values(stats).reduce((sum, value) => sum + value, 0);
        assert.equal(total, earnedForLevel(100) + 10 * STAT_KEYS.length, school);
        const own = school.toLowerCase();
        for (const key of [`${own}Offense`, `${own}Defense`, 'strength', 'speed', 'intelligence', 'willpower']) {
            assert.equal(stats[key as keyof typeof stats], statCapForLevel(100), `${school} ${key}`);
        }
        assert.ok(Object.values(stats).every((value) => value <= statCapForLevel(100)));
    }
});

test('Every school gets the same loadout shape: two healing hits and two healing utilities', () => {
    const healing = (tags: Array<{ name: string }> | undefined) => (tags ?? []).some((tag) => ['Lifesteal', 'Drain', 'Siphon'].includes(tag.name));
    for (const school of ENDGAME_SCHOOLS) {
        const { character } = endgameFighter({ school });
        const jutsu = (character.jutsu as Array<{ id: string; ap: number; effectPower: number; tags?: Array<{ name: string }> }>)
            .filter((j) => j.id.startsWith('starter-'));
        assert.ok(jutsu.filter((j) => j.ap === 60 && healing(j.tags)).length >= 2, `${school} healing hits`);
        assert.ok(jutsu.filter((j) => j.ap === 40 && healing(j.tags)).length >= 2, `${school} healing utilities`);
    }
});

test('Any kit design can be forged as any school', () => {
    for (const school of ENDGAME_SCHOOLS) {
        const { character } = endgameFighter({ school, archetype: 'Sustain' });
        const kit = (character.jutsu as Array<{ id: string; type: string }>).filter((j) => j.id.startsWith('sustain-'));
        assert.equal(kit.length, 5, school);
        assert.ok(kit.every((j) => j.type === 'Any' || j.type === school), `${school}: ${kit.map((j) => j.type)}`);
    }
});

test('The 15th slot comes from the supporter entitlement, not from the fixture', () => {
    const { character, save } = endgameSave({ school: 'Taijutsu' });
    const lapsed = { ...character, patreon: { active: false } };
    const sealed = sealTowerFighter(lapsed, { ...save, character: lapsed }, {}, null);
    assert.equal((sealed.jutsu as unknown[]).length, ENDGAME_LOADOUT - 1);
});

test('Mastery stays within the level-100 cap, and the typical build sits below it', () => {
    for (const build of BUILDS) {
        const { character } = endgameSave({ school: 'Genjutsu', build });
        const levels = (character.jutsuMastery as Array<{ level: number }>).map((row) => row.level);
        assert.ok(levels.every((level) => level <= jutsuLevelCapForLevel(100)), build);
        assert.equal(Math.max(...levels), build === 'best' ? 50 : 40);
    }
});

test('Gear is legal level-100 gear: two average weapon tags, the school relic, a full pouch', () => {
    for (const school of ENDGAME_SCHOOLS) {
        const { character: raw, save } = endgameSave({ school });
        const weapon = (save.creatorItems as Array<Record<string, unknown>>)[0]!;
        const tags = weapon.weaponTags as Array<{ percent: number }>;
        assert.equal(tags.length, 2);
        assert.ok(tags.every((tag) => tag.percent >= 12 && tag.percent <= 22), JSON.stringify(tags));
        assert.equal((raw.equipment as Record<string, string>).relic, ENDGAME_RELICS[school]);
        const member = endgameFighter({ school });
        const specialist = member.character.pveSpecialistBonuses as Record<string, number>;
        assert.equal(specialist[`pve${school}DamagePercent`], 14, school);
        assert.deepEqual(member.itemCharges, {
            'thrown-shuriken': 5, 'item-attack-pill': 3, 'item-defense-pill': 3, 'item-smoke-bomb': 2, 'potion-rejuvenation': 2,
        });
    }
});

test('A mixed squad takes the schools in turn and gives each member its own identity', () => {
    const squad = endgameSquad(4, 'mixed');
    assert.deepEqual(squad.map((member) => member.character.specialty), ['Taijutsu', 'Ninjutsu', 'Bukijutsu', 'Genjutsu']);
    assert.equal(new Set(squad.map((member) => member.ownerSlug)).size, 4);
    assert.equal(new Set(squad.map((member) => (member.character.equipment as Record<string, string>).hand)).size, 4);
});
