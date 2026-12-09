import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ACADEMY_STEP_SCREENS, preloadAcademyStepScreens } from "./academy-screen-preload";
import { canPreloadScreen } from "./screen-preload";
import type { Screen } from "../types/core";

describe("Academy screen preload", () => {
    it("warms the step's screen and the next one", () => {
        const warmed: Screen[] = [];
        preloadAcademyStepScreens("jutsuLoadout", (screen) => warmed.push(screen));
        // Since 2026-12 the loadout step hands off to the Mission Hall.
        assert.deepEqual(warmed, ["profile", "missions"]);
    });

    it("does nothing once the Academy is done", () => {
        const warmed: Screen[] = [];
        preloadAcademyStepScreens("done", (screen) => warmed.push(screen));
        assert.deepEqual(warmed, []);
    });

    it("only names screens the preloader knows", () => {
        for (const screens of Object.values(ACADEMY_STEP_SCREENS)) {
            for (const screen of screens ?? []) assert.ok(canPreloadScreen(screen), `${screen} has no preloader`);
        }
    });
});
