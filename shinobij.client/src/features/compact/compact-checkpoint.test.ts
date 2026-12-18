import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { compactCutoff } from '../../../../shared/compact-world';
import { SESSION_EXPIRED_EVENT } from '../../authFetch';
import { watchCompactCheckpoint } from './compact-checkpoint';

const before = { ruler: 'caldera', cycle: 2900, serverNow: compactCutoff(2900) - 3000 };
const after = { ruler: 'census', cycle: 2901, serverNow: compactCutoff(2900) + 2000 };

function road(t: TestContext) {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 }); // deliberately not the server clock
    const tab = Object.assign(new EventTarget(), { hidden: false });
    const browser = new EventTarget();
    Object.assign(globalThis, { document: tab, window: browser });
    const requests: { signal: AbortSignal; resolve: (value: Response) => void; reject: (err: Error) => void }[] = [];
    t.mock.method(globalThis, 'fetch', (input: string, init: RequestInit) => {
        assert.equal(input, '/api/story/compact?playerName=Test%20Actor&view=checkpoint');
        assert.equal(init.cache, 'no-store');
        assert.equal(init.method ?? 'GET', 'GET');
        const pending = Promise.withResolvers<Response>();
        requests.push({ signal: init.signal!, ...pending });
        return pending.promise; // even an aborted request can deliver a late response here
    });
    const shown: (string | null)[] = [];
    const stop = watchCompactCheckpoint('Test Actor', watch => shown.push(watch?.ruler ?? null));
    t.after(() => {
        stop();
        Reflect.deleteProperty(globalThis, 'document');
        Reflect.deleteProperty(globalThis, 'window');
    });
    return { requests, shown, stop, tick: (ms: number) => t.mock.timers.tick(ms),
        visible: (visible: boolean) => { tab.hidden = !visible; tab.dispatchEvent(new Event('visibilitychange')); },
        fire: (event: string) => browser.dispatchEvent(new Event(event)) };
}

test('the old post expires before a failed cutoff read; a hung retry and a stale success cannot reclaim the watch', async t => {
    const { requests, shown, tick } = road(t);
    requests[0].resolve(Response.json(before));
    await setImmediate();
    tick(2999);
    assert.deepEqual(shown, ['caldera']);
    tick(1);
    assert.deepEqual(shown, ['caldera', null]);
    requests[1].resolve(new Response(null, { status: 503 }));
    await setImmediate();
    tick(1999);
    assert.equal(requests.length, 2);
    tick(1);
    tick(8000);
    assert.equal(requests[2].signal.aborted, true);
    tick(4000);
    requests[3].resolve(Response.json(before));
    await setImmediate();
    assert.deepEqual(shown, ['caldera', null]);
    tick(8000);
    requests[4].resolve(Response.json(after));
    await setImmediate();
    requests[2].resolve(Response.json(before));
    await setImmediate();
    tick(60_000);
    assert.deepEqual(shown, ['caldera', null, 'census']);
    assert.equal(requests.length, 5);
});

test('visibility and page cache resume across cutoff, coalesce reads and cancel on leave', async t => {
    const { requests, shown, tick, fire, visible, stop } = road(t);
    requests[0].resolve(Response.json(before));
    await setImmediate();
    visible(false);
    tick(60_000);
    assert.equal(requests.length, 1);
    visible(true);
    fire('pageshow');
    assert.deepEqual(shown, ['caldera', null]);
    assert.equal(requests.length, 2);
    fire('pagehide');
    assert.equal(requests[1].signal.aborted, true);
    tick(60_000);
    visible(true);
    assert.equal(requests.length, 2);
    fire('pageshow');
    requests[1].resolve(Response.json(before));
    await setImmediate();
    assert.deepEqual(shown, ['caldera', null]);
    stop();
    assert.equal(requests[2].signal.aborted, true);
    requests[2].resolve(Response.json(after));
    await setImmediate();
    fire('pageshow');
    visible(true);
    tick(60_000);
    assert.equal(requests.length, 3);
    assert.deepEqual(shown, ['caldera', null]);
});

test('network errors back off, a rate limit survives a tab switch, and session expiry retires the listener', async t => {
    const { requests, shown, tick, fire, visible } = road(t);
    requests[0].reject(new TypeError('offline'));
    await setImmediate();
    tick(2000);
    requests[1].resolve(new Response(null, { status: 429, headers: { 'Retry-After': '25' } }));
    await setImmediate();
    visible(false);
    tick(20_000);
    visible(true);
    tick(4999);
    assert.equal(requests.length, 2);
    tick(1);
    fire(SESSION_EXPIRED_EVENT);
    assert.equal(requests[2].signal.aborted, true);
    requests[2].resolve(Response.json(before));
    await setImmediate();
    visible(true);
    tick(60_000);
    assert.equal(requests.length, 3);
    assert.deepEqual(shown, [null]);
});

for (const status of [400, 401, 403, 404]) test('no background retries for a refused checkpoint: ' + status, async t => {
    const { requests, tick, visible, fire } = road(t);
    requests[0].resolve(new Response(null, { status }));
    await setImmediate();
    visible(false);
    visible(true);
    fire('pageshow');
    tick(600_000);
    assert.equal(requests.length, 1);
});
