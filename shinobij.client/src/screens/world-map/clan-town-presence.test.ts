import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { setActivePlayer, setActiveToken } from '../../authFetch';
import { changeTownPresence, readTownPresence } from './clan-town-presence';

const stores = ['sessionStorage', 'localStorage'] as const;
const original = stores.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
const originalFetch = globalThis.fetch;

beforeEach(() => {
    for (const key of stores) {
        const values = new Map<string, string>();
        Object.defineProperty(globalThis, key, { configurable: true, value: {
            getItem: (name: string) => values.get(name) ?? null,
            setItem: (name: string, value: string) => values.set(name, value),
            removeItem: (name: string) => values.delete(name),
        } });
    }
    setActivePlayer('Spruce');
});

afterEach(() => {
    setActivePlayer(null);
    globalThis.fetch = originalFetch;
    stores.forEach((key, index) => {
        const descriptor = original[index];
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    });
});

function holdEntry() {
    const sent: string[] = [];
    let release!: () => void;
    const pause = new Promise<void>(resolve => { release = resolve; });
    globalThis.fetch = async (_path, init) => {
        const { action } = JSON.parse(String(init?.body));
        sent.push(action);
        if (action === 'town-enter') await pause;
        return Response.json({ ok: true, sector: 122, inTown: false });
    };
    return { sent, release };
}

test('the field checks location after both changes, even when a token renews', async () => {
    const { sent, release } = holdEntry();
    const entry = changeTownPresence('town-enter');
    const leave = changeTownPresence('town-leave');
    const location = readTownPresence(new AbortController().signal);
    await Promise.resolve();
    setActiveToken('renewed');
    assert.deepEqual(sent, ['town-enter']);
    release();
    assert.equal((await entry).sector, 122);
    await leave;
    assert.equal(await location, false);
    assert.deepEqual(sent, ['town-enter', 'town-leave', 'status']);
});

for (const replacement of ['Willow', 'Spruce']) {
    test(`a queued town exit cannot cross sign-out and sign-in as ${replacement}`, async () => {
        const { sent, release } = holdEntry();
        const first = changeTownPresence('town-enter');
        await Promise.resolve();
        const exit = changeTownPresence('town-leave');
        const oldResult = Promise.allSettled([first, exit]);
        setActivePlayer(null);
        setActivePlayer(replacement);
        const current = readTownPresence(new AbortController().signal);
        await new Promise(resolve => setImmediate(resolve));
        const beforeRelease = sent.slice();
        release();
        const outcomes = await oldResult;
        assert.equal(await current, false);
        assert.deepEqual(sent, ['town-enter', 'status']);
        assert.deepEqual(beforeRelease, sent, 'a new session need not wait for the earlier visit');
        assert.deepEqual(outcomes.map(result => result.status), ['rejected', 'rejected']);
    });
}

test('an aborted check does not enter the field and a damaged status cannot mean outside', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    globalThis.fetch = async () => { calls++; return Response.json({ ok: true }); };
    assert.equal(await readTownPresence(controller.signal), undefined);
    assert.equal(calls, 0);
    await assert.rejects(readTownPresence(new AbortController().signal), /town/i);
    assert.equal(calls, 1);
});

test('a newer transition takes priority over an old status that lands late', async () => {
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    let reads = 0;
    globalThis.fetch = async (_path, init) => {
        if (JSON.parse(String(init?.body)).action === 'status') {
            if (++reads === 1) { await delayed; return Response.json({ ok: true, inTown: false }); }
            return Response.json({ ok: true, inTown: true });
        }
        return Response.json({ ok: true, sector: 122 });
    };
    const status = readTownPresence(new AbortController().signal);
    await Promise.resolve();
    await changeTownPresence('town-enter');
    release();
    assert.equal(await status, true);
    assert.equal(reads, 2);
});
