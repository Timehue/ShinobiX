import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { academyAmbushCoachLine, academyAmbushDue, academyBearWanderer, ACADEMY_AMBUSH_BEAR } from "./academy-ambush";

const due = (character: Record<string, unknown>, extra: Partial<Parameters<typeof academyAmbushDue>[0]> = {}) =>
    academyAmbushDue({ character: { onboardingStep: "sectorReturn", ...character }, screen: "worldMap", currentSector: 3, hasCompanion: true, ...extra });

describe("academy ambush trigger", () => {
    it("charges on the first step into a numbered sector", () => {
        assert.equal(due({}), true);
    });
    it("stays away in the village, after a clear, after the trace, and without a companion", () => {
        assert.equal(due({}, { currentSector: 0 }), false);
        assert.equal(due({}, { screen: "village" }), false);
        assert.equal(due({ academyAmbushCleared: true }), false);
        assert.equal(due({ academySectorVisited: true }), false);
        assert.equal(due({ onboardingStep: "done" }), false);
        assert.equal(due({}, { hasCompanion: false }), false);
    });
});

describe("academy ambush bear on the ground", () => {
    it("spawns on the board, inside a pursuer's spotting range, and runs at the player", () => {
        for (let tile = 0; tile < 144; tile += 1) {
            const bear = academyBearWanderer(tile);
            assert.ok(bear.homeTile >= 0 && bear.homeTile < 144, `tile ${tile}`);
            const distance = Math.hypot(bear.homeTile % 12 - tile % 12, Math.floor(bear.homeTile / 12) - Math.floor(tile / 12));
            assert.ok(distance > 3 && distance < 5.5, `tile ${tile} spawns ${distance} away`);
            assert.equal(bear.movement, "pursue");
        }
    });
    it("uses the Crystal Bear's own ground sprite sheet", () => {
        const art = academyBearWanderer(50).roadBeastArt!;
        for (const file of [art.pose, art.atlas!]) {
            assert.ok(existsSync(new URL(`../../public${file}`, import.meta.url)), file);
        }
    });
    it("opens the fight only once the bear arrives", () => {
        const coach = readFileSync(new URL("../components/OnboardingCoach.tsx", import.meta.url), "utf8");
        assert.match(coach, /ambushShowing && !ambushCharging && step === "sectorReturn"/);
        assert.match(coach, /setTimeout\(reportAcademyBearArrived, ACADEMY_BEAR_CHARGE_FALLBACK_MS\)/);
    });
});

describe("academy ambush coaching", () => {
    it("has a line for every round, holding the last one", () => {
        assert.match(academyAmbushCoachLine(0), /moves/);
        assert.match(academyAmbushCoachLine(1), /Rest/);
        assert.match(academyAmbushCoachLine(2), /Guard/);
        assert.match(academyAmbushCoachLine(3), /READY/);
        assert.equal(academyAmbushCoachLine(40), academyAmbushCoachLine(4));
        assert.equal(academyAmbushCoachLine(-1), academyAmbushCoachLine(0));
    });
    it("names the same bear as the server", () => {
        const server = readFileSync(new URL("../../../api/story/_academy-ambush.ts", import.meta.url), "utf8");
        assert.match(server, new RegExp(`ACADEMY_AMBUSH_NAME = '${ACADEMY_AMBUSH_BEAR}'`));
    });
});

describe("academy ambush wiring", () => {
    const coach = readFileSync(new URL("../components/OnboardingCoach.tsx", import.meta.url), "utf8");
    it("holds Explore back until the bear is dealt with", () => {
        assert.match(coach, /&& !ambushShowing;/);
    });
    it("loads the fight lazily so the coach chunk stays small", () => {
        assert.match(coach, /lazy\(\(\) => import\("\.\/AcademyAmbush"\)/);
    });
});
