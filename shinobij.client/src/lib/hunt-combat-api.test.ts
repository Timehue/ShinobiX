import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setActivePlayer } from '../authFetch';
import { settleGroupStoryFight, fetchHuntCombatState, huntSessionForTower, submitHuntCombatAction } from './hunt-combat-api';
import type { SoloPveSession } from './solo-pve-api';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
function session(status: 'active' | 'done' = 'active') {
    return { runtime: 'solo-pve', schemaVersion: 1, ownerSlug: 'hunter', sessionId: 'hunt-session', status, version: 7, huntCombat: { formation: { version: 1, kind: 'pack', count: 3 },
        battle: { runId: 'hunt-session', status, actors: [{ id: 'player' }, { id: 'hunt-enemy-2' }] } } } as unknown as SoloPveSession;
}
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('hunt actions preserve selected targets and replay the same move token after a lost response', async () => {
    const requests: Record<string, unknown>[] = [];
    globalThis.fetch = (async (url, init) => {
        assert.equal(url, '/api/solo-pve/action');
        requests.push(JSON.parse(String(init?.body)));
        if (requests.length === 1) throw new Error('response lost');
        return response({ applied: true, duplicate: true, session: session() });
    }) as typeof fetch;
    const result = await submitHuntCombatAction('hunt-session', 'Hunter', { type: 'attack', targetId: 'hunt-enemy-2' }, 6);
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(requests[0]?.expectedVersion, 6);
    assert.deepEqual(requests[0]?.action, { type: 'attack', targetId: 'hunt-enemy-2' });
    assert.equal(requests[0]?.type, 'huntAction');
    assert.equal(result.replayed, true);
    assert.equal(result.session.actionVersion, 7);
});

test('retreat uses the existing authoritative abandon transition', async () => {
    globalThis.fetch = (async (_url, init) => {
        assert.equal(JSON.parse(String(init?.body)).type, 'abandon');
        return response({ applied: true, session: session('done') });
    }) as typeof fetch;
    assert.equal((await submitHuntCombatAction('hunt-session', 'Hunter', { type: 'forfeit' }, 6)).session.status, 'done');
});

test('expired hunts recover terminal state, while unauthorized state is rejected', async () => {
    globalThis.fetch = (async () => response({ session: session('done') }, 410)) as typeof fetch;
    assert.equal((await fetchHuntCombatState('hunt-session', 'Hunter')).status, 'done');
    globalThis.fetch = (async () => response({ error: 'Not your hunt' }, 403)) as typeof fetch;
    await assert.rejects(fetchHuntCombatState('hunt-session', 'Intruder'), /Not your hunt/);
    assert.throws(() => huntSessionForTower({} as SoloPveSession), /battlefield/);
});

test('stale action versions adopt the server state without resubmitting', async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return response({ applied: false, reason: 'stale-version', session: session() }, 409); }) as typeof fetch;
    const result = await submitHuntCombatAction('hunt-session', 'Hunter', { type: 'wait' }, 6);
    assert.equal(calls, 1);
    assert.equal(result.applied, false);
    assert.equal(result.currentVersion, 7);
});

test('hunt recovery matches the player, session and active battlefield and respects cancellation', async () => {
    let reply = session();
    let signal: AbortSignal | null | undefined;
    globalThis.fetch = async (_url, init) => { signal = init?.signal; return response({ session: reply }); };
    const ctrl = new AbortController();
    await fetchHuntCombatState('hunt-session', 'Hunter', ctrl.signal);
    ctrl.abort();
    assert.equal(signal?.aborted, true);
    await assert.rejects(fetchHuntCombatState('hunt-session', 'Grove'));
    await assert.rejects(fetchHuntCombatState('later', 'Hunter'));
    reply.huntCombat!.battle.runId = 'another-hunt';
    await assert.rejects(fetchHuntCombatState('hunt-session', 'Hunter'));
    reply = session('done');
    reply.huntCombat!.battle.status = 'active';
    await assert.rejects(fetchHuntCombatState('hunt-session', 'Hunter'));
});

test('a declined hunt move keeps its original error without a duplicate post', async () => {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return response({ error: 'Finish your last move' }, 429); };
    await assert.rejects(submitHuntCombatAction('hunt-session', 'Hunter', { type: 'wait' }, 6), /Finish your last move/);
    assert.equal(calls, 1);
});


test('a group story result never reports a still-active fight as an abandonment', async () => {
    const sent: string[] = [];
    let latest = session();
    globalThis.fetch = async () => response({ session: latest });
    const finish = () => settleGroupStoryFight('hunt-session', 'Hunter',
        async () => { sent.push('chapter'); return 'story receipt'; },
        async () => { sent.push('outcome'); return 'physical receipt'; });
    await assert.rejects(finish(), /confirm/i);
    latest = session('done');
    await assert.rejects(finish(), /confirm/i);
    assert.deepEqual(sent, []);
    latest.huntCombat!.battle.winner = 'squad';
    assert.equal(await finish(), 'story receipt');
    assert.deepEqual(sent, ['chapter', 'outcome']);
    for (const winner of ['enemy', 'draw'] as const) {
        sent.length = 0;
        latest.huntCombat!.battle.winner = winner;
        assert.equal(await finish(), 'physical receipt');
        assert.deepEqual(sent, ['outcome']);
    }
});

test('leaving the account during the chapter receipt retires the pending outcome', async t => {
    const latest = session('done');
    latest.huntCombat!.battle.winner = 'squad';
    globalThis.fetch = async () => response({ session: latest });
    setActivePlayer('Hunter');
    t.after(() => setActivePlayer(null));
    let reports = 0;
    await assert.rejects(settleGroupStoryFight('hunt-session', 'Hunter', async () => {
        setActivePlayer(null);
        setActivePlayer('Hunter');
        return 'story receipt';
    }, async () => { reports++; }), /player changed/i);
    assert.equal(reports, 0);
});
