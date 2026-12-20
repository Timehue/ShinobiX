import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextScenePace, type ScenePace } from "./use-story-scene-pacing";

const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("story scene pacing", () => {
    const app = source("../App.tsx");

    it("App computes one pacing flag from the active scene", () => {
        assert.match(app, /const storyScenesHeld = useStoryScenePacing\(character, screen, activeTriggeredEvent\?\.id \?\? null\);/);
    });

    it("does not interrupt an active Compact scene or duel for a late village epilogue or rift receipt", () => {
        assert.match(app, /const hasPendingNarrativeDelivery = compactSceneActive \|\|/);
        assert.match(app, /const storyDeliveryProps = \{[\s\S]*?blocked: storyFightOpen [^\n]*\|\| compactSceneActive,/);
        assert.match(app, /storyActive=\{Boolean\(activeTriggeredEvent\) \|\| academyAwakeningRequested \|\| compactSceneActive\}/);
        assert.match(app, /<FirstContractHost [^\n]*blocked=\{compactSceneActive \|\|/);
    });

    it("every auto-triggered scene effect waits on it", () => {
        // The Aura Sphere, creator visual novels, and village chapters.
        assert.match(app, /if \(storyScenesHeld \|\| character\.level < 9 \|\|/);
        assert.match(app, /if \(storyScenesHeld \|\| normalizeOnboardingStep\(character\.onboardingStep\) !== "done"\) return;/);
        assert.match(app, /\(storyScenesHeld && !forcedStoryChapterRef\.current\)\) return;/);
        const deps = app.match(/\[[^\]]*storyScenesHeld[^\]]*\]\);/g) ?? [];
        assert.equal(deps.length, 3, "all three effects list storyScenesHeld in their deps");
    });

    it("holds the next scene until the player is back at the village or Central Hub", () => {
        let pace: ScenePace = { eventId: "chapter-1", holdScreen: null, left: false };
        const held = () => pace.holdScreen !== null;
        pace = nextScenePace(pace, null, "centralHub"); // chapter-1 closed here
        assert.equal(held(), true, "no chaining on the screen where it closed");
        pace = nextScenePace(pace, null, "centralHub");
        assert.equal(held(), true);
        pace = nextScenePace(pace, null, "arenaDistrict");
        assert.equal(held(), true, "never ambushes a screen the player chose");
        pace = nextScenePace(pace, null, "storyHall");
        assert.equal(held(), true);
        pace = nextScenePace(pace, null, "village");
        assert.equal(held(), false, "released on arriving back at the village");
    });

    it("releases at once when the player leaves straight for a hub, and resets when a scene opens", () => {
        let pace: ScenePace = nextScenePace({ eventId: "aura", holdScreen: null, left: false }, null, "inventory");
        assert.equal(pace.holdScreen, "inventory");
        pace = nextScenePace(pace, null, "village");
        assert.equal(pace.holdScreen, null);
        const unchanged = nextScenePace(pace, null, "village");
        assert.equal(unchanged, pace, "a settled pace is returned as-is (no render loop)");
        pace = nextScenePace({ eventId: null, holdScreen: "village", left: false }, "creator-vn", "village");
        assert.equal(pace.holdScreen, null);
    });

    it("the first-session hold reuses the shared quiet window", () => {
        const hook = source("./use-story-scene-pacing.ts");
        assert.match(hook, /firstSessionQuiet\(subject, Date\.now\(\)\)/);
        assert.match(hook, /firstSessionQuietEndsAt\(subject\)/);
    });
});
