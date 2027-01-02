import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchCompact, readCompact } from './compact-client';

const player = 'Tala Reed';
const entry = { schema: 1, revision: 0, clues: {}, phase: 'entry' };
const current = { ...entry, phase: 'rival', revision: 1 };
const reply = (state: typeof entry) => ({
    case: state, session: null, serverNow: 3_000,
    character: { name: player, compactCase: state }, _saveVersion: 11,
});

test('a chapter action requires its own case, save and character before a handoff', async t => {
    let received: unknown = reply(current);
    t.mock.method(globalThis, 'fetch', async () => Response.json(received));
    const submit = () => fetchCompact(player, new AbortController().signal, { type: 'begin' }, 0);
    assert.equal((await submit()).case.revision, 1);
    for (const change of [
        { character: undefined }, { character: { name: 'Vale' } }, { _saveVersion: 0 },
        { character: { name: player, compactCase: entry } }, { _saveVersion: 5.5 },
        { case: { ...current, phase: 'missing' } }, { case: { ...current, clues: [] } },
        { cycle: { ruler: 'caldera', cycle: 1 } }, { message: {} }, { serverNow: 'late' },
    ]) {
        received = { ...reply(current), ...change };
        await assert.rejects(submit(), /refresh the case/i);
    }
});

test('an interrupted case read can recover without saving another player or an incomplete reply', async t => {
    let received: unknown = { case: entry, session: null, serverNow: 30 };
    t.mock.method(globalThis, 'fetch', async () => Response.json(received));
    let writes = 0;
    const load = () => readCompact(player, new AbortController().signal, 0, async () => ({
        isCurrent: () => true, commit: () => { writes++; return true; },
    }));
    assert.equal((await load()).case.revision, 0);
    assert.equal(writes, 0);
    for (const body of [null, {}, { ...reply(current), character: { ...reply(current).character, name: 'Gale' } },
        reply({ ...current, schema: 2 }), { ...reply(current), session: { status: 'done' } }]) {
        received = body;
        await assert.rejects(load());
    }
    assert.equal(writes, 0);
    received = reply(current);
    assert.equal((await load()).case.revision, 1);
    assert.equal(writes, 1);
});

test('the case accepts a missing battle marker for explicit resume but refuses another encounter', async t => {
    const encounter = { id: 'compact-field', kind: 'rival' };
    const battle = reply({ ...current, ...{ encounter } });
    let received: unknown = { ...battle, resumeRequired: true };
    t.mock.method(globalThis, 'fetch', async () => Response.json(received));
    const read = () => fetchCompact(player, new AbortController().signal, undefined, 1);
    assert.equal((await read()).resumeRequired, true);
    for (const session of [
        { status: 'active', ownerSlug: 'brook', sessionId: encounter.id },
        { status: 'done', ownerSlug: 'talareed', sessionId: 'other' },
        { status: 'active', ownerSlug: 'talareed', sessionId: encounter.id, encounter: { kind: 'compact-rival', bindingId: encounter.id } },
    ]) {
        received = { ...battle, session };
        await assert.rejects(read(), /refresh the case/i);
    }
});

test('only a live case may finish reading a response and both reads and commands have deadlines', async t => {
    const deadlines: AbortController[] = [];
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
        assert.ok(ms > 0 && ms <= 30_000);
        const clock = new AbortController();
        deadlines.push(clock);
        return clock.signal;
    });
    const screen = new AbortController();
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const timer = deadlines.at(-1);
        if (timer) timer.abort();
        assert.ok(init.signal?.aborted);
        return Response.json(reply(current));
    });
    await assert.rejects(fetchCompact(player, screen.signal, undefined, 0), /refresh the case/i);
    await assert.rejects(fetchCompact(player, screen.signal, { type: 'begin' }, 0), /refresh the case/i);
    assert.equal(deadlines.length, 2);
    assert.equal(screen.signal.aborted, false);
    screen.abort();
    await assert.rejects(fetchCompact(player, screen.signal, undefined, 0), /case was closed/i);
});
