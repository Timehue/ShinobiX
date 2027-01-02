import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { academyNarrativeRecordPatch, applyAcademyNarrativeAction } from "./_academy-narrative.js";

describe("Academy narrative milestones", () => {
    it("records the post-spar incident without replacing concurrent vitals", () => {
        const current = { onboardingStep: "cafeteria", academySparClaimed: true, hp: 486, ryo: 2_130 };
        const result = applyAcademyNarrativeAction(current, {}, "incident");
        assert.equal(result.ok, true);
        if (!result.ok) return;
        assert.deepEqual(result.character, { ...current, academyIncidentSeen: true });
    });

    it("rejects an incident acknowledgement before the sealed spar reward", () => {
        const result = applyAcademyNarrativeAction({ onboardingStep: "cafeteria" }, {}, "incident");
        assert.deepEqual(result, {
            ok: false,
            status: 409,
            error: "Finish the Academy spar before acknowledging its aftermath.",
        });
    });

    it("records only the sector currently stored on the authoritative save", () => {
        const current = { onboardingStep: "sectorReturn" };
        const accepted = applyAcademyNarrativeAction(current, { currentSector: 7 }, "trace", 7);
        assert.equal(accepted.ok, true);
        if (accepted.ok) assert.deepEqual(accepted.character, {
            ...current,
            academySectorVisited: true,
            academyTraceSector: 7,
        });
        assert.equal(applyAcademyNarrativeAction(current, { currentSector: 8 }, "trace", 7).ok, false);
        assert.equal(applyAcademyNarrativeAction(current, { currentSector: 0 }, "trace", 0).ok, false);
    });

    it("acknowledges an arrived field trace while the Logbook autosave is still pending", () => {
        const current = { onboardingStep: "logbook", academyTrialClaimed: true, hp: 83, ryo: 700 };
        const accepted = applyAcademyNarrativeAction(current, { currentSector: 1 }, "trace", 1);
        assert.equal(accepted.ok, true);
        if (!accepted.ok) return;
        assert.deepEqual(accepted.character, { ...current, onboardingStep: "sectorReturn", academySectorVisited: true, academyTraceSector: 1 });
        const replay = applyAcademyNarrativeAction(accepted.character, { currentSector: 1 }, "trace", 1);
        assert.equal(replay.ok && replay.changed, false);
        for (const invalid of [
            { ...current, academyTrialClaimed: false },
            { ...current, onboardingStep: "firstMission" },
            { ...current, onboardingStep: "done" },
        ]) assert.equal(applyAcademyNarrativeAction(invalid, { currentSector: 1 }, "trace", 1).ok, false);
        assert.equal(applyAcademyNarrativeAction(current, { currentSector: 0 }, "trace", 1).ok, false);
        assert.equal(applyAcademyNarrativeAction(current, { currentSector: 2 }, "trace", 1).ok, false);
    });

    it('persists the Logbook handoff only after the Academy Trial claim', () => {
        const claimed = { onboardingStep: 'logbook', academyTrialClaimed: true, hp: 83 };
        const advanced = applyAcademyNarrativeAction(claimed, {}, 'logbook');
        assert.equal(advanced.ok, true);
        if (!advanced.ok) return;
        assert.deepEqual(advanced.character, { ...claimed, onboardingStep: 'sectorReturn' });
        const replay = applyAcademyNarrativeAction(advanced.character, {}, 'logbook');
        assert.equal(replay.ok && replay.changed, false);
        assert.equal(applyAcademyNarrativeAction({ ...claimed, academyTrialClaimed: false }, {}, 'logbook').ok, false);
        const veteran = applyAcademyNarrativeAction({ ...claimed, onboardingStep: 'done' }, {}, 'logbook');
        assert.equal(veteran.ok && veteran.changed, false);
    });

    it('opens the Logbook immediately after recovery and claiming, before the step autosave', () => {
        const claimed = { onboardingStep: 'cafeteria', academyTrialClaimed: true, academyIncidentSeen: true, hp: 1_000, maxHp: 1_000, ryo: 2_060 };
        const result = applyAcademyNarrativeAction(claimed, {}, 'logbook');
        assert.equal(result.ok, true);
        if (result.ok) assert.deepEqual(result.character, { ...claimed, onboardingStep: 'sectorReturn' });
        for (const invalid of [
            { ...claimed, academyTrialClaimed: false },
            { ...claimed, academyIncidentSeen: false },
            { ...claimed, hp: 999 },
            { ...claimed, maxHp: undefined },
            { ...claimed, onboardingStep: 'academySpar' },
        ]) assert.equal(applyAcademyNarrativeAction(invalid, {}, 'logbook').ok, false);
    });

    it("requires the trace before the seal and the seal before completion", () => {
        const step = { onboardingStep: "sectorReturn", academyTrialClaimed: true };
        assert.equal(applyAcademyNarrativeAction(step, {}, "seal").ok, false);
        assert.equal(applyAcademyNarrativeAction({ ...step, academySectorVisited: true }, {}, "complete").ok, false);
        const sealed = applyAcademyNarrativeAction({ ...step, academySectorVisited: true }, {}, "seal");
        assert.equal(sealed.ok, true);
        if (!sealed.ok) return;
        const complete = applyAcademyNarrativeAction(sealed.character, {}, "complete");
        assert.equal(complete.ok, true);
        if (complete.ok) assert.equal(complete.character.onboardingStep, "done");
    });

    it("refuses graduation without the server-latched Academy Trial (audit 2026-11-29)", () => {
        const forged = { onboardingStep: "sectorReturn", academySectorVisited: true, academyFieldSeal: true };
        assert.deepEqual(applyAcademyNarrativeAction(forged, {}, "complete"), {
            ok: false, status: 409, error: "Claim the Academy Trial before completing the Academy path.",
        });
    });

    it("replays completed actions without manufacturing another write", () => {
        const result = applyAcademyNarrativeAction({
            onboardingStep: "done",
            academyFieldSeal: true,
        }, {}, "complete");
        assert.equal(result.ok, true);
        if (result.ok) assert.equal(result.changed, false);
    });

    it("returns a completed player to the authoritative village sector", () => {
        assert.deepEqual(
            academyNarrativeRecordPatch({ currentSector: 7, pendingTravel: { destinationSector: 8 } }, "complete"),
            { currentSector: 0, pendingTravel: null },
        );
        assert.equal(academyNarrativeRecordPatch({ currentSector: 0, pendingTravel: null }, "complete"), undefined);
        assert.equal(academyNarrativeRecordPatch({ currentSector: 7 }, "seal"), undefined);
    });

    it("lets a player explicitly skip from any active Academy step", () => {
        const result = applyAcademyNarrativeAction({ onboardingStep: "inventory", hp: 12 }, {}, "skip");
        assert.equal(result.ok, true);
        if (result.ok) {
            assert.equal(result.character.onboardingStep, 'done');
            assert.equal(result.character.hp, 12);
            assert.equal((result.character.firstContract as { source: string }).source, 'skip');
        }
    });
});

describe("older Academy routes", () => {
    it("persists an explicit skip from either retired step instead of acknowledging an unchanged save", () => {
        for (const onboardingStep of ["tour", "storyUnlocked"]) {
            const result = applyAcademyNarrativeAction({ onboardingStep, hp: 17 }, {}, "skip");
            assert.ok(result.ok && result.changed);
            assert.equal(result.character.onboardingStep, "done");
            assert.equal(result.character.hp, 17);
            const retry = applyAcademyNarrativeAction(result.character, {}, "skip");
            assert.ok(retry.ok && !retry.changed);
        }
    });

    it("resumes the old field step at the saved sector and still checks the earned Trial before graduation", () => {
        const field = { onboardingStep: "storyUnlocked", academyTrialClaimed: true };
        const record = { currentSector: 8 };
        assert.equal(applyAcademyNarrativeAction({ ...field, onboardingStep: "tour" }, record, "trace", 8).ok, false);
        assert.equal(applyAcademyNarrativeAction(field, record, "trace", 7).ok, false);
        const trace = applyAcademyNarrativeAction(field, record, "trace", 8);
        assert.ok(trace.ok && trace.changed);
        assert.equal(trace.character.onboardingStep, "sectorReturn");
        const sealed = applyAcademyNarrativeAction({ ...field, academySectorVisited: true }, {}, "seal");
        assert.ok(sealed.ok && sealed.changed);
        assert.equal(applyAcademyNarrativeAction({ ...sealed.character, academyTrialClaimed: false }, {}, "complete").ok, false);
        const graduated = applyAcademyNarrativeAction(sealed.character, {}, "complete");
        assert.ok(graduated.ok && graduated.changed);
        assert.equal(graduated.character.onboardingStep, "done");
    });
});
