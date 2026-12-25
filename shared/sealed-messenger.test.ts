import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    MESSENGER_CATCH_BONUS_CHARMS, MESSENGER_CATCH_BONUS_RYO_SHARE, MESSENGER_COURIERS, MESSENGER_ESCORT_SEATS, MESSENGER_ESCORT_SEEN_MS, MESSENGER_HARD_LIMIT_MS,
    MESSENGER_LOST_SHARE, MESSENGER_MARK_KINDS, MESSENGER_MARK_VALUES, MESSENGER_MATCH_HOLD_MS, MESSENGER_ROUTE_SLACK, MESSENGER_UNCONTESTED_SHARE, MESSENGER_VILLAGES, MESSENGER_WAYLAY_LIMIT,
    advanceMessenger, messengerAskInformant, messengerCandidates, messengerClueCost, messengerClueKinds, messengerCluesOf, messengerCourierSector, messengerDefended,
    messengerDuelGoing, messengerDuelSettled, messengerEscort, messengerEscortRide, messengerEscortsOf, messengerGuardFightCheck, messengerGuardFightSettled, messengerGuardFightStarted,
    messengerGuardSource, messengerLeaveEscort, messengerMarks, messengerMinderCheck, messengerMinderSettled, messengerMinderSource, messengerNews, messengerMatchLapsed, messengerNoShow, messengerOddCourier,
    messengerOwed, messengerReward, messengerSecondClue, messengerView, messengerVote, messengerVoteResult, messengerWaylay, newMessengerRun, parseMessengerFightSource, planMessengerRoutes,
    type MessengerRun,
} from './sealed-messenger.js';
import { MERCHANT_GUARD_CHARMS, MERCHANT_RAID_WIN_CHARMS, MERCHANT_RAID_WIN_RYO_SHARE, MERCHANT_STARTS, merchantDistance, merchantNeighbours } from './merchant-run.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';

const T0 = 1_800_000_000_000;
const HOP = 60_000, MUSTER = 60_000;
const DEFEND = 'Stormveil Village', RAID = 'Moonshadow Village';
const SECRET = '0123456789abcdef0123456789abcdef';
/** An event whose hidden draws come from `secret`. The id is public and decides nothing. */
const start = (secret = SECRET, npcGuards?: number): MessengerRun => newMessengerRun({ id: 'abc123def456', secret, defendVillage: DEFEND, raidVillage: RAID, now: T0, hopMs: HOP, musterMs: MUSTER, npcGuards })!;
const must = (result: { ok: true; run: MessengerRun } | { ok: false; error: string }): MessengerRun => {
    if (!result.ok) throw new Error(result.error);
    return result.run;
};
const fails = (result: { ok: boolean; error?: string }, pattern: RegExp) => {
    assert.equal(result.ok, false);
    assert.match(String(result.error), pattern);
};
/** A run just after the couriers have made their first hop. */
const running = (secret?: string, npcGuards?: number): MessengerRun => advanceMessenger(start(secret, npcGuards), T0 + MUSTER).run;
const RUN_AT = T0 + MUSTER + 1_000;
/** A decoy courier of a running event. */
const decoy = (run: MessengerRun) => [0, 1, 2].find((index) => index !== run.real)!;

test('the three satchels look alike in shape, and two true marks name the real one whichever it is', () => {
    for (let seed = 0; seed < 500; seed += 1) {
        const marks = messengerMarks(`seed-${seed}`);
        assert.equal(marks.length, MESSENGER_COURIERS);
        const odd = MESSENGER_MARK_KINDS.map((kind) => {
            const values = marks.map((satchel) => satchel[kind]);
            for (const value of values) assert.ok(MESSENGER_MARK_VALUES[kind].includes(value));
            assert.equal(new Set(values).size, 2, `seed ${seed}: ${kind} is shared by exactly two couriers`);
            const index = messengerOddCourier(marks, kind);
            assert.equal(values.filter((value) => value === values[index]).length, 1);
            return index;
        });
        // Each courier is the odd one out exactly once, so no satchel stands out as the real one.
        assert.deepEqual([...odd].sort(), [0, 1, 2], `seed ${seed}`);
        for (let real = 0; real < MESSENGER_COURIERS; real += 1) {
            const kinds = messengerClueKinds(marks, real);
            assert.equal(kinds.length, 2);
            const clues = kinds.map((kind) => ({ kind, value: marks[real]![kind] }));
            for (const clue of clues) {
                const left = messengerCandidates(marks, [clue]);
                assert.equal(left.length, 2, 'one clue rules out one courier');
                assert.ok(left.includes(real));
            }
            assert.notDeepEqual(messengerCandidates(marks, [clues[0]!]), messengerCandidates(marks, [clues[1]!]), 'the two clues rule out different couriers');
            assert.deepEqual(messengerCandidates(marks, clues), [real], 'two clues name the real one');
        }
    }
});

test('three different roads leave the gate and all reach the same relay post beside Central', () => {
    for (const defend of MESSENGER_VILLAGES) for (const raid of MESSENGER_VILLAGES) {
        if (defend === raid) { assert.equal(planMessengerRoutes(defend, raid, 'one'), null); continue; }
        for (let seed = 0; seed < 40; seed += 1) {
            const plan = planMessengerRoutes(defend, raid, `secret-${seed}`)!;
            assert.ok(plan, `${defend} against ${raid}, seed ${seed}`);
            assert.equal(plan.gate, VILLAGE_OUTSKIRTS[defend]);
            assert.ok(MERCHANT_STARTS.includes(plan.relay));
            assert.equal(plan.routes.length, MESSENGER_COURIERS);
            assert.equal(new Set(plan.routes.map((route) => route.join('>'))).size, MESSENGER_COURIERS, 'no two couriers share a whole road');
            const shortest = merchantDistance(plan.gate, plan.relay);
            for (const route of plan.routes) {
                assert.equal(route[0], plan.gate);
                assert.equal(route[route.length - 1], plan.relay);
                assert.equal(new Set(route).size, route.length, 'a road never doubles back');
                assert.ok(route.length - 1 <= shortest + MESSENGER_ROUTE_SLACK);
                assert.equal(route.indexOf(plan.relay), route.length - 1);
                for (let i = 1; i < route.length; i += 1) assert.ok(merchantNeighbours(route[i - 1]!).includes(route[i]!), `a road joins ${route[i - 1]} and ${route[i]}`);
                assert.ok(!route.includes(plan.informant), 'the informant is off every road');
            }
            assert.ok(!Object.values(VILLAGE_OUTSKIRTS).includes(plan.informant), 'the informant is at no village gate');
            assert.ok(merchantNeighbours(plan.informant).length > 0);
        }
    }
});

test('the village\'s vote names the real courier, and the event draws when the vote is tied or empty', () => {
    let run = start();
    assert.equal(run.real, null);
    const drawn = messengerVoteResult(run);
    assert.ok(drawn >= 0 && drawn < MESSENGER_COURIERS);
    assert.equal(messengerVoteResult(run), drawn, 'the draw is fixed for the event');
    assert.equal(advanceMessenger(run, T0 + MUSTER).run.real, drawn);
    const draws = new Set(Array.from({ length: 60 }, (_, seed) => messengerVoteResult(start(`draw${seed}xxxxxx`))));
    assert.equal(draws.size, MESSENGER_COURIERS, 'any courier can be drawn');

    const other = (drawn + 1) % MESSENGER_COURIERS, third = (drawn + 2) % MESSENGER_COURIERS;
    run = must(messengerVote(run, 'a', other));
    run = must(messengerVote(run, 'b', other));
    run = must(messengerVote(run, 'c', third));
    assert.equal(messengerVoteResult(run), other);
    run = must(messengerVote(run, 'a', third));
    assert.equal(messengerVoteResult(run), third, 'a vote may be changed');
    run = must(messengerVote(run, 'd', other));
    assert.ok([other, third].includes(messengerVoteResult(run)), 'a tie is drawn among the tied');
    fails(messengerVote(run, 'e', 7), /no such courier/);
    assert.deepEqual([...run.defenders].sort(), ['a', 'b', 'c', 'd']);

    const left = advanceMessenger(run, T0 + MUSTER).run;
    assert.equal(left.status, 'running');
    assert.equal(left.real, messengerVoteResult(run));
    fails(messengerVote(left, 'a', 0), /vote is closed/);
});

test('a courier takes three escorts, carries the ones beside it and drops the ones who are not', () => {
    let run = start();
    for (const slug of ['a', 'b', 'c']) run = must(messengerEscort(run, slug, 0, T0 + 1_000));
    fails(messengerEscort(run, 'd', 0, T0 + 1_000), /all the escorts/);
    assert.equal(messengerEscortsOf(run, 0, T0 + 1_000).length, MESSENGER_ESCORT_SEATS);
    run = must(messengerEscort(run, 'd', 1, T0 + 1_000));
    run = must(messengerEscort(run, 'd', 2, T0 + 2_000));
    assert.equal(run.escorts.d!.courier, 2, 'an escort walks with one courier at a time');
    run = must(messengerLeaveEscort(run, 'c'));
    assert.equal(messengerEscortsOf(run, 0, T0 + 2_000).length, 2);
    assert.ok(run.defenders.includes('c'), 'having signed on still counts as taking part');

    // `a` is seen at the gate just before the couriers leave; `b` and `d` were last seen at sign-on.
    run = { ...run, escorts: { ...run.escorts, a: { courier: 0, seenAt: T0 + MUSTER - 5_000 } } };
    assert.ok(T0 + 2_000 >= T0 + MUSTER - MESSENGER_ESCORT_SEEN_MS, 'this test needs a muster no longer than the seen window');
    run = { ...run, escorts: { ...run.escorts, b: { courier: 0, seenAt: T0 + MUSTER - MESSENGER_ESCORT_SEEN_MS - 1 } } };
    const left = advanceMessenger(run, T0 + MUSTER).run;
    assert.deepEqual(left.couriers.map((courier) => courier.at), [1, 1, 1]);
    assert.deepEqual(left.escorts.a, { courier: 0, seenAt: T0 + MUSTER }, 'carried, with a full minute to be seen in the next sector');
    assert.equal(left.escorts.b, undefined, 'not beside the courier when it left');

    // Never seen in the new sector: gone at the next hop.
    const next = advanceMessenger(left, T0 + MUSTER + HOP + MESSENGER_ESCORT_SEEN_MS).run;
    assert.equal(next.escorts.a, undefined);
    // The courier carries its escort: the client is told where to walk.
    const view = messengerView(left, { slug: 'a', side: 'defend', sector: left.couriers[0]!.route[0]! }, T0 + MUSTER);
    assert.equal(messengerEscortRide(view, left.couriers[0]!.route[0]!), left.couriers[0]!.route[1]!);
    assert.equal(messengerEscortRide(view, left.couriers[0]!.route[1]!), null, 'already with the courier');
    assert.equal(messengerEscortRide(view, 999), null, 'walked off somewhere else');
    assert.equal(messengerEscortRide(messengerView(left, { slug: 'zz', side: 'defend', sector: left.gate }, T0 + MUSTER), left.gate), null, 'not an escort');
});

test('an escort walks the last step into the relay post too, but only just after it', () => {
    let run = advanceMessenger(start(), T0 + MUSTER - 1).run;
    const route = run.couriers[0]!.route, last = route[route.length - 2]!;
    run = { ...run, escorts: { a: { courier: 0, seenAt: T0 + MUSTER - 1 } } };
    // They keep up: seen beside the courier in every sector.
    for (let hop = 0; run.couriers[0]!.status === 'walking'; hop += 1) {
        const at = T0 + MUSTER + hop * HOP;
        run = advanceMessenger(run, at).run;
        if (run.escorts.a) run = { ...run, escorts: { a: { courier: 0, seenAt: at + HOP - 1 } } };
    }
    const landedAt = run.couriers[0]!.endedAt!;
    const seen = (sector: number, now: number, slug = 'a') => messengerEscortRide(messengerView(run, { slug, side: 'defend', sector }, now), sector);
    assert.deepEqual(run.couriers[0]!.landed, ['a']);
    assert.equal(seen(last, landedAt + 1_000), run.relay);
    assert.equal(seen(run.relay, landedAt + 1_000), null, 'already there');
    assert.equal(seen(last, landedAt + 1_000, 'b'), null, 'not an escort');
    assert.equal(seen(last, landedAt + MESSENGER_ESCORT_SEEN_MS), null, 'passing that sector later is just passing it');
});

test('left alone, the real courier reaches the relay post and the event ends there', () => {
    const run = advanceMessenger(start(), T0 + MUSTER + 40 * HOP).run;
    assert.equal(run.status, 'delivered');
    const real = run.couriers[run.real!]!;
    assert.equal(real.status, 'arrived');
    assert.equal(messengerCourierSector(real), run.relay);
    assert.equal(run.endedAt, T0 + MUSTER + (real.route.length - 2) * HOP, 'the first hop is at the end of the muster');
    assert.equal(advanceMessenger(run, T0 + MUSTER + 80 * HOP).changed, false);
    // One step or many, the same event.
    let stepped = start();
    for (let t = T0; t <= T0 + MUSTER + 40 * HOP; t += 7_000) stepped = advanceMessenger(stepped, t).run;
    assert.deepEqual(stepped.couriers.map((courier) => [courier.at, courier.status]), run.couriers.map((courier) => [courier.at, courier.status]));
    assert.equal(stepped.endedAt, run.endedAt);
});

test('a raider may waylay only two couriers, and is sent against an escort before the guard', () => {
    let run = running();
    fails(messengerWaylay(start(), 'r', 0, null, T0 + 1_000), /not left the gate/);
    run = must(messengerWaylay(run, 'r', 0, null, RUN_AT));
    assert.deepEqual(run.waylaid.r, [0]);
    assert.equal(run.contested, true);
    run = must(messengerWaylay(run, 'r', 0, null, RUN_AT));
    assert.deepEqual(run.waylaid.r, [0], 'the same courier again is not a second waylay');
    run = must(messengerWaylay(run, 'r', 1, null, RUN_AT));
    fails(messengerWaylay(run, 'r', 2, null, RUN_AT), new RegExp(`already waylaid ${MESSENGER_WAYLAY_LIMIT} couriers`));
    assert.equal(must(messengerWaylay(run, 'r2', 2, null, RUN_AT)).waylaid.r2!.length, 1, 'the limit is each raider\'s own');

    // An escort answers with a duel, and is held for it.
    let escorted = must(messengerEscort(running(), 'e', 0, RUN_AT));
    fails(messengerWaylay(escorted, 'r', 0, 'nobody', RUN_AT), /not free/);
    escorted = must(messengerWaylay(escorted, 'r', 0, 'e', RUN_AT));
    assert.deepEqual(escorted.couriers[0]!.stop.duels.e, { by: 'r', until: RUN_AT + MESSENGER_MATCH_HOLD_MS });
    fails(messengerWaylay(escorted, 'r', 0, null, RUN_AT), /already matched/);
    fails(messengerWaylay(escorted, 'r3', 0, 'e', RUN_AT), /not free/);
    fails(messengerEscort(escorted, 'e', 1, RUN_AT), /picked to answer/);
});

test('a guard fight needs a waylay, ties the guard up, and a loss puts the raider out for that stop', () => {
    let run = running();
    const hop = run.couriers[0]!.at;
    assert.match(messengerGuardFightCheck(run, 'r', 0, hop, RUN_AT)!, /Waylay the courier first/);
    run = must(messengerWaylay(run, 'r', 0, null, RUN_AT));
    run = must(messengerWaylay(run, 'r2', 0, null, RUN_AT));
    assert.match(messengerGuardFightCheck(run, 'r', 0, hop + 1, RUN_AT)!, /moved on/);
    run = must(messengerGuardFightStarted(run, 'r', 0, hop, RUN_AT));
    assert.equal(messengerGuardFightCheck(run, 'r', 0, hop, RUN_AT), null, 'a fighter may resume their own fight');
    assert.match(messengerGuardFightCheck(run, 'r2', 0, hop, RUN_AT)!, /already fighting or beaten/);
    fails(messengerWaylay(run, 'r2', 0, null, RUN_AT), /already fighting/);

    // The courier waits for the fight, then a loss frees it and puts the raider out.
    const waiting = advanceMessenger(run, T0 + MUSTER + HOP + 5_000).run;
    assert.equal(waiting.couriers[0]!.at, hop, 'the courier waits while its guard fights');
    assert.equal(waiting.couriers[1]!.at, hop + 1, 'the others walk on');
    const lost = messengerGuardFightSettled(waiting, 'r', 0, hop, false, T0 + MUSTER + HOP + 6_000);
    assert.ok(lost.couriers[0]!.stop.out.includes('r'));
    assert.equal(lost.wins.r, undefined);
    fails(messengerWaylay(lost, 'r', 0, null, T0 + MUSTER + HOP + 6_000), /beaten here/);
    const moved = advanceMessenger(lost, T0 + MUSTER + HOP + 7_000).run;
    assert.equal(moved.couriers[0]!.at, hop + 1, 'released, the courier leaves at once');
    assert.equal(messengerGuardFightCheck(moved, 'r', 0, hop + 1, T0 + MUSTER + HOP + 7_000), null, 'out only until the courier moves on');
    assert.equal(messengerGuardFightSettled(moved, 'r', 0, hop, true, T0 + MUSTER + HOP + 8_000), moved, 'a result from an earlier stop changes nothing');
});

test('a courier with no defender left is caught and opened, and the real one caught ends the event', () => {
    const run = running();
    const fake = decoy(run), real = run.real!;
    const hop = run.couriers[fake]!.at;
    let next = must(messengerWaylay(run, 'r', fake, null, RUN_AT));
    next = must(messengerGuardFightStarted(next, 'r', fake, hop, RUN_AT));
    next = messengerGuardFightSettled(next, 'r', fake, hop, true, RUN_AT + 5_000);
    assert.equal(next.couriers[fake]!.status, 'caught');
    assert.equal(next.couriers[fake]!.caughtBy, 'r');
    assert.equal(next.status, 'running', 'a decoy opened does not end the event');
    assert.equal(next.wins.r, 1);
    assert.deepEqual(messengerNews(run, next).map((news) => [news.key, news.to]), [[`caught:${fake}`, 'both']]);
    assert.match(messengerNews(run, next)[0]!.text, /It was a decoy\./);
    fails(messengerWaylay(next, 'r', fake, null, RUN_AT + 6_000), /no longer on the road/);

    // An escort keeps a courier whose guard is beaten.
    let kept = must(messengerEscort(run, 'e', real, RUN_AT));
    kept = must(messengerWaylay(kept, 'r', real, null, RUN_AT));
    kept = messengerGuardFightSettled(must(messengerGuardFightStarted(kept, 'r', real, hop, RUN_AT)), 'r', real, hop, true, RUN_AT + 5_000);
    assert.equal(kept.couriers[real]!.status, 'walking');
    assert.equal(messengerDefended(kept, real, RUN_AT + 5_000), true);
    // Beating that escort in a duel catches it.
    kept = must(messengerWaylay(kept, 'r', real, 'e', RUN_AT + 6_000));
    const taken = messengerDuelSettled(kept, 'r', 'e', 'raid', RUN_AT + 20_000);
    assert.equal(taken.status, 'intercepted');
    assert.equal(taken.caughtRealBy, 'r');
    assert.equal(taken.wins.r, 2);
    assert.equal(taken.endedAt, RUN_AT + 20_000);
    assert.match(messengerNews(kept, taken)[0]!.text, /It held the real message\./);
    assert.equal(advanceMessenger(taken, T0 + 99 * HOP).changed, false);

    // A courier left with nobody at all falls to a waylay without a fight.
    const bare = running('bare00xxxxxx', 0);
    const open = must(messengerWaylay(bare, 'r', bare.real!, null, RUN_AT));
    assert.equal(open.status, 'intercepted');
    assert.equal(open.caughtRealBy, 'r');
    assert.equal(open.wins.r, undefined, 'no fight, no win');
});

test('a duel counts only beside a courier one fighter escorts, and never past a raider\'s waylays', () => {
    let run = running();
    assert.equal(messengerDuelSettled(run, 'r', 'e', 'raid', RUN_AT), run, 'nobody here is an escort');
    run = must(messengerEscort(run, 'e', 0, RUN_AT));
    run = must(messengerEscort(run, 'f', 0, RUN_AT));
    // An escort who wins puts the raider out for that stop.
    const held = messengerDuelSettled(must(messengerWaylay(run, 'r', 0, 'e', RUN_AT)), 'e', 'r', 'defend', RUN_AT + 9_000);
    assert.ok(held.couriers[0]!.stop.out.includes('r'));
    assert.equal(held.couriers[0]!.stop.duels.e, undefined);
    assert.ok(held.escorts.e);
    // A raider who wins takes the escort's place away, and the courier still has another.
    const won = messengerDuelSettled(run, 'r', 'e', 'raid', RUN_AT + 9_000);
    assert.equal(won.escorts.e, undefined);
    assert.deepEqual(won.waylaid.r, [0], 'a duel won beside a courier is a waylay of it');
    assert.equal(won.couriers[0]!.status, 'walking');
    // A raider out of waylays gains nothing from a third courier's escort.
    const spent = { ...run, waylaid: { r: [1, 2] } };
    assert.equal(messengerDuelSettled(spent, 'r', 'e', 'raid', RUN_AT), spent);

    // An escort picked for a fight is held while fighting, let go if no fight began, and dropped for leaving a real duel unjoined.
    const matched = must(messengerWaylay(run, 'r', 0, 'e', RUN_AT));
    assert.equal(messengerDuelGoing(matched, 0, 'e', RUN_AT + 1_000), matched);
    const renewed = messengerDuelGoing(matched, 0, 'e', RUN_AT + MESSENGER_MATCH_HOLD_MS - 1_000);
    assert.equal(renewed.couriers[0]!.stop.duels.e!.until, RUN_AT + 2 * MESSENGER_MATCH_HOLD_MS - 1_000);
    assert.equal(messengerMatchLapsed(matched, 0, 'e', RUN_AT + 1_000), matched);
    const free = messengerMatchLapsed(matched, 0, 'e', RUN_AT + MESSENGER_MATCH_HOLD_MS);
    assert.ok(free.escorts.e);
    assert.deepEqual(free.couriers[0]!.stop.duels, {});
    const dropped = messengerNoShow(matched, 'e', RUN_AT + MESSENGER_MATCH_HOLD_MS);
    assert.equal(dropped.escorts.e, undefined);
    assert.equal(dropped.wins.r, undefined, 'no win is paid for an escort who never fought');
    assert.equal(dropped.couriers[0]!.status, 'walking');
});

test('the informant gives one true mark, and a second for a win or the price', () => {
    const waiting = start();
    fails(messengerAskInformant(waiting, 'r'), /knows nothing yet/);
    const run = running();
    const real = run.couriers[run.real!]!.marks, marks = run.couriers.map((courier) => courier.marks);
    fails(messengerSecondClue(run, 'r'), /Ask him what he knows first/);
    assert.match(messengerMinderCheck(run, 'r')!, /Ask him/);

    const one = must(messengerAskInformant(run, 'r'));
    assert.equal(one.contested, true);
    const first = messengerCluesOf(one, 'r');
    assert.equal(first.length, 1);
    assert.equal(first[0]!.value, real[first[0]!.kind]);
    assert.equal(messengerCandidates(marks, first).length, 2);
    assert.equal(must(messengerAskInformant(one, 'r')), one, 'asking again tells nothing new');
    assert.deepEqual(messengerCluesOf(one, 'someone-else'), [], 'clues are each raider\'s own');

    const two = must(messengerSecondClue(one, 'r'));
    assert.deepEqual(messengerCandidates(marks, messengerCluesOf(two, 'r')), [run.real]);
    fails(messengerSecondClue(two, 'r'), /told you all/);

    // The minder: a win is the second mark, a loss leaves only the price.
    assert.equal(messengerMinderCheck(one, 'r'), null);
    assert.equal(messengerCluesOf(messengerMinderSettled(one, 'r', true), 'r').length, 2);
    const beaten = messengerMinderSettled(one, 'r', false);
    assert.equal(messengerCluesOf(beaten, 'r').length, 1);
    assert.match(messengerMinderCheck(beaten, 'r')!, /only take Ryō/);
    assert.equal(messengerMinderSettled(beaten, 'r', true), beaten);
    assert.equal(messengerCluesOf(must(messengerSecondClue(beaten, 'r')), 'r').length, 2, 'the price still buys it');

    // Raiders are not all told the same first mark.
    const firsts = new Set(Array.from({ length: 40 }, (_, n) => messengerCluesOf(must(messengerAskInformant(run, `raider${n}`)), `raider${n}`)[0]!.kind));
    assert.equal(firsts.size, 2);
    assert.equal(messengerClueCost(1000), 250);
    assert.equal(messengerClueCost(0), 1);
});

test('fight sources name the event, the courier and the stop', () => {
    assert.deepEqual(parseMessengerFightSource(messengerGuardSource('abc123def456', 2, 4)), { id: 'abc123def456', foe: 'guard', courier: 2, hop: 4 });
    assert.deepEqual(parseMessengerFightSource(messengerMinderSource('abc123def456')), { id: 'abc123def456', foe: 'minder' });
    for (const bad of ['', 'msgr-abc123def456:c3:0', 'msgr-abc123def456:c0', 'mrun-abc123def456:0:guard', 'msgr-ABC123def456:minder', 'msgr-abc123def456:minder:x']) {
        assert.equal(parseMessengerFightSource(bad), null, bad);
    }
});

test('the event ends at the hard limit when the real courier is held on the road', () => {
    let run = running();
    const real = run.real!;
    // A raider who starts a guard fight and never reports holds the courier, stop after stop, only to each stop's limit.
    run = must(messengerWaylay(run, 'r', real, null, RUN_AT));
    const late = advanceMessenger(run, run.hardEndsAt - 1).run;
    assert.equal(late.status, 'delivered', 'an idle hold cannot keep a courier from the post');
    // Forced: a courier that cannot get there in time.
    const slow = { ...run, hardEndsAt: T0 + MUSTER + HOP - 1 };
    const expired = advanceMessenger(slow, T0 + MUSTER + 10 * HOP).run;
    assert.equal(expired.status, 'expired');
    assert.equal(expired.endedAt, slow.hardEndsAt);
    assert.deepEqual(messengerNews(slow, expired).map((news) => news.key), ['expired']);
    assert.ok(MESSENGER_HARD_LIMIT_MS > 0);
});

test('pay: delivered beats uncontested beats lost, and raiders are paid per win with a bonus for the catch', () => {
    const FULL = 4_000;
    const voted = must(messengerVote(start(), 'd', 0));
    const base = advanceMessenger(must(messengerEscort(voted, 'e', 1, T0 + 1_000)), T0 + MUSTER).run;
    assert.equal(messengerReward(base, 'd', 'defend', FULL).ryo, 0, 'nothing is paid while the event runs');
    assert.equal(messengerOwed(base, 'd'), false);

    const quiet = advanceMessenger(base, T0 + MUSTER + 40 * HOP).run;
    assert.equal(quiet.status, 'delivered');
    const contested = advanceMessenger(must(messengerAskInformant(base, 'r')), T0 + MUSTER + 40 * HOP).run;
    const fake = decoy(base), real = base.real!, hop = base.couriers[0]!.at;
    // Raider `r` opens a decoy, then catches the real courier; raider `s` only beats a guard.
    let lost = must(messengerWaylay(base, 'r', fake, null, RUN_AT));
    lost = messengerGuardFightSettled(must(messengerGuardFightStarted(lost, 'r', fake, hop, RUN_AT)), 'r', fake, hop, true, RUN_AT + 1);
    lost = must(messengerLeaveEscort(lost, 'e'));
    const other = [0, 1, 2].find((index) => index !== fake && index !== real)!;
    lost = must(messengerWaylay(lost, 's', other, null, RUN_AT));
    lost = messengerGuardFightSettled(must(messengerGuardFightStarted(lost, 's', other, hop, RUN_AT)), 's', other, hop, true, RUN_AT + 2);
    lost = must(messengerWaylay(lost, 'r', real, null, RUN_AT));
    lost = messengerGuardFightSettled(must(messengerGuardFightStarted(lost, 'r', real, hop, RUN_AT)), 'r', real, hop, true, RUN_AT + 3);
    assert.equal(lost.status, 'intercepted');

    const pay = (run: MessengerRun, slug: string, side: 'defend' | 'raid') => messengerReward(run, slug, side, FULL);
    const full = pay(contested, 'd', 'defend'), uncontested = pay(quiet, 'd', 'defend'), less = pay(lost, 'd', 'defend');
    assert.equal(full.ryo, FULL);
    assert.equal(full.boneCharms, MERCHANT_GUARD_CHARMS);
    assert.equal(uncontested.ryo, Math.round(FULL * MESSENGER_UNCONTESTED_SHARE));
    assert.equal(less.ryo, Math.round(FULL * MESSENGER_LOST_SHARE));
    assert.ok(full.ryo > uncontested.ryo && uncontested.ryo > less.ryo && less.ryo > 0);
    assert.ok(full.items.length > 0 && less.items.length > 0);
    assert.ok(full.boneCharms >= uncontested.boneCharms && uncontested.boneCharms >= less.boneCharms && less.boneCharms >= 1);
    assert.deepEqual(pay(contested, 'e', 'defend'), pay(contested, 'e', 'defend'), 'the same goods on a retry');
    assert.equal(pay(contested, 'e', 'defend').ryo, FULL, 'an escort is paid as a voter is');
    assert.equal(pay(contested, 'idle', 'defend').ryo, 0, 'a villager who did nothing is paid nothing');
    assert.equal(messengerOwed(contested, 'idle'), false);

    const catcher = pay(lost, 'r', 'raid'), helper = pay(lost, 's', 'raid');
    assert.deepEqual([catcher.wins, catcher.caughtReal, helper.wins, helper.caughtReal], [2, true, 1, false]);
    assert.equal(helper.ryo, Math.round(FULL * MERCHANT_RAID_WIN_RYO_SHARE));
    assert.equal(helper.boneCharms, MERCHANT_RAID_WIN_CHARMS);
    assert.equal(catcher.ryo, Math.round(FULL * (2 * MERCHANT_RAID_WIN_RYO_SHARE + MESSENGER_CATCH_BONUS_RYO_SHARE)));
    assert.equal(catcher.boneCharms, 2 * MERCHANT_RAID_WIN_CHARMS + MESSENGER_CATCH_BONUS_CHARMS);
    // Opening a decoy pays the win and nothing more: two decoy wins pay exactly twice one.
    const decoys = { ...lost, caughtRealBy: null };
    assert.equal(pay(decoys, 'r', 'raid').ryo, 2 * helper.ryo);
    assert.equal(pay(lost, 'nobody', 'raid').ryo, 0);
    assert.equal(pay(contested, 'r', 'raid').ryo, 0, 'asking the informant is not a win');
    assert.equal(pay({ ...lost, status: 'stopped' }, 'r', 'raid').ryo, 0, 'a stopped event pays nobody');
});

test('a raider\'s view never says which courier is real, and shows a satchel only from beside it', () => {
    let run = must(messengerVote(start(), 'd', 1));
    run = must(messengerEscort(run, 'e', 1, T0 + MUSTER - 1_000));
    run = advanceMessenger(run, T0 + MUSTER).run;
    run = must(messengerAskInformant(run, 'r'));
    run = must(messengerSecondClue(must(messengerAskInformant(run, 'r2')), 'r2'));
    const real = run.real!;
    assert.equal(real, 1);
    const at = messengerCourierSector(run.couriers[real]!);
    const now = RUN_AT;

    const far = messengerView(run, { slug: 'r', side: 'raid', sector: run.informantSector, loginRyo: 1000 }, now);
    assert.ok(far.couriers.every((courier) => courier.real === null && courier.marks === null && courier.escorts === null && courier.npcGuards === null));
    assert.ok(far.couriers.every((courier) => courier.route === null && courier.votes === null && courier.fitsClues === null && !courier.canWaylay));
    assert.equal(far.me.vote, null);
    assert.equal(far.informantSector, run.informantSector);
    assert.equal(far.me.clues.length, 1, 'only this raider\'s own clue');
    assert.deepEqual([far.me.atInformant, far.me.canAsk, far.me.canBuy, far.me.clueCost], [true, false, true, 250]);
    assert.equal(far.me.minder?.sourceId, messengerMinderSource(run.id));
    // Nothing in the whole reply gives the real courier away: it reads the same whichever courier is real.
    const text = (view: unknown) => JSON.stringify(view);
    for (const other of [0, 2]) {
        const swapped = { ...run, real: other, clues: {} };
        const plain = { ...run, clues: {} };
        assert.equal(text(messengerView(swapped, { slug: 'x', side: 'raid', sector: 999 }, now)), text(messengerView(plain, { slug: 'x', side: 'raid', sector: 999 }, now)));
    }
    assert.doesNotMatch(text(far), /"votes":\d|"route":\[/);

    const beside = messengerView(run, { slug: 'r', side: 'raid', sector: at }, now);
    const seen = beside.couriers.filter((courier) => courier.here);
    assert.ok(seen.length >= 1);
    for (const courier of seen) {
        assert.deepEqual(courier.marks, run.couriers[courier.index]!.marks);
        assert.equal(courier.real, null);
        assert.equal(courier.canWaylay, true);
        assert.equal(typeof courier.fitsClues, 'boolean');
    }
    assert.equal(beside.couriers[real]!.escorts, 1);
    assert.equal(beside.couriers[real]!.fitsClues, true);
    assert.equal(beside.me.atInformant, false);
    assert.equal(beside.me.minder, null);

    // A bystander of neither village sees the satchel beside them and nothing else.
    const passing = messengerView(run, { slug: 'p', side: null, sector: at }, now);
    assert.deepEqual([passing.informantSector, passing.stake, passing.couriers[real]!.real, passing.couriers[real]!.canWaylay], [null, null, null, false]);

    // A defender sees everything their village knows, and nothing of the raiders' clues or the informant.
    const mine = messengerView(run, { slug: 'd', side: 'defend', sector: null, fullRyo: 4000 }, now);
    assert.deepEqual(mine.couriers.map((courier) => courier.real), [false, true, false]);
    assert.ok(mine.couriers.every((courier) => courier.marks && courier.route && courier.votes !== null));
    assert.deepEqual([mine.me.vote, mine.informantSector, mine.me.clues.length, mine.me.waylaysLeft], [1, null, 0, 0]);
    assert.deepEqual(mine.stake, { ryo: 4000, boneCharms: MERCHANT_GUARD_CHARMS, bonus: null });
    assert.equal(messengerView(run, { slug: 'e', side: 'defend', sector: at }, now).me.escort, 1);
    // During the muster not even a defender is told: nobody is real yet.
    assert.ok(messengerView(start(), { slug: 'd', side: 'defend', sector: null }, T0).couriers.every((courier) => courier.real === null));

    // An opened satchel is shown to everyone, wherever they stand.
    const fake = decoy(run);
    const opened = must(messengerWaylay({ ...run, couriers: run.couriers.map((courier, index) => index === fake ? { ...courier, npcGuards: 0 } : courier) }, 'r', fake, null, now));
    const after = messengerView(opened, { slug: 'r2', side: 'raid', sector: 999 }, now);
    assert.equal(after.couriers[fake]!.real, false);
    assert.deepEqual(after.couriers[fake]!.marks, run.couriers[fake]!.marks);
    assert.ok(after.couriers.filter((courier) => courier.index !== fake).every((courier) => courier.real === null));
    assert.equal(after.me.clues.length, 2);
    // Once it is over, everyone is told.
    const over = advanceMessenger(run, T0 + MUSTER + 40 * HOP).run;
    assert.deepEqual(messengerView(over, { slug: 'r', side: 'raid', sector: null }, now).couriers.map((courier) => courier.real), [false, true, false]);
});

test('the villages are told when the couriers leave, and each herald has a key of its own', () => {
    const before = start();
    const after = advanceMessenger(before, T0 + MUSTER).run;
    const news = messengerNews(before, after);
    assert.deepEqual(news.map((entry) => [entry.key, entry.to]), [['left:defend', 'defend'], ['left:raid', 'raid']]);
    assert.match(news[1]!.text, new RegExp(`informant in sector ${after.informantSector}`));
    assert.doesNotMatch(news.map((entry) => entry.text).join(' '), /cord|wax|stamp/, 'no herald names the real satchel');
    assert.deepEqual(messengerNews(after, after), []);
    const done = advanceMessenger(after, T0 + MUSTER + 40 * HOP).run;
    assert.deepEqual(messengerNews(after, done).map((entry) => entry.key), ['delivered']);
    assert.deepEqual(messengerNews(before, { ...before, status: 'stopped' }), []);
});

test('nothing hidden is drawn from the public id: the same id with another secret is another event', () => {
    const make = (secret: string, id = 'abc123def456') => newMessengerRun({ id, secret, defendVillage: DEFEND, raidVillage: RAID, now: T0, hopMs: HOP, musterMs: MUSTER })!;
    assert.equal(newMessengerRun({ id: 'abc123def456', secret: '', defendVillage: DEFEND, raidVillage: RAID, now: T0 }), null, 'an event without a secret is refused');
    const runs = Array.from({ length: 40 }, (_, n) => advanceMessenger(make(`secret-${n}-0123456789abcdef`), T0 + MUSTER).run);
    assert.ok(runs.every((run) => run.id === 'abc123def456'));
    const distinct = (pick: (run: MessengerRun) => unknown) => new Set(runs.map((run) => JSON.stringify(pick(run)))).size;
    assert.equal(distinct((run) => run.real), 3, 'the real courier of an unvoted event');
    assert.ok(distinct((run) => run.couriers.map((courier) => courier.marks)) > 20, 'the satchels');
    assert.equal(distinct((run) => messengerCluesOf(must(messengerAskInformant(run, 'r')), 'r')[0]!.kind === messengerClueKinds(run.couriers.map((courier) => courier.marks), run.real!)[0]), 2, 'the order a raider is told the marks in');
    assert.ok(distinct((run) => run.couriers.map((courier) => courier.route)) > 1, 'the roads');
    assert.ok(distinct((run) => run.informantSector) > 1, 'the informant\'s sector');
    // And the id decides none of it: another id with the same secret is the same draw.
    const a = advanceMessenger(make(SECRET, 'abc123def456'), T0 + MUSTER).run, b = advanceMessenger(make(SECRET, 'zzz999zzz999'), T0 + MUSTER).run;
    assert.deepEqual([a.real, a.couriers.map((courier) => [courier.marks, courier.route]), a.informantSector], [b.real, b.couriers.map((courier) => [courier.marks, courier.route]), b.informantSector]);
    assert.deepEqual(messengerCluesOf(must(messengerAskInformant(a, 'r')), 'r'), messengerCluesOf(must(messengerAskInformant(b, 'r')), 'r'));
});

test('the secret is in no view, for either village, at any stage, and in no fight source', () => {
    const muster = must(messengerVote(start(), 'd', 0));
    let run = advanceMessenger(muster, T0 + MUSTER).run;
    run = must(messengerSecondClue(must(messengerAskInformant(run, 'r')), 'r'));
    const over = advanceMessenger(run, T0 + MUSTER + 40 * HOP).run;
    assert.equal(run.secret, SECRET);
    for (const stage of [muster, run, over, { ...run, status: 'stopped' as const }]) {
        for (const side of ['raid', 'defend', null] as const) {
            for (const sector of [null, stage.gate, stage.informantSector, messengerCourierSector(stage.couriers[0]!)]) {
                const text = JSON.stringify(messengerView(stage, { slug: side === 'defend' ? 'd' : 'r', side, sector, fullRyo: 4000, loginRyo: 1000 }, T0 + MUSTER + 1_000));
                assert.ok(!text.includes(SECRET), `${stage.status}, ${side}, sector ${sector}`);
                assert.doesNotMatch(text, /"secret"/);
            }
        }
    }
    assert.ok(!messengerGuardSource(run.id, 0, 1).includes(SECRET) && !messengerMinderSource(run.id).includes(SECRET));
    assert.ok(!JSON.stringify(messengerNews(muster, run)).includes(SECRET));
});
