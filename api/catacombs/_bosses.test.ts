import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getFloor, isPublicFloor } from '../towers/_floor-catalog.js';
import { settlePveFightOutcome } from '../pve/_fight-outcome-settlement.js';
import { CATACOMBS_FLOOR_DEPTH } from '../../shared/catacombs.js';
import { COMBAT_MAX_ROUNDS as MAX_ROUNDS } from '../../shared/combat-limits.js';
import {
    CATACOMBS_BOSSES,
    CATACOMBS_BOSS_FLOOR_BASE,
    CATACOMBS_BOSS_ROUND_CAP,
    CATACOMBS_BOSS_SCALING,
    CATACOMBS_TOWER_ID,
    buildCatacombsBossEncounter,
    catacombsBossFloor,
    catacombsBossesForFloor,
    catacombsBossTier,
    catacombsBossHp,
    catacombsBossGuards,
    catacombsBossBracket,
    catacombsBracketScaling,
    CATACOMBS_BOSS_BRACKETS,
    CATACOMBS_BOSS_BLOODLINE_MULT,
    catacombsBracketDamage,
    type CatacombsFighters,
} from './_bosses.js';

const fighter = (index: number) => ({
    id: `sq-${index}`, name: `Fighter ${index}`, ownerSlug: `fighter-${index}`, ai: false,
    character: { level: 100, specialty: 'Taijutsu', maxHp: 12_000, maxChakra: 1000, maxStamina: 1000,
        stats: { taijutsuOffense: 2500, taijutsuDefense: 2500, strength: 1000, speed: 1000 }, armorRawDR: 0.25 },
});
const encounter = (floor: number, fighters: number, entryHp: Record<string, number | undefined> = {}) => buildCatacombsBossEncounter({
    boss: catacombsBossesForFloor('seed', floor, CATACOMBS_FLOOR_DEPTH)[0]!, floor, catacombsRunId: `tower-${'a'.repeat(32)}`,
    squad: Array.from({ length: fighters }, (_, index) => fighter(index)), entryHp,
    runId: `catab-${'b'.repeat(32)}`, seed: 42, now: 1_000,
});

test('nine bosses in three depths, each with its own specialty and signature move', () => {
    assert.equal(CATACOMBS_BOSSES.length, 9);
    for (const key of ['id', 'name', 'specialty'] as const) assert.equal(new Set(CATACOMBS_BOSSES.map((boss) => boss[key])).size, 9, `every boss has its own ${key}`);
    assert.equal(new Set(CATACOMBS_BOSSES.map((boss) => boss.signature.kind)).size, 9, 'no two bosses share a signature move');
    for (const tier of ['upper', 'bone', 'vault'] as const) assert.equal(CATACOMBS_BOSSES.filter((boss) => boss.tier === tier).length, 3);
    for (const boss of CATACOMBS_BOSSES) {
        assert.ok(boss.signature.everyRounds >= 2 && boss.signature.firstRound >= 2, `${boss.id}: the move is never on round one`);
        assert.ok(boss.signatureWarning.startsWith(`${boss.signature.name}:`), `${boss.id}: the briefing names its move`);
    }
});

test('each floor draws two different bosses of its depth from the run seed', () => {
    assert.deepEqual(Array.from({ length: CATACOMBS_FLOOR_DEPTH }, (_, index) => catacombsBossTier(index + 1, CATACOMBS_FLOOR_DEPTH)),
        ['upper', 'upper', 'bone', 'bone', 'vault']);
    const seen = new Set<string>();
    const lineUps = new Set<string>();
    for (let run = 0; run < 60; run += 1) {
        const ids: string[] = [];
        for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const drawn = catacombsBossesForFloor(`seed-${run}`, floor, CATACOMBS_FLOOR_DEPTH);
            assert.equal(drawn.length, 2);
            assert.notEqual(drawn[0]!.id, drawn[1]!.id, 'a floor never holds the same boss twice');
            for (const boss of drawn) assert.equal(boss.tier, catacombsBossTier(floor, CATACOMBS_FLOOR_DEPTH), 'a boss stays in its own depth');
            assert.deepEqual(catacombsBossesForFloor(`seed-${run}`, floor, CATACOMBS_FLOOR_DEPTH).map((boss) => boss.id), drawn.map((boss) => boss.id), 'the same seed draws the same bosses');
            ids.push(...drawn.map((boss) => boss.id));
        }
        ids.forEach((id) => seen.add(id));
        lineUps.add(ids.join());
    }
    assert.equal(seen.size, 9, 'every boss turns up');
    assert.ok(lineUps.size > 30, `runs differ from each other (${lineUps.size} line-ups in 60 runs)`);
});

test('Catacombs boss floors are reserved: the public Tower cannot start or resolve them', () => {
    for (const boss of CATACOMBS_BOSSES) {
        const floor = catacombsBossFloor(boss, 1, 3);
        assert.ok(floor.id >= CATACOMBS_BOSS_FLOOR_BASE);
        assert.equal(isPublicFloor(floor.id), false);
        assert.equal(getFloor(floor.id), undefined, 'the floor lives only on its sealed session');
        assert.deepEqual(floor.firstClearReward, {}, 'a boss floor pays nothing through the Tower');
    }
});

test('a boss has the same health for one, two and three fighters', () => {
    for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
        const hp = ([1, 2, 3] as CatacombsFighters[]).map((fighters) => catacombsBossHp(floor, fighters));
        // Owner ruling 2026-12-04: "the same amount of health if you fight by yourself or with your 2 teammates".
        assert.ok(hp[0] === hp[1] && hp[1] === hp[2], `floor ${floor}: ${hp.join(' / ')}`);
        if (floor > 1) assert.ok(catacombsBossHp(floor, 3) > catacombsBossHp(floor - 1, 3), 'deeper floors are harder');
    }
    for (const fighters of [1, 2, 3] as CatacombsFighters[]) {
        const session = encounter(3, fighters);
        const boss = session.actors.find((actor) => actor.id === session.phaseState.bossId)!;
        assert.deepEqual([boss.hp, boss.maxHp], [catacombsBossHp(3, fighters, session.catacombs!.bracket), catacombsBossHp(3, fighters, session.catacombs!.bracket)]);
        const definition = catacombsBossesForFloor('seed', 3, CATACOMBS_FLOOR_DEPTH)[0]!;
        const enemies = session.actors.filter((actor) => actor.side === 'enemy');
        assert.equal(enemies.length, 1 + catacombsBossGuards(session.catacombs!.runId, definition.id), 'the same guard for any party');
        for (const enemy of enemies) assert.equal(enemy.character.towerDmgScale, CATACOMBS_BOSS_SCALING[fighters].damage * catacombsBracketDamage(session.catacombs!.bracket!));
        assert.equal(session.actors.filter((actor) => actor.side === 'squad').length, fighters);
        assert.equal(session.partySize, fighters);
    }
});

test('the fight is sealed as a Catacombs fight and seats fighters at the health they carry', () => {
    const session = encounter(5, 2, { 'fighter-0': 3_210, 'fighter-1': undefined });
    assert.equal(session.towerId, CATACOMBS_TOWER_ID);
    const vault = catacombsBossesForFloor('seed', 5, CATACOMBS_FLOOR_DEPTH)[0]!;
    assert.deepEqual(session.catacombs, { runId: `tower-${'a'.repeat(32)}`, floor: 5, bossId: vault.id, bracket: session.catacombs!.bracket, signature: vault.signature });
    assert.equal(session.encounterFloor!.briefing!.warnings![0], vault.signatureWarning, 'the briefing leads with the signature move');
    // No round limit of its own: the fight runs to the engine's length.
    assert.equal(session.roundCap, undefined);
    assert.equal(CATACOMBS_BOSS_ROUND_CAP, MAX_ROUNDS);
    assert.ok(session.encounterFloor, 'the floor travels with the session');
    const hp = (slug: string) => session.actors.find((actor) => actor.ownerSlug === slug)!.hp;
    assert.equal(hp('fighter-0'), 3_210);
    assert.equal(hp('fighter-1'), 12_000, 'a fighter with nothing recorded is at full health');
    // Carried health can never exceed the fighter's own maximum, and a fighter is never seated dead.
    const clamped = encounter(1, 2, { 'fighter-0': 99_999, 'fighter-1': 0 });
    assert.deepEqual(clamped.actors.filter((actor) => actor.side === 'squad').map((actor) => actor.hp), [12_000, 1]);
    assert.throws(() => encounter(1, 4));
    assert.throws(() => encounter(1, 0));
});

test('a finished Catacombs fight writes nothing to a save: no health, no hospital', async () => {
    const session = encounter(2, 1);
    for (const outcome of ['enemy', 'squad'] as const) {
        const done = { ...session, status: 'done' as const, winner: outcome };
        done.actors = done.actors.map((actor) => actor.side === 'squad' ? { ...actor, hp: 0 } : actor);
        const result = await settlePveFightOutcome(done, 'fighter-0', {
            mutateSave: async () => { throw new Error('a Catacombs fight must not open the save'); },
            readLegacyReceipt: async () => null,
            writeLegacyReceipt: async () => { throw new Error('a Catacombs fight must not write a receipt'); },
        });
        assert.deepEqual([result.ok, result.ok && result.applied, result.ok && result.deferredToSettlement], [true, false, true]);
    }
});

test('a boss is scaled to the level bracket of its highest-level fighter', () => {
    // Owner ruling 2026-12-04: "tighten the bracket to every 10 levels".
    assert.deepEqual([...CATACOMBS_BOSS_BRACKETS], [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    assert.deepEqual([1, 10, 11, 50, 51, 60, 61, 80, 81, 90, 91, 100].map((level) => catacombsBossBracket([level])), [10, 10, 20, 50, 60, 60, 70, 80, 90, 90, 100, 100]);
    assert.equal(catacombsBossBracket([52, 97, 60]), 100, 'the highest-level fighter decides');
    assert.deepEqual(catacombsBracketScaling(80), { hp: 1, stats: 1 }, 'the written numbers are the 71-80 bracket');
    let last = { hp: 0, stats: 0 };
    for (const bracket of CATACOMBS_BOSS_BRACKETS) {
        const scaling = catacombsBracketScaling(bracket);
        assert.ok(scaling.hp > last.hp && scaling.stats > last.stats, `bracket ${bracket} is stronger than the one below`);
        assert.equal(catacombsBossHp(2, 3, bracket), Math.round(catacombsBossHp(2, 3) * scaling.hp));
        last = scaling;
    }
    // Every bracket in use fights the same trained boss. The 41-50 and 51-60 bosses once kept a
    // sparse stat sheet and no rotation, because the boss kit refuses a fighter below level 61.
    const total = (stats: unknown) => Object.values(stats as Record<string, number>).reduce((sum, value) => sum + value, 0);
    let weaker = 0;
    for (const level of [50, 60, 70, 80, 90, 100]) {
        const session = buildCatacombsBossEncounter({
            boss: CATACOMBS_BOSSES[1]!, floor: 2, catacombsRunId: `tower-${'a'.repeat(32)}`,
            squad: [{ ...fighter(0), character: { ...fighter(0).character, level } }], entryHp: {}, runId: `catab-${'c'.repeat(32)}`, seed: 42, now: 1_000,
        });
        const boss = session.actors.find((actor) => actor.id === session.phaseState.bossId)!;
        assert.equal(session.catacombs!.bracket, level);
        assert.equal(boss.character.bossChallengeKit, 'cooperative-v1', `the level ${level} boss has the trained kit`);
        assert.equal((boss.character.jutsu as unknown[]).length, 12);
        assert.ok(total(boss.character.stats) > weaker * 1.05, `the level ${level} boss is stronger than the bracket below`);
        assert.ok(total(boss.character.stats) > 250 * level, `the level ${level} boss spends a full stat budget`);
        weaker = total(boss.character.stats);
    }
});

test('every boss fights with its own bloodline: an area blast, a ground technique and a damage share', () => {
    // Owner ruling 2026-12-04: "make the boss have aoe mechanics and have its own bloodline to go with its theme".
    const ids = CATACOMBS_BOSSES.flatMap((boss) => boss.bloodline.jutsu.map((jutsu) => jutsu.id));
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(CATACOMBS_BOSSES.map((boss) => boss.bloodline.name)).size, CATACOMBS_BOSSES.length);
    for (const definition of CATACOMBS_BOSSES) {
        assert.ok(definition.bloodline.jutsu.some((jutsu) => jutsu.method === 'AOE_BURST' && Number(jutsu.effectPower) > 0), `${definition.id} has an area blast`);
        assert.ok(definition.bloodline.jutsu.some((jutsu) => jutsu.method === 'AOE_SPIRAL' && jutsu.target === 'EMPTY_GROUND'), `${definition.id} has a ground technique`);
        const session = buildCatacombsBossEncounter({
            boss: definition, floor: 5, catacombsRunId: `tower-${'a'.repeat(32)}`, squad: [fighter(0)], entryHp: {}, runId: `catab-${'d'.repeat(32)}`, seed: 42, now: 1_000,
        });
        const boss = session.actors.find((actor) => actor.id === session.phaseState.bossId)!;
        const known = (boss.character.jutsu as Array<{ id: string; bloodlineRank?: string }>).filter((jutsu) => jutsu.bloodlineRank === 'S Rank').map((jutsu) => jutsu.id);
        assert.deepEqual(known, definition.bloodline.jutsu.map((jutsu) => jutsu.id), `${definition.id} casts its bloodline, not a borrowed kit`);
        assert.equal(boss.character.bloodlineMult, CATACOMBS_BOSS_BLOODLINE_MULT);
        assert.ok(session.encounterFloor!.briefing!.warnings!.some((line) => line.includes(definition.bloodline.name)), 'the briefing names the bloodline');
    }
});

test('a boss rolls none to three guards for the run, each about a quarter of the time', () => {
    // Owner ruling 2026-12-04: "0 guards to 3 guards 25% chance of each".
    // Owner ruling, same day: "At least 1 for them", the two bosses that take half damage while a guard stands.
    const guarded = CATACOMBS_BOSSES.filter((boss) => boss.mechanics.mechanic === 'bulwark');
    assert.deepEqual(guarded.map((boss) => boss.id), ['ossuary-warden', 'hollow-choir']);
    for (const group of [guarded, CATACOMBS_BOSSES.filter((boss) => !guarded.includes(boss))]) {
        const counts = [0, 0, 0, 0];
        for (let run = 0; run < 4_000; run += 1) {
            for (const boss of group) {
                const guards = catacombsBossGuards(`tower-${run.toString(16).padStart(32, '0')}`, boss.id);
                assert.equal(guards, catacombsBossGuards(`tower-${run.toString(16).padStart(32, '0')}`, boss.id), 'the same run and boss roll the same guard');
                counts[guards]! += 1;
            }
        }
        const total = 4_000 * group.length;
        const share = group === guarded ? [0, 1 / 3, 1 / 3, 1 / 3] : [0.25, 0.25, 0.25, 0.25];
        for (const [guards, count] of counts.entries()) assert.ok(Math.abs(count / total - share[guards]!) < 0.02, `${guards} guards: ${(count / total * 100).toFixed(1)}%`);
    }
    assert.equal(catacombsBossFloor(CATACOMBS_BOSSES[0]!, 1, 0).enemies.length, 0, 'a boss with no guard stands alone');
});
