import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    scoreSkysplit, skysplitDemoEvents, skysplitRingPeriod, skysplitLaunchScore, skysplitCleanSwipe, skysplitPose, skysplitGrain,
    readSkysplitEvents, skysplitSwipeResult, skysplitTolerance,
    SKYSPLIT_READY_MS, SKYSPLIT_LAUNCH_LIMIT_MS, SKYSPLIT_SWIPE_GAP_MS, SKYSPLIT_BILLETS, SKYSPLIT_MAX_SWIPES, SKYSPLIT_FIELD_ASPECT,
    type SkysplitEvent, type SkysplitLevel, type SkysplitSwipe,
} from './skysplit';

const LEVELS: SkysplitLevel[] = [1, 4, 7];
const END = 60_000;
const onMark = (seed: number): SkysplitEvent => ({ kind: 'launch', at: SKYSPLIT_READY_MS + skysplitRingPeriod(seed) });
/** A swipe through a piece's centre, `degrees` off its grain. */
function swipeAt(seed: number, level: SkysplitLevel, events: SkysplitEvent[], at: number, degrees: number): SkysplitSwipe {
    const state = scoreSkysplit(seed, level, events, END, true)!;
    const piece = state.pieces.find(candidate => candidate.state === 'whole' && !candidate.knot)!;
    const pose = skysplitPose(piece, state.launch!, at), angle = pose.angle + degrees * Math.PI / 180;
    return { kind: 'swipe', at, x1: pose.x - Math.cos(angle) * 12 / SKYSPLIT_FIELD_ASPECT, y1: pose.y - Math.sin(angle) * 12,
        x2: pose.x + Math.cos(angle) * 12 / SKYSPLIT_FIELD_ASPECT, y2: pose.y + Math.sin(angle) * 12 };
}

test('a perfect run is reachable on every level and every seed tried', () => {
    for (const level of LEVELS) {
        for (let seed = 1; seed <= 400; seed++) {
            const events = skysplitDemoEvents(seed * 7919, level);
            const run = scoreSkysplit(seed * 7919, level, events, END)!;
            assert.equal(run.tally.billets, SKYSPLIT_BILLETS, `level ${level} seed ${seed}: ${JSON.stringify(run.tally)}`);
            assert.equal(run.performance, 10);
            assert.equal(run.failed, false);
            assert.equal(run.tally.splinters + run.tally.glances, 0);
            assert.ok(events.length <= SKYSPLIT_MAX_SWIPES + 1);
        }
    }
});

test('the same seed and input always replay to the same result', () => {
    const events = skysplitDemoEvents(424242, 7);
    assert.deepEqual(scoreSkysplit(424242, 7, events, END), scoreSkysplit(424242, 7, structuredClone(events), END));
    assert.notDeepEqual(scoreSkysplit(424242, 7, events, END)!.pieces, scoreSkysplit(424243, 7, events, END, true)!.pieces);
});

test('the launch is graded by how close it lands to the ring meeting the mark', () => {
    const seed = 99, mark = SKYSPLIT_READY_MS + skysplitRingPeriod(seed);
    assert.equal(skysplitLaunchScore(seed, mark), 2);
    assert.equal(skysplitLaunchScore(seed, mark + 60), 2);
    assert.equal(skysplitLaunchScore(seed, mark - 120), 1);
    assert.equal(skysplitLaunchScore(seed, mark + 400), 0);
    // The second pass of the ring is as good as the first.
    assert.equal(skysplitLaunchScore(seed, mark + skysplitRingPeriod(seed)), 2);
    // A tap the moment the ring appears is early, not on time.
    assert.equal(skysplitLaunchScore(seed, SKYSPLIT_READY_MS + 300), 0);
    const clean = scoreSkysplit(seed, 1, [{ kind: 'launch', at: mark }], END)!;
    const poor = scoreSkysplit(seed, 1, [{ kind: 'launch', at: mark + 400 }], END)!;
    assert.ok(clean.launch.airMs > poor.launch.airMs, 'a clean launch buys air time');
});

test('a swipe along the grain splits, across it splinters, and wide of it misses', () => {
    for (const level of LEVELS) {
        const seed = 5150, launch = [onMark(seed)], at = launch[0].at + 900, tolerance = skysplitTolerance(level);
        // Level 1 has no knot, so use it for the plain angle rule on every tolerance.
        const along = scoreSkysplit(seed, 1, [...launch, swipeAt(seed, 1, launch, at, 0)], END, true)!;
        assert.deepEqual([along.tally.splits, along.pieces.length], [1, 3]);
        const state = scoreSkysplit(seed, level, launch, END, true)!;
        const log = { ...state.pieces[0], knot: undefined };
        const result = (degrees: number) => skysplitSwipeResult(log, state.launch!, level, swipeAt(seed, 1, launch, at, 0) && offGrain(log, state.launch!, at, degrees));
        assert.equal(result(tolerance - 1), 'split');
        assert.equal(result(-(tolerance - 1)), 'split');
        assert.equal(result(tolerance + 1), 'splinter');
        assert.equal(result(90), 'splinter');
        assert.equal(skysplitSwipeResult(log, state.launch!, level, { kind: 'swipe', at, x1: 2, y1: 95, x2: 8, y2: 97 }), undefined);
    }
});
function offGrain(piece: Parameters<typeof skysplitPose>[0], launch: Parameters<typeof skysplitPose>[1], at: number, degrees: number): SkysplitSwipe {
    const pose = skysplitPose(piece, launch, at), angle = pose.angle + degrees * Math.PI / 180;
    return { kind: 'swipe', at, x1: pose.x - Math.cos(angle) * 12 / SKYSPLIT_FIELD_ASPECT, y1: pose.y - Math.sin(angle) * 12,
        x2: pose.x + Math.cos(angle) * 12 / SKYSPLIT_FIELD_ASPECT, y2: pose.y + Math.sin(angle) * 12 };
}

test('a swipe over the knot glances off and leaves the log whole', () => {
    const seed = 31337, launch = [onMark(seed)], at = launch[0].at + 800;
    const state = scoreSkysplit(seed, 4, launch, END, true)!, log = state.pieces[0];
    assert.ok(log.knot, 'a level 4 log has a knot');
    assert.equal(scoreSkysplit(seed, 1, launch, END, true)!.pieces[0].knot, undefined);
    // Along the grain, but pushed to the knot's side.
    const grain = skysplitGrain(log, state.launch!, at), push = log.knot.across;
    const dx = -Math.sin(grain.angle) * push / SKYSPLIT_FIELD_ASPECT, dy = Math.cos(grain.angle) * push;
    const overKnot: SkysplitSwipe = { kind: 'swipe', at, x1: grain.x1 + dx, y1: grain.y1 + dy, x2: grain.x2 + dx, y2: grain.y2 + dy };
    const glanced = scoreSkysplit(seed, 4, [...launch, overKnot], END, true)!;
    assert.deepEqual([glanced.tally.glances, glanced.tally.splits, glanced.pieces[0].state], [1, 0, 'whole']);
    const clear = scoreSkysplit(seed, 4, [...launch, skysplitCleanSwipe(log, state.launch!, at)], END, true)!;
    assert.deepEqual([clear.tally.glances, clear.tally.splits], [0, 1]);
    // Level 7 has a second knot on one of the halves.
    const hard = scoreSkysplit(seed, 7, skysplitDemoEvents(seed, 7).slice(0, 2), END, true)!;
    assert.equal(hard.pieces.filter(piece => piece.knot).length, 2);
});

test('one swipe never cuts the halves it just made, and a billet cannot be cut again', () => {
    const seed = 2024, events = skysplitDemoEvents(seed, 1);
    const first = scoreSkysplit(seed, 1, events.slice(0, 2), END, true)!;
    assert.deepEqual(first.pieces.map(piece => piece.state), ['split', 'whole', 'whole']);
    const done = scoreSkysplit(seed, 1, events, END)!;
    const billet = done.pieces.find(piece => piece.gen === 3)!;
    const extra = skysplitCleanSwipe(billet, done.launch, events.at(-1)!.at + 200);
    if (extra.at < done.launch.landAt) {
        const again = scoreSkysplit(seed, 1, [...events, extra], END)!;
        assert.deepEqual(again.tally, done.tally);
    }
});

test('a clean cut on one half never ruins the half tumbling beside it', () => {
    for (const level of LEVELS) {
        for (let seed = 1; seed <= 200; seed++) {
            const first = skysplitDemoEvents(seed * 104729, level).slice(0, 2);
            const state = scoreSkysplit(seed * 104729, level, first, END, true)!;
            // Straight after the split the halves still overlap, so a stroke through one crosses the other.
            for (const half of state.pieces.slice(1)) {
                const at = half.bornAt + SKYSPLIT_SWIPE_GAP_MS;
                const run = scoreSkysplit(seed * 104729, level, [...first, skysplitCleanSwipe(half, state.launch!, at)], END, true)!;
                assert.equal(run.tally.splinters + run.tally.glances, 0, `level ${level} seed ${seed}`);
                assert.ok(run.tally.splits >= 2);
                // The aimed half split; the other is split too (a chain) or still whole.
                assert.equal(run.pieces.find(piece => piece.id === half.id)!.state, 'split');
            }
        }
    }
});

test('scoring: launch points plus one per billet, failed only when nothing was split', () => {
    const seed = 77, events = skysplitDemoEvents(seed, 4);
    const whole = scoreSkysplit(seed, 4, events.slice(0, 1), END)!;
    assert.deepEqual([whole.performance, whole.failed, whole.tally.billets], [2, true, 0]);
    const one = scoreSkysplit(seed, 4, events.slice(0, 2), END)!;
    assert.deepEqual([one.performance, one.failed, one.tally.splits], [2, false, 1]);
    const ruined = scoreSkysplit(seed, 1, [events[0], swipeAt(seed, 1, [events[0]], events[0].at + 700, 90)], END)!;
    assert.deepEqual([ruined.tally.splinters, ruined.failed, ruined.finished], [1, true, true]);
});

test('a run is unfinished until every piece is settled or the stack has landed', () => {
    const seed = 808, events = skysplitDemoEvents(seed, 1), launchAt = events[0].at;
    assert.equal(scoreSkysplit(seed, 1, [], SKYSPLIT_READY_MS + 1000), null, 'waiting for the launch');
    assert.equal(scoreSkysplit(seed, 1, events.slice(0, 2), launchAt + 2000), null, 'still in the air');
    assert.ok(scoreSkysplit(seed, 1, events.slice(0, 2), launchAt + 20_000), 'landed');
    assert.ok(scoreSkysplit(seed, 1, events, events.at(-1)!.at), 'all eight billets cut');
    // Nobody launched: the log goes up weakly on its own when the ring times out.
    const idle = scoreSkysplit(seed, 1, [], SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_LIMIT_MS + 20_000)!;
    assert.deepEqual([idle.launch.auto, idle.launch.score, idle.failed], [true, 0, true]);
});

test('malformed or impossible input is rejected whole', () => {
    const seed = 12, good = skysplitDemoEvents(seed, 1);
    const bad = (events: unknown, elapsed = END) => assert.equal(readSkysplitEvents(events, elapsed), null);
    bad('nope'); bad([null]); bad([{ kind: 'swipe', at: 2000, x1: 1, y1: 1, x2: 50, y2: 50 }]);
    bad([{ kind: 'launch', at: SKYSPLIT_READY_MS }]);
    bad([{ kind: 'launch', at: SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_LIMIT_MS + 1 }]);
    bad([good[0], { ...good[1], x1: 101 }]);
    bad([good[0], { ...good[1], x2: (good[1] as SkysplitSwipe).x1, y2: (good[1] as SkysplitSwipe).y1 }]);
    bad([good[0], good[1], { ...good[1], at: good[1].at + 50 }]);
    bad([good[0], good[0]]);
    bad(good, good.at(-1)!.at - 500);
    bad([good[0], ...Array.from({ length: SKYSPLIT_MAX_SWIPES + 1 }, (_, index) => ({ ...good[1], at: good[1].at + index * 200 }))]);
    // A cut stamped after the stack landed is refused, not ignored.
    const late = { ...(good[1] as SkysplitSwipe), at: good[0].at + 30_000 };
    assert.equal(scoreSkysplit(seed, 1, [good[0], late], END), null);
    assert.ok(readSkysplitEvents(good, END));
});

test('pieces stay inside the field for the whole flight', () => {
    for (const level of LEVELS) {
        const seed = 4141, run = scoreSkysplit(seed, level, skysplitDemoEvents(seed, level), END)!;
        for (const piece of run.pieces) {
            for (let at = piece.bornAt; at <= run.launch.landAt; at += 50) {
                const pose = skysplitPose(piece, run.launch, at);
                assert.ok(pose.x >= 6 && pose.x <= 94 && pose.y >= 8 && pose.y <= 88.0001, `piece ${piece.id} at ${at}: ${pose.x}, ${pose.y}`);
            }
        }
    }
});
