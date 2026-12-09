import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { finishStarterPetHandoff } from "./starter-pet-commit";
import type { Character } from "../types/character";

const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const coachSource = readFileSync(new URL("../components/OnboardingCoach.tsx", import.meta.url), "utf8");
const momentsSource = readFileSync(new URL("../components/AcademyStoryMoments.tsx", import.meta.url), "utf8");
const profileSource = readFileSync(new URL("../screens/Profile.tsx", import.meta.url), "utf8");
const centralHubSource = readFileSync(new URL("../screens/CentralHub.tsx", import.meta.url), "utf8");

describe("Academy first-session wiring", () => {
    it("saves the vow selected on the current cinematic run", () => {
        assert.match(appSource, /finishStarterPetHandoff\(prev, character\.name, pet\.id, vow, scene\)/);
        assert.match(appSource, /const scene = character\.onboardingStep === "companionIntro" \? "companion" : "summon";/);
        const current = { name: "Rookie", onboardingStep: "academyIntro", academyVow: "unbound",
            pets: [{ id: "owned-starter" }] } as Character;
        const selected = finishStarterPetHandoff(current, "Rookie", "owned-starter", "guardian");
        assert.equal(selected?.academyVow, "guardian", "the current selection replaces a previously stored vow");
        assert.equal(selected?.onboardingStep, "companionIntro");
    });

    it("routes all authored interruptions through the tested moment selector", () => {
        assert.match(coachSource, /academyStoryMomentFor\(\{/);
        assert.match(coachSource, /storyMoment === "sparOmen"/);
        assert.match(coachSource, /storyMoment === "fieldTrace"/);
        assert.match(coachSource, /storyMoment === "returnCeremony"/);
    });

    it("persists each beat only after its explicit acknowledgement", () => {
        assert.match(momentsSource, /doneLabel="Continue to recovery"[\s\S]*persistMilestone\(props, "incident"\)/);
        assert.match(momentsSource, /doneLabel="Return with the evidence"[\s\S]*persistMilestone\(props, "trace", props\.currentSector\)/);
        assert.match(momentsSource, /saveAction\("seal"\)[\s\S]*Accept the Field Seal/);
        assert.match(momentsSource, /const finish = async \(screen: Screen, route\?: FirstContractRoute, intent\?: "openAwakening"\)[\s\S]*saveAction\("complete", route\)/);
        assert.match(momentsSource, /FirstContractRoutes[\s\S]*finish\(FIRST_CONTRACT_COPY\[route\]\.screen, route\)/);
        assert.match(momentsSource, /buildAcademyHandoff\(\{ \.\.\.props\.character, onboardingStep: "done" \}\)/);
        assert.match(appSource, /onVersionedCharacter=\{commitVersionedCharacter\}/);
        assert.match(coachSource, /commitAcademyNarrativeAction\(character\.name, action, sector, route\)/);
    });

    it("carries the awakening choice through Central Hub instead of dropping its intent", () => {
        assert.match(momentsSource, /if \(!await saveAction\("complete", route\)\) return;[\s\S]*props\.onOpenAwakening\(\)/);
        assert.match(appSource, /onOpenAwakening=\{\(\) => \{[\s\S]*setAcademyAwakeningRequested\(true\)[\s\S]*setScreen\("centralHub"\)/);
        assert.match(centralHubSource, /const awakeningOpen = showAwakening \|\| openAwakeningOnMount/,
            "a late Academy handoff must keep the Awakening Stone modal open from the request prop");
        assert.match(centralHubSource, /const closeAwakening = \(\) => \{[\s\S]*onAwakeningRequestHandled\?\.\(\)/,
            "the hub must consume the Academy handoff only when the modal closes");
        assert.match(centralHubSource, /\{awakeningOpen && \([\s\S]*<Modal open=\{awakeningOpen\}/);
    });

    it("keeps the earned seal visible after the tutorial overlay is gone", () => {
        assert.match(profileSource, /character\.academyFieldSeal/);
        assert.match(profileSource, /Shiranui&apos;s Field Seal/);
        assert.match(profileSource, /academyTraceSector/);
    });
});
