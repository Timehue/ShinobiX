import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import { cacheDynamicImport, lazyWithRetry, retryDynamicImport, warmLazyComponent } from "./lazyWithRetry";
import { chunkLoadNotice, isChunkLoadError } from "./chunk-load-recovery";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
before(() => {
    Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
});
after(() => {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
});

describe("warmed lazy screens", () => {
    // React's lazy() keeps its loader in _payload and resolves through _init.
    // _init throws the pending thenable when the render would suspend.
    type LazyInternals = { _payload: unknown; _init: (payload: unknown) => unknown };
    const Screen = () => null;

    it("resolves on the first render once warmed, so the Loading card never shows", async () => {
        let attempts = 0;
        const component = lazyWithRetry(async () => {
            attempts += 1;
            return { default: Screen };
        }, ["inventory", "bank"]) as unknown as LazyInternals;
        await warmLazyComponent("bank");
        assert.equal(component._init(component._payload), Screen);
        assert.equal(attempts, 1);
    });

    it("still suspends when nothing warmed it", () => {
        const component = lazyWithRetry(async () => ({ default: Screen }), "logbook") as unknown as LazyInternals;
        assert.throws(() => component._init(component._payload), (thrown: unknown) => typeof (thrown as PromiseLike<unknown>)?.then === "function");
    });

    it("lets a later render retry after a failed module warm-up", async () => {
        let attempts = 0;
        const component = lazyWithRetry(async () => {
            attempts += 1;
            if (attempts <= 4) throw new Error("Temporary module failure");
            return { default: Screen };
        }, "settings") as unknown as LazyInternals;
        await assert.rejects(warmLazyComponent("settings")!);
        const pending = (() => { try { component._init(component._payload); } catch (thrown) { return thrown; } })() as Promise<unknown>;
        await pending;
        assert.equal(component._init(component._payload), Screen);
        assert.equal(attempts, 5);
    });

    it("keeps a failed stylesheet visible to a screen opened after preloading", async () => {
        let attempts = 0;
        const component = lazyWithRetry(async () => {
            attempts += 1;
            if (attempts === 1) throw new Error("Unable to preload CSS for /assets/panel.css");
            return { default: Screen };
        }, "weeklyBoss") as unknown as LazyInternals;
        await assert.rejects(warmLazyComponent("weeklyBoss")!, /Unable to preload CSS/);
        const pending = (() => { try { component._init(component._payload); } catch (thrown) { return thrown; } })() as Promise<unknown>;
        await assert.rejects(pending, (error: unknown) => isChunkLoadError(error));
        assert.equal(attempts, 1);
    });

    it("a warm-up timeout cannot bypass an unresolved stylesheet", async t => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const timers: Array<() => void> = [];
        t.mock.method(window, "setTimeout", (callback: () => void) => -timers.push(callback));
        let attempts = 0;
        lazyWithRetry(async () => {
            if (++attempts === 1) await gate;
            return { default: Screen };
        }, "tavern");
        const preload = warmLazyComponent("tavern")!;
        let ready = false;
        void preload.then(() => { ready = true; });
        const flush = () => new Promise<void>(resolve => setImmediate(resolve));
        timers.shift()!(); // initial timeout
        await flush();
        timers.shift()!(); // first backoff
        await flush();
        const premature = ready;
        release();
        await preload;
        assert.equal(premature, false);
        assert.equal(attempts, 1);
        assert.equal(ready, true);
    });

    it("returns undefined for an unregistered key", () => {
        assert.equal(warmLazyComponent("warm-test-missing"), undefined);
    });
});

describe("lazy screen import recovery", () => {
    it("shares a pending warm-up with activation and repeated entry", async () => {
        let attempts = 0;
        let complete!: (value: string) => void;
        const load = cacheDynamicImport(() => {
            attempts += 1;
            return new Promise<string>(resolve => { complete = resolve; });
        });
        const warm = load();
        assert.equal(load(), warm);
        complete("ready");
        assert.equal(await retryDynamicImport(load), "ready");
        assert.equal(await load(), "ready");
        assert.equal(attempts, 1);
    });

    it("retains a failed CSS warm-up so activation cannot skip its stylesheet", async () => {
        let attempts = 0;
        const load = cacheDynamicImport(async () => {
            attempts += 1;
            if (attempts === 1) throw new Error("Unable to preload CSS for /assets/optional.css");
            return "unstyled feature";
        });
        await assert.rejects(load());
        await assert.rejects(retryDynamicImport(load, 3, 0, 1000), /Unable to preload CSS/);
        assert.equal(attempts, 1);
    });

    it("fails into reload recovery before Vite can skip a failed screen stylesheet", async () => {
        let attempts = 0;
        await assert.rejects(retryDynamicImport(async () => {
            attempts += 1;
            if (attempts === 1) throw new Error("Unable to preload CSS for /assets/bank-abcdefgh.css");
            return { default: "screen without stylesheet" };
        }, 3, 0, 1000), (error: unknown) => {
            assert.equal(isChunkLoadError(error), true);
            assert.match(String(error), /Unable to preload CSS/);
            return true;
        });
        assert.equal(attempts, 1, "Vite remembers the failed CSS URL, so another factory call would silently omit it");
    });

    it("identifies a stalled import without promising a new version or a successful save", async () => {
        await assert.rejects(retryDynamicImport(() => new Promise<never>(() => {}), 0, 0, 5), (error: Error) => {
            assert.equal(isChunkLoadError(error), true);
            const notice = chunkLoadNotice(error);
            assert.equal(notice.heading, "Loading took too long");
            assert.match(notice.message, /last autosave may be lost/);
            assert.doesNotMatch(notice.message, /was updated|version is available/);
            return true;
        });
    });

    it("still accepts a later successful module attempt", async () => {
        let attempts = 0;
        const loaded = { default: "screen with all dependencies" };
        assert.equal(await retryDynamicImport(async () => {
            attempts += 1;
            if (attempts === 1) throw new Error("Temporary module failure");
            return loaded;
        }, 3, 0, 1000), loaded);
        assert.equal(attempts, 2);
    });

    it("bounds a persistent module failure and keeps the reload detector contract", async () => {
        let attempts = 0;
        await assert.rejects(retryDynamicImport(async () => {
            attempts += 1;
            throw new Error("Failed to fetch dynamically imported module");
        }, 2, 0, 1000), (error: unknown) => {
            assert.equal(isChunkLoadError(error), true);
            assert.match(String(error), /after 3 attempts/);
            assert.equal(chunkLoadNotice(error as Error).heading, "Part of the game didn’t load");
            return true;
        });
        assert.equal(attempts, 3);
    });
});
