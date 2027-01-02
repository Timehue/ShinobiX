/*
 * Pet Showdown engine tests — the server-only turn resolver.
 *
 * The engine is the sole authority on combat numbers (there is no client
 * mirror), so these tests are the whole safety net: determinism, KO flow,
 * the stamina/overexertion economy, the super meter, element counters, the
 * no-draw judge, and every jutsu kind resolving without a throw.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    createShowdownSession,
    resolveShowdownRound,
    sealShowdownPet,
    showdownStateView,
    addStatus,
    moveStaminaCost,
    moveEffectText,
    storedStatusKind,
    showdownConsumableSpends,
    KIND_FX,
    weatherDamageMult,
    elementCounteredBy,
    type ShowdownSession,
} from './engine.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { SHOWDOWN_WEATHER_ROUNDS } from '../../shared/pet-showdown-contract.js';
import { buildShowdownAiTeam, chooseShowdownAiCommands } from './ai.js';
import {
    SHOWDOWN_ATTRITION_START,
    SHOWDOWN_TURN_CAP,
    SHOWDOWN_BENCH_SIZE,
    SHOWDOWN_FORMAT_SIZE,
    showdownTeamSize,
    SHOWDOWN_ELEMENT_ADVANTAGE,
    SHOWDOWN_ELEMENT_DISADVANTAGE,
    SHOWDOWN_METER_MAX,
    SHOWDOWN_COST_BASIC,
    SHOWDOWN_HOLD_HEAVY,
    SHOWDOWN_STAMINA_REGEN_FLAT,
    SHOWDOWN_STAMINA_REGEN_PCT,
    type ShowdownCommand,
    type ShowdownEvent,
} from '../../shared/pet-showdown-contract.js';
import type { Pet } from '../_pet-sim/pet-types.js';

function makePet(id: string, overrides: Partial<Pet> = {}): Pet {
    return {
        id,
        name: id,
        rarity: 'standard',
        level: 30,
        xp: 0,
        maxLevel: 100,
        hp: 800,
        attack: 120,
        defense: 90,
        speed: 60,
        unlockedForPve: true,
        element: 'Fire',
        role: 'tracker',
        // TWO kit attacks on purpose. Tackle and the tactical move occupy
        // indices 0 and 1; Ember Jab and Flame Bolt occupy 2 and 3.
        jutsus: [
            { name: 'Ember Jab', power: 90, cooldown: 1, currentCooldown: 0, kind: 'damage' },
            { name: 'Flame Bolt', power: 150, cooldown: 2, currentCooldown: 0, kind: 'damage' },
            { name: 'Cinder Finisher', power: 220, cooldown: 4, currentCooldown: 0, kind: 'damage', signature: true },
        ],
        ...overrides,
    } as Pet;
}

test('low-level counter techniques leave full-health pets alive on either side and Guard still halves the hit', () => {
    const fixture = (templateId: string, id: string) => ({ ...PET_CATALOG[templateId], id, templateId, level: 1 }) as Pet;
    for (const side of ['player', 'enemy'] as const) {
        const hit = (guarding = false, hp?: number) => {
            const attacker = fixture('mythic-0', 'kitsune'), defender = fixture('mythic-1', 'phoenix');
            const battle = createShowdownSession({ rulesetVersion: 'legacy-v2', sessionId: 'burst', playerName: 'A', enemyTeamName: 'B', format: '1v1', tier: 'warrior', seed: 7920,
                playerPets: [side === 'player' ? attacker : defender], enemyPets: [side === 'enemy' ? attacker : defender], rewardEligible: false });
            const actor = battle[side][0], target = battle[side === 'player' ? 'enemy' : 'player'][0];
            if (hp !== undefined) target.hp = hp;
            const moveIndex = actor.moves.findIndex(move => move.name === 'Moonfire Lash');
            const commands: ShowdownCommand[] = [{ kind: 'move', petId: actor.id, targetId: target.id, moveIndex }];
            const response: ShowdownCommand[] = [{ kind: guarding ? 'guard' : 'rest', petId: target.id }];
            const events = resolveShowdownRound(battle, side === 'player' ? commands : response, side === 'enemy' ? commands : response);
            const result = events.find(event => event.t === 'action' && event.actorId === actor.id);
            assert.ok(result?.t === 'action');
            return { hit: result.targets[0], target };
        };
        const normal = hit(), guarded = hit(true);
        assert.equal(normal.hit.ko, false);
        assert.ok(normal.hit.damage < normal.target.maxHp * 0.9);
        assert.ok(Math.abs(guarded.hit.damage - normal.hit.damage * 0.5) <= 1);
        assert.equal(hit(false, 200).hit.ko, true, 'the same move still finishes a wounded target');
    }
});

function makeSession(
    playerPets: Pet[],
    enemyPets: Pet[],
    seed = 12345,
    format: '1v1' | '2v2' | '3v3' = playerPets.length === 1 ? '1v1' : playerPets.length === 2 ? '2v2' : '3v3',
    rewardEligible = false,
): ShowdownSession {
    return createShowdownSession({
        // Retained-session invariants; progression-v3 has its own full-roster suite.
        rulesetVersion: 'legacy-v2',
        sessionId: 'testsession', playerName: 'Tester', format, tier: 'warrior', seed,
        playerPets, enemyPets, enemyTeamName: 'Test Foes', rewardEligible,
    });
}

const attackAll = (session: ShowdownSession): ShowdownCommand[] =>
    session.player.filter((p) => !p.ko).map((p) => ({
        kind: 'move' as const, petId: p.id, moveIndex: 2, targetId: session.enemy.find((e) => !e.ko)?.id ?? '', timing: 0,
    }));

const enemyAttackAll = (session: ShowdownSession): ShowdownCommand[] =>
    session.enemy.filter((p) => !p.ko).map((p) => ({
        kind: 'move' as const, petId: p.id, moveIndex: 2, targetId: session.player.find((e) => !e.ko)?.id ?? '', timing: 0,
    }));

test('identical sessions with identical commands resolve identically', () => {
    const run = () => {
        const session = makeSession([makePet('a')], [makePet('b', { element: 'Water' })], 777);
        const log: ShowdownEvent[] = [];
        for (let i = 0; i < 6 && !session.finished; i++) {
            log.push(...resolveShowdownRound(session, attackAll(session), enemyAttackAll(session)));
        }
        return { log, view: showdownStateView(session) };
    };
    const first = run();
    const second = run();
    assert.deepEqual(first.log, second.log);
    assert.deepEqual(first.view, second.view);
});

test('a decisive stat gap produces a KO win and an end event', () => {
    const strong = makePet('strong', { attack: 400, hp: 2000, defense: 200 });
    const weak = makePet('weak', { attack: 40, hp: 300, defense: 20, rarity: 'standard' });
    const session = makeSession([strong], [weak]);
    let sawEnd = false;
    for (let i = 0; i < 40 && !session.finished; i++) {
        const events = resolveShowdownRound(session, attackAll(session), enemyAttackAll(session));
        sawEnd = sawEnd || events.some((e) => e.t === 'end' && e.outcome === 'win');
    }
    assert.equal(session.finished, true);
    assert.equal(session.outcome, 'win');
    assert.equal(sawEnd, true);
    assert.equal(session.enemy[0].ko, true);
});

test('overexertion fires the move but winds the pet for the next round', () => {
    const session = makeSession([makePet('a', { speed: 200 })], [makePet('b', { speed: 10, attack: 1 })]);
    session.player[0].stamina = 10; // every real move costs more than this
    const heavyIndex = session.player[0].moves.findIndex((m) => m.cost > 10);
    assert.ok(heavyIndex >= 0);
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'a', moveIndex: heavyIndex, targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.ok(action);
    assert.equal(action.overexerted, true);
    assert.equal(action.staminaAfter, 0);
    assert.ok((action.targets[0]?.damage ?? 0) > 0, 'the overexerted move still lands');

    const nextEvents = resolveShowdownRound(session, [
        { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const skip = nextEvents.find((e) => e.t === 'skip' && e.actorId === 'a');
    assert.ok(skip, 'the wind costs the next-round action');
});

test('overdrafting pays HP for the deficit (the reference chip) and the pool is a bulk-derived stat', () => {
    const session = makeSession([makePet('a', { speed: 200 })], [makePet('b', { speed: 10, attack: 1, hp: 6000 })]);
    const pet = session.player[0];
    assert.ok(pet.maxStamina >= 80 && pet.maxStamina <= 125, `pool is a stat (${pet.maxStamina})`);
    const hpBefore = pet.hp;
    pet.stamina = 4;   // deficit of (cost - 4) on any real move
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.ok(action);
    assert.equal(action.overexerted, true);
    assert.ok((action.overexertDamage ?? 0) > 0, 'the deficit drew blood');
    assert.ok(pet.hp < hpBefore, 'the actor paid HP');
    assert.ok((action.targets[0]?.damage ?? 0) > 0, 'the move still fired');
});

test('guarding halves incoming damage and reads back in the event', () => {
    const damageWith = (guarding: boolean): number => {
        const session = makeSession(
            [makePet('a', { speed: 200, element: 'None' })],
            [makePet('b', { speed: 10, element: 'None' })],
            4242,
        );
        if (guarding) session.enemy[0].guarding = true;
        const events = resolveShowdownRound(session, [
            { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
        ], [{ kind: 'rest', petId: 'b' }]);
        const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
        assert.ok(action);
        assert.equal(action.targets[0].guarded, guarding);
        return action.targets[0].damage;
    };
    const open = damageWith(false);
    const guarded = damageWith(true);
    assert.ok(guarded < open * 0.6, `guarded ${guarded} should be about half of open ${open}`);
});

test('element advantage outdamages a neutral matchup and banners it', () => {
    const hit = (defenderElement: string) => {
        const session = makeSession(
            [makePet('a', { speed: 200, element: 'Fire' })],
            [makePet('b', { speed: 10, element: defenderElement as Pet['element'] })],
            999,
        );
        const events = resolveShowdownRound(session, [
            { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
        ], [{ kind: 'rest', petId: 'b' }]);
        const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
        assert.ok(action);
        return action.targets[0];
    };
    const advantaged = hit('Wind');
    const neutral = hit('Fire');
    const weak = hit('Water');
    // The player-facing contract is the CALLOUT — this is what banners.
    assert.equal(advantaged.effectiveness, 'super');
    assert.equal(neutral.effectiveness, 'neutral');
    assert.equal(weak.effectiveness, 'weak');
    // Raw damage is deliberately NOT comparable across different defender
    // elements: each element carries its own durability identity
    // (ELEMENT_TAKEN_MULT), so a "weak" hit into a squishy element can exceed
    // a "neutral" hit into a resilient one. The wheel's magnitude is asserted
    // on its constants below and measured in aggregate by the balance sim
    // (element-advantage matchup win rate).
    assert.ok(SHOWDOWN_ELEMENT_ADVANTAGE > 1, 'advantage amplifies');
    assert.ok(SHOWDOWN_ELEMENT_DISADVANTAGE < 1, 'disadvantage dampens');
    for (const t of [advantaged, neutral, weak]) assert.ok(t.damage > 0);
});


test('a super without a full meter downgrades to guard; with one it fires and resets', () => {
    const session = makeSession([makePet('a', { speed: 200 })], [makePet('b', { speed: 10, hp: 5000 })]);
    const denied = resolveShowdownRound(session, [
        { kind: 'super', petId: 'a', targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const deniedAction = denied.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.equal(deniedAction?.moveKind, 'guard');

    session.player[0].meter = SHOWDOWN_METER_MAX;
    session.player[0].readiness = 2;   // signatures HOLD until round 3 in battle
    const fired = resolveShowdownRound(session, [
        { kind: 'super', petId: 'a', targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const superAction = fired.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.ok(superAction);
    assert.equal(superAction.super, true);
    // The cast consumes the whole meter; the landed hit itself then starts the
    // rebuild, so "after" is the small on-hit gain — never a retained charge.
    assert.ok(superAction.meterAfter <= 10, `meter reset (got ${superAction.meterAfter})`);
    assert.ok(superAction.targets[0].damage > 0);
});

test('meter charges from both dealing and taking damage', () => {
    const session = makeSession([makePet('a', { speed: 200 })], [makePet('b', { speed: 10, hp: 5000 })]);
    resolveShowdownRound(session, attackAll(session), enemyAttackAll(session));
    assert.ok(session.player[0].meter > 0);
    assert.ok(session.enemy[0].meter > 0);
});

test('rest buys stamina back and NOTHING else — it never heals', () => {
    const session = makeSession([makePet('a')], [makePet('b', { attack: 1 })]);
    session.player[0].stamina = 5;
    session.player[0].hp = 400;
    const events = resolveShowdownRound(session, [
        { kind: 'rest', petId: 'a' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.equal(action?.moveKind, 'rest');
    assert.ok(session.player[0].stamina > 5, 'stamina came back');
    // The reference rule, and the one this used to break: HP does not regenerate in
    // combat. A resting pet on 400 HP is still on 400 HP.
    assert.equal(action?.targets[0].heal ?? 0, 0, 'rest reports no heal');
    assert.equal(session.player[0].hp, 400, 'rest restored no HP');
});



test('every jutsu kind resolves without throwing', () => {
    const kinds = [
        'damage', 'buff', 'heal', 'debuff', 'dot', 'move', 'barrier', 'movelock', 'lifesteal',
        'shield', 'absorb', 'burn', 'freeze', 'confuse', 'stun', 'crush', 'wound', 'mark',
        'slow', 'haste', 'taunt', 'push', 'pull',
    ];
    for (const kind of kinds) {
        const caster = makePet('caster', {
            speed: 200,
            jutsus: [{ name: `${kind} test`, power: 140, cooldown: 0, currentCooldown: 0, kind: kind as never }],
        });
        const session = makeSession([caster], [makePet('dummy', { speed: 10, hp: 4000 })]);
        const moveIndex = session.player[0].moves.findIndex((m) => m.kind === kind);
        const events = resolveShowdownRound(session, [
            { kind: 'move', petId: 'caster', moveIndex: moveIndex < 0 ? 1 : moveIndex, targetId: 'dummy' },
        ], [{ kind: 'rest', petId: 'dummy' }]);
        const action = events.find((e) => e.t === 'action' && e.actorId === 'caster');
        assert.ok(action, `kind ${kind} produced an action event`);
    }
});

test('a stun landed after the target already acted survives upkeep and skips its NEXT round', () => {
    // The victim outspeeds the stunner, so it acts BEFORE the stun lands in
    // round 1 — the status must survive round 1's decay (bornRound exemption)
    // and cost the victim its round-2 action.
    const stunner = makePet('stunner', {
        speed: 10,
        jutsus: [{ name: 'Skull Ring', power: 120, cooldown: 0, currentCooldown: 0, kind: 'stun' }],
    });
    const session = makeSession([stunner], [makePet('victim', { speed: 200, hp: 6000, attack: 5 })]);
    session.player[0].readiness = 1;   // control moves HOLD until round 2
    resolveShowdownRound(session, [
        { kind: 'move', petId: 'stunner', moveIndex: session.player[0].moves.findIndex((m) => m.kind === 'stun'), targetId: 'victim' },
    ], [{ kind: 'rest', petId: 'victim' }]);
    const events = resolveShowdownRound(session, [
        { kind: 'rest', petId: 'stunner' },
    ], [{ kind: 'rest', petId: 'victim' }]);
    const skip = events.find((e) => e.t === 'skip' && e.actorId === 'victim' && e.reason === 'stun');
    assert.ok(skip, 'the victim skips its round-2 action');
});

test('a stun landed before the target acts consumes its SAME-round action', () => {
    const stunner = makePet('stunner', {
        speed: 200,
        jutsus: [{ name: 'Skull Ring', power: 120, cooldown: 0, currentCooldown: 0, kind: 'stun' }],
    });
    const session = makeSession([stunner], [makePet('victim', { speed: 10, hp: 6000 })]);
    session.player[0].readiness = 1;   // control moves HOLD until round 2
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'stunner', moveIndex: session.player[0].moves.findIndex((m) => m.kind === 'stun'), targetId: 'victim' },
    ], [{ kind: 'rest', petId: 'victim' }]);
    const skip = events.find((e) => e.t === 'skip' && e.actorId === 'victim' && e.reason === 'stun');
    assert.ok(skip, 'outspeeding the victim steals its pending action');
});

test('taunt in 2v2 drags single-target hits onto the taunter', () => {
    const taunter = makePet('taunter', {
        speed: 300, hp: 6000,
        jutsus: [{ name: 'War Bark', power: 80, cooldown: 0, currentCooldown: 0, kind: 'taunt' }],
    });
    const squishy = makePet('squishy', { speed: 5, hp: 6000 });
    const session = makeSession(
        [makePet('p1', { speed: 100 }), makePet('p2', { speed: 90 })],
        [taunter, squishy], 5555, '2v2',
    );
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'p1', moveIndex: 2, targetId: 'squishy' },
        { kind: 'move', petId: 'p2', moveIndex: 2, targetId: 'squishy' },
    ], [
        { kind: 'move', petId: 'taunter', moveIndex: 1, targetId: 'p1' },
        { kind: 'rest', petId: 'squishy' },
    ]);
    const playerHits = events.filter((e): e is Extract<ShowdownEvent, { t: 'action' }> =>
        e.t === 'action' && e.actorSide === 'player' && e.moveKind === 'damage');
    assert.ok(playerHits.length >= 1);
    for (const hit of playerHits) {
        assert.equal(hit.targets[0].id, 'taunter', 'the taunter absorbed the hit');
    }
});

test('burn ticks at end of round as a dot event', () => {
    const burner = makePet('burner', {
        speed: 200,
        jutsus: [{ name: 'Ember Coat', power: 160, cooldown: 0, currentCooldown: 0, kind: 'burn' }],
    });
    const session = makeSession([burner], [makePet('victim', { speed: 10, hp: 6000 })]);
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'burner', moveIndex: session.player[0].moves.findIndex((m) => m.kind === 'burn'), targetId: 'victim' },
    ], [{ kind: 'rest', petId: 'victim' }]);
    const dot = events.find((e) => e.t === 'dot' && e.targetId === 'victim');
    assert.ok(dot, 'burn ticked in the same round upkeep');
});

test('sealShowdownPet clamps tampered stats and reserves the signature', () => {
    const forged = makePet('forged', {
        rarity: 'standard', hp: 999999, attack: 999999, defense: 999999, speed: 999999,
        jutsus: [
            { name: 'Nuke', power: 99999, cooldown: 0, currentCooldown: 0, kind: 'damage' },
            { name: 'Finisher', power: 300, cooldown: 4, currentCooldown: 0, kind: 'lifesteal', signature: true },
        ],
    });
    const sealed = sealShowdownPet(forged);
    assert.ok(sealed.maxHp <= 320 * 8);
    assert.ok(sealed.attack <= 40 * 8);
    assert.ok(sealed.moves.every((m) => m.power <= 320), 'jutsu power ceiling applied');
    assert.equal(sealed.signatureMove.name, 'Finisher');
    assert.ok(!sealed.moves.some((m) => m.name === 'Finisher'), 'signature is super-only');
    assert.equal(sealed.moves[0].name, 'Tackle', 'universal physical opener present');
});

test('moveStaminaCost bands are monotone', () => {
    assert.ok(moveStaminaCost(60) < moveStaminaCost(180));
    assert.ok(moveStaminaCost(180) < moveStaminaCost(300));
});

test('buildShowdownAiTeam returns a deterministic, scaled, distinct team', () => {
    const players = [makePet('mine', { level: 40 }), makePet('mine2', { level: 60 })];
    const teamA = buildShowdownAiTeam(players, 2, 'warrior', 424242);
    const teamB = buildShowdownAiTeam(players, 2, 'warrior', 424242);
    assert.deepEqual(teamA, teamB, 'same seed, same team');
    assert.equal(teamA.pets.length, 2);
    assert.equal(new Set(teamA.pets.map((p) => p.id)).size, 2);
    for (const pet of teamA.pets) assert.equal(pet.level, 50);
    assert.ok(teamA.teamName.length > 0);
    const champion = buildShowdownAiTeam(players, 2, 'champion', 424242);
    assert.ok(
        champion.pets.every((p) => p.rarity === 'legendary' || p.rarity === 'mythic'),
        'champion tier fields high-rarity species',
    );
});

test('AI commands are always legal for the enemy side', () => {
    const players = [makePet('mine', { level: 50 }), makePet('mine2', { level: 50 })];
    const { pets: enemyPets } = buildShowdownAiTeam(players, 2, 'champion', 777);
    const session = makeSession(players, enemyPets, 777, '2v2');
    for (let i = 0; i < 10 && !session.finished; i++) {
        const commands = chooseShowdownAiCommands(session);
        for (const c of commands) {
            assert.ok(session.enemy.some((p) => p.id === c.petId && !p.ko), 'AI commands its own living pets');
            if (c.kind === 'move') {
                const pet = session.enemy.find((p) => p.id === c.petId)!;
                assert.ok(c.moveIndex >= 0 && c.moveIndex < pet.moves.length);
                assert.ok(pet.readiness >= pet.moves[c.moveIndex].hold, 'AI never picks a held move early');
            }
            if (c.kind === 'super') {
                const pet = session.enemy.find((p) => p.id === c.petId)!;
                assert.equal(pet.meter, SHOWDOWN_METER_MAX, 'AI supers only at full meter');
            }
        }
        resolveShowdownRound(session, attackAll(session), commands);
    }
});

test('a signature in 2v2 splashes the second foe at a reduced rate', () => {
    const session = makeSession(
        [makePet('a', { speed: 300 }), makePet('a2', { speed: 5, attack: 1 })],
        [makePet('b', { speed: 4, hp: 6000, element: 'None' }), makePet('b2', { speed: 3, hp: 6000, element: 'None' })],
        777, '2v2',
    );
    session.player[0].meter = SHOWDOWN_METER_MAX;
    session.player[0].readiness = 2;   // signatures HOLD until round 3 in battle
    const events = resolveShowdownRound(session, [
        { kind: 'super', petId: 'a', targetId: 'b' },
        { kind: 'rest', petId: 'a2' },
    ], [{ kind: 'rest', petId: 'b' }, { kind: 'rest', petId: 'b2' }]);
    const superAction = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.super);
    assert.ok(superAction);
    const primary = superAction.targets.find((t) => t.id === 'b');
    const splash = superAction.targets.find((t) => t.id === 'b2');
    assert.ok(primary && primary.damage > 0);
    assert.ok(splash && splash.damage > 0, 'the second foe was splashed');
    assert.equal(splash.splash, true);
    assert.ok(splash.damage < primary.damage, 'splash is reduced-rate');
});

test('synergy is a TECHNIQUE property: the sealed partner element empowers it', () => {
    // A Fire technique's synergy partner is Wind (the element it beats — wind
    // fans the fire), sealed onto the move itself. Partner-driven, not
    // target-driven: the ally the player FIELDS is what turns it on.
    const damageWithAlly = (allyElement: string) => {
        const session = makeSession(
            [makePet('a', { speed: 300, element: 'Fire' }), makePet('ally', { speed: 5, attack: 1, element: allyElement as Pet['element'] })],
            [makePet('b', { speed: 4, hp: 6000, element: 'None' }), makePet('b2', { speed: 3, hp: 6000, element: 'None' })],
            424242, '2v2',
        );
        const move = session.player[0].moves[2];
        assert.equal(move.element, 'Fire', 'kit moves carry the pet element');
        assert.equal(move.synergyElement, 'Wind', 'Fire techniques partner with Wind');
        const events = resolveShowdownRound(session, [
            { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
            { kind: 'rest', petId: 'ally' },
        ], [{ kind: 'rest', petId: 'b' }, { kind: 'rest', petId: 'b2' }]);
        const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
        return action!.targets[0];
    };
    const withSynergy = damageWithAlly('Wind');
    const without = damageWithAlly('Water');
    assert.equal(withSynergy.synergy, true);
    assert.equal(without.synergy, undefined);
    assert.ok(withSynergy.damage > without.damage);
});

test('STAB and the neutral basic: kit moves hit harder, the jab dodges the wheel', () => {
    // Same attacker, same target: the Fire KIT move earns STAB; Tackle
    // (sealed None/physical) takes neither STAB nor the wheel — into a
    // Fire-resistant Water target it is the better tool, which is its job.
    const session = makeSession(
        [makePet('a', { speed: 300, element: 'Fire' })],
        [makePet('b', { speed: 4, hp: 9000, element: 'Water' })],
        777,
    );
    const basic = session.player[0].moves[0];
    assert.equal(basic.element, 'None', 'the universal basic is neutral');
    const kitFire = session.player[0].moves[2];
    assert.equal(kitFire.element, 'Fire');
    const hitWith = (moveIndex: number) => {
        const s = makeSession(
            [makePet('a', { speed: 300, element: 'Fire' })],
            [makePet('b', { speed: 4, hp: 9000, element: 'Water' })],
            777,
        );
        const events = resolveShowdownRound(s, [
            { kind: 'move', petId: 'a', moveIndex, targetId: 'b' },
        ], [{ kind: 'rest', petId: 'b' }]);
        const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
        return action!.targets[0];
    };
    const jab = hitWith(0);
    assert.equal(jab.effectiveness, 'neutral', 'neutral jab never reads the wheel');
    const fireIntoWater = hitWith(1);
    assert.equal(fireIntoWater.effectiveness, 'weak', 'Fire kit move is resisted by Water');
});

test('the physical/special split rides the role-derived axis', () => {
    // A sage's special axis outguns its physical one; the sealed pair proves
    // the derivation and a crush (physical) vs blast (special) both resolve.
    const sage = sealShowdownPet(makePet('s', { role: 'sage' }));
    assert.ok(sage.spAttack > sage.attack, 'sage casts harder than it swings');
    const assassin = sealShowdownPet(makePet('k', { role: 'assassin' }));
    assert.ok(assassin.spAttack < assassin.attack, 'assassin blades beat its bolts');
    const basic = sage.moves[0];
    assert.equal(basic.cls, 'physical');
    const blast = sage.moves.find((m) => m.kind === 'damage' && m !== basic);
    assert.equal(blast?.cls, 'special');
});

test('the two-condition rule: a third status evicts the oldest, pools exempt', () => {
    const session = makeSession([makePet('a')], [makePet('b', { hp: 9000 })], 12);
    const victim = session.enemy[0];
    // Shield first — board state, never counted, never evicted.
    victim.statuses.push({ kind: 'shield', rounds: 9, magnitude: 50, bornRound: 0 });
    session.round = 1; addStatus(session, victim, 'slow', 3, 10);
    session.round = 2; addStatus(session, victim, 'debuff', 3, 10);
    session.round = 3; addStatus(session, victim, 'wound', 3, 10);
    const kinds = victim.statuses.map((s) => s.kind).sort();
    assert.deepEqual(kinds, ['debuff', 'shield', 'wound'].sort(), 'oldest condition (slow) evicted, shield untouched');
});

test('status interactions: fire thaws, frost smothers', () => {
    const session = makeSession([makePet('a')], [makePet('b', { hp: 9000 })], 13);
    const victim = session.enemy[0];
    addStatus(session, victim, 'freeze', 2, 10);
    addStatus(session, victim, 'burn', 2, 10);
    assert.deepEqual(victim.statuses.map((s) => s.kind), ['burn'], 'burn removed the freeze');
    addStatus(session, victim, 'freeze', 2, 10);
    assert.deepEqual(victim.statuses.map((s) => s.kind), ['freeze'], 'freeze smothered the burn');
});

test('the turn-cap judge compares survivors first', () => {
    const session = makeSession(
        [makePet('a', { hp: 4000 }), makePet('a2', { hp: 4000 })],
        [makePet('b', { hp: 4000 }), makePet('b2', { hp: 4000 })],
        99, '2v2',
    );
    // Fast-forward to the cap with a KO'd enemy: player leads on the first rung.
    session.round = SHOWDOWN_TURN_CAP - 1;
    session.enemy[1].ko = true;
    session.enemy[1].hp = 0;
    const events = resolveShowdownRound(session, [
        { kind: 'guard', petId: 'a' }, { kind: 'guard', petId: 'a2' },
    ], [{ kind: 'guard', petId: 'b' }]);
    assert.equal(session.finished, true, 'the cap ends a standing fight');
    assert.equal(session.outcome, 'win');
    const end = events.find((e): e is Extract<ShowdownEvent, { t: 'end' }> => e.t === 'end');
    assert.equal(end?.byJudge, true);
    assert.equal(end?.judgeReason, 'pets');
});

test('judges compare HP and stamina percentages before drawing lots, independent of Speed', () => {
    const judge = (seed: number, by: 'hp' | 'stamina' | 'tie') => {
        const session = makeSession([makePet('a')], [makePet('b')], seed);
        session.round = SHOWDOWN_TURN_CAP - 1;
        const player = session.player[0], enemy = session.enemy[0];
        Object.assign(player, { hp: 960, maxHp: 1200, stamina: 70, maxStamina: 100, speed: 1 });
        Object.assign(enemy, { hp: by === 'hp' ? 1400 : 960, maxHp: by === 'hp' ? 2800 : 1200,
            stamina: by === 'stamina' ? 120 : 70, maxStamina: by === 'stamina' ? 400 : 100, speed: 300 });
        const events = resolveShowdownRound(session, [{ kind: 'guard', petId: 'a' }], [{ kind: 'guard', petId: 'b' }]);
        const end = events.find((e): e is Extract<ShowdownEvent, { t: 'end' }> => e.t === 'end');
        assert.ok(end?.byJudge);
        assert.equal(end.judgeReason, by === 'tie' ? 'speed' : by);
        if (by === 'hp') assert.ok(player.hp < enemy.hp && player.hp / player.maxHp > enemy.hp / enemy.maxHp);
        if (by === 'stamina') assert.ok(player.stamina < enemy.stamina && player.stamina / player.maxStamina > enemy.stamina / enemy.maxStamina);
        return end.outcome;
    };
    assert.equal(judge(33, 'hp'), 'win');
    assert.equal(judge(33, 'stamina'), 'win');
    const draws = new Set<string>();
    for (let seed = 1; seed < 32; seed++) {
        const first = judge(seed, 'tie');
        assert.equal(judge(seed, 'tie'), first, 'a replay keeps the result');
        draws.add(first);
    }
    assert.deepEqual([...draws].sort(), ['loss', 'win']);
});

test('a journey trainer seals six, and every other fight keeps its cap of five', () => {
    const seal = (journeyPartySize: 6 | undefined, rewardEligible: boolean) => {
        const team = (side: string) => Array.from({ length: 7 }, (_, i) => makePet(side + i));
        return createShowdownSession({ sessionId: 'six', playerName: 'Tester', format: '2v2', tier: 'warrior', seed: 6,
            playerPets: team('p'), enemyPets: team('e'), enemyTeamName: 'Foes', journeyPartySize, rewardEligible });
    };
    const journey = seal(6, false);
    assert.deepEqual(journey.enemy.map((p) => [p.id, p.benched]),
        [['e0', false], ['e1', false], ['e2', true], ['e3', true], ['e4', true], ['e5', true]]);
    assert.equal(journey.player.length, 6);
    for (const usual of [seal(undefined, false), seal(undefined, true), seal(6, true)]) {
        assert.deepEqual([usual.player.length, usual.enemy.length], [5, 5]);
    }
});

test('the state view carries NO turn-order projection (owner ruling)', () => {
    // Who acts first is learned by watching a round. A projection on the wire
    // is exactly the spoiler the ruling removed — pin its absence so it cannot
    // quietly return as a "helpful" field.
    const session = makeSession([makePet('a')], [makePet('b')], 1);
    const view = showdownStateView(session) as unknown as Record<string, unknown>;
    assert.equal('nextOrder' in view, false);
});

function makeBenchSession(seed = 999): ShowdownSession {
    // 1v1 format with a bench: 'lead' fields, 'reserve' waits.
    const session = makeSession([makePet('lead', { speed: 50 })], [makePet('foe', { speed: 40, hp: 6000 })], seed, '1v1');
    const reserve = { ...session.player[0], id: 'reserve', name: 'reserve', benched: true, element: 'Water' as const };
    session.player.push(JSON.parse(JSON.stringify(reserve)));
    return session;
}

test('a switch swaps field and bench before any attack lands', () => {
    const session = makeBenchSession();
    const events = resolveShowdownRound(session, [
        { kind: 'switch', petId: 'lead', benchPetId: 'reserve' },
    ], [
        // The foe aims at the DEPARTING lead — the hit must land on the
        // incoming reserve instead (the prediction layer).
        { kind: 'move', petId: 'foe', moveIndex: 2, targetId: 'lead' },
    ]);
    const switchEvent = events.find((e): e is Extract<ShowdownEvent, { t: 'switch' }> => e.t === 'switch');
    assert.ok(switchEvent);
    assert.equal(switchEvent.outId, 'lead');
    assert.equal(switchEvent.inId, 'reserve');
    assert.equal(switchEvent.reinforcement, false);
    assert.equal(session.player.find((p) => p.id === 'lead')!.benched, true);
    assert.equal(session.player.find((p) => p.id === 'reserve')!.benched, false);
    // Neither switcher acted; the foe's attack retargeted the incoming pet.
    const leadActions = events.filter((e) => e.t === 'action' && e.actorId === 'lead');
    assert.equal(leadActions.length, 0, 'the switched-out pet forfeited its action');
    const foeHit = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'foe');
    assert.ok(foeHit);
    assert.equal(foeHit.targets[0].id, 'reserve', 'the attack landed on the incoming pet');
});

test('a KO with reserves triggers a reinforcement instead of a loss', () => {
    const session = makeBenchSession(1234);
    session.player[0].hp = 1;   // the lead dies to the first hit
    const events = resolveShowdownRound(session, [
        { kind: 'rest', petId: 'lead' },
    ], [
        { kind: 'move', petId: 'foe', moveIndex: 2, targetId: 'lead' },
    ]);
    assert.equal(session.finished, false, 'the bench keeps the battle alive');
    const reinforcement = events.find((e): e is Extract<ShowdownEvent, { t: 'switch' }> => e.t === 'switch' && e.reinforcement);
    assert.ok(reinforcement, 'the reserve walked in at round end');
    assert.equal(reinforcement.inId, 'reserve');
    assert.equal(session.player.find((p) => p.id === 'reserve')!.benched, false);
});

test('the whole team must fall before the side loses', () => {
    const session = makeBenchSession(777);
    session.player[0].hp = 1;
    session.player[1].hp = 1;
    let rounds = 0;
    while (!session.finished && rounds < 6) {
        rounds += 1;
        const fieldPet = session.player.find((p) => !p.ko && !p.benched);
        resolveShowdownRound(session, fieldPet ? [{ kind: 'rest', petId: fieldPet.id }] : [], [
            { kind: 'move', petId: 'foe', moveIndex: 2, targetId: fieldPet?.id ?? '' },
        ]);
    }
    assert.equal(session.finished, true);
    assert.equal(session.outcome, 'loss');
    assert.ok(rounds >= 2, 'took at least two rounds to fell both team members');
});

test('bench statuses are frozen — a burn cannot be waited out from the bench', () => {
    const burner = makePet('burner', {
        speed: 200,
        jutsus: [{ name: 'Ember Coat', power: 160, cooldown: 0, currentCooldown: 0, kind: 'burn' }],
    });
    const session = makeSession([burner], [makePet('victim', { speed: 10, hp: 6000 })], 55, '1v1');
    const reserve = JSON.parse(JSON.stringify({ ...session.enemy[0], id: 'reserve2', name: 'reserve2', benched: true }));
    session.enemy.push(reserve);
    // Round 1: burn the victim.
    resolveShowdownRound(session, [
        { kind: 'move', petId: 'burner', moveIndex: session.player[0].moves.findIndex((m) => m.kind === 'burn'), targetId: 'victim' },
    ], [{ kind: 'rest', petId: 'victim' }]);
    const burnRounds = session.enemy[0].statuses.find((s) => s.kind === 'burn')?.rounds ?? 0;
    assert.ok(burnRounds > 0, 'victim is burning');
    // Round 2: victim switches out — benched, the burn must neither tick nor decay.
    const hpAtSwitch = session.enemy[0].hp;
    resolveShowdownRound(session, [
        { kind: 'rest', petId: 'burner' },
    ], [{ kind: 'switch', petId: 'victim', benchPetId: 'reserve2' }]);
    const victim = session.enemy.find((p) => p.id === 'victim')!;
    assert.equal(victim.benched, true);
    assert.equal(victim.hp, hpAtSwitch, 'no dot tick on the bench');
    assert.equal(victim.statuses.find((s) => s.kind === 'burn')?.rounds, burnRounds, 'no decay on the bench');
});

test('move priority reorders the round: a guard outruns a faster attacker', () => {
    // 'slowpoke' (speed 20) guards; 'speedy' (speed 90) attacks. Guard's 1.5x
    // priority beats 90 x 1.0 only if 20*1.5 > ... it does not — so use a
    // closer pair: guard at speed 70 (105 effective) vs attack at speed 90.
    const session = makeSession(
        [makePet('guardian', { speed: 70 })],
        [makePet('speedy', { speed: 90, hp: 6000 })],
        321,
    );
    const events = resolveShowdownRound(session, [
        { kind: 'guard', petId: 'guardian' },
    ], [
        { kind: 'move', petId: 'speedy', moveIndex: 2, targetId: 'guardian' },
    ]);
    const actions = events.filter((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action');
    assert.equal(actions[0].actorId, 'guardian', 'the guard resolved first despite lower speed');
    assert.equal(actions[1].targets[0].guarded, true, 'so the attack landed on a raised guard');
});

test('heavy moves HOLD: unusable on round one, live after the hold elapses', () => {
    const nuker = makePet('nuker', {
        speed: 200,
        jutsus: [{ name: 'Cataclysm', power: 300, cooldown: 3, currentCooldown: 0, kind: 'damage' }],
    });
    const session = makeSession([nuker], [makePet('wall', { speed: 10, hp: 9000, attack: 1 })]);
    const nukeIndex = session.player[0].moves.findIndex((m) => m.hold > 0);
    assert.ok(nukeIndex >= 0, 'the 300-power move carries a hold');
    const round1 = resolveShowdownRound(session, [
        { kind: 'move', petId: 'nuker', moveIndex: nukeIndex, targetId: 'wall' },
    ], [{ kind: 'rest', petId: 'wall' }]);
    const round1Action = round1.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'nuker');
    assert.equal(round1Action?.moveKind, 'guard', 'held move downgraded to guard on round 1');
    const round2 = resolveShowdownRound(session, [
        { kind: 'move', petId: 'nuker', moveIndex: nukeIndex, targetId: 'wall' },
    ], [{ kind: 'rest', petId: 'wall' }]);
    const round2Action = round2.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'nuker');
    assert.equal(round2Action?.moveName, 'Cataclysm', 'the haymaker fires once the hold elapses');
    assert.ok((round2Action?.targets[0]?.damage ?? 0) > 0);
});

test('kit overrides replace a broken catalog kit at seal time', () => {
    const oniHound = makePet('hound', {
        rarity: 'mythic',
        templateId: 'mythic-4',
        jutsus: [{ name: 'Weak Old Move', power: 95, cooldown: 3, currentCooldown: 0, kind: 'dot' }],
    });
    const sealed = sealShowdownPet(oniHound);
    assert.ok(!sealed.moves.some((m) => m.name === 'Weak Old Move'), 'old kit replaced');
    assert.ok(sealed.moves.some((m) => m.name === 'Abyssal Rend'), 'override kit applied');
    assert.equal(sealed.signatureMove.name, 'Oni Gate Requiem');
});

test('traits carry in-combat effects: Battleborn starts charged, Aggressive hits harder', () => {
    const battleborn = sealShowdownPet(makePet('bb', { trait: 'Battleborn' }));
    assert.equal(battleborn.meter, 25, 'Battleborn enters with meter');
    const hitWith = (trait?: Pet['trait']) => {
        const session = makeSession(
            [makePet('a', { speed: 200, element: 'None', ...(trait ? { trait } : {}) })],
            [makePet('b', { speed: 10, element: 'None', hp: 6000 })],
            777,
        );
        const events = resolveShowdownRound(session, [
            { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
        ], [{ kind: 'rest', petId: 'b' }]);
        const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
        return action!.targets[0].damage;
    };
    assert.ok(hitWith('Aggressive') > hitWith(), 'Aggressive outdamages traitless on the same seed');
});

test('PvP gear applies: stat mods, start shield, and execute proc', () => {
    // Aegis Pendant: battle opens with a 25%-max-hp shield.
    const aegis = makePet('aegis', { loadout: { pvp: 'pvp-aegis-pendant' } });
    const session = makeSession([aegis], [makePet('foe', { speed: 10, hp: 6000 })]);
    const sealed = session.player[0];
    assert.equal(sealed.gear?.name, 'Aegis Pendant');
    const shield = sealed.statuses.find((s) => s.kind === 'shield');
    assert.ok(shield && shield.magnitude === Math.round(sealed.maxHp * 0.25), 'start shield raised');

    // Spiked War Harness: +15% attack on the sealed stats.
    const bare = sealShowdownPet(makePet('bare', {}));
    const harness = sealShowdownPet(makePet('bare', { loadout: { pvp: 'pvp-spiked-war-harness' } }));
    assert.ok(harness.attack > bare.attack, 'gear attack bonus survived sealing');

    // Executioner's Talon: bonus damage below 40% hp.
    const talonHit = (gearId?: string) => {
        const s = makeSession(
            [makePet('t', { speed: 200, element: 'None', ...(gearId ? { loadout: { pvp: gearId } } : {}) })],
            [makePet('lowfoe', { speed: 10, element: 'None', hp: 6000 })],
            4242,
        );
        s.enemy[0].hp = Math.round(s.enemy[0].maxHp * 0.3);   // below the 40% line
        const events = resolveShowdownRound(s, [
            { kind: 'move', petId: 't', moveIndex: 2, targetId: 'lowfoe' },
        ], [{ kind: 'rest', petId: 'lowfoe' }]);
        const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 't');
        return action!.targets[0].damage;
    };
    assert.ok(talonHit('pvp-executioners-talon') > talonHit(), 'execute proc fired below the line');
});

test('catalog species keep their AUTHORED signature name and a full kit', () => {
    // _catalog.ts authors the signature LAST, so an early slice(0,5) used to
    // drop it for 87 of 140 species and replace a named finisher with a
    // generic "<Element> Overdrive".
    const tpl = PET_CATALOG['rare-0'] as unknown as Pet;
    const sealed = sealShowdownPet({ ...tpl, templateId: 'rare-0' });
    const authored = (tpl.jutsus ?? []).find((j) => j.signature);
    assert.ok(authored, 'fixture has an authored signature');
    assert.equal(sealed.signatureMove.name, authored.name, 'authored name survives sealing');
    assert.ok(sealed.moves.length >= 4, `kit kept its slots (got ${sealed.moves.length})`);
    // The 'move' (mobility) kind is filtered BEFORE the slice, so a real
    // element move is never displaced by it.
    assert.ok(!sealed.moves.some((m) => m.kind === 'move'), 'mobility filtered out of the kit');
});

test('prototype-key identity strings cannot crash or produce a NaN pet', () => {
    // 'constructor'/'__proto__' resolve to inherited Object.prototype members
    // on a bare table read — non-nullish, non-numeric — which propagated NaN
    // into hp and made `hp <= 0` unreachable (an unkillable pet).
    const hostile = makePet('constructor', {
        role: 'constructor' as Pet['role'],
        element: 'valueOf' as Pet['element'],
        trait: '__proto__' as Pet['trait'],
        templateId: 'constructor',
    });
    const sealed = sealShowdownPet(hostile);
    assert.equal(sealed.role, 'defender', 'unknown role falls back');
    assert.equal(sealed.element, 'None', 'unknown element falls back');
    assert.equal(sealed.trait, undefined, 'unknown trait is dropped');
    assert.ok(Number.isFinite(sealed.meter) && Number.isFinite(sealed.maxHp));

    const session = makeSession([hostile], [makePet('foe', { speed: 5 })], 4242);
    for (let i = 0; i < 20 && !session.finished; i++) {
        resolveShowdownRound(session, attackAll(session), enemyAttackAll(session));
    }
    for (const pet of [...session.player, ...session.enemy]) {
        assert.ok(Number.isFinite(pet.hp), `${pet.id} kept finite hp`);
    }
    assert.equal(session.finished, true, 'the fight still resolves');
});

test('an under-charged super cannot buy guard-tier turn priority', () => {
    // Sanitizing twice (sort, then act) let a super at meter 82-99 sanitize to
    // `guard` for the ORDER — buying the 1.5x guard slot — then top its meter
    // up from damage taken and fire early, ahead of real Guards.
    const session = makeSession(
        [makePet('mine', { speed: 40 })],
        [makePet('fast', { speed: 200, hp: 6000 })],
        31337,
    );
    session.player[0].meter = 90;   // NOT full — the super must be refused
    session.player[0].readiness = 2;
    const events = resolveShowdownRound(session, [
        { kind: 'super', petId: 'mine', targetId: 'fast' },
    ], [{ kind: 'move', petId: 'fast', moveIndex: 2, targetId: 'mine' }]);
    const mine = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'mine');
    assert.equal(mine?.moveKind, 'guard', 'the refused super became a guard');
    assert.equal(mine?.super, false, 'and never fired as a super');
});

test('every known move kind has a KIND_FX entry and a stable stored status', () => {
    for (const kind of ['damage', 'buff', 'heal', 'debuff', 'dot', 'move', 'barrier', 'movelock',
        'lifesteal', 'shield', 'absorb', 'burn', 'freeze', 'confuse', 'stun', 'crush', 'wound',
        'mark', 'slow', 'haste', 'taunt', 'push', 'pull', 'weather', 'protect']) {
        assert.ok(KIND_FX[kind], `KIND_FX covers ${kind}`);
        assert.ok(moveEffectText(kind, 120).length > 0, `${kind} has effect text`);
    }
    // The renames the AI must agree with. These are FLAVOUR aliases: the
    // catalog names one effect several ways and the engine normalizes them, so
    // a "barrier" and an "absorb" really are the same shield.
    assert.equal(storedStatusKind('barrier'), 'shield');
    assert.equal(storedStatusKind('absorb'), 'shield');
    assert.equal(storedStatusKind('dot'), 'burn');
    assert.equal(storedStatusKind('move'), 'haste');
    // `movelock` is NOT one of them any more. It aliased to `slow` — identical
    // power, duration and blurb — which made a root an unrecognizable duplicate
    // of a move the game already had. It is now its own trap status.
    assert.equal(storedStatusKind('movelock'), 'movelock');
    assert.equal(storedStatusKind('taunt', '2v2', 2), 'taunt');
    assert.equal(storedStatusKind('taunt', '1v1', 1), 'tauntGuard');
});

test('utility move descriptions state the actual weather and ward rules', () => {
    assert.match(moveEffectText('weather', 70, 'Fire'), /Fire damage \+18%; Water damage -12% for 8 rounds/);
    assert.match(moveEffectText('barrier', 100), /105 damage for up to 2 rounds/);
    assert.match(moveEffectText('protect', 90), /Fails if used in consecutive rounds/);
    assert.match(moveEffectText('protect', 90), /Fails if used in consecutive rounds/);
    assert.match(moveEffectText('push', 90), /no reserve.*loses stamina/i);
    assert.match(moveEffectText('push', 90), /Direct damage: 62% of a normal hit/);
});

test('new signature shield tooltips match both ordinary and mastered shield amounts', () => {
    for (const mastered of [false, true]) {
        const player = { ...structuredClone(PET_CATALOG['standard-0']), id: 'caster', templateId: 'standard-0', level: mastered ? 75 : 50 } as Pet;
        const enemy = { ...structuredClone(PET_CATALOG['standard-1']), id: 'foe', templateId: 'standard-1', level: 50 } as Pet;
        const session = createShowdownSession({ sessionId: 'shield-text', playerName: 'Tester', enemyTeamName: 'Foes',
            playerPets: [player], enemyPets: [enemy], rulesetVersion: 'progression-v3', format: '1v1', tier: 'warrior', seed: 42, rewardEligible: false });
        const caster = session.player[0];
        caster.signatureMove = { ...caster.signatureMove, kind: 'shield', power: 100, hold: 0, upgrade: mastered ? 'signature-mastery' : undefined };
        caster.meter = SHOWDOWN_METER_MAX;
        caster.readiness = 3;
        const signature = showdownStateView(session).player[0].moves.find(move => move.signature)!;
        const percent = Number(signature.effect.match(mastered ? /Final Art shields (\d+)%/ : /Absorbs ([\d.]+)%/)?.[1]);
        assert.equal(percent, mastered ? 25 : 22.5);
        resolveShowdownRound(session, [{ kind: 'super', petId: 'caster', targetId: 'caster' }], [{ kind: 'rest', petId: 'foe' }]);
        assert.equal(caster.statuses.find(status => status.kind === 'shield')?.magnitude, Math.round(caster.maxHp * percent / 100));
    }
});

test('a self-buff is stored on the ACTOR under its renamed kind', () => {
    // The AI checked target.statuses for the RAW kind, so its "already
    // applied" penalty never fired and barrier became 24.8% of its commands.
    const caster = makePet('caster', {
        speed: 200,
        jutsus: [{ name: 'Iron Brace', power: 140, cooldown: 0, currentCooldown: 0, kind: 'barrier' }],
    });
    const session = makeSession([caster], [makePet('foe', { speed: 5, hp: 6000 })]);
    resolveShowdownRound(session, [
        { kind: 'move', petId: 'caster', moveIndex: 1, targetId: 'foe' },
    ], [{ kind: 'rest', petId: 'foe' }]);
    assert.ok(session.player[0].statuses.some((s) => s.kind === 'shield'), 'stored as shield on the caster');
    assert.ok(!session.enemy[0].statuses.some((s) => s.kind === 'barrier'), 'never lands on the target');
});


test('the view exposes the fields the HUD needs', () => {
    const session = makeSession([makePet('a')], [makePet('b')]);
    session.player[0].winded = true;
    const view = showdownStateView(session);
    const pet = view.player[0];
    assert.ok(pet.speed > 0, 'effective speed published');
    assert.equal(pet.skipsNextAction, true, 'winded reads as a lost action');
    assert.equal(pet.canSwitchOut, false, 'overdraft-winded pets cannot rotate away');
    assert.ok(pet.moves.every((m) => typeof m.effect === 'string' && m.effect.length > 0), 'every move has effect text');
});

test('a full AI-vs-AI style fight completes inside the round cap with a winner', () => {
    for (const seed of [1, 7, 12345, 98765, 2024]) {
        const players = [makePet('mine', { level: 45 }), makePet('mine2', { level: 45, element: 'Water' })];
        const { pets: enemyPets } = buildShowdownAiTeam(players, 2, 'warrior', seed);
        const session = makeSession(players, enemyPets, seed, '2v2');
        for (let i = 0; i < 40 && !session.finished; i++) {
            resolveShowdownRound(session, attackAll(session), chooseShowdownAiCommands(session));
        }
        assert.equal(session.finished, true, `seed ${seed} finished`);
        assert.ok(session.outcome === 'win' || session.outcome === 'loss', `seed ${seed} has a winner`);
    }
});

test('every kit is a real stamina ladder: a spammable jab, mid techniques, and one haymaker', () => {
    const session = makeSession([makePet('a')], [makePet('b')]);
    const pet = session.player[0];
    const jab = pet.moves[0];
    const heavy = pet.moves.find((m) => m.hold > 0 && m.kind === 'damage');
    const mid = pet.moves.find((m) => m !== jab && m !== heavy && m.power > 0);
    assert.ok(heavy, 'the kit has a haymaker');
    assert.ok(mid, 'the kit has a mid-tier technique');

    // The ladder must actually be a ladder — the failure this guards is the one
    // measured across the whole catalog before the reprice: 83% of every kit
    // move cost the same 14-18, so the biggest hit was also the cheapest tier.
    assert.ok(jab.cost < mid.cost, `jab ${jab.cost} < mid ${mid.cost}`);
    assert.ok(mid.cost < heavy.cost, `mid ${mid.cost} < heavy ${heavy.cost}`);
    assert.ok(heavy.power > mid.power, 'the haymaker hits hardest');

    // The jab is sustainable forever; the haymaker is a real commitment.
    const regen = Math.round(pet.maxStamina * SHOWDOWN_STAMINA_REGEN_PCT) + SHOWDOWN_STAMINA_REGEN_FLAT;
    assert.ok(jab.cost <= regen * 1.6, `the jab (${jab.cost}) stays near the ${regen}/round regen`);
    assert.ok(heavy.cost > pet.maxStamina * 0.35, `the haymaker (${heavy.cost}) costs a real slice of ${pet.maxStamina}`);

    // Flat damage-per-stamina between jab and mid — an expensive technique is
    // never MORE efficient — and the haymaker is deliberately the worst rate,
    // because what it sells is tempo, not value.
    const rate = (m: { power: number; cost: number }) => m.power / m.cost;
    assert.ok(Math.abs(rate(jab) - rate(mid)) / rate(mid) < 0.25, 'jab and mid trade at a similar rate');
    assert.ok(rate(heavy) < rate(mid), 'the haymaker is the least efficient move in the kit');

    // It swings last and cannot open the fight.
    assert.ok(heavy.priority < mid.priority, 'the haymaker swings late');
    assert.equal(heavy.hold, SHOWDOWN_HOLD_HEAVY, 'the haymaker holds a round');
});

test('the universal basic is never promoted — every pet can attack on round one', () => {
    // The Water starter line (barrier + heal kits, no damage-family move) had
    // its Tackle promoted: hold 1, 22 EN, swings last. A starter opened
    // every battle with no attack available at all.
    let checked = 0;
    for (const tpl of Object.values(PET_CATALOG)) {
        const pet = { ...(tpl as unknown as Pet), id: String(tpl.id), templateId: String(tpl.id), level: 50 };
        const session = makeSession([pet], [pet]);
        const basic = session.player[0].moves[0];
        assert.equal(basic.hold, 0, `${tpl.name}: the basic must be castable on round one`);
        assert.ok(basic.power > 0, `${tpl.name}: the basic must be an attack`);
        checked++;
    }
    assert.ok(checked > 100, `swept the catalog (${checked} species)`);
});

// ─── Battle consumables ──────────────────────────────────────────────────────
// The reactive one-use items sold in the Shop. Every one of them was inert in
// Showdown: the engine never read loadout.consumable, so a 960-1,600 ryo
// purchase the Pet Yard advertises for 1v1 and 2v2 simply did nothing here.

type ConsumableEvent = Extract<ShowdownEvent, { t: 'consumable' }>;

const consumableEvents = (events: ShowdownEvent[]): ConsumableEvent[] =>
    events.filter((e): e is ConsumableEvent => e.t === 'consumable');

/** One round of 'a' (fast) hitting 'b' (slow, item-carrying) with Ember Jab. */
function jabRound(consumableId: string, tune: (session: ShowdownSession) => void = () => undefined, seed = 4242) {
    const session = makeSession(
        [makePet('a', { speed: 200, element: 'None', attack: 300 })],
        [makePet('b', {
            speed: 10, element: 'None', hp: 4000, attack: 1,
            ...(consumableId ? { loadout: { consumable: consumableId } } : {}),
        })],
        seed,
    );
    tune(session);
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    return { session, events, action: action!, fired: consumableEvents(events) };
}

test('a dodge charge negates the whole attack and scripts its own beat', () => {
    const { session, action, fired } = jabRound('consum-phantom-charm');
    assert.equal(action.targets.length, 0, 'a dodged blow produces no target entry at all');
    assert.equal(session.enemy[0].hp, session.enemy[0].maxHp, 'the victim took nothing');
    assert.equal(fired.length, 1);
    assert.equal(fired[0].effect, 'dodge');
    assert.equal(fired[0].petId, 'b');
    assert.equal(fired[0].itemName, 'Phantom Charm');
});

test('a mitigate charge halves one blow', () => {
    const open = jabRound('').action.targets[0].damage;
    const { action, fired } = jabRound('consum-smoke-pellet');
    const softened = action.targets[0].damage;
    assert.equal(fired[0]?.effect, 'mitigate');
    assert.ok(softened < open, `softened ${softened} < open ${open}`);
    assert.ok(Math.abs(softened - open * 0.5) <= 1, 'Smoke Pellet is the advertised 50% off');
});

test('an endure charge survives a lethal blow at 1 HP', () => {
    const { session, fired } = jabRound('consum-second-wind', (s) => { s.enemy[0].hp = 40; });
    assert.equal(session.enemy[0].ko, false, 'the blow did not finish it');
    assert.equal(session.enemy[0].hp, 1);
    assert.ok(fired.some((e) => e.effect === 'endure'));
});

test('a thorns charge reflects a slice of the blow back at the attacker', () => {
    const { session, fired } = jabRound('consum-thornmail-oil');
    const reflect = fired.find((e) => e.effect === 'thorns');
    assert.ok(reflect, 'the reflect scripted a beat');
    assert.equal(reflect.targetId, 'a', 'the damage lands on the ATTACKER, not the wearer');
    assert.ok(reflect.damage > 0);
    assert.ok(session.player[0].hp < session.player[0].maxHp, 'the attacker actually bled');
});

test('a lifeline charge heals the first drop under the threshold', () => {
    const { session, fired } = jabRound('consum-lifeline-elixir', (s) => {
        s.enemy[0].hp = Math.round(s.enemy[0].maxHp * 0.4);   // just above the 35% line
    });
    const lifeline = fired.find((e) => e.effect === 'lifeline');
    assert.ok(lifeline, 'crossing the line pulled the pet back up');
    assert.ok(lifeline.heal > 0);
    assert.ok(session.enemy[0].hp / session.enemy[0].maxHp > 0.35, 'and it landed back above the line');
});

test('a cleanse charge purges the poisons and refuses the control effect that triggered it', () => {
    const stunner = makePet('stunner', {
        speed: 200, attack: 200,
        jutsus: [{ name: 'Skull Ring', power: 120, cooldown: 0, currentCooldown: 0, kind: 'stun' }],
    });
    const session = makeSession(
        [stunner],
        [makePet('victim', { speed: 10, hp: 6000, loadout: { consumable: 'consum-cleansing-incense' } })],
    );
    session.player[0].readiness = 1;   // control moves HOLD until round 2
    session.enemy[0].statuses.push({ kind: 'burn', rounds: 3, magnitude: 30, bornRound: 0 });
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'stunner', moveIndex: session.player[0].moves.findIndex((m) => m.kind === 'stun'), targetId: 'victim' },
    ], [{ kind: 'rest', petId: 'victim' }]);
    assert.ok(consumableEvents(events).some((e) => e.effect === 'cleanse'));
    const kinds = session.enemy[0].statuses.map((s) => s.kind);
    assert.ok(!kinds.includes('stun'), 'the incoming stun never landed');
    assert.ok(!kinds.includes('burn'), 'and the burn already on the pet was purged');
});

test('every charge is single-use — the second blow gets nothing', () => {
    const session = makeSession(
        [makePet('a', { speed: 200, element: 'None', attack: 300 })],
        [makePet('b', {
            speed: 10, element: 'None', hp: 8000, attack: 1,
            loadout: { consumable: 'consum-phantom-charm' },
        })],
        606,
    );
    const swing = () => resolveShowdownRound(session, [
        { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const first = swing();
    assert.equal(consumableEvents(first).length, 1, 'the charge answered the first blow');
    const second = swing();
    assert.equal(consumableEvents(second).length, 0, 'and had nothing left for the second');
    const landed = second.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.ok((landed?.targets[0]?.damage ?? 0) > 0, 'so the second blow lands in full');
    assert.equal(session.enemy[0].consumable?.dodge, 0, 'the charge is spent down, not re-read from the loadout');
});

test('practice fires the charge but never burns the item; an eligible fight burns it', () => {
    const carrier = () => makePet('a', {
        speed: 200, attack: 300, loadout: { consumable: 'consum-second-wind' },
    });
    const practice = makeSession([carrier()], [makePet('b', { speed: 10 })], 7, '1v1', false);
    assert.deepEqual(showdownConsumableSpends(practice), [],
        'a mode that pays nothing must not eat a 1,600 ryo item');
    assert.equal(practice.player[0].consumable?.endure, 1, 'the charge is still loaded and will fire');

    const eligible = makeSession([carrier()], [makePet('b', { speed: 10 })], 7, '1v1', true);
    assert.deepEqual(showdownConsumableSpends(eligible), [{ petId: 'a', consumableId: 'consum-second-wind' }],
        'a fight that pays commits the item for the endpoint to strike from the save');
    assert.equal(eligible.player[0].consumable?.endure, 1, 'and the charge fires there too');

    // The wire says which of the two it was, so the client can credit or spare.
    const spentFlag = (session: ShowdownSession) => {
        session.player[0].hp = 40;
        const events = resolveShowdownRound(session, [
            { kind: 'rest', petId: 'a' },
        ], [{ kind: 'move', petId: 'b', moveIndex: 2, targetId: 'a' }]);
        return consumableEvents(events).find((e) => e.effect === 'endure')?.spent;
    };
    assert.equal(spentFlag(makeSession([carrier()], [makePet('b', { speed: 10, attack: 400 })], 11, '1v1', false)), false);
    assert.equal(spentFlag(makeSession([carrier()], [makePet('b', { speed: 10, attack: 400 })], 11, '1v1', true)), true);
});

test('the AI build ladder is legible: scrapper bare, warrior a trait, champion trait AND gear', () => {
    const players = [makePet('mine', { level: 50 }), makePet('mine2', { level: 50 })];
    const scrapper = buildShowdownAiTeam(players, 2, 'scrapper', 8080);
    const warrior = buildShowdownAiTeam(players, 2, 'warrior', 8080);
    const champion = buildShowdownAiTeam(players, 2, 'champion', 8080);

    // A catalog template may ship its own trait, so "bare" has to mean the
    // build STRIPS it — not merely that nothing was added.
    for (const pet of scrapper.pets) {
        assert.equal(pet.trait, undefined, 'a scrapper teaches the base game and nothing else');
        assert.equal(pet.loadout?.pvp, undefined);
    }
    for (const pet of warrior.pets) {
        assert.ok(pet.trait, 'a warrior carries a trait');
        assert.equal(pet.loadout?.pvp, undefined, 'but no gear yet');
    }
    for (const pet of champion.pets) {
        assert.ok(pet.trait, 'a champion carries a trait');
        assert.ok(pet.loadout?.pvp, 'and PvP gear on top');
    }

    // Both layers must survive sealing, or the ladder is decorative.
    const sealed = sealShowdownPet(champion.pets[0]);
    assert.ok(sealed.trait, 'the engine recognized the trait it was handed');
    assert.ok(sealed.gear?.name, 'and the gear resolved to a real proc set');

    // Seeded, never Math.random: the same seed rebuilds the same opponent.
    assert.deepEqual(buildShowdownAiTeam(players, 2, 'champion', 8080), champion);
});

test('an overdraft onto a SHIELD reports what was dealt, not what was rolled', () => {
    const session = makeSession([makePet('a', { speed: 200 })], [makePet('b', { speed: 10, attack: 1, hp: 6000 })]);
    const actor = session.player[0];
    // A big shield pool: the overdraft chip should be fully soaked.
    actor.statuses = [{ kind: 'shield', rounds: 3, magnitude: 500, bornRound: session.round }];
    const hpBefore = actor.hp;
    actor.stamina = 2;   // guarantees a deficit on any real move
    const events = resolveShowdownRound(session, [
        { kind: 'move', petId: 'a', moveIndex: 2, targetId: 'b' },
    ], [{ kind: 'rest', petId: 'b' }]);
    const action = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'a');
    assert.ok(action);
    assert.equal(action.overexerted, true, 'it did overdraft');
    // The shield ate it, so the actor lost no HP — and the wire must agree.
    assert.equal(actor.hp, hpBefore, 'the shield absorbed the chip');
    assert.equal(action.overexertDamage ?? 0, 0,
        'the event reports the DEALT chip (0), not the rolled figure the client would subtract off the HP bar');

    // And with no shield the chip is reported in full, so the fix did not
    // simply zero the field.
    const bare = makeSession([makePet('c', { speed: 200 })], [makePet('d', { speed: 10, attack: 1, hp: 6000 })]);
    bare.player[0].stamina = 2;
    const bareEvents = resolveShowdownRound(bare, [
        { kind: 'move', petId: 'c', moveIndex: 2, targetId: 'd' },
    ], [{ kind: 'rest', petId: 'd' }]);
    const bareAction = bareEvents.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'c');
    assert.ok((bareAction?.overexertDamage ?? 0) > 0, 'an unshielded overdraft still bleeds');
});

/* ── The variety pass: weather + protect (round 44) ─────────────────────── */

test('every sealed pet fields a derived utility technique', () => {
    // The catalog is damage-heavy (159 damage moves against 25 debuffs and a
    // single absorb across 145 species), so variety is DERIVED at seal rather
    // than by editing kits the arena/Hollow Gate/war modes also read.
    for (const [role, wanted] of [
        ['defender', 'protect'],
        ['sage', 'weather'],
        ['assassin', 'buff'],
        ['tracker', 'debuff'],
    ] as const) {
        const sealed = sealShowdownPet(makePet('u', { role, rarity: 'standard' }));
        assert.ok(
            sealed.moves.some((m) => m.kind === wanted),
            `a standard ${role} should field a ${wanted} technique`,
        );
    }
    // Rarity graduates the family rather than only inflating numbers — a
    // legendary assassin gets a mark instead of a basic buff.
    const legendaryAssassin = sealShowdownPet(makePet('v', { role: 'assassin', rarity: 'legendary' }));
    assert.ok(legendaryAssassin.moves.some((m) => m.kind === 'mark'), 'a legendary assassin gets the upgraded mark');
});

test('all catalog loadouts have Tackle, one tactical move, two elemental attacks, and a separate ultimate', () => {
    const tacticalKinds = new Set(['buff', 'heal', 'debuff', 'mark', 'slow', 'barrier', 'shield', 'absorb', 'weather', 'protect', 'haste', 'taunt']);
    for (const [id, template] of Object.entries(PET_CATALOG)) {
        const sealed = sealShowdownPet({ ...template, templateId: id } as unknown as Pet);
        assert.equal(sealed.moves.length, 4, `${template.name}: exactly four regular moves`);
        assert.deepEqual(sealed.moves.map((move) => move.cls), ['physical', 'status', 'special', 'special'], `${template.name}: class layout`);
        assert.deepEqual(sealed.moves.map((move) => move.element), ['None', sealed.element, sealed.element, sealed.element], `${template.name}: only Tackle is neutral`);
        assert.equal(sealed.moves[0].name, 'Tackle', `${template.name}: cheap physical opener is first`);
        assert.equal(sealed.moves[0].cost, SHOWDOWN_COST_BASIC, `${template.name}: Tackle stays cheap`);
        assert.ok(tacticalKinds.has(sealed.moves[1].kind), `${template.name}: one tactical slot (${sealed.moves[1].kind})`);
        assert.ok(sealed.moves.slice(2).every((move) => move.kind !== 'move'), `${template.name}: attack slots are combat moves`);
        assert.equal(sealed.signatureMove.signature, true, `${template.name}: ultimate remains separate`);
        assert.ok(!sealed.moves.some((move) => move.name === sealed.signatureMove.name), `${template.name}: ultimate is not duplicated in regular moves`);
    }
});

test('weather boosts its own element, dampens its counter, and leaves the neutral jab alone', () => {
    assert.equal(weatherDamageMult(undefined, 'Fire'), 1, 'no weather, no change');
    const heat = { element: 'Fire', until: 99 };
    assert.ok(weatherDamageMult(heat, 'Fire') > 1, 'its own element is favoured');
    // Water counters Fire on our wheel, exactly as rain/sun pair in the classic monster battler.
    assert.equal(elementCounteredBy('Fire'), 'Water');
    assert.ok(weatherDamageMult(heat, 'Water') < 1, 'the counter-element is dampened');
    assert.equal(weatherDamageMult(heat, 'Earth'), 1, 'an unrelated element is untouched');
    assert.equal(weatherDamageMult(heat, 'None'), 1, 'the neutral basic stays weather-proof');
});

test('a weather technique sets the arena and it expires on schedule', () => {
    const caster = makePet('a', { role: 'sage', element: 'Water', speed: 200 });
    const foe = makePet('b', { speed: 5, hp: 9000 });
    const session = makeSession([caster], [foe]);
    const weatherIndex = session.player[0].moves.findIndex((m) => m.kind === 'weather');
    assert.ok(weatherIndex >= 0, 'the sage carries its weather technique');

    resolveShowdownRound(session, [{ kind: 'move', petId: 'a', moveIndex: weatherIndex, targetId: 'b' }], [{ kind: 'guard', petId: 'b' }]);
    assert.equal(session.weather?.element, 'Water', 'the arena took the caster element');
    const view = showdownStateView(session);
    assert.equal(view.weather?.element, 'Water', 'and the wire carries it for the HUD and the climate');
    assert.ok((view.weather?.roundsLeft ?? 0) > 0);

    // It is a window, never a permanent board.
    const until = session.weather!.until;
    for (let i = 0; i < SHOWDOWN_WEATHER_ROUNDS + 1 && !session.finished; i++) {
        resolveShowdownRound(session, [{ kind: 'guard', petId: 'a' }], [{ kind: 'guard', petId: 'b' }]);
    }
    assert.ok(session.round > until, 'the fixture ran past the window');
    assert.equal(session.weather, undefined, 'weather expired on its own');
});

test('protect blocks the round outright and cannot be chained', () => {
    const blocker = makePet('a', { role: 'defender', speed: 200 });
    const attacker = makePet('b', { attack: 400, speed: 5 });
    const session = makeSession([blocker], [attacker]);
    const protectIndex = session.player[0].moves.findIndex((m) => m.kind === 'protect');
    assert.ok(protectIndex >= 0, 'the defender carries its block');
    const hpBefore = session.player[0].hp;

    resolveShowdownRound(session,
        [{ kind: 'move', petId: 'a', moveIndex: protectIndex, targetId: 'b' }],
        [{ kind: 'move', petId: 'b', moveIndex: 2, targetId: 'a' }]);
    assert.equal(session.player[0].hp, hpBefore, 'the block ate the hit whole');

    // Leaning on it is a wasted turn — the second consecutive cast fails and
    // the blow lands.
    const hpMid = session.player[0].hp;
    const events = resolveShowdownRound(session,
        [{ kind: 'move', petId: 'a', moveIndex: protectIndex, targetId: 'b' }],
        [{ kind: 'move', petId: 'b', moveIndex: 2, targetId: 'a' }]);
    const failed = events.some((e) => e.t === 'action' && e.targets.some((t) => t.applied === 'failed'));
    assert.ok(failed, 'the chained block reported its failure');
    assert.ok(session.player[0].hp < hpMid, 'and the attack got through');
});

// ─── Forced rotation (push / pull) ───────────────────────────────────────────
// These two kinds arrived from the board arena, where a shove or a grapple
// moved a body across a field. Showdown has no positions, so for a long time
// they resolved as the same 0.85-power hit with a hidden stamina rider —
// mechanically identical to each other, invisible to the player, and the
// strongest thing a legendary could carry. They now act on the only spatial
// axis this mode has: the bench.
//
// Kit note: the seal prepends a universal basic and appends a derived utility,
// so an authored second technique lands at ROTATION_INDEX, not index 1.
const rotationIndex = (session: ShowdownSession, kind: 'push' | 'pull') =>
    session.player[0].moves.findIndex((move) => move.kind === kind);

/** 1v1 attacker carrying a rotation move, against a team with live reserves. */
function rotationSession(kind: 'push' | 'pull', enemyCount = 2, seed = 909) {
    const attacker = makePet('att', {
        jutsus: [
            { name: 'Jab', power: 60, cooldown: 1, currentCooldown: 0, kind: 'damage' },
            { name: kind === 'push' ? 'Force Pulse' : 'Grappling Hook', power: 88, cooldown: 1, currentCooldown: 0, kind },
        ],
    });
    const enemies = Array.from({ length: enemyCount }, (_, i) => makePet(`foe${i}`));
    return makeSession([attacker], enemies, seed, '1v1');
}

test('push forces the struck pet off the field and a reserve in', () => {
    const session = rotationSession('push');
    const victim = session.enemy[0];
    const reserve = session.enemy[1];
    assert.ok(!victim.benched && reserve.benched, 'fixture: one active, one in reserve');
    const events = resolveShowdownRound(
        session,
        [{ kind: 'move', petId: 'att', moveIndex: rotationIndex(session, 'push'), targetId: victim.id }],
        [],
    );
    assert.ok(victim.benched, 'the struck pet was forced out');
    assert.ok(!reserve.benched, 'the reserve was forced in');
    assert.ok(
        events.some((e) => e.t === 'switch' && e.outId === victim.id && e.inId === reserve.id),
        'the rotation reports as a switch, so the client plays the run-out/run-in',
    );
});

test('pull hooks in the WEAKEST reserve, not a random one', () => {
    const session = rotationSession('pull', 3);
    const victim = session.enemy[0];
    const healthy = session.enemy[1];
    const wounded = session.enemy[2];
    wounded.hp = Math.round(wounded.maxHp * 0.15);
    resolveShowdownRound(
        session,
        [{ kind: 'move', petId: 'att', moveIndex: rotationIndex(session, 'pull'), targetId: victim.id }],
        [],
    );
    assert.ok(!wounded.benched, 'the wounded reserve was dragged into the open');
    assert.ok(healthy.benched, 'the healthy reserve stayed on the bench');
});

test('a rotated-out pet loses its queued action for the round', () => {
    // The real cost of the rotation, and it only works because the actor loop
    // skips benched pets. If that ever changed, a forced switch becomes free.
    //
    // The attacker is given overwhelming speed on purpose: order is speed x
    // move priority, so a FASTER victim legitimately lands its hit before it is
    // shoved out. The cancellation is a consequence of acting first, not a
    // property of the rotation, and the test has to say which it is checking.
    const session = rotationSession('push');
    session.player[0].speed = 400;
    const victim = session.enemy[0];
    victim.speed = 20;
    const attackerHpBefore = session.player[0].hp;
    resolveShowdownRound(
        session,
        [{ kind: 'move', petId: 'att', moveIndex: rotationIndex(session, 'push'), targetId: victim.id }],
        // The victim had orders. It is gone before it can act on them.
        [{ kind: 'move', petId: victim.id, moveIndex: 2, targetId: 'att' }],
    );
    assert.ok(victim.benched, 'the victim was rotated out');
    assert.equal(session.player[0].hp, attackerHpBefore, 'the rotated-out pet never landed its attack');
});

test('with no living reserve there is nothing to rotate, so the shove costs footing', () => {
    // 1v1 with no bench is the common case: the kind must still do something
    // honest rather than silently becoming a plain hit.
    const session = rotationSession('push', 1);
    const victim = session.enemy[0];
    const staminaBefore = victim.stamina;
    resolveShowdownRound(
        session,
        [{ kind: 'move', petId: 'att', moveIndex: rotationIndex(session, 'push'), targetId: victim.id }],
        [],
    );
    assert.ok(!victim.benched, 'nobody was rotated — there was no reserve');
    assert.ok(victim.stamina < staminaBefore, 'the shove cost the target stamina instead');
});

test('push and pull are no longer the same move wearing two names', () => {
    // The bug that hid for so long: both kinds resolved through one identical
    // branch. They must differ in what they do AND in what they are worth.
    assert.notEqual(KIND_FX.push.mult, KIND_FX.pull.mult, 'the two are priced differently');
    assert.ok(KIND_FX.push.mult < 0.85 && KIND_FX.pull.mult < 0.85, 'both priced under a plain strike — the rotation is the payload');
    assert.notEqual(KIND_FX.push.blurb, KIND_FX.pull.blurb, 'and the player is told which is which');
});

test('movelock traps the foe on the field instead of being a second slow', () => {
    // It was an alias of `slow` — same power, same duration, same blurb — so
    // twelve species carried a "movelock" the player could not tell apart from
    // the move it copied. It now denies the bench, which only became worth
    // having once push/pull made rotation a real resource.
    const session = makeSession(
        [makePet('att', {
            jutsus: [
                { name: 'Jab', power: 60, cooldown: 1, currentCooldown: 0, kind: 'damage' },
                { name: 'Snare', power: 70, cooldown: 1, currentCooldown: 0, kind: 'movelock' },
            ],
        })],
        [makePet('foe0'), makePet('foe1')],
        606,
        '1v1',
    );
    const victim = session.enemy[0];
    const reserve = session.enemy[1];
    resolveShowdownRound(session, [{ kind: 'move', petId: 'att', moveIndex: session.player[0].moves.findIndex((move) => move.kind === 'movelock'), targetId: victim.id }], []);
    assert.ok(victim.statuses.some((s) => s.kind === 'movelock'), 'the trap landed as its OWN status, not as slow');

    // Now the trapped pet tries to rotate out. It cannot.
    resolveShowdownRound(
        session,
        [{ kind: 'guard', petId: 'att' }],
        [{ kind: 'switch', petId: victim.id, benchPetId: reserve.id }],
    );
    assert.ok(!victim.benched, 'the trapped pet could not switch out');
    assert.ok(reserve.benched, 'and the reserve stayed benched');
});

test('a trap stops a voluntary switch but not a forced rotation', () => {
    // Being trapped means you cannot walk away — not that you cannot be thrown.
    const session = makeSession(
        [makePet('att', {
            jutsus: [
                { name: 'Jab', power: 60, cooldown: 1, currentCooldown: 0, kind: 'damage' },
                { name: 'Force Pulse', power: 88, cooldown: 1, currentCooldown: 0, kind: 'push' },
            ],
        })],
        [makePet('foe0'), makePet('foe1')],
        707,
        '1v1',
    );
    const victim = session.enemy[0];
    addStatus(session, victim, 'movelock', 2, 1, []);
    resolveShowdownRound(session, [{ kind: 'move', petId: 'att', moveIndex: rotationIndex(session, 'push'), targetId: victim.id }], []);
    assert.ok(victim.benched, 'a forced rotation still throws a trapped pet out');
});

test('every format brings the same bench: field + 2 reserves', () => {
    // Owner ruling. The bench used to be whatever a flat 3-pet team cap left
    // over, so it SHRANK as the format grew — two reserves at 1v1, one at 2v2,
    // none at 3v3 — which made switching, forced rotation and trapping real
    // tactics in the smallest format and absent from the largest.
    for (const format of ['1v1', '2v2', '3v3'] as const) {
        const field = SHOWDOWN_FORMAT_SIZE[format];
        assert.equal(showdownTeamSize(format), field + SHOWDOWN_BENCH_SIZE, `${format} team size`);
        const team = Array.from({ length: showdownTeamSize(format) }, (_, i) => makePet(`p${i}`));
        const session = makeSession(team, team.map((_, i) => makePet(`e${i}`)), 5150, format);
        assert.equal(session.player.filter((p) => !p.benched).length, field, `${format} fields ${field}`);
        assert.equal(session.player.filter((p) => p.benched).length, SHOWDOWN_BENCH_SIZE, `${format} benches ${SHOWDOWN_BENCH_SIZE}`);
    }
});

test('a 2v2 team can rotate through both reserves', () => {
    // The concrete thing the old sizing made impossible: 2v2 had ONE reserve,
    // so a second pivot did not exist.
    const team = Array.from({ length: 4 }, (_, i) => makePet(`p${i}`));
    const session = makeSession(team, Array.from({ length: 4 }, (_, i) => makePet(`e${i}`)), 77, '2v2');
    const reserves = session.player.filter((p) => p.benched);
    assert.equal(reserves.length, 2);
    const [first, second] = reserves;
    const fielded = session.player.filter((p) => !p.benched);
    resolveShowdownRound(session, [{ kind: 'switch', petId: fielded[0].id, benchPetId: first.id }], []);
    assert.ok(!first.benched, 'the first reserve came in');
    resolveShowdownRound(session, [{ kind: 'switch', petId: fielded[1].id, benchPetId: second.id }], []);
    assert.ok(!second.benched, 'and the second reserve could follow');
});
