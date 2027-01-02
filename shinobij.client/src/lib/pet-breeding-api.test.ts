import assert from 'node:assert/strict';
import test from 'node:test';
import { advancePetIncubation, fetchBreedingStatus, hatchPetBreeding, startPetBreeding } from './pet-breeding-api';

test('a stalled incubation request times out and a retry can progress again', async context => {
    const timeout = new AbortController();
    context.mock.method(AbortSignal, 'timeout', (ms: number) => {
        assert.equal(ms, 12_000); return timeout.signal;
    });
    context.mock.method(globalThis, 'fetch', async (_url, options) => new Promise<Response>((_resolve, reject) => {
        options!.signal!.addEventListener('abort', () => reject(options!.signal!.reason), { once: true });
    }));
    const activity = { id: 'foreground-session-0001', active: true, elapsedMs: 15_000 };
    const stalled = advancePetIncubation('Player', activity);
    timeout.abort(new DOMException('Timed out', 'TimeoutError'));
    await assert.rejects(stalled, { name: 'TimeoutError' });
    context.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true, session: null, _saveVersion: 2, serverTime: Date.now(), character: { name: 'Player' } })));
    assert.equal((await advancePetIncubation('Player', activity))._saveVersion, 2);
});

test('reads respect unmount cancellation and every breeding mutation has a deadline', async context => {
    const timeout = new AbortController(), unmounted = new AbortController();
    context.mock.method(AbortSignal, 'timeout', () => timeout.signal);
    const signals: AbortSignal[] = [];
    const bodies: Record<string, unknown>[] = [];
    context.mock.method(globalThis, 'fetch', async (_url, options) => {
        signals.push(options!.signal!);
        if (options?.body) bodies.push(JSON.parse(String(options.body)));
        const sessionId = 'breed-' + 'a'.repeat(32);
        const character = { name: 'Player', petBreedingReceipts: ['start:retry-keeps-this-receipt'],
            petBreedingHatchReceipts: [{ sessionId, petId: 'child' }] };
        return Response.json({ ok: true, session: null, serverTime: Date.now(), _saveVersion: 3, character, replayed: false,
            eggProduced: false, pet: { id: 'child' }, destination: 'sanctuary' });
    });
    await fetchBreedingStatus('Player', unmounted.signal);
    unmounted.abort();
    assert.equal(signals[0].aborted, true);
    await startPetBreeding({ playerName: 'Player', parent1Id: 'one', parent2Id: 'two', requestId: 'retry-keeps-this-receipt' });
    await hatchPetBreeding({ playerName: 'Player', sessionId: `breed-${'a'.repeat(32)}`, acknowledgeReveal: true });
    timeout.abort();
    assert.ok(signals.every(signal => signal.aborted));
    assert.equal(bodies[0].requestId, 'retry-keeps-this-receipt');
    assert.equal(bodies[1].acknowledgeReveal, true);
});

test('an incomplete pairing confirmation keeps its original request across retries, independently of another Trait Cord', async context => {
    const args = { playerName: 'Keeper', parent1Id: 'one', parent2Id: 'two', expectedUses: [5, 5] as [number, number] };
    const requests: string[] = [];
    context.mock.method(globalThis, 'fetch', async (_url, options) => {
        const payload = JSON.parse(String(options!.body));
        requests.push(payload.requestId);
        assert.deepEqual(payload.expectedUses, requests.length === 6 ? [4, 4] : [5, 5]);
        const character = { name: 'Keeper', petBreedingReceipts: ['start:' + payload.requestId] };
        const receipt = { ok: true, _saveVersion: 9, serverTime: 123, replayed: true, character, session: null, eggProduced: false };
        if (requests.length === 1) return new Response('{');
        if (requests.length === 2) return Response.json({ ...receipt, character: { ...character, name: 'Other' } });
        if (requests.length === 3) return Response.json({ ...receipt, eggProduced: true });
        if (requests.length === 4) return Response.json({ ...receipt, character: { ...character, petBreedingReceipts: ['start:other'] } });
        if (requests.length === 5) return Response.json({ error: 'breeding-uses-changed' }, { status: 409 });
        return Response.json(receipt);
    });
    for (let i = 0; i < 4; i++) await assert.rejects(startPetBreeding(args), /confirm/i);
    await assert.rejects(startPetBreeding({ ...args, traitCord: 'parent1' }), /uses.*changed/i);
    assert.equal((await startPetBreeding({ ...args, expectedUses: [4, 4] })).eggProduced, false);
    assert.match(requests[0], /^[0-9a-f-]{36}$/i);
    assert.ok(requests.slice(0, 4).every(id => id === requests[0]));
    assert.notEqual(requests[4], requests[0]);
    assert.equal(requests[5], requests[0]);
    await startPetBreeding(args);
    assert.notEqual(requests[6], requests[0]);
});

test('a poll or hatch cannot use a foreign save, unusable clock or a receipt for a different egg', async context => {
    const sessionId = 'breed-' + '1'.repeat(32);
    const base = { ok: true, _saveVersion: 6, serverTime: 123, character: { name: 'Keeper' }, session: null };
    const replies = [
        { ...base, character: { name: 'Other' } },
        { ...base, serverTime: 'yesterday' },
        { ...base, session: { sessionId, readyAt: 'later' } },
        { ...base, ok: false },
        { ...base, _saveVersion: -1 },
        { ...base, pet: { id: 'child' }, replayed: false, destination: 'sanctuary',
            character: { name: 'Keeper', petBreedingHatchReceipts: [{ sessionId: 'other', petId: 'child' }] } },
    ];
    context.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()));
    for (let i = 0; i < 5; i++) await assert.rejects(fetchBreedingStatus('Keeper'), /confirm/i);
    await assert.rejects(hatchPetBreeding({ playerName: 'Keeper', sessionId }), /confirm/i);
});

test('a detailed refusal takes priority over the stable hatchery error code', async context => {
    context.mock.method(globalThis, 'fetch', async () => Response.json({
        error: 'breeding-barn-occupied', message: 'An egg is already incubating in Sanctuary.',
    }, { status: 409 }));
    await assert.rejects(startPetBreeding({ playerName: 'Keeper', parent1Id: 'one', parent2Id: 'two' }),
        { message: 'An egg is already incubating in Sanctuary.' });
});

test('the visible egg and saved pairing must agree before replacing the roster', async context => {
    const session = { sessionId: 'breed-' + '1'.repeat(32), state: 'egg', parentIds: ['a', 'b'],
        parentNames: ['Fern', 'Flint'], parentElement: 'Fire', readyAt: 50, incubationRemainingMs: 800 };
    let current: unknown;
    context.mock.method(globalThis, 'fetch', async () => Response.json({
        ok: true, character: { name: 'Keeper', petBreeding: { ...session, startRequestId: 'server' } },
        serverTime: 123, session: current, _saveVersion: 8,
    }));
    for (current of [{ ...session, state: 'breeding' }, { ...session, parentIds: ['b', 'a'] },
        { ...session, readyAt: 600 }, { ...session, incubationRemainingMs: 0 },
        { ...session, requirements: [null] }]) {
        await assert.rejects(fetchBreedingStatus('Keeper'), /confirm/i);
    }
    current = session;
    assert.deepEqual((await fetchBreedingStatus('Keeper')).session, session);
});

test('a changed sign-in invalidates a pending Hatchery read and an in-flight confirmation', async context => {
    const { setActivePlayer } = await import('../authFetch');
    setActivePlayer('Keeper');
    context.after(() => setActivePlayer(null));
    context.mock.method(globalThis, 'fetch', async () => {
        setActivePlayer(null);
        setActivePlayer('Keeper');
        return Response.json({ ok: true, character: { name: 'Keeper', petBreedingReceipts: ['start:stone'] },
            serverTime: 123, session: null, _saveVersion: 8, eggProduced: false, replayed: false });
    });
    await assert.rejects(fetchBreedingStatus('Keeper'));
    await assert.rejects(startPetBreeding({ playerName: 'Keeper', parent1Id: 'one', parent2Id: 'two', requestId: 'stone' }));
});
