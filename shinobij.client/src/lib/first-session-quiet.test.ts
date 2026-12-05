import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FIRST_SESSION_QUIET_MS, firstSessionQuiet, firstSessionQuietEndsAt } from "./first-session-quiet";

const offeredAt = 1_800_000_000_000;
const graduate = (extra: Record<string, unknown> = {}) => ({
    onboardingStep: "done" as const,
    firstContract: { version: 1 as const, offeredAt, source: "academy" as const, ...extra },
});

describe("firstSessionQuiet", () => {
    it("holds notices through the whole Academy", () => {
        assert.equal(firstSessionQuiet({ onboardingStep: "logbook", firstContract: undefined }, offeredAt), true);
        assert.equal(firstSessionQuiet({ onboardingStep: "sectorReturn", firstContract: undefined }, offeredAt), true);
    });

    it("holds a fresh graduate until the first journal step, at most 30 minutes", () => {
        assert.equal(firstSessionQuiet(graduate(), offeredAt + 60_000), true);
        assert.equal(firstSessionQuiet(graduate(), offeredAt + FIRST_SESSION_QUIET_MS - 1), true);
        // The cap protects the day's login claim, which lives in the Briefing.
        assert.equal(firstSessionQuiet(graduate(), offeredAt + FIRST_SESSION_QUIET_MS), false);
        assert.equal(firstSessionQuiet(graduate({ route: "combat", completedRoutes: ["combat"], completedAt: offeredAt + 1 }), offeredAt + 60_000), false);
        assert.equal(firstSessionQuietEndsAt(graduate()), offeredAt + FIRST_SESSION_QUIET_MS);
    });

    it("never holds players who skipped the Academy or have no journal", () => {
        assert.equal(firstSessionQuiet({ onboardingStep: "done", firstContract: undefined }, offeredAt), false);
        assert.equal(firstSessionQuiet({ onboardingStep: "done", firstContract: { version: 1, offeredAt, source: "skip" } }, offeredAt + 1), false);
    });
});
