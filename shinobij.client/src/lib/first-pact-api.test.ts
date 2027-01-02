import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { newJourney } from "../../../shared/first-pact-journey.js";
import { createFirstPactProgress } from "../../../shared/first-pact-contract.js";
import { advanceFirstPactMain, fetchFirstPactProgress, hasJourneyCompanions, hasPactProgress } from "./first-pact-api.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = originalFetch;
});

test("a rejected story action still returns the server's authoritative progress", async () => {
    const progress = {
        ...createFirstPactProgress(10),
        mainStep: "challenge-court-menagerie" as const,
        flags: ["crossed-celestial-threshold"],
    };
    globalThis.fetch = async () => new Response(JSON.stringify({
        error: "That moment is not available in the current chapter.",
        progress,
    }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
    });

    const result = await advanceFirstPactMain("test-player", "meet-scribe");
    assert.ok("error" in result);
    assert.equal(result.progress?.mainStep, "challenge-court-menagerie");
});

test("completion responses retain the authoritative character and safe save version", async () => {
    const progress = { ...createFirstPactProgress(1), mainStep: "complete" as const, chapter: 4 as const };
    globalThis.fetch = async () => new Response(JSON.stringify({
        ok: true,
        progress,
        character: { name: "Rin", auraStones: 19, serverTitles: ["Pactbound"] },
        _saveVersion: 12,
        grantedAuraStones: 15,
        grantedTitles: ["Pactbound"],
    }), { status: 200, headers: { "Content-Type": "application/json" } });

    const result = await advanceFirstPactMain("Rin", "complete-crossing");
    assert.equal("error" in result, false);
    if ("error" in result) return;
    assert.equal(result.character?.name, "Rin");
    assert.equal(result.character?.auraStones, 19);
    assert.equal(result._saveVersion, 12);
    assert.equal(result.grantedAuraStones, 15);
});

test("a character without its exact version is not exposed as authoritative", async () => {
    const progress = { ...createFirstPactProgress(1), mainStep: "complete" as const, chapter: 4 as const };
    globalThis.fetch = async () => new Response(JSON.stringify({
        ok: true,
        progress,
        character: { name: "Rin", auraStones: 19, serverTitles: ["Pactbound"] },
    }), { status: 200, headers: { "Content-Type": "application/json" } });

    const result = await fetchFirstPactProgress("Rin");
    assert.equal("error" in result, false);
    if ("error" in result) return;
    assert.equal(result.character, undefined);
    assert.equal(result._saveVersion, undefined);
});

test("completion grants travel only with a positive version and the requesting player's save", async () => {
    const progress = { ...createFirstPactProgress(1), mainStep: "complete", chapter: 4 };
    for (const [name, version] of [["Vale", 4], ["Rin", "4"], ["Rin", 0], ["Rin", 4.5], ["Rin", null]]) {
        globalThis.fetch = async () => Response.json({
            ok: true, progress, character: { name }, _saveVersion: version, grantedTitles: ["Pactbound"], grantedAuraStones: 15,
        });
        assert.deepEqual(await fetchFirstPactProgress("Rin"), { progress, exhibition: null });
    }
});

test("a refused or incomplete crossing keeps only a usable progress record and never credits a reward", async () => {
    const progress = createFirstPactProgress(1);
    const grant = { character: { name: "Rin" }, _saveVersion: 3, grantedAuraStones: 15 };
    globalThis.fetch = async () => Response.json({ ok: false, progress, ...grant, error: "Already settled." });
    assert.deepEqual(await fetchFirstPactProgress("Rin"), { error: "Already settled.", progress });
    for (const bad of [{}, { ...progress, journey: {} }, { ...progress, standingCourt: null }]) {
        globalThis.fetch = async () => Response.json({ ok: true, progress: bad, ...grant });
        const result = await fetchFirstPactProgress("Rin");
        assert.ok("error" in result && typeof result.error === "string");
        assert.equal(result.progress, undefined);
        assert.equal("character" in result, false);
    }
});

test("veterans and journey finishers can recover the Exhibition with a fresh request deadline", async () => {
    const exhibition = { runId: "autumn", status: "active", round: 2, length: 7, pool: [], team: [], offered: null, nextRoundId: "r3" };
    const signals: unknown[] = [];
    for (const flag of ["veteran", "closed"]) {
        const progress = { ...createFirstPactProgress(1), journey: { ...newJourney(), [flag]: true } };
        globalThis.fetch = async (_, init) => {
            signals.push(init?.signal);
            return Response.json({ ok: true, progress, exhibition });
        };
        assert.deepEqual((await fetchFirstPactProgress("Rin")).exhibition, exhibition);
    }
    assert.ok(signals.every(signal => signal instanceof AbortSignal));
    assert.notEqual(signals[0], signals[1]);
});

test("companion records allow a resting pet to be absent and require usable arts for the others", () => {
    const art = { name: "Marsh light", level: 4, mastery: false, signature: true, effect: "Protects the group" };
    const row = { key: "owned:ash", name: "Ash", level: 4, hp: 58, attack: 14, defense: 13,
        speed: 11, role: "Guard", element: "Water", arts: [art] };
    assert.equal(hasJourneyCompanions([]), true);
    assert.equal(hasJourneyCompanions([row, { ...row, key: "loan:moss", arts: [], next: art }]), true);
    for (const value of [null, {}, [null], [row, row], [{ ...row, key: "" }], [{ ...row, speed: null }],
        [{ ...row, arts: {} }], [{ ...row, arts: [null] }], [{ ...row, next: {} }],
        [{ ...row, name: {} }], [{ ...row, arts: [{ ...art, effect: {} }] }]]) {
        assert.equal(hasJourneyCompanions(value), false);
    }
});

test("a malformed traveling party cannot reach companion selection", () => {
    const journey = newJourney();
    const progress = { ...createFirstPactProgress(10), journey };
    assert.equal(hasPactProgress(progress), true);
    assert.equal(hasPactProgress({ ...progress, journey: { ...journey, party: ["owned:ash", "owned:ash"] } }), false);
    assert.equal(hasPactProgress({ ...progress, journey: { ...journey, party: [""] } }), false);
    assert.equal(hasPactProgress({ ...progress, journey: { ...journey, members: [null] as unknown as typeof journey.members } }), false);
});

test("a crossing needs a usable map revision, coordinates, and any pending scene or battle", () => {
    const j = newJourney();
    const progress = createFirstPactProgress(10);
    assert.equal(hasPactProgress(progress), true);
    assert.equal(hasPactProgress({ ...progress, journey: j }), true);
    assert.equal(hasPactProgress({ ...progress, journey: { ...j, revision: 11, scene: null } }), true);
    for (const partial of [
        { revision: -1 }, { revision: 1.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, { revision: undefined },
        { position: { ...j.position, x: null } }, { position: { ...j.position, y: -5 } },
        { refuge: { ...j.refuge, x: 1.9 } }, { refuge: { ...j.refuge, area: "" } },
        { fight: {} }, { fight: { sessionId: " " } }, { scene: { id: "", page: 0 } },
        { scene: { id: "wake", page: -1 } }, { seenJobs: null }, { members: [{ key: "ash", level: 0 }] },
    ]) {
        assert.equal(hasPactProgress({ ...progress, journey: { ...j, ...partial } as typeof j }), false, JSON.stringify(partial));
    }
});
