import assert from 'node:assert/strict';
import { afterEach, before, test } from 'node:test';

// The session-epoch cache (owner-approved 2026-11-29). Most auth tests run with
// it off; this file turns it on and pins the three properties that keep it safe.
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SHINOBIX_SESSION_EPOCH_CACHE = '1';
process.env.SESSION_SECRET = 'epoch-cache-session-secret-with-enough-entropy';

let auth: typeof import('./_auth.js');
let kv: typeof import('./_storage.js').kv;
before(async () => {
    auth = await import('./_auth.js');
    ({ kv } = await import('./_storage.js'));
});
afterEach(() => auth.__resetSessionEpochCacheForTests());

function countEpochReads(t: import('node:test').TestContext) {
    const original = kv.get.bind(kv); let reads = 0;
    t.mock.method(kv, 'get', (key: string) => { if (key.startsWith('auth-session:')) reads++; return original(key); });
    return { get reads() { return reads; } };
}

test('repeated token checks read the epoch row once per window', async (t) => {
    const token = auth.issuePlayerToken('cachealice', undefined, 0)!;
    const counter = countEpochReads(t);
    for (let i = 0; i < 20; i++) assert.equal(await auth.verifyPlayerToken(token), 'cachealice');
    assert.equal(counter.reads, 1);
});

test('a rotation in this process revokes cached tokens on the very next request', async () => {
    const old = auth.issuePlayerToken('cachebob', undefined, 0)!;
    assert.equal(await auth.verifyPlayerToken(old), 'cachebob'); // cached at epoch 0
    const epoch = await auth.rotatePlayerSessionEpoch('cachebob');
    assert.equal(await auth.verifyPlayerToken(old), null, 'the old token dies at once');
    assert.equal(await auth.verifyPlayerToken(auth.issuePlayerToken('cachebob', undefined, epoch)!), 'cachebob');
});

test('a read that started before a rotation cannot cache the old epoch after it', async (t) => {
    const original = kv.get.bind(kv);
    let release!: () => void;
    const gate = new Promise<void>((done) => { release = done; });
    let first = true;
    t.mock.method(kv, 'get', async (key: string) => {
        const value = await original(key);
        if (key === 'auth-session:cachecarol' && first) { first = false; await gate; } // hold the stale read
        return value;
    });
    const old = auth.issuePlayerToken('cachecarol', undefined, 0)!;
    const pending = auth.verifyPlayerToken(old);            // reads epoch 0, then waits
    await auth.rotatePlayerSessionEpoch('cachecarol');      // epoch -> 1 while that read is held
    release();
    await pending;
    assert.equal(await auth.verifyPlayerToken(old), null, 'the late read did not repopulate epoch 0');
});

test('a failed epoch read fails closed and caches nothing', async (t) => {
    const token = auth.issuePlayerToken('cachedave', undefined, 0)!;
    const original = kv.get.bind(kv);
    let fail = true;
    t.mock.method(kv, 'get', async (key: string) => {
        if (key === 'auth-session:cachedave' && fail) throw new Error('storage down');
        return original(key);
    });
    assert.equal(await auth.verifyPlayerToken(token), null);
    fail = false;
    assert.equal(await auth.verifyPlayerToken(token), 'cachedave');
});
