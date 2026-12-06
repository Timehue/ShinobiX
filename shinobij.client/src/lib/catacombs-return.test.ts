import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { catacombsReturnMessage, noteCatacombsRun, notedCatacombsRunEnd, offerCatacombsReturn, resetCatacombsReturnState } from './catacombs-return';

const NOW = 1_800_000_000_000;
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
};

describe('the way back into an open Catacombs run', () => {
    beforeEach(() => { store.clear(); resetCatacombsReturnState(); });

    const offer = async (active: boolean, yes = true) => {
        const seen = { asked: 0, messages: [] as string[], opened: 0 };
        await offerCatacombsReturn('Kaede', () => { seen.opened += 1; }, {
            now: () => NOW,
            activeRun: async () => { seen.asked += 1; return active; },
            confirm: async (message) => { seen.messages.push(message); return yes; },
        });
        return seen;
    };

    it('a player with no note is asked nothing and costs no request', async () => {
        assert.deepEqual(await offer(true), { asked: 0, messages: [], opened: 0 });
    });

    it('a note that has run out is not offered', async () => {
        noteCatacombsRun('Kaede', NOW - 1);
        resetCatacombsReturnState();
        assert.equal(notedCatacombsRunEnd('kaede', NOW), 0);
        assert.equal((await offer(true)).asked, 0);
    });

    it('an open run is offered once, and a yes opens the Catacombs', async () => {
        noteCatacombsRun('Kaede', NOW + 12 * 60_000);
        resetCatacombsReturnState();
        const seen = await offer(true);
        assert.deepEqual(seen, { asked: 1, messages: ['Your Catacombs run is still open, with about 12 minutes left. Your party is inside.'], opened: 1 });
        // The same page load does not ask twice.
        assert.equal((await offer(true)).asked, 0);
    });

    it('a no leaves the player where they are and keeps the note', async () => {
        noteCatacombsRun('Kaede', NOW + 60_000);
        resetCatacombsReturnState();
        assert.equal((await offer(true, false)).opened, 0);
        assert.equal(notedCatacombsRunEnd('Kaede', NOW), NOW + 60_000);
    });

    it('a run the server no longer calls open is not offered, and its note is dropped', async () => {
        noteCatacombsRun('Kaede', NOW + 60_000);
        resetCatacombsReturnState();
        assert.deepEqual(await offer(false), { asked: 1, messages: [], opened: 0 });
        assert.equal(notedCatacombsRunEnd('Kaede', NOW), 0);
    });

    it('a tab already showing the run is not asked', async () => {
        noteCatacombsRun('Kaede', NOW + 60_000);
        assert.equal((await offer(true)).asked, 0);
    });

    it('never says zero minutes', () => {
        assert.match(catacombsReturnMessage(NOW + 5_000, NOW), /about 1 minute left/);
    });
});
