import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

// The two sealed-fight hosts cost about 17 KB of startup gzip when App imported
// them statically: AiFightHost pinned the AI fight API, the solo-PvE adapter,
// raid launch, wanderer settlement and more into the download every visitor
// waits for, logged in or not (2026-11-29: 400,363 -> 383,341 B with the
// production env). They load as one chunk from App's first render instead.
const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");

test("App loads the fight hosts lazily, from one chunk", () => {
    assert.doesNotMatch(app, /^import \{[^}]*\b(AiFightHost|StoryBossFightHost)\b[^}]*\} from/m,
        "a static import puts both hosts and everything they import back on startup");
    assert.match(app, /const StoryBossFightHost = lazyWithRetry\(\(\) => import\("\.\/components\/fight-hosts"\)/);
    assert.match(app, /const AiFightHost = lazyWithRetry\(\(\) => import\("\.\/components\/fight-hosts"\)/);
});

test("both hosts stay mounted on every screen, inside Suspense", () => {
    // Their request-bus listeners must be live wherever a launch site can exist.
    assert.match(app, /<Suspense fallback=\{null\}><StoryBossFightHost /);
    assert.match(app, /<Suspense fallback=\{null\}><AiFightHost /);
});

test("the fight-hosts module only re-exports the two hosts", () => {
    const barrel = readFileSync(new URL("./components/fight-hosts.ts", import.meta.url), "utf8");
    // A Windows checkout with core.autocrlf=true has CRLF line endings.
    const exports = barrel.split(/\r?\n/).filter(line => line.startsWith("export"));
    assert.deepEqual(exports, [
        'export { AiFightHost } from "./AiFightHost";',
        'export { StoryBossFightHost } from "./StoryBossFightHost";',
    ]);
});
