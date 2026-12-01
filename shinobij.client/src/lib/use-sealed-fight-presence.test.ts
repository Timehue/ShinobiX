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

test("the recovery probe holds passive triggers back but never locks navigation", () => {
    // A discharged player reloading in the Hospital got "Finish this fight before
    // you leave." with no fight: the auto-return ran while the probe was pending.
    assert.match(source, /lockedRef\.current = s\.story \|\| \(s\.ai && !s\.aiProbeOnly\)/,
        "neither the unmounted-host bridge nor a pending probe counts as a fight");
    assert.match(source, /if \(side === "ai"\) sidesRef\.current\.aiProbeOnly = open && probeOnly;/);
    const host = readFileSync(new URL("../components/AiFightHost.tsx", import.meta.url), "utf8");
    assert.match(host, /const committed = starting \|\| !!activeFight \|\| !!activeStartFailure;/);
    assert.match(host, /onFightOpenChange\?\.\(open, open && !committed\);/);
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    assert.match(app, /if \(inBattleRef\.current \|\| storyFightOpen \|\| sealedFightLockedRef\.current\) \{\s*alert\(BATTLE_LEAVE_NOTICE\);/);
    assert.match(app, /navigationBlocked: \(\) => isTraveling \|\| homeVillageTravel\.isBusy\(\) \|\| storyFightOpen \|\| sealedFightLockedRef\.current,/);
    // Passive triggers and presence keep the wider claim.
    assert.match(app, /vnTriggerClaimRef\.current \|\| sealedFightEngagedRef\.current \|\| isBattleFlowScreen\(\)\) return;/);
});

test("the account flag reaches the ref before App's passive trigger effects", () => {
    assert.match(source, /useLayoutEffect\(\(\) => \{ sidesRef\.current\.account = accountLoaded; recompute\(\); \}/);
});
