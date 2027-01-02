import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import {
    resolveAscensionModifiers, ascensionHpMult, ascensionDmgMult,
    weeklySpireBlessing, SPIRE_WEEKLY_BLESSINGS,
    SPIRE_MAX_TIER, HP_MULT_CAP, DMG_MULT_CAP, SPIRE_ENRAGE_CAP, SPIRE_WEEKLY_ROUND_BUFFER, type TowerModifier,
} from './_modifiers.js';
import {
    getSpireFloor, isValidSpireTier, spireBossForFloor, SPIRE_MILESTONE_FLOORS, SPIRE_BOSS_VISUALS,
    spireArenaClassForTier, SPIRE_MAJOR_ARENA_FROM_TIER,
} from './_spire-catalog.js';
import { isSpireRun } from './_tower-store.js';
import { buildTowerEncounter, TOWER_BODY_HP_PER_PLAYER, type SquadMemberInput } from './_encounter.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { MAX_ROUNDS, runTowerFloor, startRound, endTurn, applyAction, checkTowerWinner, type TowerAction } from './_engine.js';
import { makeRng } from './_sim.js';
import { getFloor, TOWER_ARENA_SIZES } from './_floor-catalog.js';
import { validateFloor } from './_floor-validate.js';
import { floorForSession, sealTowerCatalogFloor } from './_session-floor.js';
import type { TowerSession, TowerActor } from './_tower-session.js';

// ─── resolveAscensionModifiers (pure single source of truth) ─────────────────
describe('Endless Spire — resolveAscensionModifiers', () => {
    it('is PURE: same inputs → deep-equal output', () => {
        const a = resolveAscensionModifiers(12, 16);
        const b = resolveAscensionModifiers(12, 16);
        assert.deepEqual(a, b);
    });
    it('hp/dmg mults follow the additive curve and CLAMP at the caps', () => {
        assert.equal(ascensionHpMult(1), 1.1);
        assert.equal(ascensionDmgMult(1), 1.06);
        assert.equal(resolveAscensionModifiers(10, 20).hpMult, 2.0);
        // tier 20: hp 1+20*0.10 = 3.0 (== cap), dmg 1+20*0.06 = 2.2 (== cap)
        const t20 = resolveAscensionModifiers(20, 20);
        assert.equal(t20.hpMult, HP_MULT_CAP);
        assert.equal(t20.dmgMult, DMG_MULT_CAP);
        // a hypothetical over-cap tier still clamps (clampTier caps at SPIRE_MAX_TIER)
        assert.equal(resolveAscensionModifiers(999, 20).hpMult, HP_MULT_CAP);
    });
    it('always seals the spire enrage cap (2 stacks) and a >=1 round cap', () => {
        const s = resolveAscensionModifiers(5, 20);
        assert.equal(s.enrageCap, SPIRE_ENRAGE_CAP);
        assert.equal(s.roundCap, 20);
        assert.ok(resolveAscensionModifiers(1, 0).roundCap >= 1); // never 0/negative
    });
    it('folds a NUMBER weekly affix into the effective mults + manifest', () => {
        const affix: TowerModifier = { kind: 'dmg', value: 0.10, label: 'Blood Moon' };
        const base = resolveAscensionModifiers(5, 20);
        const withAffix = resolveAscensionModifiers(5, 20, affix);
        assert.equal(withAffix.dmgMult, Math.round((base.dmgMult + 0.10) * 100) / 100);
        assert.ok(withAffix.modifierStack.some(m => m.label === 'Blood Moon'));
        // affix never breaks the cap
        assert.ok(resolveAscensionModifiers(20, 20, affix).dmgMult <= DMG_MULT_CAP);
    });
});

// ─── Weekly Blessing (rotating, player-favourable affix) ─────────────────────
describe('Endless Spire — weekly blessing', () => {
    it('is PURE + deterministic and cycles the pool by week index', () => {
        assert.equal(weeklySpireBlessing(3).id, weeklySpireBlessing(3).id);
        const n = SPIRE_WEEKLY_BLESSINGS.length;
        assert.equal(weeklySpireBlessing(0).id, weeklySpireBlessing(n).id);       // wraps
        assert.equal(weeklySpireBlessing(-1).id, weeklySpireBlessing(n - 1).id);  // negative-safe
        // every pool entry is reachable across n consecutive weeks
        const ids = new Set(Array.from({ length: n }, (_, w) => weeklySpireBlessing(w).id));
        assert.equal(ids.size, n);
    });
    it('every blessing is a BOON (never punishes): more rounds or LESS enemy damage', () => {
        for (const b of SPIRE_WEEKLY_BLESSINGS) {
            if (b.modifier.kind === 'roundCap') assert.ok(b.modifier.value > 0, `${b.id} roundCap boon`);
            else if (b.modifier.kind === 'dmg') assert.ok(b.modifier.value < 0, `${b.id} dmg boon`);
            else assert.fail(`${b.id} uses a non-boon kind ${b.modifier.kind}`);
            assert.ok(b.name && b.blurb && b.icon, `${b.id} has display fields`);
        }
    });
    it('describes the time limit and only removes the existing damage bonus on every floor', () => {
        for (let tier = 1; tier <= SPIRE_MAX_TIER; tier++) {
            const budget = getSpireFloor(tier)!.roundBudget;
            const base = resolveAscensionModifiers(tier, budget);
            for (const b of SPIRE_WEEKLY_BLESSINGS) {
                const sealed = resolveAscensionModifiers(tier, budget, b.modifier);
                assert.ok(sealed.roundCap <= MAX_ROUNDS);
                assert.ok(b.blurb.includes(`+${sealed.roundCap - budget} rounds`));
                if (b.modifier.kind !== 'dmg') continue;
                const points = Math.round(-100 * b.modifier.value);
                const removed = Math.round(100 * (base.dmgMult - Math.max(1, sealed.dmgMult)));
                assert.equal(removed, Math.min(points, Math.round(100 * (base.dmgMult - 1))));
                for (const text of [b.blurb, b.modifier.label]) {
                    assert.ok(text.includes(`up to ${points} percentage points`));
                    assert.ok(text.includes('damage bonus'));
                }
            }
        }
    });
    it('folds into the sealed run: a roundCap blessing adds time; a dmg blessing softens foes', () => {
        const floorRounds = 16;
        const roundBoon = SPIRE_WEEKLY_BLESSINGS.find(b => b.modifier.kind === 'roundCap')!;
        const withRound = resolveAscensionModifiers(20, floorRounds, roundBoon.modifier);
        assert.equal(withRound.roundCap, floorRounds + Math.floor(roundBoon.modifier.value));
        const dmgBoon = SPIRE_WEEKLY_BLESSINGS.find(b => b.modifier.kind === 'dmg')!;
        const base = resolveAscensionModifiers(20, floorRounds);
        const withDmg = resolveAscensionModifiers(20, floorRounds, dmgBoon.modifier);
        assert.ok(withDmg.dmgMult < base.dmgMult, `dmg boon lowers dmgMult (${withDmg.dmgMult} < ${base.dmgMult})`);
        assert.equal(withDmg.roundCap, floorRounds + SPIRE_WEEKLY_ROUND_BUFFER, 'damage weeks retain the release-tested time buffer');
        assert.ok(withDmg.modifierStack.some(m => m.label.includes('Blessing')), 'blessing shown as a chip');
    });
});

// ─── getSpireFloor / catalog ─────────────────────────────────────────────────
describe('Endless Spire — floor catalog', () => {
    it('builds exactly SPIRE_MAX_TIER floors; rejects out-of-range tiers', () => {
        assert.equal(getSpireFloor(0), undefined);
        assert.equal(getSpireFloor(SPIRE_MAX_TIER + 1), undefined);
        assert.equal(isValidSpireTier(0), false);
        assert.equal(isValidSpireTier(SPIRE_MAX_TIER), true);
        for (let t = 1; t <= SPIRE_MAX_TIER; t++) {
            const f = getSpireFloor(t)!;
            assert.ok(f, `floor ${t} exists`);
            assert.equal(f.id, t);
            assert.equal(f.objective, 'defeat-boss');
            assert.ok(f.boss, `floor ${t} has a boss`);
            assert.ok((f.boss!.hp ?? 0) > 0, `floor ${t} has authored HP`);
            assert.ok(f.boss!.aiId.startsWith('spire-'), 'uses an endgame spire boss template');
            assert.deepEqual(validateFloor(f), [], `floor ${t} satisfies the shared Tower content schema`);
        }
    });
    it('steps from the standard arena into the major mechanic canvas at tier 11', () => {
        assert.equal(SPIRE_MAJOR_ARENA_FROM_TIER, 11);
        assert.equal(spireArenaClassForTier(0), undefined);
        assert.equal(spireArenaClassForTier(SPIRE_MAX_TIER + 1), undefined);
        for (let tier = 1; tier <= SPIRE_MAX_TIER; tier++) {
            const expectedClass = tier < SPIRE_MAJOR_ARENA_FROM_TIER ? 'standard' : 'major';
            const floor = getSpireFloor(tier)!;
            assert.equal(spireArenaClassForTier(tier), expectedClass, `tier ${tier} class`);
            assert.deepEqual(floor.map, TOWER_ARENA_SIZES[expectedClass], `tier ${tier} footprint`);
            for (const feature of floor.features ?? []) {
                assert.equal(feature.tiles.length, 7, `tier ${tier} ${feature.kind} owns a full seven-tile flower`);
                assert.ok(feature.tiles.every(tile => tile >= 0 && tile < floor.map.width * floor.map.height), `tier ${tier} feature is in bounds`);
            }
        }
    });
    it('the Sovereign anchors the first three title floors and the authored apex owns tier 20', () => {
        for (const m of [5, 10, 15]) assert.equal(spireBossForFloor(m), 'sovereign');
        assert.equal(spireBossForFloor(20), 'void-emperor');
        assert.deepEqual([...SPIRE_MILESTONE_FLOORS], [5, 10, 15, 20]);
        assert.equal(spireBossForFloor(1), 'warden');
        assert.equal(spireBossForFloor(2), 'revenant');
        assert.equal(spireBossForFloor(3), 'ravager');
    });
    it('tiers 12, 16, and 20 have distinct identities, mechanics, tactics, and board pressure', () => {
        const t12 = getSpireFloor(12)!;
        const t16 = getSpireFloor(16)!;
        const t20 = getSpireFloor(20)!;

        assert.equal(spireBossForFloor(12), 'stormcaller');
        assert.equal(t12.boss!.aiId, 'spire-stormcaller');
        assert.equal(t12.boss!.mechanic, 'summon');
        assert.equal(t12.boss!.targetMode, 'support');
        assert.deepEqual(t12.boss!.strike, { kind: 'volley', pct: 6, radius: 2, everyRounds: 4, firstRound: 4 });
        assert.ok(t12.enemies.some(p => p.aiId === 'spire-tempest-shade'));
        assert.ok((t12.dynamicHazards?.length ?? 0) > 0 && (t12.boardObjects?.length ?? 0) > 0);

        assert.equal(spireBossForFloor(16), 'mirror-shogun');
        assert.equal(t16.boss!.aiId, 'spire-mirror-shogun');
        assert.equal(t16.boss!.mechanic, 'bulwark');
        assert.equal(t16.boss!.targetMode, 'squishiest');
        assert.deepEqual(t16.boss!.strike, { kind: 'slam', pct: 7, radius: 2, everyRounds: 4, firstRound: 4 });
        assert.equal(t16.boss!.phasePillars, 2);
        assert.deepEqual(t16.boss!.aegis, { shieldPct: 10 });
        assert.ok(t16.enemies.some(p => p.aiId === 'spire-mirror-guard'));

        assert.equal(spireBossForFloor(20), 'void-emperor');
        assert.equal(t20.boss!.aiId, 'spire-void-emperor');
        assert.equal(t20.boss!.mechanic, 'enrage');
        assert.equal(t20.boss!.targetMode, 'support');
        assert.deepEqual(t20.boss!.strike, { kind: 'nova', pct: 8, radius: 2, everyRounds: 3, firstRound: 3 });
        assert.deepEqual(t20.closingRing, { pct: 5, fromRound: 14, minRadius: 3 });
        assert.ok(t20.enemies.some(p => p.aiId === 'spire-eclipse-herald'));

        assert.equal(new Set([t12.boss!.aiId, t16.boss!.aiId, t20.boss!.aiId]).size, 3);
        for (const key of ['stormcaller', 'mirror-shogun', 'void-emperor'] as const) {
            assert.equal(SPIRE_BOSS_VISUALS[key], key, `${key} owns a dedicated art-manifest key`);
        }
    });
    it('warden floors ship a guard pod (bulwark needs live guards); revenant floors cap regen', () => {
        const warden = getSpireFloor(1)!;
        assert.equal(warden.boss!.mechanic, 'bulwark');
        assert.ok(warden.enemies.some(p => p.aiId === 'spire-guard' && p.count > 0));
        const revenant = getSpireFloor(2)!;
        assert.equal(revenant.boss!.mechanic, 'regen');
        assert.ok((revenant.boss!.regenFlatCap ?? 0) > 0, 'regen boss is flat-capped');
    });
    it('every boss variant carries a focus policy and dodgeable signature strike', () => {
        const expected = {
            warden: ['squishiest', 'slam'],
            revenant: ['support', 'volley'],
            ravager: ['lowest-hp', 'nova'],
            sovereign: ['lowest-hp', 'nova'],
            stormcaller: ['support', 'volley'],
            'mirror-shogun': ['squishiest', 'slam'],
            'void-emperor': ['support', 'nova'],
        } as const;
        for (let tier = 1; tier <= SPIRE_MAX_TIER; tier++) {
            const key = spireBossForFloor(tier)!;
            const boss = getSpireFloor(tier)!.boss!;
            assert.equal(boss.targetMode, expected[key][0], `T${tier} focus policy`);
            assert.equal(boss.strike?.kind, expected[key][1], `T${tier} strike identity`);
            assert.ok((boss.strike?.firstRound ?? 0) > 1, `T${tier} never opens with unavoidable strike damage`);
            assert.ok((boss.strike?.pct ?? 100) <= 8, `T${tier} strike remains bounded`);
        }
    });
});

// ─── encounter sealing + story no-regression ─────────────────────────────────
/**
 * NPC player bodies (2026-12-10): the authored per-floor boss HP is no longer
 * the boss's literal pool; it sets the boss's share of the floor's HP budget,
 * partySize * maxHpForLevel(level) * TOWER_BODY_HP_PER_PLAYER.
 */
function assertBodyHpBudget(s: TowerSession, partySize: number): TowerActor {
    const enemies = [...s.actors, ...(s.pendingEnemyWaves ?? []).flatMap(wave => wave.actors)].filter(a => a.side === 'enemy');
    assert.ok(enemies.every(a => Number.isFinite(Number(a.character.npcBodyLevel))), 'every enemy is a player body');
    const level = Math.max(...enemies.map(a => Number(a.character.npcBodyLevel)));
    const budget = partySize * maxHpForLevel(level) * TOWER_BODY_HP_PER_PLAYER;
    const total = enemies.reduce((sum, a) => sum + a.maxHp, 0);
    assert.ok(total <= budget && total > budget - enemies.length, `${total} vs ${budget}`);
    const boss = s.actors.find(a => a.id === 'boss')!;
    assert.ok(enemies.every(a => a === boss || a.maxHp < boss.maxHp), 'the authored boss HP still makes it the sturdiest enemy');
    return boss;
}
function squadInput(slug: string): SquadMemberInput {
    return { id: 'sq-0', name: slug, ownerSlug: slug, ai: false, character: { maxHp: 10000, stats: {}, level: 100 } };
}
describe('Endless Spire — encounter sealing', () => {
    it('a spire build seals ascension onto the session + applies per-floor boss HP', () => {
        const tier = 20;
        const floor = getSpireFloor(tier)!;
        const seal = resolveAscensionModifiers(tier, floor.roundBudget);
        const s = buildTowerEncounter({ floor, squad: [squadInput('hero')], runId: 'r1', seed: 1, partySize: 1, now: 0, ascension: seal, spireBossId: 'sovereign' });
        assert.equal(s.ascensionTier, tier);
        assert.equal(s.roundCap, floor.roundBudget);
        assert.equal(s.enrageCap, SPIRE_ENRAGE_CAP);
        assert.equal(s.dmgMult, seal.dmgMult);
        assert.ok(Array.isArray(s.modifierStack) && s.modifierStack.length > 0);
        assert.ok(isSpireRun(s));
        sealTowerCatalogFloor(s, floor, 'spire');
        assert.deepEqual({ width: s.map.width, height: s.map.height }, TOWER_ARENA_SIZES.major);
        assert.deepEqual(s.sealedCatalogFloor?.map, TOWER_ARENA_SIZES.major);
        assert.deepEqual(floorForSession(s)?.map, TOWER_ARENA_SIZES.major);
        assertBodyHpBudget(s, 1); // per-floor authored HP sets the boss's share of the body budget
    });
    it('a STORY build has NO ascension fields (story runs unchanged)', () => {
        const story = getFloor(1)!;
        const s = buildTowerEncounter({ floor: story, squad: [squadInput('hero')], runId: 'r2', seed: 1, partySize: 4, now: 0 });
        assert.equal(s.ascensionTier, undefined);
        assert.equal(s.roundCap, undefined);
        assert.equal(s.enrageCap, undefined);
        assert.equal(s.dmgMult, undefined);
        assert.equal(isSpireRun(s), false);
        sealTowerCatalogFloor(s, story, 'story');
        assert.deepEqual({ width: s.map.width, height: s.map.height }, TOWER_ARENA_SIZES.compact);
        assert.deepEqual(s.sealedCatalogFloor?.map, TOWER_ARENA_SIZES.compact);
        assert.deepEqual(floorForSession(s)?.map, TOWER_ARENA_SIZES.compact);
    });
});

// ─── real-engine smoke: a spire floor runs end-to-end through the new code paths ──
function endgameSquad(n: number): SquadMemberInput[] {
    const stats: Record<string, number> = {
        taijutsuOffense: 2500, taijutsuDefense: 2500, bukijutsuOffense: 2500, bukijutsuDefense: 2500,
        genjutsuOffense: 2500, genjutsuDefense: 2500, ninjutsuOffense: 2500, ninjutsuDefense: 2500,
        strength: 2500, speed: 2500, intelligence: 2500, willpower: 2500,
    };
    // one real 60-AP damage jutsu (range 4 so the AI can hit from a distance)
    const jutsu = [{ id: 'j-nuke', name: 'Spirit Bomb', effectPower: 46, ap: 60, range: 4, type: 'Ninjutsu' }];
    return Array.from({ length: n }, (_, i) => ({
        id: `sq-${i}`, name: `hero${i}`, ownerSlug: `hero${i}`, ai: true,
        character: { maxHp: 10000, maxChakra: 2000, maxStamina: 2000, level: 100, stats, jutsu },
    }));
}
describe('Endless Spire — real engine smoke run', () => {
    it('explains a double knockout without awarding a clear when the final fighter falls', () => {
        const floor = getSpireFloor(20)!;
        const session = buildTowerEncounter({
            floor, squad: endgameSquad(4), runId: 'spire-together', seed: 1020, partySize: 4, now: 0,
            ascension: resolveAscensionModifiers(20, floor.roundBudget), spireBossId: spireBossForFloor(20),
        });
        for (const actor of session.actors) {
            if (actor.side === 'squad' || actor.id === session.phaseState.bossId) actor.hp = 0;
        }
        checkTowerWinner(session, floor);
        assert.equal(session.winner, 'enemy');
        assert.equal(session.objectiveState.failed, true);
        assert.notEqual(session.objectiveState.completed, true);
        assert.match(session.log.at(-1) ?? '', /one fighter must survive/);
    });
    it('runs a spire floor to a terminal state, within the round cap, via the real engine', () => {
        const floor = getSpireFloor(1)!;                       // Warden (bulwark) + guard pod
        const seal = resolveAscensionModifiers(1, floor.roundBudget);
        const s = buildTowerEncounter({ floor, squad: endgameSquad(4), runId: 'rt', seed: 7, partySize: 4, now: 0, ascension: seal, spireBossId: 'warden' });
        const boss = assertBodyHpBudget(s, 4);                 // endgame per-floor HP sets the boss's share
        assert.ok(boss.character.armorRawDR != null);          // endgame boss carries armor DR
        // Drive the deterministic engine to completion (auto-run, both sides AI).
        runTowerFloor(s, floor, makeRng(s.seed));
        assert.equal(s.status, 'done');                        // never wedges 'active'
        assert.ok(s.winner === 'squad' || s.winner === 'enemy');
        // roundCap is the real deadline — the run must resolve at or before it (never MAX_ROUNDS).
        assert.ok(s.round <= (s.roundCap ?? 25), `round ${s.round} <= cap ${s.roundCap}`);
    });
    it('a geared squad damages the first boss and reaches a verdict', () => {
        const floor = getSpireFloor(1)!;
        const seal = resolveAscensionModifiers(1, floor.roundBudget);
        const s = buildTowerEncounter({ floor, squad: endgameSquad(4), runId: 'rt2', seed: 3, partySize: 4, now: 0, ascension: seal, spireBossId: 'warden' });
        const enemyHp = () => s.actors.filter(a => a.side === 'enemy').reduce((sum, a) => sum + a.hp, 0);
        const before = enemyHp();
        runTowerFloor(s, floor, makeRng(s.seed));
        // Retired 2026-12-10: owner ruled winning is not a gate (NPC player-body rebalance).
        // assert.equal(s.winner, 'squad');
        assert.equal(s.status, 'done');
        assert.ok(s.winner === 'squad' || s.winner === 'enemy');
        assert.ok(enemyHp() < before, 'the squad does real damage to the floor');
        assert.ok(s.round >= 2, 'not a 1-round faceroll of the intro boss');
    });
});

// ─── Wave 2: affix keystones (hazard / debuff / healcut) ─────────────────────
// The seal EMITS the keystones by tier; the engine CONSUMES them (round-end hazard chip,
// incoming-damage debuff, healing throttle) — all squad-side, all story-safe.
describe('Endless Spire — Wave 2 keystone emission', () => {
    const keystoneKinds = new Set(['hazard', 'debuff', 'healcut']);
    const stackAt = (tier: number) => resolveAscensionModifiers(tier, 16).modifierStack;
    const has = (tier: number, kind: string, variant?: string) =>
        stackAt(tier).some(m => m.kind === kind && (!variant || m.variant === variant));

    it('emits NO keystones below tier 9 (the chassis-only band)', () => {
        assert.equal(stackAt(8).filter(m => keystoneKinds.has(m.kind)).length, 0);
    });
    it('gates each keystone at its own tier and stacks cumulatively', () => {
        assert.ok(has(9, 'hazard', 'rotating'));   assert.ok(!has(9, 'debuff') && !has(9, 'healcut'));
        assert.ok(has(10, 'debuff', 'flat'));      assert.ok(!has(10, 'healcut'));
        assert.ok(has(11, 'healcut'));
        assert.ok(has(13, 'hazard', 'proximity'));
        assert.ok(has(14, 'debuff', 'positional'));
        assert.ok(has(19, 'hazard', 'escalating'));
        // tier 20 carries the full set: 3 hazard variants, 2 debuffs, 1 healcut
        const s20 = stackAt(20);
        for (const v of ['rotating', 'proximity', 'escalating']) assert.ok(s20.some(m => m.kind === 'hazard' && m.variant === v), `hazard/${v}`);
        assert.equal(s20.filter(m => m.kind === 'debuff').length, 2);
        assert.equal(s20.filter(m => m.kind === 'healcut').length, 1);
    });
    it('stays PURE with keystones live (deep-equal) and keeps every value modest', () => {
        assert.deepEqual(resolveAscensionModifiers(14, 14), resolveAscensionModifiers(14, 14));
        for (const m of stackAt(20)) if (keystoneKinds.has(m.kind)) assert.ok(m.value > 0 && m.value <= 60, `${m.kind}=${m.value}`);
    });
});

// Minimal ACTIVE combat session for exercising the engine consumers directly.
function combatActor(id: string, side: 'squad' | 'enemy', pos: number, over: Partial<TowerActor> = {}): TowerActor {
    return {
        id, side, name: id, ownerSlug: side === 'squad' ? id : null, ai: side !== 'squad',
        hp: 10000, maxHp: 10000, chakra: 100, maxChakra: 2000, stamina: 100, maxStamina: 2000,
        shield: 0, statuses: [], cooldowns: {}, pos, character: {}, ...over,
    };
}
function activeSpireSession(over: Partial<TowerSession> = {}): TowerSession {
    return {
        towerId: 'endless-spire', runId: 'wt', floor: 9, seed: 1, partySize: 1, ascensionTier: 9, spireBossId: 'sovereign',
        map: { width: 8, height: 8, blockedTiles: [], hazardTiles: [], objectiveTiles: [] },
        actors: [], turnQueue: [], activeIndex: 0, round: 3, activeAp: 100, actionsThisTurn: 0,
        groundEffects: [], objectiveState: { kind: 'defeat-boss', completed: false, failed: false },
        phaseState: { pendingPhases: [], triggeredPhases: [] },
        status: 'active', winner: null, recentMoveTokens: [], rewardSettlementState: 'pending',
        log: [], createdAt: 0, lastActionAt: 0, ...over,
    };
}
const spireFloor = getSpireFloor(9)!;

describe('Endless Spire — Wave 2 hazard telegraph', () => {
    it('forecasts the EXACT rotating column that will burn this round', () => {
        const s = activeSpireSession({
            round: 3, modifierStack: [{ kind: 'hazard', variant: 'rotating', value: 4, label: 'Rolling Cinders' }],
            actors: [combatActor('sq-0', 'squad', 3)], turnQueue: ['sq-0'],
        });
        startRound(s);
        const expected: number[] = [];
        for (let i = 0; i < 64; i++) if (i % 8 === 3) expected.push(i); // round 3 → column 3
        assert.deepEqual(s.map.nextRoundHazardTiles, expected);
    });
    it('excludes reactive proximity hazards and leaves story runs undefined', () => {
        const prox = activeSpireSession({ modifierStack: [{ kind: 'hazard', variant: 'proximity', value: 5, label: 'CL' }], actors: [combatActor('sq-0', 'squad', 3)], turnQueue: ['sq-0'] });
        startRound(prox);
        assert.equal(prox.map.nextRoundHazardTiles, undefined); // proximity is not forecast (approximate)
        const story = activeSpireSession({ actors: [combatActor('sq-0', 'squad', 3)], turnQueue: ['sq-0'] });
        delete (story as { ascensionTier?: number }).ascensionTier;
        startRound(story);
        assert.equal(story.map.nextRoundHazardTiles, undefined); // no modifierStack → unchanged wire
    });
});

describe('Endless Spire — Wave 2 hazard chip', () => {
    it('chips SQUAD units on the hot tile at round end; never the boss (squad-gated)', () => {
        const s = activeSpireSession({
            round: 3, modifierStack: [{ kind: 'hazard', variant: 'rotating', value: 4, label: 'Rolling Cinders' }],
            actors: [combatActor('sq-0', 'squad', 3), combatActor('boss', 'enemy', 11, { hp: 5000, maxHp: 5000 })], // both on column 3
            turnQueue: ['sq-0'], phaseState: { bossId: 'boss', pendingPhases: [], triggeredPhases: [] },
        });
        endTurn(s, spireFloor);
        assert.equal(s.actors.find(a => a.id === 'sq-0')!.hp, 10000 - 400); // 4% of 10000
        assert.equal(s.actors.find(a => a.id === 'boss')!.hp, 5000);        // enemy on the same hot column is NOT taxed
        assert.ok(s.log.some(l => /Rolling Cinders/.test(l)));
    });
    it('escalating hazards bite harder on a later round', () => {
        const esc = (round: number) => {
            const s = activeSpireSession({
                round, modifierStack: [{ kind: 'hazard', variant: 'escalating', value: 3, label: 'Rising Inferno' }],
                actors: [combatActor('sq-0', 'squad', 4), combatActor('boss', 'enemy', 0, { hp: 5000, maxHp: 5000 })], // pos 4 = central column
                turnQueue: ['sq-0'], phaseState: { bossId: 'boss', pendingPhases: [], triggeredPhases: [] },
            });
            endTurn(s, getSpireFloor(19)!);
            return 10000 - s.actors.find(a => a.id === 'sq-0')!.hp;
        };
        assert.ok(esc(8) > esc(2), 'a later round chips more (capped growth)');
    });
    it('a STORY session (no modifierStack) takes no ascension hazard damage', () => {
        const s = activeSpireSession({ round: 3, actors: [combatActor('sq-0', 'squad', 3), combatActor('boss', 'enemy', 0, { hp: 5000, maxHp: 5000 })], turnQueue: ['sq-0'], phaseState: { bossId: 'boss', pendingPhases: [], triggeredPhases: [] } });
        delete (s as { ascensionTier?: number }).ascensionTier;
        endTurn(s, spireFloor);
        assert.equal(s.actors.find(a => a.id === 'sq-0')!.hp, 10000); // untouched
    });
});

describe('Endless Spire — Wave 2 heal-cut', () => {
    const healSession = (modifierStack?: TowerModifier[]) => activeSpireSession({
        modifierStack, actors: [combatActor('sq-0', 'squad', 0, { hp: 5000, maxHp: 10000 })], turnQueue: ['sq-0'],
    });
    const heal: TowerAction = { actorId: 'sq-0', type: 'heal' };
    it('throttles a squad Basic Heal by the sealed cut; story heals in full', () => {
        const full = healSession(undefined);
        applyAction(full, spireFloor, heal, makeRng(1));
        assert.equal(full.actors[0]!.hp, 5000 + 1000); // 10% of maxHp, uncut

        const cut = healSession([{ kind: 'healcut', variant: 'flat', value: 30, label: 'Withering Aura' }]);
        applyAction(cut, spireFloor, heal, makeRng(1));
        assert.equal(cut.actors[0]!.hp, 5000 + 700);   // 30% cut → 700
    });
});

describe('Endless Spire — Wave 2 damage-taken debuff', () => {
    const attackSession = (modifierStack?: TowerModifier[]) => activeSpireSession({
        modifierStack,
        actors: [
            combatActor('en-0', 'enemy', 0, { character: { specialty: 'Taijutsu', stats: { strength: 2500, speed: 2500, taijutsuOffense: 2500, bukijutsuOffense: 2500 } } }),
            combatActor('sq-0', 'squad', 1, { hp: 200000, maxHp: 200000, character: { specialty: 'Taijutsu', stats: { taijutsuDefense: 100, willpower: 100 } } }),
        ],
        turnQueue: ['en-0'], phaseState: { bossId: 'en-0', pendingPhases: [], triggeredPhases: [] },
    });
    const attack: TowerAction = { actorId: 'en-0', type: 'attack', targetId: 'sq-0' };
    const dmgTaken = (s: TowerSession) => 200000 - s.actors.find(a => a.id === 'sq-0')!.hp;

    it('a squad target takes MORE damage under a flat debuff, bounded near +10%', () => {
        const base = attackSession(undefined);
        applyAction(base, spireFloor, attack, makeRng(1));
        const dBase = dmgTaken(base);
        assert.ok(dBase > 0, `baseline deals damage (${dBase})`);

        const deb = attackSession([{ kind: 'debuff', variant: 'flat', value: 10, label: 'Sundered Guard' }]);
        applyAction(deb, spireFloor, attack, makeRng(1));
        const dDeb = dmgTaken(deb);
        assert.ok(dDeb > dBase, `debuff raises incoming damage (${dDeb} > ${dBase})`);
        assert.ok(dDeb <= Math.ceil(dBase * 1.10) + 2, `~+10% and capped (${dDeb} vs ${dBase})`);
    });
    it('the summed debuff is HARD-CAPPED (anti-one-shot): a huge sealed debuff can never exceed +30%', () => {
        const base = attackSession(undefined);
        applyAction(base, spireFloor, attack, makeRng(1));
        const dBase = dmgTaken(base);
        // an (impossible) 500% sealed debuff still clamps to DEBUFF_TAKEN_CAP (1.30×)
        const huge = attackSession([{ kind: 'debuff', variant: 'flat', value: 500, label: 'overflow' }]);
        applyAction(huge, spireFloor, attack, makeRng(1));
        assert.ok(dmgTaken(huge) <= Math.ceil(dBase * 1.30) + 2, `clamped to +30% (${dmgTaken(huge)} vs ${dBase})`);
    });
});

// ─── Wave 3: capstones (extraPhase / objective / dualAugment) ─────────────────
describe('Endless Spire — Wave 3 capstone emission', () => {
    const stackAt = (tier: number) => resolveAscensionModifiers(tier, 16).modifierStack;
    const has = (tier: number, kind: string) => stackAt(tier).some(m => m.kind === kind);
    it('gates each capstone at its own tier (extraPhase 15 / objective 17 / dualAugment 18)', () => {
        assert.ok(!has(14, 'extraPhase'));
        assert.ok(has(15, 'extraPhase'));
        assert.ok(!has(16, 'objective'));
        assert.ok(has(17, 'objective'));
        assert.ok(!has(17, 'dualAugment'));
        assert.ok(has(18, 'dualAugment'));
        // tier 20 carries all three capstones on top of the Wave-2 keystones
        for (const k of ['extraPhase', 'objective', 'dualAugment']) assert.ok(has(20, k), k);
    });
});

describe('Endless Spire — Wave 3 extraPhase (desperation blast)', () => {
    it('injects the sealed 40% gate into the boss phase ladder + seals the threshold', () => {
        const floor = getSpireFloor(15)!;
        const seal = resolveAscensionModifiers(15, floor.roundBudget);
        const s = buildTowerEncounter({ floor, squad: [squadInput('hero')], runId: 'ep', seed: 1, partySize: 1, now: 0, ascension: seal, spireBossId: 'sovereign' });
        assert.equal(s.extraPhaseThreshold, 40);
        assert.ok(s.phaseState.pendingPhases.includes(40), 'desperation gate merged into pendingPhases');
        // a tier-14 build seals NO extra gate
        const f14 = getSpireFloor(14)!;
        const s14 = buildTowerEncounter({ floor: f14, squad: [squadInput('hero')], runId: 'ep2', seed: 1, partySize: 1, now: 0, ascension: resolveAscensionModifiers(14, f14.roundBudget), spireBossId: 'warden' });
        assert.equal(s14.extraPhaseThreshold, undefined);
        assert.ok(!s14.phaseState.pendingPhases.includes(40));
    });
    it('fires a ONE-TIME bounded blast on ALL squad when the boss crosses the gate', () => {
        const s = activeSpireSession({
            ascensionTier: 15, extraPhaseThreshold: 40, round: 2,
            modifierStack: [{ kind: 'extraPhase', value: 40, label: 'Second Wind' }],
            actors: [
                combatActor('sq-0', 'squad', 1, { character: { specialty: 'Taijutsu', stats: { strength: 2500, speed: 2500, taijutsuOffense: 2500 } } }),
                combatActor('sq-1', 'squad', 40, { hp: 10000, maxHp: 10000 }), // bystander far from the boss
                combatActor('boss', 'enemy', 0, { hp: 405, maxHp: 1000, character: { specialty: 'Taijutsu', stats: { taijutsuDefense: 10 } } }),
            ],
            turnQueue: ['sq-0'], phaseState: { bossId: 'boss', pendingPhases: [40], triggeredPhases: [] },
        });
        applyAction(s, getSpireFloor(15)!, { actorId: 'sq-0', type: 'attack', targetId: 'boss' }, makeRng(1));
        // the far bystander took ONLY the blast (6% of maxHp) — isolates it from the attack
        assert.equal(s.actors.find(a => a.id === 'sq-1')!.hp, 10000 - 600);
        assert.ok(s.log.some(l => /desperation blast/.test(l)));
    });
});

describe('Endless Spire — Wave 3 Sudden Death (objective)', () => {
    const sdSession = (withObjective: boolean, round: number, roundCap: number) => activeSpireSession({
        round, roundCap, ascensionTier: 17,
        modifierStack: withObjective ? [{ kind: 'objective', variant: 'flat', value: 3, label: 'Sudden Death' }] : [],
        actors: [combatActor('sq-0', 'squad', 3, { hp: 10000, maxHp: 10000 }), combatActor('boss', 'enemy', 40, { hp: 5000, maxHp: 5000 })],
        turnQueue: ['sq-0'], phaseState: { bossId: 'boss', pendingPhases: [], triggeredPhases: [] },
    });
    it('collapses the floor on the whole squad in the final rounds; leaves earlier rounds alone', () => {
        const late = sdSession(true, 8, 10); // window = last 3 (rounds 8,9,10)
        endTurn(late, getSpireFloor(17)!);
        assert.equal(late.actors.find(a => a.id === 'sq-0')!.hp, 10000 - 500); // 5% collapse chip
        assert.ok(late.log.some(l => /collapsing/.test(l)));
        const early = sdSession(true, 5, 10); // round 5 < collapseFrom(7) → safe
        endTurn(early, getSpireFloor(17)!);
        assert.equal(early.actors.find(a => a.id === 'sq-0')!.hp, 10000);
    });
    it('does nothing without the objective keystone (floors < 17 unaffected)', () => {
        const s = sdSession(false, 9, 10);
        endTurn(s, getSpireFloor(17)!);
        assert.equal(s.actors.find(a => a.id === 'sq-0')!.hp, 10000);
    });
});

describe('Endless Spire — Wave 3 Cataclysm (dualAugment)', () => {
    it('amplifies a hazard chip by the sealed bonus when active', () => {
        const mk = (dual: boolean) => activeSpireSession({
            round: 3,
            modifierStack: [
                { kind: 'hazard', variant: 'rotating', value: 4, label: 'Rolling Cinders' } as TowerModifier,
                ...(dual ? [{ kind: 'dualAugment', value: 1, label: 'Cataclysm' } as TowerModifier] : []),
            ],
            actors: [combatActor('sq-0', 'squad', 3, { hp: 10000, maxHp: 10000 }), combatActor('boss', 'enemy', 40, { hp: 5000, maxHp: 5000 })],
            turnQueue: ['sq-0'], phaseState: { bossId: 'boss', pendingPhases: [], triggeredPhases: [] },
        });
        const base = mk(false); endTurn(base, spireFloor);
        const cat = mk(true); endTurn(cat, spireFloor);
        assert.equal(10000 - base.actors.find(a => a.id === 'sq-0')!.hp, 400); // 4%
        assert.equal(10000 - cat.actors.find(a => a.id === 'sq-0')!.hp, 500);  // (4+1)%
    });
});
