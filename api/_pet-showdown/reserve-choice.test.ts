/*
 * First Pact wild party fights: a fallen companion's place waits for the player,
 * and the turn-cap judge weighs only the pets on the field. With
 * `animalSlipsAway` there is no attrition and no judge: the animal leaves.
 * Every other mode leaves both unset and must not notice any of this.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    createShowdownSession, resolveShowdownRound, sendShowdownReserve, showdownNeedsReserve, showdownStateView,
    type ShowdownSession,
} from './engine.js';
import { chooseShowdownAiCommands } from './ai.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { SHOWDOWN_ATTRITION_START, SHOWDOWN_TURN_CAP, type ShowdownEvent } from '../../shared/pet-showdown-contract.js';
import type { Pet } from '../_pet-sim/pet-types.js';

const pet = (id: string, species = 'standard-0', level = 20): Pet =>
    ({ ...structuredClone(PET_CATALOG[species]), templateId: species, id, name: id, level }) as Pet;

function fight(options: { party?: number; foes?: number; chooses?: boolean; slips?: boolean; format?: '1v1' | '2v2'; seed?: number } = {}): ShowdownSession {
    const { party = 3, foes = 1, chooses = true, slips = false, format = '1v1', seed = 4242 } = options;
    return createShowdownSession({
        sessionId: 'reserve-choice', playerName: 'Tester', format, tier: 'warrior', seed, journeyPartySize: 6,
        playerPets: Array.from({ length: party }, (_, i) => pet(`p${i}`)),
        enemyPets: Array.from({ length: foes }, (_, i) => pet(`e${i}`, 'standard-1')),
        enemyTeamName: 'Wild', rewardEligible: false, rulesetVersion: 'progression-v3', partnerRules: true,
        ...(chooses && { playerChoosesReserve: true as const }),
        ...(slips && { animalSlipsAway: true as const }),
    });
}

const fielded = (session: ShowdownSession) => session.player.filter(p => !p.benched).map(p => p.id);
const switches = (events: ShowdownEvent[]) => events.filter((e): e is Extract<ShowdownEvent, { t: 'switch' }> => e.t === 'switch');
const ending = (events: ShowdownEvent[]) => events.find((e): e is Extract<ShowdownEvent, { t: 'end' }> => e.t === 'end');

/** The animal's opener finishes whoever is out. */
function fell(session: ShowdownSession): ShowdownEvent[] {
    const active = session.player.find(p => !p.ko && !p.benched)!;
    active.hp = 1;
    const events = resolveShowdownRound(session, [{ kind: 'rest', petId: active.id }],
        [{ kind: 'move', petId: 'e0', moveIndex: 0, targetId: active.id }]);
    assert.equal(active.ko, true, `${active.id} fell`);
    return events;
}

test('without the option nothing is sealed and the next companion still walks in by itself', () => {
    const session = fight({ chooses: false });
    assert.equal('playerChoosesReserve' in session, false);
    assert.deepEqual(switches(fell(session)), [{ t: 'switch', side: 'player', outId: 'p0', inId: 'p1', reinforcement: true }]);
    assert.equal(showdownNeedsReserve(session), false);
    assert.equal('awaitingReserve' in showdownStateView(session), false);

    const before = JSON.stringify(session);
    assert.deepEqual(sendShowdownReserve(session, 'p2'), []);
    assert.equal(JSON.stringify(session), before);
});

test('until a companion falls, the option changes no event and no visible state', () => {
    const run = (chooses: boolean) => {
        const session = fight({ chooses }), log: unknown[] = [showdownStateView(session)];
        for (let i = 0; i < 12 && !session.finished && !session.player.some(p => p.ko); i++) {
            const orders = chooseShowdownAiCommands(session, 'player');
            const events = resolveShowdownRound(session, orders, chooseShowdownAiCommands(session));
            if (session.player.some(p => p.ko)) break;
            log.push(events, showdownStateView(session));
        }
        return log;
    };
    const chosen = run(true);
    assert.ok(chosen.length > 4, 'the comparison covers real rounds');
    assert.deepEqual(chosen, run(false));
});

test('a faint leaves the place empty, and the pick fills it without a round or a free hit', () => {
    const session = fight();
    const events = fell(session);
    assert.deepEqual(switches(events), []);
    assert.equal(session.finished, false);
    assert.equal(showdownNeedsReserve(session), true);
    assert.equal(showdownStateView(session).awaitingReserve, true);

    const { round, rng } = session, animal = JSON.stringify(session.enemy), waiting = session.player[2].hp;
    assert.deepEqual(sendShowdownReserve(session, 'p2'), [{ t: 'switch', side: 'player', outId: 'p0', inId: 'p2', reinforcement: true }]);
    assert.deepEqual([session.round, session.rng, JSON.stringify(session.enemy), session.player[2].hp], [round, rng, animal, waiting]);
    assert.deepEqual(fielded(session), ['p2']);
    assert.equal(showdownNeedsReserve(session), false);
    assert.equal('awaitingReserve' in showdownStateView(session), false);
    assert.equal(showdownStateView(session).player[2].canSwitchOut, true);
    assert.ok(session.participationIds?.includes('p2'), 'entering counts as taking part');
    assert.equal(session.participationIds?.includes('p1'), false, 'waiting does not');
});

test('a pick that no longer applies changes nothing', () => {
    const session = fight();
    const unchanged = (benchPetId: string, why: string) => {
        const before = JSON.stringify(session);
        assert.deepEqual(sendShowdownReserve(session, benchPetId), [], why);
        assert.equal(JSON.stringify(session), before, why);
    };
    unchanged('p1', 'nobody has fallen');
    fell(session);
    unchanged('p0', 'the fallen companion');
    unchanged('e0', 'the animal');
    unchanged('nobody', 'an unknown id');
    unchanged('', 'an empty id');
    assert.equal(sendShowdownReserve(session, 'p1').length, 1);
    unchanged('p1', 'the same pick again');
    unchanged('p2', 'a second pick for a filled place');
});

test('a second faint names the right companion, and losing the last one loses the fight', () => {
    const session = fight();
    fell(session);
    sendShowdownReserve(session, 'p1');
    fell(session);
    assert.deepEqual(sendShowdownReserve(session, 'p2'), [{ t: 'switch', side: 'player', outId: 'p1', inId: 'p2', reinforcement: true }]);
    assert.deepEqual(fielded(session), ['p2'], 'one place, one pet, however many have fallen');

    const last = fell(session);
    assert.equal(session.outcome, 'loss');
    assert.equal(ending(last)?.outcome, 'loss');
    assert.equal(showdownNeedsReserve(session), false);
    assert.equal('awaitingReserve' in showdownStateView(session), false);
    assert.deepEqual(sendShowdownReserve(session, 'p0'), []);
});

test('a companion that attrition takes at the end of a round is replaced the same way', () => {
    const session = fight();
    session.round = SHOWDOWN_ATTRITION_START;
    session.player[0].hp = 1;
    const events = resolveShowdownRound(session, [{ kind: 'guard', petId: 'p0' }], [{ kind: 'guard', petId: 'e0' }]);
    assert.ok(events.some(e => e.t === 'dot' && e.kind === 'attrition' && e.targetId === 'p0' && e.ko));
    assert.equal(session.finished, false);
    assert.equal(showdownNeedsReserve(session), true);
    assert.equal(sendShowdownReserve(session, 'p1').length, 1);
    assert.deepEqual(fielded(session), ['p1']);
});

test('a voluntary switch still spends the turn, and the enemy still fills its own places', () => {
    const session = fight({ foes: 2 });
    const events = resolveShowdownRound(session, [{ kind: 'switch', petId: 'p0', benchPetId: 'p1' }], [{ kind: 'guard', petId: 'e0' }]);
    assert.deepEqual(switches(events), [{ t: 'switch', side: 'player', outId: 'p0', inId: 'p1', reinforcement: false }]);
    assert.equal(events.some(e => e.t === 'action' && e.actorSide === 'player'), false);
    assert.equal(session.round, 1);

    session.enemy[0].hp = 1;
    const down = resolveShowdownRound(session, [{ kind: 'move', petId: 'p1', moveIndex: 0, targetId: 'e0' }], [{ kind: 'rest', petId: 'e0' }]);
    assert.deepEqual(switches(down), [{ t: 'switch', side: 'enemy', outId: 'e0', inId: 'e1', reinforcement: true }]);
});

test('with two places, each fallen companion is replaced once and a standing partner stays', () => {
    const session = fight({ party: 4, foes: 2, format: '2v2' });
    session.round = SHOWDOWN_ATTRITION_START;
    session.player[0].hp = session.player[1].hp = 1;
    resolveShowdownRound(session, [], []);
    assert.deepEqual(session.player.map(p => p.ko), [true, true, false, false]);
    assert.equal(switches(sendShowdownReserve(session, 'p3'))[0].outId, 'p0');
    assert.equal(showdownNeedsReserve(session), true, 'the second place is still empty');
    assert.equal(switches(sendShowdownReserve(session, 'p2'))[0].outId, 'p1');
    assert.equal(showdownNeedsReserve(session), false);
    assert.deepEqual(fielded(session), ['p2', 'p3']);
});

/** Both sides guard to the cap. Health is held at the given shares so attrition does not end it sooner. */
function stall(chooses: boolean, mine: number, theirs: number, stamina?: [number, number]) {
    const session = fight({ party: 6, chooses });
    let events: ShowdownEvent[] = [];
    while (!session.finished) {
        assert.ok(session.round < SHOWDOWN_TURN_CAP);
        const [me, foe] = [session.player[0], session.enemy[0]];
        me.hp = Math.round(me.maxHp * mine); foe.hp = Math.round(foe.maxHp * theirs);
        if (stamina) { me.stamina = stamina[0]; foe.stamina = stamina[1]; }
        events = resolveShowdownRound(session, [{ kind: 'guard', petId: me.id }], [{ kind: 'guard', petId: foe.id }]);
    }
    assert.equal(session.round, SHOWDOWN_TURN_CAP);
    assert.equal(session.player.filter(p => !p.ko).length, 6);
    return ending(events)!;
}

test('six companions cannot win a stall by numbers: the judge weighs the two pets in the field', () => {
    assert.deepEqual(stall(true, .5, .9), { t: 'end', outcome: 'loss', byJudge: true, judgeReason: 'hp' });
    assert.deepEqual(stall(true, .9, .5), { t: 'end', outcome: 'win', byJudge: true, judgeReason: 'hp' });
    // Everywhere else the whole team still counts.
    assert.deepEqual(stall(false, .5, .9), { t: 'end', outcome: 'win', byJudge: true, judgeReason: 'pets' });
});

test('an animal still standing after the last round slips away: no attrition, no judge, no win', () => {
    const session = fight({ party: 6, slips: true });
    assert.ok(showdownStateView(session).attritionAt > SHOWDOWN_TURN_CAP, 'the screen never announces attrition');
    session.player[0].hp = 100;
    session.enemy[0].hp = 5;
    const health = session.player[0].hp;
    let events: ShowdownEvent[] = [];
    while (!session.finished) {
        assert.equal('slippedAway' in showdownStateView(session), false);
        events = resolveShowdownRound(session, [{ kind: 'guard', petId: 'p0' }], [{ kind: 'guard', petId: 'e0' }]);
        assert.equal(events.some(e => e.t === 'dot' && e.kind === 'attrition'), false);
    }
    assert.equal(session.round, SHOWDOWN_TURN_CAP);
    assert.deepEqual([session.player[0].hp, session.enemy[0].hp], [health, 5]);
    assert.deepEqual(ending(events), { t: 'end', outcome: 'loss', slippedAway: true });
    const view = showdownStateView(session);
    assert.deepEqual([view.finished, view.outcome, view.slippedAway], [true, 'loss', true]);
    assert.deepEqual(resolveShowdownRound(session, [], []), []);
});

test('healing keeps its strength late in a fight without attrition', () => {
    const healed = (slips: boolean) => {
        const session = fight({ slips });
        session.round = SHOWDOWN_TURN_CAP - 3;
        const me = session.player[0];
        me.hp = 1000; me.maxHp = 2000; me.stamina = me.maxStamina; me.readiness = 5;
        me.moves[0] = { ...me.moves[0], kind: 'heal', cls: 'status', cost: 0, hold: 0, priority: 9 };
        const events = resolveShowdownRound(session, [{ kind: 'move', petId: 'p0', moveIndex: 0, targetId: 'p0' }], [{ kind: 'guard', petId: 'e0' }]);
        const act = events.find((e): e is Extract<ShowdownEvent, { t: 'action' }> => e.t === 'action' && e.actorId === 'p0')!;
        return act.targets[0].heal;
    };
    assert.equal(healed(false), 0);
    assert.ok(healed(true) > 0);
});

test('the last round itself can still be won or lost; only a standing animal slips away', () => {
    const last = (prepare: (session: ShowdownSession) => void, party = 3) => {
        const session = fight({ party, slips: true });
        session.round = SHOWDOWN_TURN_CAP - 1;
        prepare(session);
        const events = resolveShowdownRound(session, [{ kind: 'move', petId: 'p0', moveIndex: 0, targetId: 'e0' }],
            [{ kind: 'move', petId: 'e0', moveIndex: 0, targetId: 'p0' }]);
        return { session, end: ending(events) };
    };
    const won = last(s => { s.enemy[0].hp = 1; s.enemy[0].speed = 1; });
    assert.deepEqual(won.end, { t: 'end', outcome: 'win' });
    assert.equal('slippedAway' in won.session, false);

    const fallen = last(s => { s.player[0].hp = 1; s.player[0].speed = 1; });
    assert.equal(fallen.session.player[0].ko, true);
    assert.deepEqual(fallen.end, { t: 'end', outcome: 'loss', slippedAway: true }, 'reserves were still waiting');
    assert.equal(showdownNeedsReserve(fallen.session), false);

    const beaten = last(s => { s.player[0].hp = 1; s.player[0].speed = 1; }, 1);
    assert.deepEqual(beaten.end, { t: 'end', outcome: 'loss' }, 'the last companion fell, so this is an ordinary loss');
});

test('level health at the cap falls through to stamina', () => {
    const session = fight({ party: 6 });
    session.round = SHOWDOWN_TURN_CAP - 1;
    // The same species on both sides, so equal health bleeds equally.
    session.enemy[0] = { ...structuredClone(session.player[0]), id: 'e0', stamina: 20 };
    const events = resolveShowdownRound(session, [{ kind: 'guard', petId: 'p0' }], [{ kind: 'guard', petId: 'e0' }]);
    assert.deepEqual(ending(events), { t: 'end', outcome: 'win', byJudge: true, judgeReason: 'stamina' });
});
