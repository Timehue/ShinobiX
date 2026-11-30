import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

// Behaviour is exercised end to end by e2e-live/first-defeat-recovery-express.spec.ts
// ("external-stale": a second tab deep-linked to Hospital). With the AI host
// code-split and no bridge, that tab landed on the Village 4 runs in 4.
const source = readFileSync(new URL("./use-sealed-fight-presence.ts", import.meta.url), "utf8");

test("a loaded account counts as the AI host's recovery claim until the host first announces", () => {
    assert.match(source, /sealedFightOpen: storyFightOpen \|\| aiFightOpen \|\| \(accountLoaded && !aiHostReported\)/);
    assert.match(source, /engagedRef\.current = s\.story \|\| s\.ai \|\| \(s\.account && !s\.aiReported\)/,
        "the synchronous ref carries the same claim");
});

test("only the AI host's first announcement ends the bridge, whether it opens or not", () => {
    assert.match(source, /if \(side === "ai" && !sidesRef\.current\.aiReported\) \{ sidesRef\.current\.aiReported = true; setAiHostReported\(true\); \}/);
});

test("the account flag reaches the ref before App's passive trigger effects", () => {
    assert.match(source, /useLayoutEffect\(\(\) => \{ sidesRef\.current\.account = accountLoaded; recompute\(\); \}/);
});
