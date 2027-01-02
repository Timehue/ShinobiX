import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// App uses this loader for acceptance and decline. Its dependencies can
// wait until a player needs them.
//
// A single `import { ... } from "./lib/player-api"` anywhere in App silently
// pulls both back into the entry chunk, and nothing else would fail: the app
// still works, the bundle just quietly regrows. These assertions are the only
// thing standing between that edit and a size-gate regression nobody attributes
// to it.

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const loader = readFileSync(new URL("./player-api-loader.ts", import.meta.url), "utf8");

test("App does not statically import player-api (it would re-enter the startup graph)", () => {
    const staticImport = /^import\s[^;]*?\sfrom\s+["']\.\/lib\/player-api["'];/m;
    assert.equal(
        staticImport.test(app),
        false,
        'App.tsx statically imports "./lib/player-api". That pulls player-api AND '
            + "pvp-session-runtime back into the eager entry chunk. Use loadPlayerApi() "
            + "from ./lib/player-api-loader instead.",
    );
});

test("App reaches player-api through the on-demand loader", () => {
    assert.match(app, /import\s+\{[^}]*\bloadPlayerApi\b[^}]*\}\s+from\s+["']\.\/lib\/player-api-loader["']/);
    assert.ok(
        app.includes("loadPlayerApi()"),
        "App imports loadPlayerApi but never calls it — the duel-notice call sites lost their loader.",
    );
});

test("opening the Warfront picker does not load or await the challenge API", () => {
    const handler = app.slice(
        app.indexOf("function acceptPetChallengeGlobal"),
        app.indexOf("// Fetch full server player list"),
    );
    assert.ok(handler.length > 0, "acceptPetChallengeGlobal not found");
    assert.match(handler, /setPendingArenaResponse\(challenge\);[\s\S]*setScreen\("petArena"\);/);
    assert.doesNotMatch(handler, /\bawait\b|warmPlayerApi|loadPlayerApi|postPlayerChallengeNotice|fetch\(/);
});

test("the loader keeps the retry/timeout policy instead of a bare import()", () => {
    // A bare import() here would reintroduce the failure lazyWithRetry's
    // timeout exists to prevent: a hung fetch that never settles, so the
    // awaiting duel acceptance never settles either. (Neither form recovers a
    // chunk whose fetch failed; the browser caches that for the page.)
    assert.match(loader, /retryDynamicImport\(\s*\(\)\s*=>\s*import\(["']\.\/player-api["']\)\s*\)/);
    assert.match(loader, /import\s+\{\s*retryDynamicImport\s*\}\s+from\s+["']\.\/lazyWithRetry["']/);
});
