import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { forcedReduceQuery, reduceMotionEnabled } from "./motion-preference";

test("a reduce condition always applies and a no-preference one never does", () => {
    assert.equal(forcedReduceQuery("(prefers-reduced-motion: reduce)"), "(min-width: 0px)");
    assert.equal(forcedReduceQuery("(prefers-reduced-motion:reduce)"), "(min-width: 0px)");
    assert.equal(forcedReduceQuery("(prefers-reduced-motion)"), "(min-width: 0px)", "the bare form means reduce");
    assert.equal(forcedReduceQuery("(prefers-reduced-motion: no-preference)"), "(max-width: 0px)");
});

test("the rest of a combined query is left as written", () => {
    assert.equal(
        forcedReduceQuery("(max-width: 720px) and (prefers-reduced-motion: reduce)"),
        "(max-width: 720px) and (min-width: 0px)",
    );
    assert.equal(
        forcedReduceQuery("screen and (prefers-reduced-motion: no-preference), print"),
        "screen and (max-width: 0px), print",
    );
    assert.equal(forcedReduceQuery("(pointer: coarse)"), "(pointer: coarse)");
    // Twice in one query, and stable when applied again.
    const twice = forcedReduceQuery("(prefers-reduced-motion: reduce), (prefers-reduced-motion: no-preference)");
    assert.equal(twice, "(min-width: 0px), (max-width: 0px)");
    assert.equal(forcedReduceQuery(twice), twice);
});

test("the setting is off until the player turns it on, and does nothing without a window", () => {
    assert.equal(reduceMotionEnabled(), false);
});

test("the setting loads before every other startup script and feeds the device-tier check", () => {
    const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
    const imports = [...main.matchAll(/^import (?:[^'"]* from )?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    assert.equal(imports[0], "./lib/motion-preference.ts", "a module that reads the motion query at import must see the setting");
    const tier = readFileSync(new URL("./device-tier.ts", import.meta.url), "utf8");
    assert.match(tier, /if \(reduceMotionEnabled\(\)\) return true;/);
    // No project imports: lazy screens read device-tier, and this rides with it at startup.
    const source = readFileSync(new URL("./motion-preference.ts", import.meta.url), "utf8");
    assert.equal(/^import /m.test(source), false);
});
