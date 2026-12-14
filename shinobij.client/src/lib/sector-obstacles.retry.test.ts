import { test, mock } from "node:test";
import assert from "node:assert/strict";

// Minimal browser surface for the store and its visibility-aware poll.
const doc = Object.assign(new EventTarget(), { hidden: false });
(globalThis as { document?: unknown }).document = doc;

const answer = { obstaclesEnabled: true, modelArtBase: "https://art.example/sector-models", playerGaitsEnabled: true };

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test("presentation retries stop while hidden, in the page cache or after the last view closes", async t => {
    const store = await import("./sector-obstacles");
    const page = new EventTarget();
    const originals = ["addEventListener", "removeEventListener"].map(name =>
        [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    Object.assign(globalThis, {
        addEventListener: page.addEventListener.bind(page),
        removeEventListener: page.removeEventListener.bind(page),
    });
    const visibility = (hidden: boolean) => {
        doc.hidden = hidden;
        doc.dispatchEvent(new Event("visibilitychange"));
    };
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const request = t.mock.method(globalThis, "fetch", async () => { throw new TypeError("offline"); });
    const stop = store.subscribeSectorPresentation(() => {});
    const leave = store.subscribeSectorPresentation(() => {});
    try {
        await flush();
        assert.equal(request.mock.callCount(), 1);
        visibility(true);
        t.mock.timers.tick(400_000);
        await flush();
        assert.equal(request.mock.callCount(), 1);
        visibility(false);
        // Freeze the page before the rejected request can schedule another retry.
        page.dispatchEvent(new Event("pagehide"));
        await flush();
        t.mock.timers.tick(400_000);
        await flush();
        assert.equal(request.mock.callCount(), 2);
        stop();
        page.dispatchEvent(new Event("pageshow"));
        await flush();
        assert.equal(request.mock.callCount(), 3);
        t.mock.timers.tick(2_000);
        await flush();
        assert.equal(request.mock.callCount(), 4, "the remaining view resumes quick retries");
        leave();
        page.dispatchEvent(new Event("pageshow"));
        t.mock.timers.tick(400_000);
        await flush();
        assert.equal(request.mock.callCount(), 4);
    } finally {
        stop();
        leave();
        doc.hidden = false;
        for (const [key, descriptor] of originals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});

test("one failed flags request is retried in seconds, not after the five-minute poll", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const calls: number[] = [];
    let fail = true;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
        calls.push(calls.length);
        if (fail) throw new TypeError("network down");
        return new Response(JSON.stringify(answer), { status: 200 });
    }) as typeof fetch;
    try {
        const store = await import("./sector-obstacles");
        let notified = 0;
        const stop = store.subscribeSectorPresentation(() => { notified++; });
        await flush();
        assert.equal(calls.length, 1, "asks once on subscribe");
        assert.equal(store.sectorPlayerGaitsOn(), false, "a failed answer leaves figures off");

        fail = false;
        mock.timers.tick(1_999);
        await flush();
        assert.equal(calls.length, 1);
        mock.timers.tick(1);
        await flush();
        assert.equal(calls.length, 2, "retried after 2 s");
        assert.equal(store.sectorPlayerGaitsOn(), true, "figures come back on");
        assert.equal(notified, 1, "views are told");

        mock.timers.tick(60_000);
        await flush();
        assert.equal(calls.length, 2, "no further quick retries after a success");
        stop();
    } finally {
        globalThis.fetch = realFetch;
        mock.timers.reset();
    }
});
