import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

// App hands Missions/Logbook a fresh onVersionedCharacter every render, so the
// adoptFieldTrail callback built on it changes identity every render. When the
// accepted-contract sync effect listed it as a dependency, every App re-render
// re-POSTed a field-trail "state" for each accepted contract. That drained the
// 40/min field-trail budget, and a player's next Abandon got "You're going a
// little fast" (Nero, 2026-09-24).
//
// The Luna handoff slices (72593576b) added three triggers, all plain strings or
// numbers that change only on a real event: the accepted contracts' run ids, a
// scope string built from the player and both keys, and a refresh counter from
// useFieldTrailRefreshVersion (throttled resume/online, plus an invalidation for
// an accepted contract). The list stays exact, so a per-render value cannot join
// it unnoticed.
describe("accepted field contract sync", () => {
    for (const screen of ["Missions", "Logbook"]) {
        test(`${screen} re-syncs only when the accepted set, its runs, the player or an explicit refresh changes`, () => {
            const caller = readFileSync(new URL(`../screens/${screen}.tsx`, import.meta.url), "utf8");
            assert.equal(caller.match(/useFieldContracts\(/g)?.length, 1);
            assert.doesNotMatch(caller, /postFieldTrail\(|useFieldTrailRefreshVersion\(/);
            const src = readFileSync(new URL("./use-field-contracts.ts", import.meta.url), "utf8");
            const effects = [...src.matchAll(/useEffect\(\(\) => \{\s*const owner = character\.name;\s*const ids = acceptedFieldMissionKey[\s\S]*?\n\s*\}, \[([^\]]*)\]\);/g)];
            assert.equal(effects.length, 1, `${screen} must have exactly one accepted-contract sync effect`);
            const deps = effects[0][1].split(",").map((dep) => dep.trim()).sort();
            assert.deepEqual(deps, ["acceptedFieldMissionKey", "acceptedFieldRunKey", "character.name", "fieldTrailRefreshVersion", "fieldTrailScope"]);
            for (const perRender of ["onVersionedCharacter", "onServerVersion", "adoptFieldTrail"]) {
                assert.ok(!deps.includes(perRender), `${screen}: per-render ${perRender} must not drive the sync`);
            }
            assert.match(src, /const acceptedFieldRunKey = acceptedFieldMissionIds[\s\S]{0,160}\.join\("\|"\);/,
                `${screen}: the run key must stay a joined string`);
            assert.match(src, /const fieldTrailScope = `\$\{character\.name[^`]*`;/,
                `${screen}: the scope must stay a template string`);
            assert.match(src, /const fieldTrailRefreshVersion = useFieldTrailRefreshVersion\(/,
                `${screen}: the refresh version must come from its counter hook`);
            assert.match(effects[0][0], /adoptFieldTrailRef\.current\(result\)/);
        });
    }

    test("HunterBoard re-syncs hunts only when the accepted set or the player changes", () => {
        for (const screen of ["HunterBoard", "WorldMap"]) {
            const src = readFileSync(new URL("../screens/" + screen + ".tsx", import.meta.url), "utf8");
            assert.match(src, /useHuntTrails\(\{\s*playerName: character\.name, acceptedMissionIds,/);
        }
        const hook = readFileSync(new URL("./use-hunt-trails.ts", import.meta.url), "utf8");
        assert.match(hook, /const acceptedKey = .*acceptedMissionIds\.includes\(m\.id\).*\.sort\(\)\.join\("\|"\)/);
        const effects = [...hook.matchAll(/useEffect\(\(\) => \{\s*let cancelled = false;\s*const ids = acceptedKey[\s\S]*?\n\s*\}, \[([^\]]*)\]\);/g)];
        assert.equal(effects.length, 1, "One sync effect must track the accepted hunts");
        assert.deepEqual(effects[0][1].split(",").map(dep => dep.trim()), ["acceptedKey", "playerName", "adoptHuntTrail"]);
        assert.match(effects[0][0], /postWorldHunt\(\{ playerName, action: "state", missionId \}\)[\s\S]*?if \(cancelled\) return;[\s\S]*?adoptHuntTrail\(missionId, result\)/);
        for (const [name, allowed] of [["updateTrail", ""], ["adoptHuntTrail", "playerName, updateTrail"]]) {
            const start = hook.indexOf("const " + name + " = useCallback(");
            assert.notEqual(start, -1);
            assert.equal(hook.slice(start).match(/\n\s*\}, \[([^\]]*)\]\);/)?.[1], allowed, name + " must not depend on per-render callbacks");
        }
        assert.match(hook, /latest\.current = sync;[\s\S]*?const owner = latest\.current;[\s\S]*?owner\.onVersionedCharacter\(character, incoming\)/);
    });
});

// The same trap in callbacks and hooks whose effects fetch: the deps array
// that drives the fetch must not name a per-render App callback. `via` pins
// that the callback is still called, read through its latest-value ref.
describe("fetching callbacks and hooks do not depend on per-render App callbacks", () => {
    const cases: Array<{ file: string; anchor: string; allowed: string[]; via?: RegExp }> = [
        { file: "../screens/LegacyPanel.tsx", anchor: "const reload = useCallback(", allowed: ["character.name"] },
        { file: "../components/PetBreedingBarn.tsx", anchor: "const refresh = useCallback(", allowed: ["character.name"] },
        { file: "./use-village-tax.ts", anchor: "const name = character?.name;", allowed: ["character?.name", "setCharacter"] },
        { file: "./jutsu-training-queue.ts", anchor: "if (!isServerSettlementReady(\"timedJutsuTrainingQueue\")) return;", allowed: ["playerName", "activeJutsuTraining", "setActiveJutsuTraining"] },
        // App passes Card Hall an inline onStartFreePlay. As a dep it restarted
        // the 2.5s queue poll and, through enterSparMatch, re-fetched the spar
        // inbox on every App render.
        { file: "../screens/CardHall.tsx", anchor: "if (!searching) return;", allowed: ["searching", "activeAuthority", "leaseIsCurrent"], via: /const onStart = onStartRef\.current;/ },
        { file: "../screens/CardHall.tsx", anchor: "const leaseIsCurrent = useCallback(", allowed: ["activeAuthority"], via: /leaseRef\.current === lease/ },
        { file: "../screens/CardHall.tsx", anchor: "const enterSparMatch = useCallback(", allowed: ["leaseIsCurrent"], via: /const onStart = onStartRef\.current;/ },
        { file: "../screens/CardHall.tsx", anchor: "if (!pageVisible || challengeBusy) return;", allowed: ["pageVisible", "character.name", "challengeBusy", "outgoingChallenge", "enterSparMatch"], via: /const syncChallenges = async \(\) => \{[\s\S]*?if \(polling\) return;[\s\S]*?controller\.abort\(\);\s*stop\(\);/ },
        // The World Boss screen's first fetch and its poll both hang off refresh.
        { file: "../screens/WorldBossEvent.tsx", anchor: "const refresh = useCallback(", allowed: ["character.name", "dismissedRunId", "fight", "reader"], via: /const onVersionedCharacter = commitRef\.current;/ },
    ];
    test("the World Boss reader is created once per mount and invalidated when the view changes", () => {
        const src = readFileSync(new URL("../screens/WorldBossEvent.tsx", import.meta.url), "utf8");
        assert.match(src, /const \[reader\] = useState\(createWorldBossReader\)/);
        assert.match(src, /mountedRefresh\.current = refresh;\s*void refresh\(\);\s*return \(\) => \{\s*mountedRefresh\.current = null;\s*reader\.invalidate\(\);\s*\};\s*\}, \[refresh, reader\]\);/);
        assert.match(src, /if \(mountedRefresh\.current\) \{\s*setReceipt\(result\);\s*await mountedRefresh\.current\(\);/);
    });

    for (const { file, anchor, allowed, via } of cases) {
        test(`${file}: ${anchor}`, () => {
            const src = readFileSync(new URL(file, import.meta.url), "utf8");
            const start = src.indexOf(anchor);
            assert.notEqual(start, -1, `${file} must keep ${anchor}`);
            const deps = src.slice(start).match(/\n\s*\}, \[([^\]]*)\]\);/);
            assert.ok(deps, `${file} deps array not found`);
            assert.deepEqual(deps[1].split(",").map((dep) => dep.trim()).filter(Boolean).sort(), [...allowed].sort());
            if (via) assert.match(src.slice(start, start + (deps.index ?? 0) + deps[0].length), via);
        });
    }
});
