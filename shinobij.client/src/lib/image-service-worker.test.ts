import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";

type FakeResponse = {
    name: string;
    url?: string;
    redirected?: boolean;
    ok: boolean;
    status: number;
    type: string;
    headers: { get: (name: string) => string | null };
    clone: () => FakeResponse;
};

const response = (name: string, options?: Partial<FakeResponse>): FakeResponse => {
    const value: FakeResponse = {
        name,
        ok: true,
        status: 200,
        type: "basic",
        headers: { get: (name) => name.toLowerCase() === "content-type" ? "image/webp" : "public, max-age=300" },
        clone: () => value,
        ...options,
    };
    return value;
};

function serviceWorkerHarness(fetchImage: (request: { url: string }) => Promise<FakeResponse>, clock = { now: 1_000_000 }) {
    const listeners = new Map<string, (event: Record<string, unknown>) => void>();
    const stored = new Map<string, FakeResponse>();
    const deletedCaches = new Set<string>();
    const cache = {
        match: async (key: string) => stored.get(key),
        put: async (key: string, value: FakeResponse) => { stored.set(key, value); },
        keys: async () => [...stored.keys()],
        delete: async (key: string) => stored.delete(key),
    };
    const worker = {
        location: { origin: "https://shinobijourney.com" },
        addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => listeners.set(type, listener),
        skipWaiting: () => undefined,
        clients: { claim: async () => undefined },
    };
    const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
    runInNewContext(source, {
        self: worker,
        caches: {
            open: async () => cache,
            keys: async () => ["other-feature-cache", "sj-hashed-assets-v0", "sj-hashed-assets-v1", "sj-game-images-v1"],
            delete: async (name: string) => { deletedCaches.add(name); return true; },
        },
        fetch: fetchImage,
        Request,
        URL,
        Set,
        Promise,
        Date: { now: () => clock.now },
    }, { filename: new URL("../../public/sw.js", import.meta.url).href });

    async function request(url: string, destination = "image", headers?: Headers) {
        let delivered: Promise<FakeResponse> | undefined;
        const background: Promise<unknown>[] = [];
        listeners.get("fetch")?.({
            request: { method: "GET", url, destination, headers },
            respondWith: (pending: Promise<FakeResponse>) => { delivered = Promise.resolve(pending); },
            waitUntil: (pending: Promise<unknown>) => { background.push(Promise.resolve(pending)); },
        });
        const result = delivered ? await delivered : undefined;
        await Promise.all(background);
        return result;
    }

    async function activate() {
        const background: Promise<unknown>[] = [];
        listeners.get("activate")?.({
            waitUntil: (pending: Promise<unknown>) => { background.push(Promise.resolve(pending)); },
        });
        await Promise.all(background);
    }

    return { activate, deletedCaches, request, stored };
}

describe("game image service worker", () => {
    it("retires only old Shinobi Journey caches", async () => {
        const harness = serviceWorkerHarness(async () => response("unused"));
        await harness.activate();
        assert.deepEqual([...harness.deletedCaches], ["sj-hashed-assets-v0"]);
    });

    it("serves the last good image through an outage and ignores retry cache-busters", async () => {
        const harness = serviceWorkerHarness(async () => { throw new Error("temporary outage"); });
        const good = response("last-good");
        harness.stored.set("https://shinobijourney.com/api/img?id=ai%3Araiko", good);

        const result = await harness.request("https://shinobijourney.com/api/img?id=ai%3Araiko&__img_retry=2");
        assert.equal(result, good);
    });

    it("refreshes cached fixed-name art in the background", async () => {
        const fresh = response("fresh");
        const harness = serviceWorkerHarness(async () => fresh);
        const key = "https://shinobijourney.com/scenes/intro.webp";
        const old = response("old");
        harness.stored.set(key, old);

        assert.equal(await harness.request(key), old);
        assert.equal(harness.stored.get(key), fresh);
    });

    it("refreshes fixed-name art under /assets even when its name reads as a build hash", async () => {
        const fresh = response("repainted");
        const harness = serviceWorkerHarness(async () => fresh);
        // "steel-v3" is eight characters, the same shape as a Vite hash.
        const key = "https://shinobijourney.com/assets/fishing/kunai-steel-v3.webp";
        const nested = "https://shinobijourney.com/assets/awakening-element-earth-v1.webp";
        for (const url of [key, nested]) {
            const old = response("old");
            harness.stored.set(url, old);
            assert.equal(await harness.request(url), old);
            assert.equal(harness.stored.get(url), fresh, url);
        }
    });

    it("refreshes fixed-name art at most once per window instead of on every hit", async () => {
        let fetches = 0;
        const clock = { now: 1_000_000 };
        const harness = serviceWorkerHarness(async () => { fetches += 1; return response(`fresh-${fetches}`); }, clock);
        const key = "https://shinobijourney.com/items/shop-aura-sphere-v1.webp";
        harness.stored.set(key, response("old"));

        assert.equal((await harness.request(key))?.name, "old");
        assert.equal(fetches, 1, "the first hit refreshes in the background");
        for (let i = 0; i < 5; i += 1) assert.equal((await harness.request(key))?.name, "fresh-1");
        assert.equal(fetches, 1, "repeat hits inside the window are served from cache alone");

        clock.now += 5 * 60 * 1000;
        assert.equal((await harness.request(key))?.name, "fresh-1");
        assert.equal(fetches, 2, "the next hit after the window refreshes again");
        assert.equal(harness.stored.get(key)?.name, "fresh-2");
    });

    it("still refreshes dynamic /api/img art on every hit", async () => {
        let fetches = 0;
        const harness = serviceWorkerHarness(async () => { fetches += 1; return response(`avatar-${fetches}`); });
        const key = "https://shinobijourney.com/api/img?id=avatar%3Araiko";
        harness.stored.set(key, response("old-avatar"));

        assert.equal((await harness.request(key))?.name, "old-avatar");
        assert.equal((await harness.request(key))?.name, "avatar-1");
        assert.equal(fetches, 2);
        assert.equal(harness.stored.get(key)?.name, "avatar-2");
    });

    it("updates direct and redirected NPC portraits even when an old response is cached", async () => {
        const direct = "https://shinobijourney.com/npc-portraits/akari.avif";
        const online = "https://shinobijourney.com/api/img?id=avatar%3Aakari";
        const stale = response("previous", { url: direct, redirected: true });
        const current = response("repaint", { url: direct + "?v=ink1" });
        const harness = serviceWorkerHarness(async ({ url }) => {
            if (url === online) return stale;
            assert.equal(url, current.url);
            return current;
        });
        for (const key of [direct, online]) {
            harness.stored.set(key, stale);
            assert.equal(await harness.request(key), current);
            assert.equal(harness.stored.get(key), current);
            assert.equal(await harness.request(key), current);
            assert.equal(harness.stored.get(key), current);
        }
    });

    it("refreshes old Coast tiles and catalog paintings on first use and respects explicit versions", async () => {
        for (const path of ["coast-map/atlas/hushstone-basin-v2.webp", "coast-map/s101.webp",
            "items/step-cloth-hood-s2-v1.webp", "portraits/pve/assassin.webp", "world-boss/hollow-beast-battle-v1.webp"]) {
            const key = "https://shinobijourney.com/" + path;
            const current = response("painted", { url: key + "?v=ink1" });
            const harness = serviceWorkerHarness(async ({ url }) => {
                assert.equal(url, current.url);
                return current;
            });
            harness.stored.set(key, response("earlier", { url: key }));
            assert.equal(await harness.request(key), current);
            assert.equal(harness.stored.get(key), current);
        }
        const explicit = "https://shinobijourney.com/coast-map/s101.webp?v=next";
        const existing = serviceWorkerHarness(async ({ url }) => response(url));
        assert.equal((await existing.request(explicit))?.name, explicit);
    });

    for (const [failure, failedRefresh] of [
        ["HTTP 503", response("unavailable", { ok: false, status: 503 })],
        ["HTTP 200 HTML", response("fallback-page", { headers: { get: () => "text/html" } })],
    ] as const) {
        it(`keeps old artwork through ${failure} and caches the next good repaint`, async () => {
            for (const path of ["portraits/pve/assassin.webp", "coast-map/s101.webp"]) {
                const key = "https://shinobijourney.com/" + path;
                const old = response("last-good", { url: key });
                const fresh = response("repaint", { url: key + "?v=ink1" });
                let reply = failedRefresh;
                const harness = serviceWorkerHarness(async ({ url }) => {
                    assert.equal(url, fresh.url);
                    return reply;
                });

                assert.equal(await harness.request(key), failedRefresh, "cold requests have no cached fallback");
                assert.equal(harness.stored.has(key), false);
                harness.stored.set(key, old);
                assert.equal(await harness.request(key), old);
                assert.equal(harness.stored.get(key), old);

                reply = fresh;
                assert.equal(await harness.request(key), fresh);
                assert.equal(harness.stored.get(key), fresh);
            }
        });
    }

    it("displays a valid private repaint without replacing the cached artwork", async () => {
        const key = "https://shinobijourney.com/portraits/pve/assassin.webp";
        const old = response("last-good", { url: key });
        const fresh = response("private", {
            url: key + "?v=ink1",
            headers: { get: (name) => name === "content-type" ? "image/webp" : "private, no-store" },
        });
        const harness = serviceWorkerHarness(async () => fresh);
        harness.stored.set(key, old);

        assert.equal(await harness.request(key), fresh);
        assert.equal(harness.stored.get(key), old);
    });

    it("does not keep artwork whose repaint URL confirms deletion", async () => {
        const key = "https://shinobijourney.com/coast-map/s101.webp";
        for (const status of [404, 410]) {
            const gone = response("gone", { ok: false, status });
            const harness = serviceWorkerHarness(async () => gone);
            harness.stored.set(key, response("last-good", { url: key }));

            assert.equal(await harness.request(key), gone);
            assert.equal(harness.stored.has(key), false);
        }
    });

    it("retains an offline NPC portrait and ignores unrelated avatar redirects", async () => {
        const key = "https://shinobijourney.com/api/img?id=avatar%3Aisamu";
        const offline = serviceWorkerHarness(async () => { throw new Error("offline"); });
        const old = response("old", { url: "https://shinobijourney.com/npc-portraits/isamu.avif" });
        offline.stored.set(key, old);
        assert.equal(await offline.request(key), old);

        const custom = response("custom", { url: "https://example.org/npc-portraits/isamu.avif", redirected: true });
        const online = serviceWorkerHarness(async ({ url }) => {
            assert.equal(url, key);
            return custom;
        });
        assert.equal(await online.request(key), custom);
    });

    it("stores the first successful image for later outage recovery", async () => {
        const fresh = response("first-load");
        const harness = serviceWorkerHarness(async () => fresh);
        const key = "https://shinobijourney.com/landing-hero.webp";

        assert.equal(await harness.request(key), fresh);
        assert.equal(harness.stored.get(key), fresh);
    });

    it("evicts a cached image after the origin confirms it was deleted", async () => {
        const gone = response("gone", { ok: false, status: 404 });
        const harness = serviceWorkerHarness(async () => gone);
        const key = "https://shinobijourney.com/api/img?id=event%3Aretired";
        const old = response("old");
        harness.stored.set(key, old);

        assert.equal(await harness.request(key), old);
        assert.equal(harness.stored.has(key), false);
    });

    it("does not intercept non-image requests", async () => {
        const harness = serviceWorkerHarness(async () => response("unused"));
        assert.equal(await harness.request("https://shinobijourney.com/api/game-state", ""), undefined);
    });

    it("a story retry bypasses and durably replaces a malformed canonical JSON asset", async () => {
        let fetches = 0;
        const fresh = response("corrected-story", {
            headers: { get: (name) => name.toLowerCase() === "content-type" ? "application/json" : "public, max-age=31536000, immutable" },
        });
        const harness = serviceWorkerHarness(async () => { fetches += 1; return fresh; });
        const canonical = "https://shinobijourney.com/assets/stormveil-content-abcdef12.json";
        harness.stored.set(canonical, response("malformed-story"));

        assert.equal(await harness.request(`${canonical}?story-retry=1`, ""), fresh);
        assert.equal(fetches, 1);
        assert.equal(harness.stored.get(canonical), fresh);
        assert.equal(await harness.request(canonical, ""), fresh);
        assert.equal(fetches, 1, "the repaired canonical response remains cache-first");
    });

    it("never caches an HTML fallback under a hashed JSON address", async () => {
        const html = response("spa-fallback", {
            headers: { get: (name) => name.toLowerCase() === "content-type" ? "text/html" : "no-cache" },
        });
        const harness = serviceWorkerHarness(async () => html);
        const key = "https://shinobijourney.com/assets/moonshadow-content-abcdef12.json";

        assert.equal(await harness.request(key, ""), html);
        assert.equal(harness.stored.has(key), false);
    });

    it("never makes an accidental HTML or private response durable", async () => {
        const html = response("spa-fallback", {
            headers: { get: (name) => name.toLowerCase() === "content-type" ? "text/html" : "no-cache" },
        });
        const harness = serviceWorkerHarness(async () => html);
        const key = "https://shinobijourney.com/missing-art.webp";

        assert.equal(await harness.request(key), html);
        assert.equal(harness.stored.has(key), false);
    });
});

describe("offline game files", () => {
    const data = (type: string, control = "public", status = 200) => response(type, {
        status, headers: { get: key => key === "content-type" ? type : key === "cache-control" ? control : null },
    });
    for (const [path, mime] of [
        ["assets/sector-ABCdef12.js", "text/javascript; charset=utf-8"],
        ["assets/village-ABCdef12.css", "text/css"],
        ["assets/road-ABCdef12.json", "application/json"],
        ["pet-models/cinder.glb?v=2", "model/gltf-binary"],
        ["assets/floor-ABCdef12.glb", "application/octet-stream"],
    ]) {
        it(`recovers ${path} from a previous HTML fallback and reuses the game file`, async () => {
            const key = "https://shinobijourney.com/" + path;
            let calls = 0;
            const good = data(mime);
            const h = serviceWorkerHarness(async () => { calls++; return good; });
            h.stored.set(key, data("text/html; charset=UTF-8"));
            assert.equal(await h.request(key, ""), good);
            assert.equal(h.stored.get(key), good);
            assert.equal(await h.request(key, ""), good);
            assert.equal(calls, 1);
        });
        it(`does not retain fallback, private or partial responses for ${path}`, async () => {
            const key = "https://shinobijourney.com/" + path;
            for (const rejected of [data("text/html"), data("application/xhtml+xml"), data(mime, "private"),
                data(mime, "max-age=0, no-store"), data(mime, "public", 206)]) {
                const h = serviceWorkerHarness(async () => rejected);
                assert.equal(await h.request(key, ""), rejected);
                assert.equal(h.stored.has(key), false, path);
            }
        });
    }

    it("a request for just part of a model never receives a cached full download", async () => {
        const key = "https://shinobijourney.com/pet-models/cinder.glb";
        const h = serviceWorkerHarness(async () => data("model/gltf-binary"));
        const cached = data("model/gltf-binary");
        h.stored.set(key, cached);
        assert.equal(await h.request(key, "", new Headers({ Range: "bytes=0-511" })), undefined);
        assert.equal(await h.request(key, ""), cached);
    });

    it("a non-image API route ending in a model extension still belongs to the API", async () => {
        let calls = 0;
        const h = serviceWorkerHarness(async () => { calls++; return data("application/octet-stream"); });
        assert.equal(await h.request("https://shinobijourney.com/api/preview/item.glb", ""), undefined);
        assert.equal(calls, 0);
    });
});
