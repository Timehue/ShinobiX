import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOOR_CATALOG, getFloor, type TowerFloor } from './_floor-catalog.js';
import { requireEnemyTemplate } from './_enemy-templates.js';
import { storyTowerEnemy } from './_story-balance.js';
import { buildTowerEncounter, TOWER_BODY_DAMAGE_PER_PLAYER, TOWER_BODY_HP_PER_PLAYER } from './_encounter.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { applyPartyScaling, applyAction } from './_engine.js';
import { sealTowerCatalogFloor, floorForSession } from './_session-floor.js';
import { validateFloor } from './_floor-validate.js';

const squad = (size: number) => Array.from({ length: size }, (_, i) => ({
    id: `sq-${i}`, name: `Player ${i}`, ownerSlug: `player${i}`, ai: false,
    character: { level: 30, maxHp: 3400, maxChakra: 3600, maxStamina: 3600, stats: {} },
}));
const build = (floor: TowerFloor, size = 4) => buildTowerEncounter({ floor, squad: squad(size), partySize: size, runId: 'balance-test', seed: 101, now: 0, gapClosingJutsu: [] });
const enemies = (session: ReturnType<typeof build>) => [...session.actors,
    ...(session.pendingEnemyWaves ?? []).flatMap(wave => wave.actors)].filter(actor => actor.side === 'enemy');

test('Story has an explicit increasing level-30 to level-100 four-player balance curve', () => {
    let previousHp = 0;
    for (const floor of FLOOR_CATALOG) {
        assert.equal(floor.recommendedLevel, 30 + (floor.id - 1) * 5);
        assert.equal(floor.balanceFor, 4);
        assert.deepEqual(validateFloor(floor), []);
        const enemy = storyTowerEnemy(requireEnemyTemplate('grunt-bandit'), floor);
        assert.ok(enemy.hp > previousHp);
        previousHp = enemy.hp;
        for (const discipline of ['taijutsu', 'bukijutsu', 'genjutsu', 'ninjutsu']) {
            assert.ok(enemy.stats[`${discipline}Defense`]! >= 450);
        }
    }
});

test('ordinary enemy combat composites train through the middle ranks and reach their strongest floor at level 100', () => {
    const template = requireEnemyTemplate('grunt-bandit');
    const before = structuredClone(template);
    const mid = storyTowerEnemy(template, getFloor(9)!);
    const end = storyTowerEnemy(template, getFloor(15)!);
    assert.equal(getFloor(9)!.recommendedLevel, 70);
    assert.equal(getFloor(15)!.recommendedLevel, 100);
    assert.ok(mid.stats.taijutsuOffense! >= 1480);
    for (const key of ['strength', 'speed', 'intelligence', 'willpower']) {
        assert.ok(mid.stats[key]! >= 750, `${key}: middle ranks cannot retain Academy-era secondaries`);
        assert.ok(end.stats[key]! > mid.stats[key]!, `${key}: level 100 is endgame`);
    }
    assert.ok(end.stats.taijutsuOffense! > mid.stats.taijutsuOffense!);
    assert.deepEqual(template, before, 'the shared and embedded enemy template must remain untouched');
    assert.deepEqual([5, 7, 10].map(id => getFloor(id)!.boss!.hp), [30000, 38000, 60000]);
});
// Re-pinned 2026-12-10 (NPC player-body rebalance): every Story enemy is the
// same player body for one to four entrants, but the floor's HP and damage are
// sized to the party: total HP = size * maxHpForLevel * TOWER_BODY_HP_PER_PLAYER
// and the damage share is size * TOWER_BODY_DAMAGE_PER_PLAYER players' worth.
test('all public Story pods, bosses, delayed waves and summons keep their player body and are sized to one to four entrants', () => {
    // A boss facing a squad (more than one entrant) also gets area moves: the
    // aiAoeSpread flag and, when its kit had none, its school's catalog burst.
    const squadIds = new Set(FLOOR_CATALOG.flatMap(f => (f.boss?.squadAreaJutsu ?? []).map(j => j.id)));
    const SQUAD_AREA = { test: (id: string) => /^starter-(tai|buki|gen|nin)-earth-aoe$/.test(id) || squadIds.has(id) };
    const withoutParty = (character: Record<string, unknown>) => {
        // A squad boss also seals its soak/channel rotation in place of the solo strike.
        const { npcBodyDmgShare: _share, aiAoeSpread: _spread, aiAreaFirst: _first, bossStrike: _strike, jutsuMastery, ...rest } = character;
        const jutsu = Array.isArray(rest.jutsu) ? (rest.jutsu as Array<{ id?: string }>).filter(j => !SQUAD_AREA.test(String(j?.id ?? ''))) : rest.jutsu;
        const mastery = jutsuMastery && typeof jutsuMastery === 'object'
            ? Object.fromEntries(Object.entries(jutsuMastery as Record<string, number>).filter(([id]) => !SQUAD_AREA.test(id))) : jutsuMastery;
        return { ...rest, jutsu, jutsuMastery: mastery };
    };
    for (const floor of FLOOR_CATALOG) {
        const full = enemies(build(floor));
        for (const size of [1, 2, 3]) {
            const session = build(floor, size);
            const sized = enemies(session);
            assert.deepEqual(sized.map(actor => withoutParty(actor.character)), full.map(actor => withoutParty(actor.character)), `floor ${floor.id}, size ${size}`);
            const level = Math.max(...sized.map(actor => Number(actor.character.npcBodyLevel)));
            assert.equal(level, floor.recommendedLevel);
            const budget = size * maxHpForLevel(level) * TOWER_BODY_HP_PER_PLAYER;
            // A floor's authored boss hpScale (floors 10 and 15, 2026-12-11) applies after the
            // budget is shared out, so the budget is measured on the boss's unscaled HP.
            const hpScale = floor.boss?.hpScale ?? 1;
            const unscaled = (actor: (typeof sized)[number]) => actor.id === 'boss' ? actor.maxHp / hpScale : actor.maxHp;
            const total = sized.reduce((sum, actor) => sum + unscaled(actor), 0);
            const slack = sized.length + (hpScale === 1 ? 0 : 1 / hpScale);
            assert.ok(total <= budget + (hpScale === 1 ? 0 : 1 / hpScale) && total > budget - slack, `floor ${floor.id}, size ${size}: ${total} vs ${budget}`);
            sized.forEach((actor, index) => {
                const reference = full[index]!;
                const tolerance = actor.id === 'boss' ? 2 * Math.max(1, hpScale) + 1 : 2;
                assert.ok(Math.abs(actor.maxHp - reference.maxHp * size / 4) <= tolerance, `floor ${floor.id}: authored proportions are kept`);
                const weight = actor.character.boss ? 4 : 1;
                const uncapped = Number(reference.character.npcBodyDmgShare) < weight ? Number(reference.character.npcBodyDmgShare) * size / 4 : NaN;
                if (Number.isFinite(uncapped)) assert.ok(Math.abs(Number(actor.character.npcBodyDmgShare) - uncapped) < 1e-9, `floor ${floor.id}: damage share`);
            });
            const shares = sized.reduce((sum, actor) => sum + Number(actor.character.npcBodyDmgShare), 0);
            assert.ok(shares <= size * TOWER_BODY_DAMAGE_PER_PLAYER + 1e-9);
            const before = structuredClone(enemies(session));
            applyPartyScaling(session, floor);
            assert.deepEqual(enemies(session), before, 'repeat scaling cannot weaken the encounter');
        }
        const boss = full.find(actor => actor.id === 'boss');
        if (floor.boss?.mechanic === 'summon') {
            const template = boss!.character.summonTemplate as { hp: number };
            assert.ok(template.hp > requireEnemyTemplate(floor.boss.summonAiId ?? 'grunt-bandit').hp);
        }
    }
});

test('Story bosses keep their authored HP, offense and mechanics with usable defenses against every discipline', () => {
    for (const floor of FLOOR_CATALOG.filter(candidate => candidate.boss)) {
        const template = requireEnemyTemplate(floor.boss!.aiId);
        const before = structuredClone(template);
        const balanced = storyTowerEnemy(template, floor);
        const builtEnemies = enemies(build(floor));
        const builtBoss = builtEnemies.find(actor => actor.id === 'boss')!;
        assert.equal(balanced.hp, template.hp);
        // Re-pinned 2026-12-10 (NPC player bodies): the authored boss HP sets the
        // boss's share of the floor's HP budget instead of its literal pool, and
        // the boss is a player body of the floor's recommended level.
        assert.equal(builtBoss.character.npcBodyLevel, floor.recommendedLevel);
        assert.ok(builtEnemies.every(actor => actor === builtBoss || actor.maxHp < builtBoss.maxHp), `floor ${floor.id}: the boss is the sturdiest enemy`);
        assert.ok(Number(builtBoss.character.armorRawDR) >= Number(template.armorRawDR ?? 0), 'authored armor is never lowered');
        // The body fights at its own level (its stats and jutsu levels follow it).
        assert.equal(builtBoss.character.level, floor.recommendedLevel);
        assert.equal(balanced.armorRawDR, template.armorRawDR);
        assert.deepEqual(balanced.jutsu, template.jutsu);
        for (const [key, value] of Object.entries(template.stats)) if (key.endsWith('Offense')) assert.equal(balanced.stats[key], value);
        for (const discipline of ['taijutsu', 'bukijutsu', 'genjutsu', 'ninjutsu']) {
            const key = `${discipline}Defense`;
            assert.equal(balanced.stats[key], Math.max(template.stats[key] ?? 0, 450 + (floor.id - 1) * 65));
            // The player body's stat budget meets or beats the authored defense floor.
            assert.ok((builtBoss.character.stats as Record<string, number>)[key]! >= balanced.stats[key]!, 'new encounters must actually use the defense floor');
        }
        assert.deepEqual(template, before, 'the shared template must not mutate');
    }
});
test('an on-level ordinary burst cannot one-shot a new Story bandit', () => {
    const floor = getFloor(1)!;
    const session = build(floor);
    const caster = session.actors[0]!;
    const target = enemies(session)[0]!;
    caster.character = { level: 30, specialty: 'Ninjutsu', stats: { ninjutsuOffense: 1211, intelligence: 939, willpower: 939 },
        bloodlineMult: 1.15, itemDamagePct: 15,
        jutsu: [{ id: 'burst', type: 'Ninjutsu', ap: 60, range: 4, effectPower: 50 }], jutsuMastery: [{ jutsuId: 'burst', level: 10 }] };
    caster.pos = 0; target.pos = 1;
    session.map.features = []; session.turnQueue = [caster.id]; session.activeIndex = 0; session.round = 1; session.activeAp = 100;
    const hp = target.hp;
    assert.equal(applyAction(session, floor, { actorId: caster.id, type: 'jutsu', jutsuId: 'burst', targetId: target.id }, () => .5).applied, true);
    assert.ok(target.hp > 0 && target.hp < hp, `burst dealt ${hp - target.hp} to ${hp} HP`);
});
test('legacy sealed Story floors retain their exact pre-growth rules and enemy snapshots', () => {
    const oldFloor = structuredClone(getFloor(2)!);
    delete oldFloor.squadBalance; delete oldFloor.recommendedLevel;
    const template = requireEnemyTemplate('grunt-bandit');
    const unchanged = structuredClone(template);
    assert.equal(storyTowerEnemy(template, oldFloor), template);
    assert.deepEqual(template, unchanged);
    const session = build(oldFloor, 2);
    const snapshot = structuredClone(enemies(session));
    sealTowerCatalogFloor(session, oldFloor, 'story');
    session.floorProvenance!.contentVersion = 'story-tower-v6';
    assert.equal(floorForSession(session)?.squadBalance, undefined);
    // A sealed session's enemy snapshot is never rewritten by sealing, by the
    // floor lookup, or by a repeat party scaling.
    applyPartyScaling(session, floorForSession(session)!);
    assert.deepEqual(enemies(session), snapshot);
    // Re-pinned 2026-12-10 (NPC player bodies): a NEW build from a pre-growth
    // floor (no recommendedLevel) seats player bodies at the template's level,
    // sized to the party, instead of the old 0.6 duo discount on template HP.
    const first = enemies(session)[0]!;
    assert.equal(first.character.npcBodyLevel, template.level);
    assert.equal(first.character.towerDmgScale, 1);
    const budget = 2 * maxHpForLevel(template.level) * TOWER_BODY_HP_PER_PLAYER;
    const total = enemies(session).reduce((sum, actor) => sum + actor.maxHp, 0);
    assert.ok(total <= budget && total > budget - enemies(session).length, `${total} vs ${budget}`);
});
