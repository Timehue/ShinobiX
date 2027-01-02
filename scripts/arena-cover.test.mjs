import test from 'node:test';
import assert from 'node:assert/strict';
import { companionFixtures, formation } from './lib/arena-balance.mjs';
import { withPartnerCover } from './lib/arena-cover.mjs';
import { arenaSeatView, createArenaBattle, parseArenaCommands, resolveArenaRound } from '../api/_pet-tactics/arena-showdown.ts';
import { createArenaSession, joinArenaSession, lockTacticsLeads, lockTacticsOrders } from '../api/_pet-tactics/session.ts';
import { sanitizeCommand } from '../api/_pet-showdown/engine.ts';
import { SHOWDOWN_GUARD_COST, SHOWDOWN_GUARD_MULT } from '../shared/pet-showdown-contract.ts';

const roster = companionFixtures({ level: 100, kit: 'native' }, (_, points) => {
    const each = Math.floor(points / 4);
    return { vitality: each + (points % 4 > 0), power: each + (points % 4 > 1), guard: each + (points % 4 > 2), agility: each };
});
const pet = id => roster.find(p => p.id === id);
const teams = {
    a: formation(pet('rare-12'), ['mythic-10', 'rare-21', 'rare-3'].map(pet), 'a', false),
    b: formation(pet('rare-40'), ['rare-4', 'standard-0', 'standard-34'].map(pet), 'b', false),
};
const make = () => createArenaBattle('paired', { a: 'RILL', b: 'Sparring team' }, teams, 7925);
const rest = p => ({ kind: 'rest', petId: p.id });
const guard = (p, ally) => ({ kind: 'guard', petId: p.id, ...(ally && { coverId: ally.id }) });
const hit = (p, target) => ({ kind: 'move', petId: p.id, moveIndex: 0, targetId: target.id });
const round = (battle, a, b) => resolveArenaRound(battle, parseArenaCommands(battle, 'a', a),
    parseArenaCommands(battle, 'b', b)).events.filter(e => e.t === 'action');
const against = (events, target) => events.flatMap(e => e.targets).filter(t => t.id === target.id && t.damage > 0);

test('one ally trades its entire action for the first direct hit on the other seat or ours', () => {
    for (const reverse of [false, true]) {
        const battle = make(), base = make();
        const [tank, partner] = reverse ? battle.enemy : battle.player;
        const [first, second] = reverse ? battle.player : battle.enemy;
        const resolve = (session, protection) => {
            const orders = [protection, rest(partner)], attacks = [hit(first, partner), hit(second, partner)];
            return reverse ? round(session, attacks, orders) : round(session, orders, attacks);
        };
        const before = against(resolve(base, rest(tank)), partner);
        const events = resolve(battle, guard(tank, partner));
        const after = against(events, partner);
        assert.equal(events[0].moveKind, 'cover');
        assert.equal(events[0].targetId, partner.id);
        assert.equal(events[0].staminaAfter, tank.maxStamina - SHOWDOWN_GUARD_COST);
        assert.equal(tank.guarding, false);
        assert.equal(after.length, 2);
        assert.equal(after[0].damage, Math.round(before[0].damage * SHOWDOWN_GUARD_MULT));
        assert.equal(after[0].coveredBy, tank.id);
        assert.equal(after[0].prevented, before[0].damage - after[0].damage);
        assert.deepEqual(after[1], before[1]);
        assert.equal(battle.rng, base.rng);
        assert.equal(arenaSeatView(battle, reverse ? 'b' : 'a', 'Sparring team', false).coverRules, true);
    }
});

test('the hit reports the condition separately from damage, including immunity and an automatic cleanse', () => {
    const damage = [];
    for (const mode of ['landed', 'steadfast', 'cleanse', 'shielded', 'dodge']) {
        const battle = make();
        const [lynx, partner] = battle.player, [target, other] = battle.enemy;
        const moveIndex = lynx.moves.findIndex(m => m.kind === 'freeze');
        assert.notEqual(moveIndex, -1);
        const move = lynx.moves[moveIndex];
        if (mode === 'steadfast' || mode === 'shielded') {
            target.statuses.push({ kind: mode === 'shielded' ? 'shield' : 'steadfast', rounds: 3,
                magnitude: mode === 'shielded' ? target.maxHp : 1, bornRound: battle.round });
        }
        if (mode === 'cleanse' || mode === 'dodge') {
            target.consumable = { dodge: 0, mitigate: 0, endure: 0, cleanse: 0, thorns: 0, [mode]: 1 };
        }
        const attack = { kind: 'move', petId: lynx.id, moveIndex, targetId: target.id, abilityId: move.abilityId };
        const events = round(battle, [attack, rest(partner)], [rest(target), rest(other)]);
        const strike = events.find(e => e.actorId === lynx.id);
        assert.equal(strike.moveName, move.name);
        const hit = strike.targets.find(t => t.id === target.id);
        if (mode === 'dodge') {
            assert.equal(hit, undefined);
        } else if (mode === 'shielded') {
            assert.equal(hit.damage, 0);
            assert.equal(hit.applied, 'freeze');
            assert.equal(hit.conditionApplied, true);
        } else {
            assert.equal(hit.applied, 'freeze');
            assert.equal(hit.conditionApplied, mode === 'landed', mode);
            assert.ok(hit.damage > 0);
            damage.push(hit.damage);
        }
    }
    assert.deepEqual(damage, [damage[0], damage[0], damage[0]]);
});

test('Cover has counterplay through target selection, a knockout, splash and control', () => {
    for (const scenario of ['flank', 'ko', 'skip', 'splash', 'guard', 'dodge']) {
        const battle = make();
        const [tank, partner] = battle.player, [x, y] = battle.enemy;
        if (scenario === 'ko') tank.hp = 1;
        if (scenario === 'skip') tank.winded = true;
        if (scenario === 'splash') {
            x.meter = 100;
            x.readiness = x.signatureMove.hold;
        }
        if (scenario === 'dodge') partner.consumable = { dodge: 1, mitigate: 0, endure: 0, cleanse: 0, thorns: 0 };
        const attacks = scenario === 'splash' ? [{ kind: 'super', petId: x.id, targetId: tank.id }, rest(y)]
            : scenario === 'ko' ? [x, y].map(p => hit(p, (p.speed >= Math.max(x.speed, y.speed)) ? tank : partner))
            : [hit(x, scenario === 'flank' ? tank : partner), hit(y, scenario === 'flank' ? tank : partner)];
        const events = round(battle, [guard(tank, partner), scenario === 'guard' ? guard(partner) : rest(partner)], attacks);
        const protectedHits = events.flatMap(e => e.targets).filter(t => t.coveredBy);
        if (scenario === 'splash') assert(against(events, partner).some(t => t.splash));
        if (scenario === 'guard') assert(against(events, partner).every(t => t.guarded));
        if (scenario === 'flank') assert(against(events, tank).every(t => !t.guarded));
        if (scenario === 'ko') {
            assert(tank.ko);
            assert.equal(against(events, partner).length, 1);
        }
        assert.equal(protectedHits.length, scenario === 'dodge' ? 1 : 0, scenario);
    }
});

test('an unused Cover expires that round and cannot follow a switch', () => {
    const battle = make();
    const [tank, partner, reserve] = battle.player, [x, y] = battle.enemy;
    round(battle, [guard(tank, partner), rest(partner)], [rest(x), rest(y)]);
    const next = round(battle, [rest(tank), rest(partner)], [hit(x, partner), hit(y, partner)]);
    assert.equal(against(next, partner).length, 2);
    assert(against(next, partner).every(t => !t.coveredBy));
    const swap = round(battle, [guard(tank, partner), { kind: 'switch', petId: partner.id, benchPetId: reserve.id }], [rest(x), rest(y)]);
    assert.equal(swap.find(e => e.actorId === tank.id).moveKind, 'guard');
    assert(reserve.benched === false && partner.benched);
});

test('no targeting self, bench, opponents, a fallen teammate, retained sessions or an empty stamina pool', () => {
    const battle = make();
    const [tank, partner, reserve] = battle.player;
    for (const other of [tank, reserve, battle.enemy[0]]) {
        assert.throws(() => parseArenaCommands(battle, 'a', [guard(tank, other)]), /teammate/);
        assert.deepEqual(sanitizeCommand(battle, tank, guard(tank, other)), guard(tank));
    }
    const valid = guard(tank, partner);
    partner.ko = true;
    assert.throws(() => parseArenaCommands(battle, 'a', [valid]), /teammate/);
    partner.ko = false;
    tank.stamina = SHOWDOWN_GUARD_COST - 1;
    assert.deepEqual(sanitizeCommand(battle, tank, valid), guard(tank));
    tank.stamina++;
    assert.equal(sanitizeCommand(battle, tank, valid), valid);
    delete battle.coverRules;
    assert.equal(arenaSeatView(battle, 'a', 'Sparring team', false).coverRules, undefined);
    assert.throws(() => parseArenaCommands(battle, 'a', [valid]), /teammate/);
    assert.deepEqual(sanitizeCommand(battle, tank, valid), guard(tank));
    const keep = [rest(tank), guard(partner)];
    assert.equal(withPartnerCover(battle, 'player', keep), keep);
});

test('a retried round keeps the original Cover order and rejects a swap to self Guard', () => {
    const session = createArenaSession('arena012', 'RILL', structuredClone(teams.a), 7925, 1000);
    joinArenaSession(session, 'Sparring team', structuredClone(teams.b), 1001);
    lockTacticsLeads(session, 'a', [0, 1], 1002);
    lockTacticsLeads(session, 'b', [0, 1], 1003);
    const [tank, partner] = session.arena.player;
    lockTacticsOrders(session, 'a', 1, [guard(tank, partner), rest(partner)], 1004);
    lockTacticsOrders(session, 'a', 1, [rest(partner), guard(tank, partner)], 1005);
    assert.throws(() => lockTacticsOrders(session, 'a', 1, [guard(tank), rest(partner)], 1006), /already locked/);
});
