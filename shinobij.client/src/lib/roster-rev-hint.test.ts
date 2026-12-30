import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRosterHintScheduler, onRosterRev, publishRosterRev } from './roster-rev-hint';

test('roster listeners survive new connections and stop receiving hints after sign-out', () => {
    const received: string[] = [];
    const off = onRosterRev(rev => received.push(rev));
    try {
        publishRosterRev('a.2');
        const second = onRosterRev(rev => received.push('next ' + rev));
        try {
            publishRosterRev('a.3');
            off();
            publishRosterRev('a.4');
        } finally { second(); }
    } finally { off(); }
    publishRosterRev('a.5');
    assert.deepEqual(received, ['a.2', 'a.3', 'next a.3', 'next a.4']);
});

function harness(random = 0.5) {
    let t = 0, held: string | null = 'a.1', polls = 0;
    const timers: { at: number; fn: () => void }[] = [];
    const s = createRosterHintScheduler({
        heldRev: () => held, poll: () => { polls++; },
        random: () => random, now: () => t,
        setTimer: (fn, ms) => { const timer = { at: t + ms, fn }; timers.push(timer); return timer; },
        clearTimer: x => { const i = timers.indexOf(x as never); if (i >= 0) timers.splice(i, 1); },
    });
    const advance = (ms: number) => {
        t += ms;
        for (const timer of [...timers].sort((a, b) => a.at - b.at)) {
            if (timer.at > t) continue;
            timers.splice(timers.indexOf(timer), 1);
            timer.fn();
        }
    };
    return { s, advance, setHeld: (r: string | null) => { held = r; }, polls: () => polls, pending: () => timers.length };
}

test('a new revision polls once after the jittered delay', () => {
    const h = harness(0.5); // 250 + 0.5 * 2500 = 1500 ms
    h.s.hint('a.2');
    h.advance(1499); assert.equal(h.polls(), 0);
    h.advance(1); assert.equal(h.polls(), 1);
});

test('the revision already held does nothing', () => {
    const h = harness();
    h.s.hint('a.1');
    assert.equal(h.pending(), 0);
});

test('hints during a pending poll fold into it', () => {
    const h = harness();
    h.s.hint('a.2'); h.s.hint('a.3'); h.s.hint('a.4');
    h.advance(10_000);
    assert.equal(h.polls(), 1);
});

test('a regular poll that catches up first cancels the early one', () => {
    const h = harness();
    h.s.hint('a.2');
    h.setHeld('a.2');
    h.advance(10_000);
    assert.equal(h.polls(), 0);
});

test('polls stay at least minGap apart', () => {
    const h = harness(0); // 250 ms delay
    h.s.hint('a.2'); h.advance(250); assert.equal(h.polls(), 1);
    h.setHeld('a.2');
    // The last poll ran at 250 ms, so the next may not run before 5250 ms.
    h.s.hint('a.3'); h.advance(4999); assert.equal(h.polls(), 1);
    h.advance(1); assert.equal(h.polls(), 2);
});

test('different clients spread their polls across the jitter window', () => {
    const lo = harness(0), hi = harness(0.99);
    lo.s.hint('a.2'); hi.s.hint('a.2');
    lo.advance(300); hi.advance(300);
    assert.equal(lo.polls(), 1);
    assert.equal(hi.polls(), 0);
});

test('dispose cancels a pending poll', () => {
    const h = harness();
    h.s.hint('a.2'); h.s.dispose();
    h.advance(10_000);
    assert.equal(h.polls(), 0);
});
