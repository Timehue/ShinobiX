import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JourneyChoice, JourneyStoragePage } from '../../../../shared/first-pact-journey';
import { journeyShelf } from './journey-storage';

const settle = () => new Promise(done => setImmediate(done));
const row = (name: string): JourneyChoice => ({ stored: true, key: 'owned:' + name, species: 'standard-1', name, owned: true });
const names = (rows: JourneyChoice[]) => rows.map(each => each.name);

/** Thirty companions, newest first, in pages of 24 like the server's. */
function sanctuary(count = 30) {
    const all = Array.from({ length: count }, (_, i) => row('pet-' + i)), asked: string[] = [];
    const read = async (_: string, search: string, cursor?: string): Promise<JourneyStoragePage> => {
        asked.push(search + '@' + (cursor ?? 0));
        const found = all.filter(each => each.name.includes(search)), at = Number(cursor ?? 0);
        return { stored: found.slice(at, at + 24), total: count, nextCursor: at + 24 < found.length ? String(at + 24) : null };
    };
    return { read, asked };
}

test('a search reaches a companion beyond the first page, and one already seen stays known', async () => {
    const { read, asked } = sanctuary();
    const shelf = journeyShelf('Ayame', read);
    assert.equal(shelf.snapshot().loading, true);
    shelf.find('');
    await settle();
    assert.equal(shelf.snapshot().rows.length, 24);
    assert.equal(shelf.snapshot().more, true);
    assert.ok(!names(shelf.snapshot().rows).includes('pet-29'));

    shelf.find(' pet-29 ');
    assert.deepEqual(shelf.snapshot().rows, []);
    await settle();
    assert.deepEqual(names(shelf.snapshot().rows), ['pet-29']);
    assert.equal(shelf.snapshot().total, 30);
    assert.equal(shelf.snapshot().more, false);
    assert.equal(shelf.snapshot().known.length, 25);
    shelf.find('pet-29');
    await settle();
    assert.deepEqual(asked, ['@0', 'pet-29@0']);
});

test('show more adds the next page once, without repeats', async () => {
    const { read, asked } = sanctuary();
    const shelf = journeyShelf('Ayame', read);
    let told = 0;
    const stop = shelf.subscribe(() => { told++; });
    shelf.find('');
    shelf.loadMore();
    await settle();
    shelf.loadMore();
    shelf.loadMore();
    await settle();
    assert.deepEqual(asked, ['@0', '@24']);
    assert.equal(new Set(names(shelf.snapshot().rows)).size, 30);
    assert.equal(names(shelf.snapshot().rows)[24], 'pet-24');
    shelf.loadMore();
    assert.equal(asked.length, 2);
    assert.ok(told > 0);
    stop();
});

test('a late reply for an earlier search is ignored, and closing drops the request', async () => {
    const waiting = new Map<string, (page: JourneyStoragePage) => void>(), signals: AbortSignal[] = [];
    const shelf = journeyShelf('Ayame', (_, search, _cursor, signal) => {
        signals.push(signal);
        return new Promise(done => waiting.set(search, done));
    });
    shelf.find('fox');
    shelf.find('owl');
    assert.equal(signals[0].aborted, true);
    waiting.get('owl')!({ stored: [row('owl')], total: 2, nextCursor: null });
    waiting.get('fox')!({ stored: [row('fox')], total: 2, nextCursor: null });
    await settle();
    assert.deepEqual(names(shelf.snapshot().rows), ['owl']);
    assert.deepEqual(names(shelf.snapshot().known), ['owl']);

    shelf.find('hare');
    shelf.close();
    assert.equal(signals[2].aborted, true);
    waiting.get('hare')!({ stored: [row('hare')], total: 2, nextCursor: null });
    await settle();
    assert.deepEqual(names(shelf.snapshot().known), ['owl']);
});

test('a page that did not load keeps the rows already shown and can be asked for again', async () => {
    const { read } = sanctuary();
    let down = false;
    const shelf = journeyShelf('Ayame', (...args) => down ? Promise.reject(new Error('offline')) : read(...args));
    shelf.find('');
    await settle();
    down = true;
    shelf.loadMore();
    await settle();
    assert.deepEqual([shelf.snapshot().failed, shelf.snapshot().loading, shelf.snapshot().rows.length], [true, false, 24]);
    down = false;
    shelf.retry();
    await settle();
    assert.deepEqual([shelf.snapshot().failed, shelf.snapshot().rows.length], [false, 30]);
});

test('a server that does not know the list yet counts as a failed load', async () => {
    const real = globalThis.fetch;
    try {
        const bodies: unknown[] = [];
        globalThis.fetch = async (_url, init) => {
            bodies.push(JSON.parse(String(init?.body)));
            return new Response(JSON.stringify({ progress: {} }), { status: 200 });
        };
        const shelf = journeyShelf('Ayame');
        shelf.find('x'.repeat(90));
        await settle();
        await settle();
        assert.equal(shelf.snapshot().failed, true);
        assert.deepEqual(bodies, [{ playerName: 'Ayame', action: 'journey-storage', search: 'x'.repeat(64) }]);
    } finally { globalThis.fetch = real; }
});
