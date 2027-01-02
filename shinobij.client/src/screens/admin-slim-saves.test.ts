import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runSlimSaves, type SlimBatch } from './admin-slim-saves';

function fakeServer(pages: SlimBatch[]) {
    const calls: Array<Record<string, unknown>> = [];
    return {
        calls,
        post: async (_pw: string, body: Record<string, unknown>) => {
            calls.push(body);
            const page = pages[Math.floor(Number(body.cursor) / 25)];
            return { ok: true, dryRun: body.dryRun === true, skippedBusy: 0, parityFailures: [], ...page };
        },
    };
}

const pages: SlimBatch[] = [
    { totalSaves: 30, scanned: 25, unchanged: 20, slimmable: 4, written: 0, parityFailures: [{ key: 'save:odd', diffs: ['x'] }], bytesBefore: 3_000_000, bytesAfter: 600_000, nextCursor: 25 },
    { totalSaves: 30, scanned: 5, unchanged: 5, slimmable: 0, written: 0, bytesBefore: 100, bytesAfter: 100, nextCursor: null },
];

test('checks every page read-only first, and writes nothing when the admin declines', async () => {
    const server = fakeServer(pages);
    const messages: string[] = [];
    let asked = '';
    await runSlimSaves({ adminPw: 'pw', setMessage: (m) => messages.push(m), confirm: async (m) => { asked = m; return false; }, post: server.post });
    assert.deepEqual(server.calls.map((c) => [c.dryRun, c.cursor]), [[true, 0], [true, 25]]);
    assert.match(asked, /4 save\(s\) still carry/);
    assert.match(asked, /save:odd/);
    assert.equal(messages.at(-1), '');
});

test('writes every page after confirmation and reports the result', async () => {
    const written = pages.map((p) => ({ ...p, written: p.slimmable }));
    const server = fakeServer(pages);
    let dry = true;
    const post = async (pw: string, body: Record<string, unknown>) => {
        if (body.dryRun === false && dry) dry = false;
        return body.dryRun === false ? { ok: true, dryRun: false, skippedBusy: 0, parityFailures: [], ...written[Math.floor(Number(body.cursor) / 25)] } : server.post(pw, body);
    };
    const messages: string[] = [];
    await runSlimSaves({ adminPw: 'pw', setMessage: (m) => messages.push(m), confirm: async () => true, post });
    assert.match(messages.at(-1)!, /^✅ Slimmed 4 save\(s\)/);
    assert.match(messages.at(-1)!, /1 kept full/);
});

test('a rate-limited page waits and resumes the same page instead of stopping half-way', async () => {
    const server = fakeServer(pages);
    let refused = false;
    const slept: number[] = [];
    const post = async (pw: string, body: Record<string, unknown>) => {
        if (body.cursor === 25 && !refused) { refused = true; return { ok: false, rateLimited: true, retryAfterMs: 4_000, error: 'HTTP 429' }; }
        return server.post(pw, body);
    };
    let asked = '';
    await runSlimSaves({ adminPw: 'pw', setMessage: () => {}, confirm: async (m) => { asked = m; return false; }, post, sleep: async (ms) => { slept.push(ms); } });
    assert.deepEqual(slept, [4_000]);
    assert.deepEqual(server.calls.map((c) => c.cursor), [0, 25], 'page 25 is read once it is allowed, nothing skipped');
    assert.match(asked, /4 save\(s\) still carry/, 'the walk finished and asked');
});

test('a server that keeps refusing still stops the walk', async () => {
    const messages: string[] = [];
    let calls = 0;
    await runSlimSaves({
        adminPw: 'pw', setMessage: (m) => messages.push(m), confirm: async () => { throw new Error('must not ask'); },
        post: async () => { calls += 1; return { ok: false, rateLimited: true, retryAfterMs: 1_000, error: 'HTTP 429' }; },
        sleep: async () => {},
    });
    assert.equal(calls, 11, 'ten waits, then it gives up');
    assert.match(messages.at(-1)!, /Check failed: HTTP 429/);
});

test('a failed check writes nothing', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const messages: string[] = [];
    await runSlimSaves({
        adminPw: 'pw', setMessage: (m) => messages.push(m), confirm: async () => { throw new Error('must not ask'); },
        post: async (_pw, body) => { calls.push(body); return { ok: false, error: 'Full admin access required.' }; },
    });
    assert.equal(calls.length, 1);
    assert.match(messages.at(-1)!, /Check failed: Full admin access required/);
});

test('check stops before confirmation on missing pages, repeated cursors, wrong phase or impossible counts', async () => {
    for (const patch of [
        { nextCursor: 0 }, { nextCursor: 26 }, { nextCursor: null }, { nextCursor: undefined },
        { scanned: 26 }, { totalSaves: -1 }, { written: 2 }, { slimmable: '4' }, { bytesAfter: -1 },
        { parityFailures: [{}] }, { dryRun: false }, { ok: 1 },
    ]) {
        let calls = 0;
        let asked = false;
        let final = '';
        await runSlimSaves({ adminPw: 'pw', setMessage: s => { final = s; },
            post: async () => {
                calls++;
                if (calls > 1) throw new Error('Unexpected extra page');
                return { ok: true, dryRun: true, skippedBusy: 0, ...pages[0], ...patch } as SlimBatch;
            }, confirm: async () => { asked = true; return true; },
        });
        assert.equal(calls, 1, JSON.stringify(patch));
        assert.equal(asked, false);
        assert.match(final, /check failed/i);
    }
});

test('closing the staff screen stops the page walk, delayed retry or outstanding confirmation', async () => {
    for (const stage of ['initial', 'preview', 'delay', 'confirmation', 'write']) {
        const ac = new AbortController();
        if (stage === 'initial') ac.abort();
        const calls: unknown[] = [];
        const deps = { adminPw: 'pw', signal: ac.signal, setMessage: () => {},
            confirm: async () => { if (stage === 'confirmation') ac.abort(); return true; },
            sleep: async () => { ac.abort(); },
            post: async (_pw: string, body: Record<string, unknown>) => {
                calls.push([body.dryRun, body.cursor]);
                if (stage === 'delay' && calls.length === 1) return { ok: false, rateLimited: true };
                if (stage === 'preview' || (stage === 'write' && !body.dryRun)) ac.abort();
                return { ok: true, dryRun: body.dryRun === true, parityFailures: [], skippedBusy: 0, ...pages[body.cursor === 0 ? 0 : 1] };
            } };
        await runSlimSaves(deps);
        const expected = stage === 'initial' ? [] : stage === 'confirmation' || stage === 'write'
            ? [[true, 0], [true, 25]] : [[true, 0]];
        if (stage === 'write') expected.push([false, 0]);
        assert.deepEqual(calls, expected, stage);
    }
});
