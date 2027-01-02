import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    ACADEMY_FIRST_COACH_STEP,
    ONBOARDING_STEP_ORDER,
    academyStepAfterLoadout,
    academyStepAfterRecovery,
    ACADEMY_STARTER_GEAR_IDS,
    ACADEMY_STARTER_GEAR_TARGET,
    academyEquippedItemCount,
    hasAcademyJutsuLoadoutComplete,
    hasAcademyStarterGearEquipped,
    hasAcademyTrainedExtraJutsu,
    isAcademyOnboardingActive,
    onboardingStepAtLeast,
} from "./onboarding-step";
import { starterSavedBloodlines } from "../data/jutsu";

describe("Academy starter gear step", () => {
    it("waits for both starter equipment slots", () => {
        assert.equal(ACADEMY_STARTER_GEAR_TARGET, 2);
        assert.deepEqual(ACADEMY_STARTER_GEAR_IDS, ["rustfang-kunai", "shinobi-vest"]);
        assert.equal(hasAcademyStarterGearEquipped({}), false);
        assert.equal(hasAcademyStarterGearEquipped({ hand: "rustfang-kunai" }), false);
        assert.equal(hasAcademyStarterGearEquipped({ hand: "rustfang-kunai", body: "shinobi-vest" }), true);
        assert.equal(hasAcademyStarterGearEquipped({ head: "unrelated-mask", feet: "unrelated-boots" }), false);
    });

    it("counts only the named Academy starter pieces", () => {
        assert.equal(academyEquippedItemCount({ hand: "rustfang-kunai", body: "", head: undefined }), 1);
        assert.equal(academyEquippedItemCount({ hand: "other-kunai", body: "shinobi-vest", head: "unrelated-mask" }), 1);
    });
});

describe("Academy jutsu steps", () => {
    const ashenEyesIds = starterSavedBloodlines
        .find((bloodline) => bloodline.name === "Ashen Eyes")!
        .jutsus
        .map((jutsu) => jutsu.id);

    it("does not count the four automatically learned bloodline jutsu as new training", () => {
        assert.equal(ashenEyesIds.length, 4);
        assert.equal(hasAcademyTrainedExtraJutsu({
            bloodline: "Ashen Eyes",
            jutsuMastery: ashenEyesIds.map((jutsuId) => ({ jutsuId, level: 1, xp: 0 })),
        }), false);
    });

    it("advances after the player learns a non-bloodline jutsu", () => {
        assert.equal(hasAcademyTrainedExtraJutsu({
            bloodline: "Ashen Eyes",
            jutsuMastery: [
                ...ashenEyesIds.map((jutsuId) => ({ jutsuId, level: 1, xp: 0 })),
                { jutsuId: "starter-universal-flicker", level: 1, xp: 0 },
            ],
        }), true);
    });

    it("only treats a distinct addition as a new lesson on an older save with no known starter list", () => {
        const row = (jutsuId: string) => ({ jutsuId, level: 1, xp: 0 });
        const prior = new Set(["old"]);
        assert.equal(hasAcademyTrainedExtraJutsu({ bloodline: "None", jutsuMastery: [row("old"), row(" ")] }, prior), false);
        assert.equal(hasAcademyTrainedExtraJutsu({ bloodline: "None", jutsuMastery: [row("old"), row("old")] }, prior), false);
        assert.equal(hasAcademyTrainedExtraJutsu({ bloodline: "None", jutsuMastery: [row("old"), row("new")] }, prior), true);
        assert.equal(hasAcademyTrainedExtraJutsu({ bloodline: "Ashen Eyes", jutsuMastery: ashenEyesIds.map(row) }, new Set()), false);
    });

    it("requires four equipped jutsu before the loadout step completes", () => {
        assert.equal(hasAcademyJutsuLoadoutComplete({ equippedJutsuIds: ["a", "b", "c"] }), false);
        assert.equal(hasAcademyJutsuLoadoutComplete({ equippedJutsuIds: ["a", "b", "c", "d"] }), true);
    });
});

describe("Academy step order: first fight first (2026-12)", () => {
    const ashenEyesIds = starterSavedBloodlines
        .find((bloodline) => bloodline.name === "Ashen Eyes")!
        .jutsus
        .map((jutsu) => jutsu.id);
    const trainedAndEquipped = {
        bloodline: "Ashen Eyes",
        jutsuMastery: [...ashenEyesIds, "starter-universal-flicker"].map((jutsuId) => ({ jutsuId, level: 1, xp: 0 })),
        equippedJutsuIds: ["a", "b", "c", "d"],
    };

    it("puts gear, the spar and recovery before training", () => {
        assert.equal(ACADEMY_FIRST_COACH_STEP, "inventory");
        const order = (Object.keys(ONBOARDING_STEP_ORDER) as Array<keyof typeof ONBOARDING_STEP_ORDER>)
            .sort((a, b) => ONBOARDING_STEP_ORDER[a] - ONBOARDING_STEP_ORDER[b]);
        assert.deepEqual(order, [
            "academyIntro", "starter", "companionIntro", "inventory", "academySpar", "cafeteria",
            "training", "jutsu", "jutsuLoadout", "firstMission", "logbook", "sectorReturn", "done",
        ]);
    });

    it("sends a new player from the Noodle Den to training", () => {
        assert.equal(academyStepAfterRecovery({ bloodline: "Ashen Eyes", jutsuMastery: [], equippedJutsuIds: ashenEyesIds }), "training");
    });

    it("lets an old-order save that already trained skip straight to the Trial", () => {
        assert.equal(academyStepAfterRecovery(trainedAndEquipped), "firstMission");
    });

    it("sends an old-order save that has not fought yet back to gear and the spar", () => {
        assert.equal(academyStepAfterLoadout({}), "inventory");
        assert.equal(academyStepAfterLoadout({ academySparClaimed: false }), "inventory");
        assert.equal(academyStepAfterLoadout({ academySparClaimed: true }), "firstMission");
    });
});

describe("Academy wayfinding ownership", () => {
    it("keeps the generic next-goal pin hidden until the companion tutorial ends", () => {
        assert.equal(isAcademyOnboardingActive("academyIntro"), true);
        assert.equal(isAcademyOnboardingActive("training"), true);
        assert.equal(isAcademyOnboardingActive("sectorReturn"), true);
        assert.equal(isAcademyOnboardingActive("done"), false);
        assert.equal(isAcademyOnboardingActive(undefined), false);
    });
});

describe("Academy milestones on a resumed save", () => {
    it("orders aliases, completed players and the return trip consistently", () => {
        assert.equal(onboardingStepAtLeast("spar", "academySpar"), true);
        assert.equal(onboardingStepAtLeast("tour", "jutsu"), false);
        assert.equal(onboardingStepAtLeast("storyUnlocked", "sectorReturn"), true);
        assert.equal(onboardingStepAtLeast("logbook", "sectorReturn"), false);
        assert.equal(onboardingStepAtLeast(undefined, "done"), true);
    });

    it("does not count empty or repeated slots as loadout progress", () => {
        for (const equippedJutsuIds of [["one", "two", "three", " "], ["one", "two", "three", "one"]]) {
            assert.equal(hasAcademyJutsuLoadoutComplete({ equippedJutsuIds }), false);
        }
    });

    it("requires an actual new lesson before skipping training", () => {
        const row = (jutsuId: string) => ({ jutsuId, level: 1, xp: 0 });
        assert.equal(hasAcademyTrainedExtraJutsu({ bloodline: "Ashen Eyes", jutsuMastery: [row(" ")] }), false);
        assert.equal(hasAcademyTrainedExtraJutsu({ bloodline: "None", jutsuMastery: Array(5).fill(row("one")) }), false);
    });
});
