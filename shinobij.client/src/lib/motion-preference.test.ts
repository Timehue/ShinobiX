import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { forcedReduceQuery, reduceMotionEnabled, setReduceMotion, subscribeMotionPreference } from "./motion-preference";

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

test("map actors share one device listener and the game preference takes priority", t => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const device = new Set<() => void>();
    const query = {
        addEventListener: (_: string, fn: () => void) => device.add(fn),
        removeEventListener: (_: string, fn: () => void) => device.delete(fn),
    };
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { matchMedia: () => query } });
    let boss = 0, patrol = 0;
    const leaveBoss = subscribeMotionPreference(() => { boss++; });
    const leavePatrol = subscribeMotionPreference(() => { patrol++; });
    t.after(() => {
        leaveBoss();
        leavePatrol();
        setReduceMotion(false);
        if (original) Object.defineProperty(globalThis, 'window', original);
        else Reflect.deleteProperty(globalThis, 'window');
    });
    assert.equal(device.size, 1);
    for (const notify of device) notify();
    assert.deepEqual([boss, patrol], [1, 1]);
    setReduceMotion(true);
    setReduceMotion(true);
    assert.deepEqual([boss, patrol], [2, 2]);
    assert.equal(device.size, 0);
    leaveBoss();
    setReduceMotion(false);
    assert.deepEqual([boss, patrol], [2, 3]);
    assert.equal(device.size, 1);
    leavePatrol();
    assert.equal(device.size, 0);
});
