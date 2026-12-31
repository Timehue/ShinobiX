import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { VILLAGE_OUTSKIRTS, CASTLE_SECTORS, CINDERHOLD_SECTORS } from './sector-geo.js';
import { questItem } from './quest-items.js';
import {
    WKOP_CAMP_SECTORS, WKOP_CAPTAIN_TRIES_PER_DAY, WKOP_FIGHT_MS, WKOP_HOLD_NAME, WKOP_WRIT_ID, newWeeklyOp, parseWkopFightSource, weeklyOpView, wkopCampSector,
    wkopCaptainForms, wkopFightSettled, wkopFightSource, wkopFightSpec, wkopFightStarted, wkopLedgerTaken, wkopLieutenantCaught, wkopNames, wkopPay, wkopPlan, wkopStage,
    wkopTimedOut, wkopTriesLeft, type WeeklyOp,
} from './weekly-operation.js';

/*
 * The weekly Operation's rules: the order of its three parts, and what each
 * part's result makes of the next.
 */

const WEEK = 'w155';
const CAMP = wkopCampSector(WEEK);
const DAY = '2026-12-24';
const ready = (rating: 'ghost' | 'quiet' | 'loud', opening: 'ambush' | 'cornered' | 'alert'): WeeklyOp =>
    wkopLieutenantCaught(wkopLedgerTaken(newWeeklyOp(WEEK), rating, 100), opening, 200);
const started = (op: WeeklyOp, now = 1_000, day = DAY): WeeklyOp => {
    const done = wkopFightStarted(op, CAMP, op.fights, now, day);
    assert.equal(done.ok, true, JSON.stringify(done));
    return (done as { op: WeeklyOp }).op;
};
const view = (op: WeeklyOp, writs = 0) => weeklyOpView(op, { endsAt: 9_999, loginRyo: 1_000, writs, day: DAY, now: 1_000 });

describe('the weekly Operation', () => {
    it('names one crew and one camp a week, the same for everyone, on open wild land', () => {
        assert.deepEqual(wkopNames(WEEK), wkopNames(WEEK));
        assert.match(wkopNames(WEEK).crew, /^the .+ crew$/);
        assert.match(wkopNames(WEEK).captain, /^Captain /);
        const gates = Object.values(VILLAGE_OUTSKIRTS);
        for (let week = 100; week < 200; week += 1) {
            const camp = wkopCampSector(`w${week}`);
            assert.ok(WKOP_CAMP_SECTORS.includes(camp));
            assert.equal(gates.includes(camp) || CASTLE_SECTORS.includes(camp) || CINDERHOLD_SECTORS.includes(camp), false, `week ${week} camps at ${camp}`);
        }
        assert.ok(new Set(Array.from({ length: 30 }, (_, week) => wkopCampSector(`w${week + 100}`))).size > 5, 'the camp moves from week to week');
    });

    it('takes its parts in order: a hunt that ended before the ledger was taken does not count', () => {
        const fresh = newWeeklyOp(WEEK);
        assert.equal(wkopStage(fresh), 1);
        assert.equal(wkopLieutenantCaught(fresh, 'cornered', 50), fresh, 'no ledger yet');
        const ledger = wkopLedgerTaken(fresh, 'quiet', 100);
        assert.equal(wkopStage(ledger), 2);
        assert.equal(wkopLedgerTaken(ledger, 'ghost', 150), ledger, 'the first job of the week is the ledger');
        assert.equal(wkopLieutenantCaught(ledger, 'cornered', 99), ledger, 'a hunt that ended before the ledger was taken');
        const hunted = wkopLieutenantCaught(ledger, 'alert', 100);
        assert.equal(wkopStage(hunted), 3);
        assert.equal(wkopLieutenantCaught(hunted, 'ambush', 300), hunted, 'the first hunt after the ledger is the lieutenant');
        assert.equal(wkopFightStarted(ledger, CAMP, 0, 1_000, DAY).ok, false, 'no fight at the camp before the lieutenant is run down');
        assert.equal(wkopFightStarted(fresh, CAMP, 0, 1_000, DAY).ok, false);
    });

    it('lets the ledger job decide the outer guards and the hunt decide the writs and the forms', () => {
        assert.deepEqual(wkopPlan(ready('ghost', 'cornered')), { guards: 0, guardsLeft: 0, forms: 1, writs: 2, next: 'captain' });
        assert.deepEqual(wkopPlan(ready('ghost', 'ambush')), { guards: 0, guardsLeft: 0, forms: 1, writs: 2, next: 'captain' });
        assert.deepEqual(wkopPlan(ready('quiet', 'alert')), { guards: 1, guardsLeft: 1, forms: 2, writs: 1, next: 'guard' });
        assert.deepEqual(wkopPlan(ready('loud', 'alert')), { guards: 2, guardsLeft: 2, forms: 2, writs: 1, next: 'guard' });
        assert.equal(wkopPlan(newWeeklyOp(WEEK)).next, null);
    });

    it('builds a guard with no Hold, and a captain with the Hold and one or two forms', () => {
        const guard = wkopFightSpec(ready('loud', 'alert'), 'guard');
        assert.deepEqual([guard.archetype, guard.forms, guard.holdName], ['bruiser', undefined, undefined]);
        assert.equal(guard.name, wkopNames(WEEK).guard);
        const hard = wkopFightSpec(ready('loud', 'alert'), 'captain');
        assert.deepEqual([hard.archetype, hard.holdName, hard.forms?.phases.length], ['boss', WKOP_HOLD_NAME, 2]);
        const eased = wkopFightSpec(ready('loud', 'cornered'), 'captain');
        assert.equal(eased.forms?.phases.length, 1);
        assert.equal(eased.forms?.phases[0]!.id, hard.forms?.phases[0]!.id, 'it is the last form that goes');
        assert.notEqual(eased.forms?.id, hard.forms?.id);
        const phases = wkopCaptainForms(WEEK, 2).phases;
        assert.ok(phases[0]!.atHpPct > phases[1]!.atHpPct, 'forms are sorted by descending threshold');
        for (const phase of phases) {
            assert.ok(phase.cutscene.lines.length >= 1 && phase.cutscene.lines.length <= 3);
            assert.equal(/[{}]/.test(phase.summary + (phase.mechanic && 'tell' in phase.mechanic ? phase.mechanic.tell : '')), false);
        }
        assert.equal(questItem(WKOP_WRIT_ID)?.kind, 'tool', 'the Hold answers to a real quest tool');
    });

    it('walks the camp: each guard in turn, then the captain, and a lost fight costs only the attempt', () => {
        let op = ready('loud', 'alert');
        assert.equal(wkopFightStarted(op, CAMP === 2 ? 3 : 2, 0, 1_000, DAY).ok, false, 'not from another sector');
        assert.equal(wkopFightStarted(op, CAMP, 1, 1_000, DAY).ok, false, 'not a fight number that is not next');
        op = started(op);
        assert.equal(op.fight?.stage, 'guard');
        assert.equal(wkopFightStarted(op, CAMP, op.fights + 1, 1_001, DAY).ok, false, 'one fight at a time');
        assert.deepEqual(wkopFightStarted(op, CAMP, op.fights, 1_001, DAY), { ok: true, op }, 'a retried start is the same fight');
        assert.equal(wkopFightSettled(op, 5, true, 1_100), op, 'not this fight');
        const lost = wkopFightSettled(op, 0, false, 1_100);
        assert.deepEqual([lost.guardsDown, lost.fights, lost.fight], [0, 1, null]);
        op = wkopFightSettled(started(lost), 1, true, 1_200);
        op = wkopFightSettled(started(op), 2, true, 1_300);
        assert.deepEqual([op.guardsDown, wkopPlan(op).next, op.captainTries], [2, 'captain', 0], 'guard fights are not counted against the day');
        op = started(op);
        assert.deepEqual([op.fight?.stage, op.captainTries, wkopTriesLeft(op, DAY)], ['captain', 1, WKOP_CAPTAIN_TRIES_PER_DAY - 1]);
        assert.equal(started(op).captainTries, 1, 'a retried start does not cost a second try');
        const beaten = wkopFightSettled(op, 3, true, 1_400);
        assert.deepEqual([wkopStage(beaten), beaten.captainDownAt, wkopPlan(beaten).next], [4, 1_400, null]);
        assert.equal(wkopFightStarted(beaten, CAMP, beaten.fights, 1_500, DAY).ok, false, 'the captain falls once');
    });

    it('allows a few tries at the captain a day, and counts a fight that never reported as lost', () => {
        let op = ready('ghost', 'cornered');
        for (let n = 0; n < WKOP_CAPTAIN_TRIES_PER_DAY; n += 1) op = wkopFightSettled(started(op), op.fights, false, 2_000);
        assert.equal(wkopTriesLeft(op, DAY), 0);
        assert.equal(wkopFightStarted(op, CAMP, op.fights, 2_000, DAY).ok, false);
        const tomorrow = started(op, 3_000, '2026-12-25');
        assert.equal(tomorrow.captainTries, 1);
        assert.equal(wkopTimedOut(tomorrow, 3_000 + WKOP_FIGHT_MS - 1), tomorrow);
        const gone = wkopTimedOut(tomorrow, 3_000 + WKOP_FIGHT_MS);
        assert.deepEqual([gone.fight, gone.fights], [null, tomorrow.fights + 1]);
        assert.equal(wkopFightSettled(gone, tomorrow.fights, true, 9_999_999), gone, 'a result that arrives after the fight was given up changes nothing');
    });

    it('seals fight ids it can read back', () => {
        const op = { ...ready('ghost', 'alert'), fights: 7 };
        assert.equal(wkopFightSource(op), 'wkop-w155:7');
        assert.deepEqual(parseWkopFightSource('wkop-w155:7'), { week: 'w155', attempt: 7 });
        assert.equal(parseWkopFightSource('infil-abcdef:0'), null);
        assert.equal(parseWkopFightSource('wkop-155:0'), null);
    });

    it('tells the player what each result changed', () => {
        const start = view(newWeeklyOp(WEEK));
        assert.deepEqual(start.stages.map((stage) => stage.state), ['open', 'locked', 'locked']);
        assert.equal(start.camp, null);
        const ghost = view(wkopLedgerTaken(newWeeklyOp(WEEK), 'ghost', 100));
        assert.deepEqual(ghost.stages.map((stage) => stage.state), ['done', 'open', 'locked']);
        assert.equal(ghost.stages[0].result, 'ghost');
        assert.match(ghost.stages[0].carry, /two outer guards are away/);
        assert.match(view(wkopLedgerTaken(newWeeklyOp(WEEK), 'quiet', 100)).stages[0].carry, /one outer guard stayed/);
        assert.match(view(wkopLedgerTaken(newWeeklyOp(WEEK), 'loud', 100)).stages[0].carry, /both outer guards are at the camp/);
        const camp = view(ready('quiet', 'cornered'), 2);
        assert.deepEqual(camp.stages.map((stage) => stage.state), ['done', 'done', 'open']);
        assert.match(camp.stages[1].carry, /two stand-down writs/);
        assert.match(camp.stages[1].carry, /changes form once/);
        assert.match(view(ready('quiet', 'alert')).stages[1].carry, /one stand-down writ/);
        assert.deepEqual([camp.camp?.sector, camp.camp?.guardsLeft, camp.camp?.forms, camp.camp?.writs, camp.camp?.next.stage, camp.camp?.next.sourceId], [CAMP, 1, 1, 2, 'guard', 'wkop-w155:0']);
        assert.match(camp.stages[2].text, new RegExp(`sector ${CAMP}\\b`));
        const done = view({ ...ready('ghost', 'alert'), captainDownAt: 500 });
        assert.deepEqual([done.stage, done.camp, done.stages[2].state], [4, null, 'done']);
        // No new copy calls it a quest.
        for (const seen of [start, ghost, camp, done]) assert.equal(/quest/i.test(JSON.stringify(seen.stages)), false);
        assert.deepEqual(wkopPay(1_000), { ryo: 3_000, boneCharms: start.pay.boneCharms, fateShards: start.pay.fateShards });
    });
});
