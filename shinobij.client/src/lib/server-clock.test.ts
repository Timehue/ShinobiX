import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { noteServerTime, observeServerDeadline, serverNow, serverClockOffsetMs, hasServerClockSample, resetServerClock } from './server-clock.js';

beforeEach(() => resetServerClock());

test('an unsampled clock behaves exactly like Date.now()', () => {
    assert.equal(hasServerClockSample(), false);
    assert.equal(serverClockOffsetMs(), 0);
    assert.ok(Math.abs(serverNow() - Date.now()) <= 1);
});

test('a healthy clock is left alone (round-trip noise must not jitter countdowns)', () => {
    const now = Date.now();
    noteServerTime(now + 120, now - 240, now); // server stamp ~mid-flight of a 240ms trip
    assert.equal(serverClockOffsetMs(), 0);
    assert.equal(hasServerClockSample(), true, 'a valid zero-offset sample is still authoritative');
});

test('a browser running minutes behind reads the server clock, not its own', () => {
    const localNow = Date.now();
    const serverAhead = localNow + 180_000; // the 183s-travel symptom
    noteServerTime(serverAhead, localNow, localNow);
    assert.equal(serverClockOffsetMs(), 180_000);
    assert.ok(Math.abs(serverNow() - serverAhead) <= 5);
});

test('a browser running ahead is corrected too (the "Claim does nothing" case)', () => {
    const localNow = Date.now();
    noteServerTime(localNow - 90_000, localNow, localNow);
    assert.equal(serverClockOffsetMs(), -90_000);
});

test('garbage and slow samples are ignored rather than adopted', () => {
    const now = Date.now();
    for (const bad of [undefined, null, 'soon', NaN, Infinity, 0, -1]) {
        noteServerTime(bad, now, now);
        assert.equal(serverClockOffsetMs(), 0);
        assert.equal(hasServerClockSample(), false);
    }
    // A round trip this slow makes the stamp stale — its midpoint is a guess.
    noteServerTime(now + 180_000, now - 30_000, now);
    assert.equal(serverClockOffsetMs(), 0);
    assert.equal(hasServerClockSample(), false);
});

test('resetting the clock also clears its sampled state', () => {
    noteServerTime(Date.now());
    assert.equal(hasServerClockSample(), true);
    resetServerClock();
    assert.equal(hasServerClockSample(), false);
});

test('sentAt is optional; the round-trip bias stays inside the deadband', () => {
    const now = Date.now();
    noteServerTime(now, undefined, now); // no RTT correction available
    assert.equal(serverClockOffsetMs(), 0);
    noteServerTime(now + 180_000, undefined, now);
    assert.equal(serverClockOffsetMs(), 180_000);
});

test('a settled offset is not re-adopted on every beat', () => {
    const now = Date.now();
    noteServerTime(now + 180_000, now, now);
    noteServerTime(now + 180_150, now + 100, now + 100); // same drift, new sample
    assert.equal(serverClockOffsetMs(), 180_000);        // unchanged — no jitter
});

test('a mounted lesson follows corrections in both directions without announcing twice', t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2027-01-01T12:00:00Z') });
    const states: boolean[] = [];
    const stop = observeServerDeadline(Date.now() + 20_000, ready => states.push(ready));
    t.after(stop);
    assert.deepEqual(states, [false]);
    noteServerTime(Date.now() + 80_000);
    assert.deepEqual(states, [false, true]);
    noteServerTime(Date.now() + 90_000);
    noteServerTime(Date.now() - 15_000);
    assert.deepEqual(states, [false, true, false]);
    t.mock.timers.tick(34_999);
    assert.deepEqual(states, [false, true, false]);
    t.mock.timers.tick(1);
    assert.deepEqual(states, [false, true, false, true]);
    stop();
    noteServerTime(Date.now() - 120_000);
    t.mock.timers.tick(180_000);
    assert.deepEqual(states, [false, true, false, true], 'closing the panel cancels both timer and clock listener');
});

test('a weekly refresh can be scheduled several days ahead on the server clock', t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2027-01-01T12:00:00Z') });
    noteServerTime(Date.now() - 90_000);
    const reset = Date.parse('2027-01-04T00:00:00Z');
    const states: boolean[] = [];
    t.after(observeServerDeadline(reset, ready => states.push(ready)));
    t.mock.timers.tick(reset - Date.now());
    assert.deepEqual(states, [false]);
    t.mock.timers.tick(90_000);
    assert.deepEqual(states, [false, true]);
});

test('an already completed session is ready immediately and invalid times are ignored', t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 150_000 });
    const states: boolean[] = [];
    for (const at of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 150_000]) {
        t.after(observeServerDeadline(at, ready => states.push(ready)));
    }
    t.mock.timers.tick(1_000);
    assert.deepEqual(states, [true]);
});
