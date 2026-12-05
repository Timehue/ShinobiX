import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_PROFILE_CATALOG } from '../_ai-profile-catalog.js';
import { resolveAiProfileJutsu } from '../_ai-opponent-loadout.js';
import { validateServerAiRules } from '../combat-core/ai-authoring.js';
import { attackMatchesWeakness, validateBossTransformationPlan } from '../../shared/boss-transformations.js';
import { DUNGEON_ELEMENTS, ELEMENTAL_DUNGEONS } from '../../shared/elemental-dungeons.js';
import { DUNGEON_WARDEN_BASE_PROFILE_ID, dungeonWardenTier, resolveDungeonAiFightAuthority } from './_ai-fight.js';
import { applyDungeonCardTerminal, applyDungeonPetTerminal, dungeonCardMatchId } from './_encounter-proof.js';
import {
    ELEMENTAL_BOSS_FORM_TUNING,
    ELEMENTAL_BOSS_KITS,
    ELEMENTAL_BOSS_PLANS,
    elementalBossJutsuIds,
    elementalBossRules,
} from './_elemental-bosses.js';

/** Settle a won Card guardian and a won beast guardian onto the run. */
function beatGuardians(character: Record<string, unknown>, token: string): Record<string, unknown> {
    const card = applyDungeonCardTerminal({ character, dungeonRunToken: token, matchId: dungeonCardMatchId('Kiri', token), outcome: 'player', now: 2 });
    assert.ok(card.ok, card.ok ? '' : card.error);
    const pet = applyDungeonPetTerminal({ character: card.character, dungeonRunToken: token, proofId: 'guardianbeast01', outcome: 'win', petIds: ['pet-1'], now: 3 });
    assert.ok(pet.ok, pet.ok ? '' : pet.error);
    return pet.character;
}

const tags = (jutsu: Record<string, unknown>) => (Array.isArray(jutsu.tags) ? jutsu.tags as Array<{ name: string }> : []).map(tag => tag.name);

test('every elemental boss has a valid three-form plan at 80, 50 and 20 percent', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const plan = ELEMENTAL_BOSS_PLANS[element];
        assert.deepEqual(validateBossTransformationPlan(plan), [], element);
        assert.deepEqual(plan.phases.map(phase => phase.atHpPct), [80, 50, 20], element);
        assert.deepEqual(plan.phases.map(phase => phase.mechanic?.kind), ['guard-stance', 'charged-strike', 'limit-burn'], element);
        for (const phase of plan.phases) {
            assert.equal(phase.healPct ?? 0, 0, `${element}/${phase.id}: no form heals`);
            assert.equal(phase.cutscene.speaker, ELEMENTAL_DUNGEONS[element].bossName);
            for (const text of [phase.summary, phase.mechanic!.tell, ...phase.cutscene.lines]) {
                assert.doesNotMatch(text, /\{\w+\}/, `${element}/${phase.id}: an unfilled number in "${text}"`);
            }
        }
    }
});

test('every form pays for what it gives', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const [stance, charge, burn] = ELEMENTAL_BOSS_PLANS[element].phases;
        // The stance takes less, but has two ways in that hurt it more.
        assert.ok(stance.damageTakenMult! < 1 && stance.mechanic?.kind === 'guard-stance' && stance.mechanic.weaknessMult > 1);
        assert.equal(stance.damageMult ?? 1, 1, 'the stance hits no harder');
        // The charge can be broken, and a broken charge staggers it into taking more.
        assert.ok(charge.mechanic?.kind === 'charged-strike' && (charge.mechanic.staggerDamageTakenMult ?? 1) > 1);
        assert.equal(charge.damageTakenMult ?? 1, 1, 'and it takes no extra damage otherwise');
        // The burn hits harder and costs the boss its own health.
        assert.ok(burn.damageMult! > 1 && burn.mechanic?.kind === 'limit-burn' && burn.mechanic.burnPct > 0);
    }
    // The words state the numbers the engine uses.
    const fire = ELEMENTAL_BOSS_PLANS.Fire.phases;
    assert.match(fire[0].summary, new RegExp(`${Math.round((1 - ELEMENTAL_BOSS_FORM_TUNING.stance.taken) * 100)}% less`));
    assert.match(fire[1].mechanic!.tell, new RegExp(`${ELEMENTAL_BOSS_FORM_TUNING.charge.breakPct}% of its health`));
    assert.match(fire[1].mechanic!.tell, new RegExp(`takes ${Math.round((ELEMENTAL_BOSS_FORM_TUNING.charge.stagger - 1) * 100)}% more`));
    assert.match(fire[2].mechanic!.tell, new RegExp(`${ELEMENTAL_BOSS_FORM_TUNING.burn.burnPct}% of its health`));
});

test('the stance opens to the element that beats the boss and to one school', () => {
    const schools = new Set<string>();
    for (const element of DUNGEON_ELEMENTS) {
        const stance = ELEMENTAL_BOSS_PLANS[element].phases[0].mechanic!;
        assert.equal(stance.kind, 'guard-stance');
        if (stance.kind !== 'guard-stance') continue;
        const counter = ELEMENTAL_DUNGEONS[element].weakTo, school = ELEMENTAL_BOSS_KITS[element].stanceSchool;
        assert.ok(attackMatchesWeakness(stance.weakness, { element: counter, type: 'Ninjutsu' }), `${element}: ${counter} breaks in`);
        assert.ok(attackMatchesWeakness(stance.weakness, { element: 'None', type: school }), `${element}: ${school} breaks in`);
        assert.equal(attackMatchesWeakness(stance.weakness, { element, type: 'Other' }), false, `${element}: its own element does not`);
        assert.match(stance.tell, new RegExp(`${counter} techniques and ${school}`));
        schools.add(school);
    }
    assert.equal(schools.size, 4, 'every school is some boss’s weakness');
});

test('every technique a boss opens with or learns resolves, is of its nature, and never heals it', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const opening = elementalBossJutsuIds(element);
        const learned = ELEMENTAL_BOSS_PLANS[element].phases.flatMap(phase => phase.moveset?.add ?? []);
        const ids = [...opening, ...learned];
        const resolved = resolveAiProfileJutsu(ids, null, 12) as unknown as Array<Record<string, unknown>>;
        assert.deepEqual(resolved.map(jutsu => jutsu.id), ids, `${element}: every id resolves`);
        for (const jutsu of resolved) {
            if (jutsu.id === 'starter-universal-flicker') continue;
            assert.equal(jutsu.element, element, `${element}: ${jutsu.id} is ${String(jutsu.element)}`);
            for (const heal of ['Siphon', 'Lifesteal']) assert.ok(!tags(jutsu).includes(heal), `${element}: ${jutsu.id} carries ${heal}`);
        }
        // The burn drops a utility it opened with and leads with its signature.
        const burn = ELEMENTAL_BOSS_PLANS[element].phases[2].moveset!;
        assert.ok(opening.includes(burn.remove![0]!) && !opening.includes(burn.add![0]!));
        assert.deepEqual(burn.favor, burn.add);
    }
});

test('every AI program validates, and ends in the fallbacks the server requires', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const rules = elementalBossRules(element);
        const result = validateServerAiRules(rules, elementalBossJutsuIds(element));
        assert.ok(result.ok, `${element}: ${JSON.stringify(result.issues)}`);
        assert.equal(result.rules.length, rules.length);
        assert.deepEqual(rules.slice(-2).map(rule => [rule.condition, rule.action]),
            [['always', 'use_highest_power_jutsu'], ['always', 'use_basic_attack']]);
    }
});

test('an elemental run fights its element’s boss on the Warden’s body', () => {
    const base = AI_PROFILE_CATALOG[DUNGEON_WARDEN_BASE_PROFILE_ID] as Record<string, unknown>;
    for (const element of DUNGEON_ELEMENTS) {
        const fresh = { name: 'Kiri', activeDungeonRun: { token: 'elementrun001', entry: 'key', startedAt: 1, element } };
        // Guardians first (Phase 4): the boss refuses a run that has not beaten both.
        assert.throws(() => resolveDungeonAiFightAuthority({ playerName: 'Kiri', character: fresh, dungeonRunToken: 'elementrun001' }),
            /Both Dungeon guardians must be beaten before the boss/);
        const character = beatGuardians(fresh, 'elementrun001');
        const authority = resolveDungeonAiFightAuthority({ playerName: 'Kiri', character, dungeonRunToken: 'elementrun001' });
        assert.deepEqual(authority.bossHolds, { runToken: 'elementrun001', element, lossesAtStart: { card: 0, pet: 0 } }, 'sealed with its two Holds');
        // Lost hold duels from an earlier fight on this run are sealed as already paid for.
        const retried = { ...character, activeDungeonRun: { ...(character.activeDungeonRun as object), cardHoldAttempt: 2, petHoldLosses: 1 } };
        assert.deepEqual(resolveDungeonAiFightAuthority({ playerName: 'Kiri', character: retried, dungeonRunToken: 'elementrun001' }).bossHolds?.lossesAtStart, { card: 2, pet: 1 });
        const tier = dungeonWardenTier('Kiri', 'elementrun001');
        assert.equal(authority.opponentId, `dungeon-${element.toLowerCase()}-boss-${tier}`);
        assert.equal(authority.scaling.level, tier, 'the tier is still the Warden’s');
        const profile = authority.profile;
        assert.ok(String(profile.name).endsWith(ELEMENTAL_DUNGEONS[element].bossName));
        for (const key of ['hp', 'stats', 'armorRawDR', 'chakra', 'stamina', 'loadoutId', 'isBossAi']) {
            assert.deepEqual(profile[key], base[key], `${element}: ${key} is the Warden’s`);
        }
        assert.deepEqual(profile.jutsuIds, elementalBossJutsuIds(element));
        assert.equal((profile.bossTransformation as { id: string }).id, ELEMENTAL_BOSS_PLANS[element].id);
    }
    // A run without an element (none should exist) still fights the plain Warden.
    const plain = resolveDungeonAiFightAuthority({
        playerName: 'Kiri', character: { activeDungeonRun: { token: 'plainrun0001', entry: 'key', startedAt: 1 } }, dungeonRunToken: 'plainrun0001',
    });
    assert.match(plain.opponentId, /^dungeon-warden-(50|75|100)$/);
    assert.equal(plain.profile.bossTransformation, undefined);
    assert.equal(plain.bossHolds, undefined, 'and has no Holds');
    // A forged element on the request cannot pick the boss: only the run's record counts.
    const forged = resolveDungeonAiFightAuthority({
        playerName: 'Kiri', character: { activeDungeonRun: { token: 'plainrun0001', entry: 'key', startedAt: 1, element: 'Shadow' } }, dungeonRunToken: 'plainrun0001',
    });
    assert.match(forged.opponentId, /^dungeon-warden-/);
});
