import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const guardedAutosave = readFileSync(new URL("../lib/use-capability-guarded-autosave.ts", import.meta.url), "utf8");
const missions = readFileSync(new URL("./Missions.tsx", import.meta.url), "utf8");
const arena = readFileSync(new URL("./MissionArenaFight.tsx", import.meta.url), "utf8");
const hunterBoard = readFileSync(new URL("./HunterBoard.tsx", import.meta.url), "utf8");
const logbook = readFileSync(new URL("./Logbook.tsx", import.meta.url), "utf8");

test("server-owned mission battles pause regeneration and every autosave timer", () => {
    assert.match(app, /arenaBattleActive: false, missionBattleActive,/,
        "mission state must feed the shared unresolved-battle predicate while retired local Arena combat stays disabled");
    assert.match(app, /if \(isPresenceBattleActive\(screen\)\) return;\s+\/\/[^\n]*\s+\/\/[^\n]*\s+tickIdleVitals</,
        "the global regeneration tick must use the shared battle predicate");
    const delayedGuard = guardedAutosave.slice(
        guardedAutosave.indexOf("const persistDirtySnapshot"),
        guardedAutosave.indexOf("const flushDirtySnapshot"),
    );
    const immediateGuard = guardedAutosave.slice(
        guardedAutosave.indexOf("const flushDirtySnapshot"),
        guardedAutosave.indexOf("useEffect(() =>"),
    );
    assert.match(delayedGuard, /isPresenceBattleActive\(\)/,
        "the shared delayed-write boundary must pause during the mission fight");
    assert.match(guardedAutosave, /setTimeout\([\s\S]*persistDirtySnapshot\(\)[\s\S]*3000/,
        "the debounced autosave must delegate to the guarded delayed-write boundary");
    assert.match(guardedAutosave, /setInterval\(persistDirtySnapshot, 15_000\)/,
        "the interval autosave must delegate to the guarded delayed-write boundary");
    assert.match(immediateGuard, /isPresenceBattleActive\(\)/,
        "the immediate-flush autosave must pause too");
    assert.match(app, /usePlayerSaveLifecycle\(\{[\s\S]*?missionBattleActive, isPresenceBattleActive, mutationAvailability/);
    assert.match(readFileSync(new URL("../lib/use-player-save-lifecycle.ts", import.meta.url), "utf8"), /intervalPresenceActive: isPresenceBattleActive\(\)[\s\S]*isPresenceBattleActive, persistSave/,
        "App must provide both the current render state and last-mile battle predicate");
    assert.match(app, /onMissionBattleStart=\{\(\) => setMissionBattleActive\(true\)\} onMissionBattleEnd=\{\(\) => setMissionBattleActive\(false\)\}/);
});

test("every sealed AI or story fight counts as an unresolved battle for back, regen and autosave", () => {
    // An explore ambush, hunt or raid is a BODY-PORTAL fight: `screen` stays on
    // the World Map underneath it, so the screen-keyed predicate alone said "no
    // battle". The Play app's hardware Back reads this predicate and then sets the
    // screen directly — so a press mid-ambush could put the village underneath
    // the fight and zero the player's sector: a free teleport home from a wild
    // sector. It also let idle regen and autosaves run during those fights.
    assert.match(app, /function isPresenceBattleActive\([^)]*\): boolean \{\s*if \(storyFightOpen \|\| sealedFightEngagedRef\.current \|\| hasEmbeddedCombat\(characterRef\.current\?\.name\)\) return true;/);
    assert.match(app, /useAppHistory\(screen, navigate, \(\) => isPresenceBattleActive\(screenRef\.current, true\)/,
        "Back reads the same predicate, and falls back to where the player IS");
});

test("mission battle state clears on failed start, authoritative terminal resolution, exit, and unmount", () => {
    assert.match(missions, /if \(!fightMounted\) onMissionBattleEnd\?\.\(\);/);
    assert.match(missions, /onBattleResolved=\{onMissionBattleEnd\}/);
    assert.match(missions, /onExit=\{\(\) => \{ onMissionBattleEnd\?\.\(\); setAuthoritativeFight\(null\); \}\}/);
    assert.match(missions, /useEffect\(\(\) => \{ onMissionBattleEndRef\.current = onMissionBattleEnd; \}, \[onMissionBattleEnd\]\);/);
    assert.match(missions, /useEffect\(\(\) => \(\) => \{ onMissionBattleEndRef\.current\?\.\(\); \}, \[\]\);/);
    assert.match(arena, /setSettleState\("settled"\);[\s\S]{0,240}onBattleResolved\?\.\(\);/,
        "a won mission clears only after its durable queue response returns");
    assert.match(arena, /session\.winner !== "squad"[\s\S]{0,180}onBattleResolved\?\.\(\);/,
        "a loss/flee clears only after physical-outcome reporting returns");
});

test("all successful Mission Hall claims use atomic versioned character adoption", () => {
    const field = readFileSync(new URL("../lib/use-field-contracts.ts", import.meta.url), "utf8");
    assert.equal([...field.matchAll(/postClaimMission\(/g)].length, 1);
    assert.match(field, /applySuccessfulMissionClaim\(result\)/);
    for (const screen of [missions, hunterBoard, logbook, field]) {
        assert.equal([...screen.matchAll(/recoverMissionClaim\(result, onVersionedCharacter\)/g)].length,
            [...screen.matchAll(/postClaimMission\(/g)].length, "all claim actions reconcile paid responses before rejecting a retry");
    }
    assert.equal([...(missions + field).matchAll(/postClaimMission\(/g)].length, 3);
    assert.equal([...(missions + field).matchAll(/applySuccessfulMissionClaim\(result\)/g)].length, 3);
    assert.match(missions, /commitAuthoritativeMissionClaim\(result, onVersionedCharacter\)/);
    assert.equal([...hunterBoard.matchAll(/postClaimMission\(/g)].length, 2);
    assert.equal([...hunterBoard.matchAll(/applySuccessfulMissionClaim\(result\)/g)].length, 2);
    assert.equal([...(logbook + field).matchAll(/postClaimMission\(/g)].length, 2);
    assert.equal([...(logbook + field).matchAll(/applySuccessfulMissionClaim\(result\)/g)].length, 2);
    for (const source of [hunterBoard, logbook]) {
        assert.match(source, /commitAuthoritativeMissionClaim\(result, onVersionedCharacter\)/);
        assert.match(source, /if \(!onServerVersion\(result\._saveVersion\)\) return;/);
    }
});

test("creator field mission battles fail closed until they have a run-bound contract", () => {
    const creatorStart = missions.slice(missions.indexOf("function startCreatorMissionBattle"), missions.indexOf("const sortedFieldMissions"));
    assert.match(creatorStart, /awaiting a sealed Mission Hall contract/);
    assert.doesNotMatch(creatorStart, /requestAiFight|onMissionBattleStart/);
    assert.match(app, /const \[missionBattleActive, setMissionBattleActive\] = useState\(false\);/,
        "account teardown/remount must recreate the lock in its safe default state");
});
