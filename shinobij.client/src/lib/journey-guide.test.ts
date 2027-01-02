import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCompanionJourney, buildJourneyGuide, companionStepMeta } from "./journey-guide";
import type { Character } from "../types/character";
import { baseStats } from "./stats";

describe("Academy journey presentation", () => {
    it("groups all nine real coach beats into three phases, first fight first", () => {
        const journey = buildCompanionJourney({ onboardingStep: "inventory" });
        assert.equal(journey?.steps.length, 9);
        assert.deepEqual(journey?.phases.map((phase) => phase.title), [
            "Answer the Call",
            "Grow Stronger",
            "First Field Assignment",
        ]);
        assert.deepEqual(journey?.steps.map((step) => step.id), [
            "inventory", "academySpar", "cafeteria", "training", "jutsu", "jutsuLoadout", "firstMission", "logbook", "sectorReturn",
        ]);
        assert.equal(journey?.current.title, "Equip your starter gear");
        assert.equal(journey?.current.phase.title, "Answer the Call");
    });

    it("marks only one immediate future action as up next", () => {
        const journey = buildCompanionJourney({ onboardingStep: "inventory" });
        assert.equal(journey?.steps.filter((step) => step.state === "now").length, 1);
        assert.equal(journey?.steps.filter((step) => step.state === "upNext").length, 1);
        assert.equal(journey?.steps.find((step) => step.state === "upNext")?.id, "academySpar");
        assert.equal(journey?.steps.find((step) => step.id === "training")?.state, "later");
    });

    it("shares phase, progress, and next-step metadata with the speech bubble", () => {
        const meta = companionStepMeta("firstMission");
        assert.equal(meta?.current.phase.title, "Grow Stronger");
        assert.equal(meta?.current.index, 7);
        assert.equal(meta?.completedCount, 6);
        assert.equal(meta?.upNext?.id, "logbook");
    });

    it("does not create a roadmap for cinematic, completed, or legacy steps", () => {
        assert.equal(buildCompanionJourney({ onboardingStep: "academyIntro" }), null);
        assert.equal(buildCompanionJourney({ onboardingStep: "companionIntro" }), null);
        assert.equal(buildCompanionJourney({ onboardingStep: "done" }), null);
        assert.equal(buildCompanionJourney({ onboardingStep: undefined }), null);
    });
});

describe("Academy objective history", () => {
    const guide = (patch: Partial<Character> = {}) => buildJourneyGuide({
        level: 1, stats: baseStats(), onboardingStep: "inventory", ...patch,
    } as Character);

    it("recognizes a pending combat win without claiming the mission reward", () => {
        const fresh = guide();
        assert.equal(fresh.shouldShow, true);
        assert.equal(fresh.completedCount, 0);
        assert.equal(fresh.primaryObjective?.id, "combat");
        const won = guide({ pendingCombatMissionClaims: ["first-spar"] });
        const fight = won.objectives.find(objective => objective.id === "combat");
        assert.equal(fight?.complete, true);
        assert.equal(fight?.actionLabel, "Claim mission");
        assert.equal(won.objectives.find(objective => objective.id === "mission")?.complete, false);
        assert.equal(won.primaryObjective?.id, "training");
    });

    it("uses the recorded milestones when older saves set up the loadout before the spar", () => {
        const ids = ["flare", "reed", "gust", "mist"];
        const old = guide({ onboardingStep: "academySpar", totalStatsTrained: 1, equippedJutsuIds: ids });
        assert.deepEqual(old.objectives.filter(objective => objective.complete).map(o => o.id), ["training", "jutsu"]);
        assert.equal(old.primaryObjective?.id, "combat");
        const current = guide({ onboardingStep: "jutsuLoadout", academySparClaimed: true, equippedJutsuIds: [...ids.slice(0, 3), "flare"] });
        assert.equal(current.primaryObjective?.id, "jutsu");
        assert.equal(current.primaryObjective?.screen, "jutsuTraining");
        assert.equal(guide({ onboardingStep: "firstMission" }).primaryObjective?.id, "mission");
        assert.equal(guide({ onboardingStep: "logbook" }).primaryObjective?.id, "logbook");
    });

    it("keeps the objectives closed after graduation or on pre-Academy saves", () => {
        for (const onboardingStep of ["done", "sectorReturn", undefined] as const) {
            const state = guide({ onboardingStep });
            assert.equal(state.shouldShow, false);
            assert.equal(state.primaryObjective, null);
            assert.equal(state.completedCount, state.totalCount);
        }
        const veteran = guide({ level: 100, onboardingStep: "training" });
        assert.equal(veteran.shouldShow, false);
    });
});
