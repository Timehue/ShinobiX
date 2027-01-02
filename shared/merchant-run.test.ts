import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    MERCHANT_BANDIT_LOSS, MERCHANT_EVERY_DAYS, MERCHANT_GUARD_CHARMS, MERCHANT_GUARD_MIN_SCORE, MERCHANT_GUARD_RESOURCE_DRAWS, MERCHANT_GUARD_WIN_TAKE,
    MERCHANT_HOP_MS, MERCHANT_RUNS_PER_DAY, MERCHANT_STAGGER_MS, MERCHANT_CART_SEATS, MERCHANT_GUARD_SEEN_MS, MERCHANT_HALT_MAX_MS, MERCHANT_MATCH_HOLD_MS, MERCHANT_MAX_DETOURS, MERCHANT_PAYOFF_COST,
    MERCHANT_PUSH_COST, MERCHANT_RAID_WIN_CAP, MERCHANT_RAID_WIN_CHARMS, MERCHANT_RAID_WIN_RESOURCE_DRAWS, MERCHANT_RAID_WIN_RYO_SHARE, MERCHANT_RESOURCE_POOL,
    MERCHANT_ROTATION, MERCHANT_ROUTE_HOPS, MERCHANT_SECTOR_EXPOSED, MERCHANT_STARTS, MERCHANT_START_CARGO, MERCHANT_START_HOUR_UTC, MERCHANT_START_WINDOW_MS, MERCHANT_VILLAGES,
    advanceMerchantRun, merchantChooseRoad, merchantDistance, merchantDueRuns, merchantDuelSettled, merchantFightCheck, merchantFightSettled, merchantFightSource,
    merchantAboard, merchantAttack, merchantDefended, merchantDuelGoing, merchantMatchLapsed, merchantNoShow, merchantFightStarted, merchantHop, merchantNextRun, merchantOnWatch, merchantPayOff, merchantPushOn, merchantResourceDraws, merchantReward, merchantRoads, merchantRunView,
    merchantScheduleFor, merchantSchematic, merchantScoutAhead, merchantSector, merchantStake, merchantStandGuard, merchantWalks, newMerchantRun, parseMerchantFightSource, planMerchantRoute,
    type MerchantRun,
} from './merchant-run.js';
import { allSchematicItems, schematicItemId } from './schematic-roll.js';
import { cartRollOutMs } from './merchant-road.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';

const T0 = 1_800_000_000_000;
const HOP = 60_000;
const start = (id = 'abc123def456'): MerchantRun => newMerchantRun({ id, guardVillage: 'Stormveil Village', raidVillage: 'Moonshadow Village', now: T0, hopMs: HOP })!;
const must = (result: { ok: true; run: MerchantRun } | { ok: false; error: string }): MerchantRun => {
    if (!result.ok) throw new Error(result.error);
    return result.run;
};
/** A run moved one hop on, with or without bandits at the new stop. */
function atStop(bandits: boolean): MerchantRun {
    for (let seed = 0; seed < 200; seed += 1) {
        const run = advanceMerchantRun(start(`seed${seed}xxxxxx`), T0 + HOP).run;
        if (run.status === 'travelling' && (run.stop.bandits === 'waiting') === bandits) return run;
    }
    throw new Error('no such stop');
}

test('every run sets out from beside Central and ends at the guarding village gate', () => {
    assert.deepEqual(MERCHANT_STARTS, [39, 42, 43, 44, 55]);
    for (const guard of MERCHANT_VILLAGES) for (const raid of MERCHANT_VILLAGES) {
        if (guard === raid) { assert.equal(planMerchantRoute(guard, raid, 1), null); continue; }
        for (let seed = 0; seed < 6; seed += 1) {
            const route = planMerchantRoute(guard, raid, seed)!;
            assert.equal(route.destination, VILLAGE_OUTSKIRTS[guard]);
            assert.ok(MERCHANT_STARTS.includes(route.origin) && merchantWalks(route.origin));
            const hops = merchantDistance(route.origin, route.destination);
            assert.ok(hops >= 3 && hops <= MERCHANT_ROUTE_HOPS, `${guard}, seed ${seed}: ${hops} roads`);
        }
    }
});

test('left alone, he walks to the gate and stops there', () => {
    const run = advanceMerchantRun(start(), T0 + 40 * HOP).run;
    assert.equal(run.status, 'arrived');
    assert.equal(merchantSector(run), run.destination);
    assert.ok(merchantHop(run) <= MERCHANT_ROUTE_HOPS + MERCHANT_MAX_DETOURS);
    assert.ok(run.cargo >= 0 && run.cargo <= MERCHANT_START_CARGO);
    assert.equal(advanceMerchantRun(run, T0 + 80 * HOP).changed, false);
});

test('advancing is the same in one step or many', () => {
    let stepped = start();
    for (let t = T0; t <= T0 + 12 * HOP; t += 7_000) stepped = advanceMerchantRun(stepped, t).run;
    const once = advanceMerchantRun(start(), T0 + 12 * HOP).run;
    assert.deepEqual(stepped.path, once.path);
    assert.equal(stepped.cargo, once.cargo);
});

test('the cart seats six riders, and a rider who is not seen for a minute has left it', () => {
    const now = T0 + 5_000;
    let run = start();
    for (let seat = 0; seat < MERCHANT_CART_SEATS; seat += 1) run = must(merchantStandGuard(run, `g${seat}`, now));
    assert.equal(merchantAboard(run, now).length, MERCHANT_CART_SEATS);
    assert.deepEqual(merchantStandGuard(run, 'late', now), { ok: false, error: 'The cart is full.' });
    assert.equal(merchantStandGuard(run, 'g0', now).ok, true, 'a rider already aboard keeps their seat');
    const later = now + MERCHANT_GUARD_SEEN_MS + 1;
    assert.equal(merchantAboard(run, later).length, 0);
    assert.equal(merchantStandGuard(run, 'late', later).ok, true, 'their seats are free again');
});

test('an attack on the cart is answered by the defender the server picked', () => {
    const now = T0 + HOP + 1_000;
    let run = must(merchantStandGuard(atStop(false), 'g1', now));
    // A caravan guard: nothing is written until the world fight itself starts.
    assert.deepEqual(merchantAttack(run, 'r1', null, now), { ok: true, run });
    // A rider: held for the fight, so nobody else is sent against them.
    assert.equal(merchantAttack(run, 'r1', 'nobody', now).ok, false, 'not aboard');
    run = must(merchantAttack(run, 'r1', 'g1', now));
    assert.deepEqual(run.stop.duels.g1, { by: 'r1', until: now + MERCHANT_MATCH_HOLD_MS });
    assert.equal(merchantAttack(run, 'r2', 'g1', now).ok, false, 'already answering an attack');
    assert.equal(merchantAttack(run, 'r1', null, now).ok, false, 'one fight at a time for an attacker');
    assert.equal(merchantRunView(run, { slug: 'g1', side: 'guard', here: true, riders: 1 }, now).me.matched, true);
    // The fight settles the hold either way.
    assert.deepEqual(merchantDuelSettled(run, 'r1', 'g1', 'raid', now + 30_000).stop.duels, {});
    assert.deepEqual(merchantDuelSettled(run, 'g1', 'r1', 'guard', now + 30_000).stop.duels, {});
    // A beaten raider cannot attack again here.
    assert.ok(!merchantAttack(merchantDuelSettled(run, 'g1', 'r1', 'guard', now + 30_000), 'r1', null, now + 31_000).ok);
});

test('a rider is let go when no fight ever began, and falls off only for leaving a real duel unjoined', () => {
    const now = T0 + HOP + 1_000;
    const run = must(merchantAttack(must(merchantStandGuard(atStop(false), 'g1', now)), 'r1', 'g1', now));
    assert.equal(merchantMatchLapsed(run, 'g1', now + MERCHANT_MATCH_HOLD_MS - 1), run, 'the hold has not run out');
    const free = merchantMatchLapsed(run, 'g1', now + MERCHANT_MATCH_HOLD_MS);
    assert.ok(free.guards.g1, 'an attacker who never came costs the rider nothing');
    assert.deepEqual([free.stop.duels, free.stop.out], [{}, []]);
    // While they are really fighting, the server keeps the hold alive.
    const going = merchantDuelGoing(run, 'g1', now + MERCHANT_MATCH_HOLD_MS - 10_000);
    assert.equal(going.stop.duels.g1!.until, now + 2 * MERCHANT_MATCH_HOLD_MS - 10_000);
    assert.equal(merchantDuelGoing(run, 'g1', now + 1_000), run, 'nothing to write yet');
    const fell = merchantNoShow(run, 'g1', now + MERCHANT_MATCH_HOLD_MS);
    assert.equal(fell.guards.g1, undefined);
    assert.ok(fell.stop.out.includes('g1'));
    assert.equal(fell.wins.r1, undefined);
    assert.equal(fell.cargo, MERCHANT_START_CARGO);
    assert.equal(merchantNoShow(fell, 'g1', now + MERCHANT_MATCH_HOLD_MS), fell, 'not aboard any more');
});

test('the cart waits while anyone aboard is fighting, but not for ever', () => {
    const entered = T0 + HOP, leave = entered + HOP;
    const stood = must(merchantStandGuard(atStop(false), 'g1', leave - 5_000));
    const held = must(merchantAttack(stood, 'r1', 'g1', leave - 5_000));
    assert.equal(advanceMerchantRun(held, leave + 1_000).run.path.length, held.path.length, 'a fight is on');
    assert.equal(merchantRunView(held, { slug: 'r1', side: 'raid', here: true, riders: 1 }, leave + 1_000).stop.halted, true);
    // It leaves when the fight ends, and its next stop is a whole stop long.
    const won = merchantDuelSettled(held, 'g1', 'r1', 'guard', leave + 20_000);
    const moved = advanceMerchantRun(won, leave + 20_000).run;
    assert.equal(moved.path.length, held.path.length + 1);
    if (moved.status === 'travelling') assert.equal(moved.stop.leaveAt, leave + 20_000 + HOP);
    // A world fight with a caravan guard holds it the same way.
    const npc = must(merchantFightStarted(atStop(false), 'r1', 'raid', 'guard', leave - 1_000));
    assert.equal(advanceMerchantRun(npc, leave + 1_000).run.path.length, npc.path.length);
    // A hold that is renewed without end still lets go at the stop's limit.
    const stuck = { ...held, stop: { ...held.stop, duels: { g1: { by: 'r1', until: leave + 10 * MERCHANT_HALT_MAX_MS } } } };
    assert.equal(advanceMerchantRun(stuck, leave + MERCHANT_HALT_MAX_MS - 1).run.path.length, held.path.length);
    assert.equal(advanceMerchantRun(stuck, leave + MERCHANT_HALT_MAX_MS).run.path.length, held.path.length + 1);
});

test('the caravan guards are not replaced, and the cart falls when no defender is left', () => {
    let run = atStop(false);
    const now = T0 + HOP + 1_000;
    run = merchantFightSettled(must(merchantFightStarted(run, 'r1', 'raid', 'guard', now)), 'r1', 1, 'guard', true, now);
    assert.equal(run.stop.npcGuards, 1);
    assert.equal(run.cargo, MERCHANT_START_CARGO - MERCHANT_GUARD_WIN_TAKE, 'a beaten defender spills cargo');
    const next = advanceMerchantRun(run, T0 + 2 * HOP).run;
    if (next.status === 'travelling') assert.equal(next.stop.npcGuards, 1, 'he is still one guard short at the next stop');

    // With a rider aboard, beating the last caravan guard does not take the cart.
    const ridden = must(merchantStandGuard(run, 'g1', now));
    const guarded = merchantFightSettled(must(merchantFightStarted(ridden, 'r2', 'raid', 'guard', now)), 'r2', 1, 'guard', true, now);
    assert.deepEqual([guarded.status, guarded.stop.npcGuards, merchantDefended(guarded, now)], ['travelling', 0, true]);
    // Beating that rider does.
    const fallen = merchantDuelSettled(guarded, 'r1', 'g1', 'raid', now);
    assert.deepEqual([fallen.status, fallen.cargo, fallen.wins.r1], ['robbed', 0, 2]);
    assert.equal(advanceMerchantRun(fallen, T0 + 50 * HOP).changed, false);
    // The empty cart is drawn where it fell, on the road it was taking.
    const seen = (at: MerchantRun, when: number) => merchantRunView(at, { slug: 'r1', side: 'raid', here: true, riders: 0 }, when);
    assert.deepEqual(seen(fallen, now + 9_000).wreck, { hereMs: 1_000, hopInMs: fallen.stop.leaveAt - now, next: guarded.next, agoMs: 9_000 });
    assert.equal(seen(guarded, now).wreck, null);

    // With nobody aboard, the last caravan guard is the last defender.
    const empty = merchantFightSettled(must(merchantFightStarted(run, 'r2', 'raid', 'guard', now)), 'r2', 1, 'guard', true, now);
    assert.deepEqual([empty.status, empty.cargo], ['robbed', 0]);
    // A rider who has walked away leaves the cart undefended: the next attack takes it.
    const left = merchantAttack(guarded, 'r3', null, now + MERCHANT_GUARD_SEEN_MS + 1);
    assert.equal(left.ok && left.run.status, 'robbed');
});

test('one sector never spills more than its exposed cargo', () => {
    const now = T0 + HOP + 1_000;
    let run = atStop(false);
    for (let i = 0; i < 6; i += 1) {
        run = must(merchantStandGuard(run, `g${i}`, now));
        run = merchantDuelSettled(run, 'r1', `g${i}`, 'raid', now);
    }
    assert.equal(run.status, 'travelling');
    assert.equal(run.cargo, MERCHANT_START_CARGO - MERCHANT_SECTOR_EXPOSED);
    assert.equal(run.wins.r1, 6, 'every win still counts');
});

test('a beaten raider is out until he moves on, and a late result changes nothing', () => {
    let run = atStop(false);
    const now = T0 + HOP + 1_000;
    run = merchantFightSettled(must(merchantFightStarted(run, 'r1', 'raid', 'guard', now)), 'r1', 1, 'guard', false, now);
    assert.equal(run.stop.npcGuards, 2);
    assert.ok(merchantFightCheck(run, 'r1', 'raid', 'guard', now)?.startsWith('You were beaten'));
    const moved = advanceMerchantRun(run, T0 + 2 * HOP).run;
    if (moved.status === 'travelling') {
        assert.equal(merchantFightCheck(moved, 'r1', 'raid', 'guard', T0 + 2 * HOP), null);
        assert.equal(merchantFightSettled(moved, 'r1', 1, 'guard', true, T0 + 2 * HOP), moved, 'that fight was at the last stop');
    }
});

test('bandits strike when nobody deals with them', () => {
    const run = atStop(true);
    const struck = advanceMerchantRun(run, run.stop.banditsUntil).run;
    assert.equal(struck.stop.bandits, 'struck');
    assert.equal(struck.cargo, MERCHANT_START_CARGO - MERCHANT_BANDIT_LOSS);
});

test('a guard can pay the bandits off or beat them', () => {
    const now = T0 + HOP + 1_000;
    const stood = must(merchantStandGuard(atStop(true), 'g1', now));
    assert.equal(merchantPayOff(atStop(true), 'g1', now).ok, false, 'must be standing guard');
    const paid = must(merchantPayOff(stood, 'g1', now));
    assert.equal(paid.cargo, MERCHANT_START_CARGO - MERCHANT_PAYOFF_COST);
    assert.equal(advanceMerchantRun(paid, paid.stop.banditsUntil).run.cargo, paid.cargo);

    const fighting = must(merchantFightStarted(stood, 'g1', 'guard', 'bandits', now));
    assert.equal(advanceMerchantRun(fighting, fighting.stop.banditsUntil).run.stop.bandits, 'waiting', 'they wait while the fight is on');
    const won = merchantFightSettled(fighting, 'g1', 1, 'bandits', true, now + 30_000);
    assert.equal(won.stop.bandits, 'beaten');
    assert.equal(won.cargo, MERCHANT_START_CARGO);
    assert.equal(won.score.g1, 3);
    const lost = merchantFightSettled(fighting, 'g1', 1, 'bandits', false, now + 30_000);
    assert.equal(merchantOnWatch(lost, 'g1', now + 30_000), false);
    assert.equal(advanceMerchantRun(lost, lost.stop.banditsUntil + 1).run.cargo, MERCHANT_START_CARGO - MERCHANT_BANDIT_LOSS);
});

test('guards choose the road, scout it and can hurry him', () => {
    const now = T0 + 5_000;
    const fresh = start();
    const roads = merchantRoads(fresh);
    assert.ok(roads.length >= 1);
    assert.equal(merchantChooseRoad(fresh, 'g1', roads[0]!.sector, 0).ok, false, 'not standing guard');
    let run = must(merchantStandGuard(fresh, 'g1', now));
    assert.equal(merchantChooseRoad(run, 'g1', 9999, 0).ok, false);
    const pick = roads[roads.length - 1]!;
    run = must(merchantChooseRoad(run, 'g1', pick.sector, 0));
    assert.equal(advanceMerchantRun(run, T0 + HOP).run.path[1], pick.sector);

    const scouted = must(merchantScoutAhead(run, 'g1', now, { [pick.sector]: 2 }));
    assert.equal(merchantOnWatch(scouted, 'g1', now), false, 'the scout is away');
    assert.equal(scouted.scout!.roads.find((road) => road.sector === pick.sector)!.raiders, 2);
    assert.equal(merchantScoutAhead(scouted, 'g1', now + 1, {}).ok, false);
    const view = merchantRunView(scouted, { slug: 'g1', side: 'guard', here: true, riders: 1 }, now);
    assert.equal(view.roads.find((road) => road.sector === pick.sector)!.bandits, pick.bandits);
    assert.equal(merchantRunView(scouted, { slug: 'r1', side: 'raid', here: true, riders: 1 }, now).roads.length, 0, 'raiders do not see his roads');
    assert.equal(merchantRunView(scouted, { slug: 'r1', side: 'raid', here: true, riders: 1 }, now).destination, null);

    const pushed = must(merchantPushOn(run, 'g1', T0 + 20_000));
    assert.equal(pushed.stop.leaveAt, T0 + 40_000);
    assert.equal(pushed.cargo, MERCHANT_START_CARGO - MERCHANT_PUSH_COST);
    assert.equal(merchantPushOn(pushed, 'g1', T0 + 21_000).ok, false);
    // Once he is rolling out he cannot leave any sooner, so nobody is charged cargo for asking.
    const late = merchantPushOn(run, 'g1', run.stop.leaveAt - cartRollOutMs(run.hopMs));
    assert.equal(!late.ok && late.error, 'The cart is already leaving.');
});

test('a guard who stays is credited for the stop, one who leaves is not', () => {
    let run = must(merchantStandGuard(start(), 'stays', T0 + HOP - 5_000));
    run = must(merchantStandGuard(run, 'leaves', T0 + 1_000));
    run = { ...run, guards: { ...run.guards, leaves: { seenAt: T0 - 120_000, awayUntil: 0 } } };
    const moved = advanceMerchantRun(run, T0 + HOP).run;
    assert.equal(moved.score.stays, 1);
    // The cart carries a rider on: they have a full minute from the move to be seen in the new sector.
    assert.equal(moved.guards.stays!.seenAt, T0 + HOP);
    assert.deepEqual(merchantAboard(moved, T0 + HOP + MERCHANT_GUARD_SEEN_MS), ['stays']);
    assert.deepEqual(merchantAboard(moved, T0 + HOP + MERCHANT_GUARD_SEEN_MS + 1), []);
    assert.equal(moved.score.leaves, undefined);
    assert.equal(moved.guards.leaves, undefined);
});

test('a duel puts the loser out, and a raider takes cargo only from a guard on watch', () => {
    const now = T0 + HOP + 1_000;
    const stood = must(merchantStandGuard(atStop(false), 'g1', now));
    const raided = merchantDuelSettled(stood, 'r1', 'g1', 'raid', now);
    assert.ok(raided.cargo < MERCHANT_START_CARGO);
    assert.ok(raided.stop.out.includes('g1') && !raided.guards.g1);
    assert.equal(merchantDuelSettled(atStop(false), 'r1', 'g1', 'raid', now).cargo, MERCHANT_START_CARGO, 'he was not on watch');
    const held = merchantDuelSettled(stood, 'g1', 'r1', 'guard', now);
    assert.equal(held.cargo, MERCHANT_START_CARGO);
    assert.equal(held.score.g1, 3);
    assert.ok(held.stop.out.includes('r1'));
});

test('a win is counted for a raider who beats a caravan guard or a guard on watch, and for nothing else', () => {
    const now = T0 + HOP + 1_000;
    let run = must(merchantFightStarted(atStop(false), 'r1', 'raid', 'guard', now));
    run = merchantFightSettled(run, 'r1', merchantHop(run), 'guard', true, now);
    assert.equal(run.wins.r1, 1);
    const stood = must(merchantStandGuard(run, 'g1', now));
    assert.equal(merchantDuelSettled(stood, 'r1', 'g1', 'raid', now).wins.r1, 2, 'a guard on watch');
    assert.equal(merchantDuelSettled(run, 'r1', 'g1', 'raid', now).wins.r1, 1, 'a villager passing through');
    assert.equal(merchantDuelSettled(stood, 'g1', 'r1', 'guard', now).wins.g1, undefined, 'guards are not paid by the win');
    const lost = merchantFightSettled(must(merchantFightStarted(atStop(false), 'r2', 'raid', 'guard', now)), 'r2', merchantHop(run), 'guard', false, now);
    assert.equal(lost.wins.r2, undefined);
});

test('defenders are paid by the cargo that arrives: Ryō, Bone Charms, resources and a schematic', () => {
    const FULL = 4_000;
    let run = must(merchantStandGuard(atStop(false), 'g1', T0 + HOP + 1_000));
    assert.deepEqual(merchantReward(run, 'g1', 'guard', 40, FULL), { ryo: 0, boneCharms: 0, items: [], wins: 0 }, 'nothing until it is over');
    run = { ...run, status: 'arrived', cargo: 100, score: { g1: MERCHANT_GUARD_MIN_SCORE, idle: MERCHANT_GUARD_MIN_SCORE - 1 } };
    const whole = merchantReward(run, 'g1', 'guard', 40, FULL);
    assert.equal(whole.ryo, FULL);
    assert.equal(whole.boneCharms, MERCHANT_GUARD_CHARMS);
    const schematic = merchantSchematic(run.id, 'g1', 40)!;
    assert.match(schematic.itemId, /^schematic-rare-(weapon|armor)$/);
    assert.deepEqual(whole.items, [...merchantResourceDraws(run.id, 'g1', MERCHANT_GUARD_RESOURCE_DRAWS), schematic]);
    assert.deepEqual(merchantReward(run, 'g1', 'guard', 29, FULL).items, merchantResourceDraws(run.id, 'g1', MERCHANT_GUARD_RESOURCE_DRAWS), 'none under level 30');
    assert.deepEqual(merchantReward(run, 'g1', 'guard', 40, FULL), whole, 'the same goods on every asking');
    assert.equal(merchantReward(run, 'idle', 'guard', 40, FULL).ryo, 0, 'a guard who took no part');

    const half = merchantReward({ ...run, cargo: 50 }, 'g1', 'guard', 40, FULL);
    assert.equal(half.ryo, FULL / 2);
    assert.equal(half.boneCharms, MERCHANT_GUARD_CHARMS / 2);
    assert.deepEqual(half.items, [...merchantResourceDraws(run.id, 'g1', MERCHANT_GUARD_RESOURCE_DRAWS / 2), schematic], 'one whole schematic however much arrives');
    assert.equal(merchantReward({ ...run, status: 'robbed', cargo: 0 }, 'g1', 'guard', 40, FULL).ryo, 0, 'nothing arrived');

    // Both kinds come up, each at the player's own tier, and only basic ones that really exist.
    const basic = new Set(allSchematicItems().filter((item) => !item.effect).map((item) => schematicItemId(item.tier, item.kind)));
    const at = (level: number) => [...new Set(Array.from({ length: 60 }, (_, index) => merchantSchematic(`run-${index}`, 'g1', level)?.itemId ?? null))].sort();
    assert.deepEqual([1, 29].map(at), [[null], [null]]);
    assert.deepEqual(at(30), ['schematic-rare-armor', 'schematic-rare-weapon']);
    assert.deepEqual(at(64), ['schematic-epic-armor', 'schematic-epic-weapon']);
    assert.deepEqual(at(79), ['schematic-legendary-armor', 'schematic-legendary-weapon']);
    assert.deepEqual(at(100), ['schematic-legendary-armor', 'schematic-mythic-weapon'], 'no mythic armor in the game');
    for (const level of [30, 50, 65, 80]) for (const id of at(level)) assert.ok(basic.has(id!), id!);
});

test('attackers are paid a smaller bundle for every win, whatever became of the cargo', () => {
    const FULL = 4_000;
    const run: MerchantRun = { ...atStop(false), status: 'arrived', cargo: 100, wins: { r1: 1, r3: 3, greedy: 999 }, taken: { looter: 40 } };
    const one = merchantReward(run, 'r1', 'raid', 40, FULL);
    assert.equal(one.ryo, Math.round(FULL * MERCHANT_RAID_WIN_RYO_SHARE));
    assert.equal(one.boneCharms, MERCHANT_RAID_WIN_CHARMS);
    assert.ok(!one.items.some((item) => item.itemId.startsWith('schematic-')), 'a raider earns no schematic');
    assert.deepEqual(one.items, merchantResourceDraws(run.id, 'r1', MERCHANT_RAID_WIN_RESOURCE_DRAWS));
    const three = merchantReward(run, 'r3', 'raid', 40, FULL);
    assert.deepEqual([three.ryo, three.boneCharms, three.wins], [one.ryo * 3, 3, 3]);
    assert.equal(merchantReward(run, 'greedy', 'raid', 40, FULL).wins, MERCHANT_RAID_WIN_CAP);
    assert.equal(merchantReward(run, 'looter', 'raid', 40, FULL).ryo, 0, 'cargo lifted without a win pays nothing');
    assert.equal(merchantReward({ ...run, status: 'robbed', cargo: 0 }, 'r1', 'raid', 40, FULL).ryo, one.ryo);

    // One win is less than a full delivery in every part.
    const whole = merchantReward({ ...run, score: { g1: MERCHANT_GUARD_MIN_SCORE } }, 'g1', 'guard', 40, FULL);
    const units = (items: Array<{ count: number }>) => items.reduce((sum, item) => sum + item.count, 0);
    assert.ok(one.ryo < whole.ryo && one.boneCharms < whole.boneCharms && units(one.items) < units(whole.items));
});

test('the resource draws come from the pool, and mostly from the everyday goods', () => {
    const pool = new Map(MERCHANT_RESOURCE_POOL.map(([itemId, name, , units]) => [itemId, { name, units }]));
    let traces = 0, draws = 0;
    for (let player = 0; player < 300; player += 1) {
        for (const item of merchantResourceDraws('abc123def456', `p${player}`, 4)) {
            const entry = pool.get(item.itemId);
            assert.ok(entry && entry.name === item.name && item.count % entry.units === 0, item.itemId);
            draws += item.count / entry.units;
            if (entry.units === 1) traces += item.count;
        }
    }
    assert.equal(draws, 1_200);
    assert.ok(traces / draws > 0.1 && traces / draws < 0.25, `traces were ${traces} of ${draws} draws`);
});

test('the villages take turns fairly: sides, match-ups, and who goes first', () => {
    assert.equal(MERCHANT_RUNS_PER_DAY, 2);
    assert.equal(MERCHANT_ROTATION.length, 12);
    assert.equal(new Set(MERCHANT_ROTATION.map(([guards, raids]) => `${guards}>${raids}`)).size, 12, 'every pairing once');
    for (let village = 0; village < MERCHANT_VILLAGES.length; village += 1) {
        assert.equal(MERCHANT_ROTATION.filter(([guards]) => guards === village).length, 3);
        assert.equal(MERCHANT_ROTATION.filter(([, raids]) => raids === village).length, 3);
        // Its own turns, twice round the calendar: never the same side three times running.
        const sides = [...MERCHANT_ROTATION, ...MERCHANT_ROTATION].filter((pair) => pair.includes(village)).map(([guards]) => guards === village ? 'G' : 'R').join('');
        assert.doesNotMatch(sides, /GGG|RRR/, `${MERCHANT_VILLAGES[village]}: ${sides}`);
        assert.equal(MERCHANT_ROTATION.filter((pair, index) => index % 2 === 0 && pair.includes(village)).length, 3, 'in the earlier run half the time');
    }
    for (let first = 0; first < MERCHANT_ROTATION.length; first += 2) {
        assert.equal(new Set([...MERCHANT_ROTATION[first]!, ...MERCHANT_ROTATION[first + 1]!]).size, 4, 'each day\'s two runs use all four villages');
    }
});

test('every other day two merchants walk, the second after the first is home', () => {
    const DAY = 86_400_000;
    const hour = MERCHANT_START_HOUR_UTC * 3_600_000;
    // From the day's start hour: the first, the second, then nothing until the next merchant day.
    const first = merchantScheduleFor(merchantNextRun(T0).slot + (merchantNextRun(T0).slot % 2));
    const second = merchantScheduleFor(first.slot + 1);
    const third = merchantScheduleFor(first.slot + 2);
    assert.equal(first.at % DAY, hour, 'the first at the start hour');
    assert.equal(second.at - first.at, MERCHANT_STAGGER_MS);
    assert.equal(third.at - first.at, MERCHANT_EVERY_DAYS * DAY);
    assert.equal(new Set([first.guardVillage, first.raidVillage, second.guardVillage, second.raidVillage]).size, 4, 'all four villages play that day');
    // The longest road is home before the second sets out.
    assert.ok((MERCHANT_ROUTE_HOPS + MERCHANT_MAX_DETOURS) * MERCHANT_HOP_MS < MERCHANT_STAGGER_MS);
    assert.ok(MERCHANT_STAGGER_MS < MERCHANT_START_WINDOW_MS);

    assert.deepEqual(merchantDueRuns(first.at - 1), [], 'not before its hour');
    assert.deepEqual(merchantDueRuns(first.at), [first]);
    assert.deepEqual(merchantDueRuns(second.at), [first, second], 'earliest first');
    assert.deepEqual(merchantDueRuns(first.at + MERCHANT_START_WINDOW_MS), [second], 'a run nobody was there for is skipped');
    assert.deepEqual(merchantDueRuns(second.at + MERCHANT_START_WINDOW_MS), []);
    assert.deepEqual(merchantDueRuns(first.at + DAY), [], 'nothing on the day between');

    assert.deepEqual(merchantNextRun(first.at - 1), first);
    assert.deepEqual(merchantNextRun(first.at), second);
    assert.deepEqual(merchantNextRun(second.at), third);
    assert.deepEqual(merchantScheduleFor(first.slot + 12), { ...first, slot: first.slot + 12, at: first.at + 6 * MERCHANT_EVERY_DAYS * DAY }, 'the turns repeat every six merchant days');
    // Asked for a village, it is the next run that village is in, and never more than a merchant day away.
    for (const village of MERCHANT_VILLAGES) {
        const mine = merchantNextRun(first.at - 1, village);
        assert.ok([mine.guardVillage, mine.raidVillage].includes(village));
        assert.ok(mine.slot === first.slot || mine.slot === second.slot);
        const after = merchantNextRun(second.at, village);
        assert.ok([after.guardVillage, after.raidVillage].includes(village) && after.at - second.at <= MERCHANT_EVERY_DAYS * DAY);
    }
    assert.deepEqual(merchantNextRun(first.at - 1, 'Cinderhold'), first, 'a village with no part in it is told of the next run');
});

test('the view shows what a player stands to earn', () => {
    const now = T0 + HOP + 1_000;
    const run = { ...atStop(false), cargo: 50 };
    const viewer = { slug: 'p', here: true, riders: 0, fullRyo: 4_000 };
    assert.deepEqual(merchantRunView(run, { ...viewer, side: 'guard' }, now).stake, { ryo: 2_000, boneCharms: MERCHANT_GUARD_CHARMS / 2 });
    assert.deepEqual(merchantRunView(run, { ...viewer, side: 'raid' }, now).stake, { ryo: Math.round(4_000 * MERCHANT_RAID_WIN_RYO_SHARE), boneCharms: MERCHANT_RAID_WIN_CHARMS });
    assert.equal(merchantRunView(run, { ...viewer, side: null }, now).stake, null);
    assert.deepEqual(merchantRunView(run, { ...viewer, side: 'guard', level: 50 }, now).stake?.items, [merchantSchematic(run.id, 'p', 50)], 'the schematic he would be handed');
    assert.equal(merchantRunView(run, { ...viewer, side: 'raid', level: 50 }, now).stake?.items, undefined);
    assert.deepEqual(merchantStake({ ...run, cargo: 0 }, 'guard', 4_000, 'p', 50), { ryo: 0, boneCharms: 0 });
});

test('fight sources round-trip and reject anything else', () => {
    assert.deepEqual(parseMerchantFightSource(merchantFightSource('abc123def456', 3, 'bandits')), { id: 'abc123def456', hop: 3, foe: 'bandits' });
    assert.equal(parseMerchantFightSource('mrun-abc123def456:3:merchant'), null);
    assert.equal(parseMerchantFightSource('tide-run:1'), null);
});

test('raiders can keep fighting the defenders after the sector has no more cargo to spill', () => {
    let run = atStop(false);
    run = { ...run, stop: { ...run.stop, exposed: 0 } };
    assert.equal(merchantFightCheck(run, 'r1', 'raid', 'guard', T0 + HOP + 1), null);
    assert.equal(merchantFightCheck({ ...run, stop: { ...run.stop, npcGuards: 0 } }, 'r1', 'raid', 'guard', T0 + HOP + 1), 'Both caravan guards are already fighting or beaten.');
});

test('spilling the last cargo ends the run as robbed', () => {
    const now = T0 + HOP + 1;
    const run = must(merchantStandGuard({ ...atStop(false), cargo: 4 }, 'g1', now));
    const spilled = merchantDuelSettled(run, 'r1', 'g1', 'raid', now);
    assert.equal(spilled.status, 'robbed');
    assert.equal(spilled.taken.r1, 4);
    assert.equal(advanceMerchantRun(spilled, T0 + 50 * HOP).changed, false);
});

test('the key that decides where bandits wait is never sent, and the id does not give it away', () => {
    const keyed = (key: string) => newMerchantRun({ id: 'abc123def456', guardVillage: 'Stormveil Village', raidVillage: 'Moonshadow Village', now: T0, hopMs: HOP, key })!;
    const run = keyed('c0ffee00c0ffee00');
    for (const side of ['guard', 'raid', null] as const) assert.equal(JSON.stringify(merchantRunView(run, { slug: 'p1', side, here: true, riders: 1 }, T0)).includes('c0ffee00'), false);
    assert.ok(new Set(Array.from({ length: 30 }, (_, n) => JSON.stringify(merchantRoads(keyed(`key${n}`))))).size > 1);
});
