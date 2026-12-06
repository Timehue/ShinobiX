import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLiveCrisisFeed, LIVE_CRISIS_STOP_GRACE_MS, type LiveCrisisFrame } from './live-crisis-feed.ts';
import type { WorldCrisisProjection } from '../../../shared/world-crisis';
import type { WorldCrisis80Projection } from '../../../shared/world-crisis-80';

function harness(crisisStatus = 'active', reckoningStatus = 'armed') {
    const crisis = { runId: 'a', status: crisisStatus } as unknown as WorldCrisisProjection;
    const reckoning = { runId: 'b', status: reckoningStatus } as unknown as WorldCrisis80Projection;
    const env = {
        fetches: 0,
        pollsStarted: 0,
        pollsStopped: 0,
        failNext: false,
        refresh: null as null | (() => Promise<void>),
        timers: new Map<number, { fn: () => void; ms: number }>(),
    };
    let timerId = 0;
    const subscribe = createLiveCrisisFeed({
        fetchCrisis: async () => { env.fetches += 1; return env.failNext ? null : crisis; },
        fetchReckoning: async () => (env.failNext ? null : reckoning),
        startPoll: (refresh) => {
            env.pollsStarted += 1;
            env.refresh = refresh;
            void refresh(); // visiblePoll's immediate first run
            return () => { env.pollsStopped += 1; };
        },
        setTimer: (fn, ms) => { env.timers.set(++timerId, { fn, ms }); return timerId; },
        clearTimer: (handle) => { env.timers.delete(handle as number); },
    });
    const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
    const runTimers = () => { for (const [id, timer] of [...env.timers]) { env.timers.delete(id); timer.fn(); } };
    return { env, subscribe, flush, runTimers, crisis, reckoning };
}

test('the first herald starts one poll and receives its first frame', async () => {
    const { env, subscribe, flush, crisis, reckoning } = harness();
    const frames: LiveCrisisFrame[] = [];
    subscribe((frame) => frames.push(frame));
    await flush();
    assert.equal(env.pollsStarted, 1);
    assert.equal(env.fetches, 1);
    assert.deepEqual(frames.at(-1), { crisis, reckoning });
});

test('a screen change (unmount then remount) neither refetches nor restarts the poll', async () => {
    const { env, subscribe, flush, crisis } = harness();
    const stop = subscribe(() => undefined);
    await flush();
    stop();
    const frames: LiveCrisisFrame[] = [];
    subscribe((frame) => frames.push(frame));
    assert.equal(env.fetches, 1, 'the remount must not trigger another request');
    assert.equal(env.pollsStarted, 1);
    assert.equal(env.timers.size, 0, 'the pending stop is cancelled');
    assert.equal(frames[0]?.crisis, crisis, 'the remounted herald gets the latest frame at once');
});

test('the poll stops once no herald is mounted for the grace period, and restarts fresh', async () => {
    const { env, subscribe, flush, runTimers } = harness();
    const stop = subscribe(() => undefined);
    await flush();
    stop();
    assert.equal([...env.timers.values()][0]?.ms, LIVE_CRISIS_STOP_GRACE_MS);
    runTimers();
    assert.equal(env.pollsStopped, 1);
    subscribe(() => undefined);
    await flush();
    assert.equal(env.pollsStarted, 2);
    assert.equal(env.fetches, 2, 'a herald mounted after the poll stopped fetches immediately');
});

test('a failed read keeps the last good frame', async () => {
    const { env, subscribe, flush, crisis, reckoning } = harness();
    const frames: LiveCrisisFrame[] = [];
    subscribe((frame) => frames.push(frame));
    await flush();
    env.failNext = true;
    await env.refresh!();
    assert.deepEqual(frames.at(-1), { crisis, reckoning });
});

test('a restart whose first read fails shows nothing rather than the frame from before the stop', async () => {
    const { env, subscribe, flush, runTimers } = harness();
    const stop = subscribe(() => undefined);
    await flush();
    stop();
    runTimers();
    env.failNext = true;
    const frames: LiveCrisisFrame[] = [];
    subscribe((frame) => frames.push(frame));
    await flush();
    // The old frame may describe a crisis that has since ended.
    assert.deepEqual(frames, [{ crisis: null, reckoning: null }]);
});

test('with neither crisis active, ticks read about once a minute', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const { env, subscribe, flush } = harness('armed', 'resolved');
    subscribe(() => undefined);
    await flush();
    for (const at of [15_000, 30_000, 49_000]) {
        now = 1_000_000 + at;
        await env.refresh!();
    }
    assert.equal(env.fetches, 1);
    now = 1_000_000 + 54_000;
    await env.refresh!();
    assert.equal(env.fetches, 2);
});

test('an active crisis on either side keeps the 15s rhythm', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    for (const statuses of [['active', 'armed'], ['armed', 'active']]) {
        const { env, subscribe, flush } = harness(statuses[0], statuses[1]);
        subscribe(() => undefined);
        await flush();
        now += 15_000;
        await env.refresh!();
        assert.equal(env.fetches, 2, statuses.join('/'));
    }
});

test('an unread frame is not treated as idle', async () => {
    const { env, subscribe, flush } = harness('armed', 'armed');
    env.failNext = true;
    subscribe(() => undefined);
    await flush();
    await env.refresh!();
    assert.equal(env.fetches, 2);
});

test('a failed idle read is retried on the next tick', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const { env, subscribe, flush } = harness('armed', 'armed');
    subscribe(() => undefined);
    await flush();
    env.failNext = true;
    now += 54_000;
    await env.refresh!();
    now += 15_000;
    await env.refresh!();
    assert.equal(env.fetches, 3);
});

test('an idle poll that stopped reads immediately when it restarts', async () => {
    const { env, subscribe, flush, runTimers } = harness('armed', 'armed');
    const stop = subscribe(() => undefined);
    await flush();
    stop();
    runTimers();
    subscribe(() => undefined);
    await flush();
    assert.equal(env.fetches, 2);
});

test('the crisis reads time out and can skip the shared edge copy', async (t) => {
    const { fetchWorldCrisis, WORLD_CRISIS_FETCH_TIMEOUT_MS } = await import('./world-crisis.ts');
    const { fetchWorldCrisis80 } = await import('./world-crisis-80.ts');
    const calls: Array<{ url: string; signal: unknown }> = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: { signal?: unknown }) => {
        calls.push({ url, signal: init?.signal });
        return new Response(JSON.stringify({ crisis: { runId: 'x' } }), { status: 200 });
    });
    await fetchWorldCrisis();
    await fetchWorldCrisis({ fresh: true });
    await fetchWorldCrisis80();
    await fetchWorldCrisis80({ fresh: true });
    assert.deepEqual(calls.map((c) => c.url), [
        '/api/world-crisis', '/api/world-crisis?fresh=1', '/api/world-crisis-80', '/api/world-crisis-80?fresh=1',
    ]);
    // A hung request would otherwise hold the herald's poll forever.
    assert.ok(calls.every((c) => c.signal instanceof AbortSignal));
    assert.ok(WORLD_CRISIS_FETCH_TIMEOUT_MS < 15_000, 'shorter than the herald\'s poll interval');
});

test('a crisis read that hangs past the timeout gives up instead of stalling', async (t) => {
    const { fetchWorldCrisis } = await import('./world-crisis.ts');
    // A server that never answers; only the request's own signal ends it.
    t.mock.method(globalThis, 'fetch', (_url: string, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        if (init.signal.aborted) reject(init.signal.reason);
        else init.signal.addEventListener('abort', () => reject(init.signal.reason));
    }));
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, 'timeout', () => realTimeout(20));
    assert.equal(await fetchWorldCrisis(), null);
});
