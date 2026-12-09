// Warms the screens the Academy tutorial is about to send the player to.
//
// Every screen is a lazy chunk, so the first visit to each one used to show a
// "Loading…" card (the Inventory most visibly). The tutorial's route is fixed,
// so while the player reads a step we fetch that step's screen and the next
// one. It reuses screen-preload, so it is the same chunk the click would load:
// no extra download, only an earlier one.
import type { Screen } from "../types/core";
import type { CanonicalOnboardingStep } from "./onboarding-step";
import { preloadScreen } from "./screen-preload";

export const ACADEMY_STEP_SCREENS: Partial<Record<CanonicalOnboardingStep, readonly Screen[]>> = {
    companionIntro: ["inventory"],
    inventory: ["inventory", "cafeteria"],
    academySpar: ["cafeteria", "training"],
    cafeteria: ["cafeteria", "training"],
    training: ["training", "jutsuTraining"],
    jutsu: ["jutsuTraining", "profile"],
    jutsuLoadout: ["profile", "missions"],
    firstMission: ["missions", "logbook"],
    logbook: ["logbook", "worldMap"],
    sectorReturn: ["worldMap"],
};

export function preloadAcademyStepScreens(step: CanonicalOnboardingStep, warm: (screen: Screen) => void = preloadScreen): void {
    for (const screen of ACADEMY_STEP_SCREENS[step] ?? []) warm(screen);
}
