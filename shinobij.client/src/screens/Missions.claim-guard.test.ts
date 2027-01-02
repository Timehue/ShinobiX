import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

/*
 * Claim buttons must not be double-fireable.
 *
 * The three claim buttons on the Mission Hall had no in-flight guard, and the
 * eligibility checks inside each handler read state that only updates AFTER the
 * await — so a double-tap fired two requests. Rewards are server-authoritative so
 * nothing was ever paid twice, but the player experience was worse than a dupe: the
 * first reply alerted "mission complete, +240 XP" and the second alerted the
 * already-claimed rejection. Alerts are queued blocking modals, so the two read in
 * sequence as "the game took my reward back" — on the core week-one loop.
 */

const missionsSource = readFileSync(new URL("./Missions.tsx", import.meta.url), "utf8");
const boardSource = readFileSync(new URL("../lib/use-mission-board-signal.ts", import.meta.url), "utf8");
const logbookSource = readFileSync(new URL("./Logbook.tsx", import.meta.url), "utf8");
const towerLobbySource = readFileSync(new URL("./EndlessTowerLobby.tsx", import.meta.url), "utf8");

describe("Mission Hall claim guard", () => {
    it("guards with a ref, not only React state", () => {
        // State updates are asynchronous: two taps in the same tick would both read the
        // stale value and both proceed. Only a ref flips synchronously.
        for (const source of [missionsSource, logbookSource]) {
            assert.match(source, /useMissionBoardActions\(character\.name, claimCooldownMs\)/);
        }
        assert.match(boardSource, /const inFlight = useRef<AbortSignal \| null>\(null\);/);
        assert.match(boardSource, /if \(!signal \|\| signal\.aborted \|\| inFlight.current === signal\) return;\s*inFlight.current = signal;/);
        assert.match(boardSource, /if \(claimCooldownMs > 0\) return;\s*return runAction\(key, action\);/);
    });

    it("always releases its own guard, including when a claim throws", () => {
        assert.match(boardSource, /try \{\s*await action\(signal\);\s*\} finally \{\s*if \(inFlight\.current === signal\) \{\s*inFlight\.current = null;\s*setPending\(null\);/);
        assert.match(boardSource, /return \(\) => owner.abort\(\);\s*\}, \[playerName\]/);
    });

    it("routes all three claim buttons through the guard", () => {
        for (const call of [
            /runClaim\(`combat:\$\{mission\.key\}`, signal => claimCombatMission\(mission, signal\)\)/,
            /runClaim\(`field:\$\{mission\.id\}`, signal => claimFetchMission\(mission, signal\)\)/,
            /runClaim\("academy-trial", claimAcademyTrial\)/,
        ]) {
            assert.match(missionsSource, call, `claim button must go through runClaim: ${call}`);
        }

        // No claim button may still call a handler directly.
        for (const bare of [
            /onClick=\{\(\) => \{ void claimCombatMission\(mission\); \}\}/,
            /onClick=\{\(\) => \{ void claimFetchMission\(mission\); \}\}/,
            /onClick=\{\(\) => \{ void claimAcademyTrial\(\); \}\}/,
        ]) {
            assert.doesNotMatch(missionsSource, bare, `claim button must not bypass runClaim: ${bare}`);
        }
    });

    it("shares the guard with field changes, combat starts and the Logbook checklist", () => {
        for (const source of [missionsSource, logbookSource]) {
            assert.equal(source.match(/void runAction\(`(?:accept|abandon):/g)?.length, 2);
            assert.match(source, /signal => acceptFetchMission\(mission, signal\)/);
            assert.match(source, /signal => abandonFetchMission\(mission, signal\)/);
        }
        const field = readFileSync(new URL("../lib/use-field-contracts.ts", import.meta.url), "utf8");
        assert.match(field, /danger: true, signal \}\) \|\| signal\.aborted\) return;/);
        for (const source of [missionsSource, logbookSource, field]) {
            assert.match(source, /const result = await postClaimMission\(/);
            assert.equal(source.match(/const result = await postClaimMission\([^;]+;\s*if \(signal\.aborted\) return;/g)?.length,
                source.match(/const result = await postClaimMission\(/g)?.length);
        }
        assert.match(missionsSource, /void runAction\(`start:[^,]+, signal => startMissionBattle\(mission, signal\)\)/);
        assert.match(logbookSource, /runClaim\("academy-checklist", claimAcademyReward\)/);
        assert.equal(logbookSource.match(/runClaim\(mission.id, signal => claimFetchMission\(mission, signal\)\)/g)?.length, 2);
    });

    it("disables every claim button while any claim is in flight", () => {
        // Global rather than per-mission on purpose: each claim mutates the same
        // character and the same daily-mission counter, so two concurrent claims can
        // both pass hasDailyMissionSlot.
        const disabled = missionsSource.match(/disabled=\{claimingKey !== null \|\| claimCooldownMs > 0\}/g) ?? [];
        assert.equal(disabled.length, 3, "all three claim buttons must disable during a claim");
    });
});

describe("Endless Tower lobby action guard", () => {
    it("locks entering and banking against a double-tap", () => {
        // Entering charges a ryo entry fee; banking commits the run's rewards.
        assert.match(towerLobbySource, /const lockedRef = useRef\(false\);/);
        assert.match(towerLobbySource, /onClick=\{\(\) => runOnce\(onEnter\)\}/);
        assert.match(towerLobbySource, /onClick=\{\(\) => runOnce\(onBank\)\}/);
        assert.doesNotMatch(towerLobbySource, /onClick=\{onEnter\}/, "enter must not bypass the lock");
        assert.doesNotMatch(towerLobbySource, /onClick=\{onBank\}/, "bank must not bypass the lock");
    });

    it("releases the lock instead of latching, so a failed navigation is recoverable", () => {
        // These handlers normally navigate away and unmount the screen. If one does not,
        // a latched lock would strand the player in the lobby unable to start a run.
        assert.match(towerLobbySource, /const ACTION_LOCK_MS = \d+;/);
        assert.match(towerLobbySource, /setTimeout\(\(\) => \{\s*lockedRef\.current = false;/);
        // And the timer must be cleared on unmount so it cannot fire into a dead component.
        assert.match(towerLobbySource, /useEffect\(\(\) => \(\) => \{ if \(timerRef\.current\) clearTimeout\(timerRef\.current\); \}, \[\]\);/);
    });
});
