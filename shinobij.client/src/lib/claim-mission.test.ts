import assert from "node:assert/strict";
import test from "node:test";
import type { Character } from "../types/character";
import { noteServerTime, resetServerClock } from "./server-clock";
import { applyServerMissionReward, claimHttpFailureMessage, claimReasonMessage, postClaimMission, recoverMissionClaim } from "./claim-mission";
import { missionClaimActionScope, remainingActionDeadline } from "./action-deadline-store";

test("mission claims preserve HTTP rate-limit details and start a scoped deadline", { concurrency: false }, async () => {
    const originalFetch = globalThis.fetch;
    let body: Record<string, unknown> | null = null;
    const playerName = `claim-http-${Date.now()}`;
    globalThis.fetch = (async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({
            error: "You're going a little fast — try again in 2s.",
            code: "RATE_LIMITED",
            retryAfterMs: 2_000,
            requestId: "claim-request-12345678",
        }), { status: 429, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    try {
        const result = await postClaimMission(playerName, "field", "fetch-d-supply-trail");
        assert.ok(result && result.ok === false);
        assert.equal(result.status, 429);
        assert.equal(result.code, "RATE_LIMITED");
        assert.equal(result.retryAfterMs, 2_000);
        assert.equal(result.requestId, "claim-request-12345678");
        assert.match(claimHttpFailureMessage(result), /cooling down.*2s/i);
        assert.equal(body?.missionType, "field");
        assert.ok(remainingActionDeadline(missionClaimActionScope(playerName), Date.now()) > 0);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("mission claims retain non-rate-limit server reasons", { concurrency: false }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
        error: "This contract is not accepted.",
        reason: "not-accepted",
        errorCode: "MISSION_STATE_INVALID",
    }), { status: 409, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    try {
        const result = await postClaimMission("claim-reason-player", "field", "fetch-d-supply-trail");
        assert.ok(result && result.ok === false);
        assert.equal(result.reason, "not-accepted");
        assert.equal(result.code, "MISSION_STATE_INVALID");
        assert.equal(result.error, "This contract is not accepted.");
        assert.equal(claimHttpFailureMessage(result), "This contract is not accepted.");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("claim network failures stay distinguishable from HTTP success", { concurrency: false }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    try {
        assert.equal(await postClaimMission("claim-offline-player", "field", "fetch-d-supply-trail"), null);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

const missionReceipt = {
    ok: true, applied: true, completion: "daily",
    reward: { ryo: 30, xpBoosted: 0, stamina: 0, territoryScrolls: 0, currency: {}, items: ["paper"] },
    character: { name: "Suna", ryo: 130 }, _saveVersion: 4,
};

test("incomplete claim responses cannot report a win or change the wrong save", async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const claim = (body: unknown) => {
        globalThis.fetch = async () => Response.json(body);
        return postClaimMission("Suna", "combat", "sentry");
    };
    const m = missionReceipt;
    for (const invalid of [
        {}, { ok: true }, { ok: true, applied: false }, { ...m, applied: "yes" },
        { ...m, reward: undefined }, { ...m, character: null }, { ...m, _saveVersion: 0 },
        { ...m, character: { name: "Rin", ryo: 130 } },
        { ...m, combat: { missionKey: "escort", aiProfileId: "scout" } },
        { ...m, reward: { ...m.reward, ryo: -12 } }, { ...m, reward: { ...m.reward, stamina: "3" } },
        { ...m, reward: { ...m.reward, currency: { fateShards: "4" } } },
        { ...m, reward: { ...m.reward, items: "paper" } },
        { ...m, statBudget: { day: "2026-12-25", spent: 8, cap: -1 } },
    ]) {
        const result = await claim(invalid);
        assert.ok(result?.ok === false && result.reason === "malformed-response", JSON.stringify(invalid));
    }
    assert.deepEqual(await claim(m), m);
    const legacy = { ok: true, applied: true, reward: m.reward, completion: m.completion };
    assert.deepEqual(await claim(legacy), legacy);
});

test("a settled claim with delivery pending or already paid can recover the character through its save version", async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const { character, _saveVersion } = missionReceipt;
    for (const status of [200, 503]) {
        const body = status === 503 ? { code: "legacy-delivery-pending", error: "Syncing" }
            : { ok: true, applied: false, reason: "already-claimed" };
        globalThis.fetch = async () => Response.json({ ...body, character, _saveVersion }, { status });
        const result = await postClaimMission("Suna", "academy-trial", "academy-trial");
        assert.ok(result && (!result.ok || !result.applied));
        assert.deepEqual(result.character, character);
        assert.equal(result._saveVersion, _saveVersion);
        assert.equal(result.ok, status === 200);
        const attempts: unknown[] = [];
        recoverMissionClaim(result, (snapshot, version) => {
            attempts.push([snapshot, version]);
            return false; // Newer state already arrived. No local fallback is permitted.
        });
        assert.deepEqual(attempts, [[character, _saveVersion]]);
        const other = await postClaimMission("Rin", "academy-trial", "academy-trial");
        assert.ok(other && (!other.ok || !other.applied));
        assert.equal(other.character, undefined);
        recoverMissionClaim(other, () => assert.fail("never adopt another player's character"));
    }
});

test("replaying a paid combat run counts once in the mobile platform mirror", async t => {
    const events: unknown[] = [];
    const globals = ["window", "navigator", "fetch"].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    t.after(() => {
        for (const [name, original] of globals) {
            if (original) Object.defineProperty(globalThis, name, original);
            else Reflect.deleteProperty(globalThis, name);
        }
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "ShinobiJourneyApp/1" } });
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
        flutter_inappwebview: { callHandler: async (_key: string, event: unknown) => events.push(event) },
    } });
    for (const combatRunId of ["run-1", "run-1", "run-2", "run-1"]) {
        globalThis.fetch = async () => Response.json({ ...missionReceipt, combatRunId });
        const result = await postClaimMission("Suna", "combat", "sentry");
        assert.ok(result?.ok && result.applied);
    }
    assert.deepEqual(events, Array(2).fill({ action: "recordEvent", key: "mission_completed", properties: { completion: "daily" } }));
});

test("mission and hunt rejections name the correct limit and the recovery action", () => {
    assert.match(claimReasonMessage("daily-cap"), /mission.*20\/20.*midnight UTC/i);
    const hunt = claimReasonMessage("daily-cap", undefined, 24);
    assert.match(hunt, /hunt.*24\/24.*midnight UTC/i);
    assert.doesNotMatch(hunt, /mission/i);
    assert.match(claimReasonMessage("not-accepted"), /accept/i);
    assert.match(claimReasonMessage("field-run-required"), /field.*progress/i);
});

const prior = {
    name: "Suna", ryo: 120, unspentStats: 6, stamina: 94, maxStamina: 100,
    lastDailyReset: "2026-12-31", dailyMissionsCompleted: 20, dailyPetWins: 100, dailyHollowGateRuns: 2, dailyFateSpins: 4,
    lastHuntReset: "2026-12-31", dailyHuntsCompleted: 17,
    clanContribMonth: "2026-12", clanMissionContrib: 24, clanBattleContrib: 9, clanEventContrib: 3,
} as Character;
const grant = (character: Character, completion: "daily" | "hunt" | "total" | "none") =>
    applyServerMissionReward(character, {
        ok: true, applied: true, completion,
        reward: { ryo: 5, statPoints: 2, xpBoosted: 0, stamina: 8, territoryScrolls: 0, currency: {} },
    }, (c, xp) => { assert.equal(xp, 0); return c; });

for (const kind of ["daily", "hunt", "total"] as const) {
    test(`a snapshot-free ${kind} claim preserves old mission history and starts a fresh clan month`, t => {
        t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T23:59:57Z") });
        t.after(resetServerClock);
        noteServerTime(Date.parse("2027-01-01T00:00:03Z"));
        const first = grant(prior, kind);
        assert.equal(first.totalMissionsCompleted, 25);
        assert.deepEqual([first.clanContribMonth, first.clanMissionContrib, first.clanBattleContrib, first.clanEventContrib], ["2027-01", 1, 0, 0]);
        assert.deepEqual([first.ryo, first.unspentStats, first.stamina], [125, 8, 100]);
        assert.deepEqual([first.dailyHuntsCompleted, first.lastHuntReset], kind === "hunt" ? [1, "2027-01-01"] : [17, "2026-12-31"]);
        assert.deepEqual([first.dailyMissionsCompleted, first.lastDailyReset], kind === "daily" ? [1, "2027-01-01"] : [20, "2026-12-31"]);
        assert.deepEqual([first.dailyPetWins, first.dailyHollowGateRuns, first.dailyFateSpins], kind === "daily" ? [0, 0, 0] : [100, 2, 4]);
        const next = grant({ ...first, clanBattleContrib: 5, clanEventContrib: 7 }, kind);
        assert.deepEqual([next.totalMissionsCompleted, next.clanMissionContrib, next.clanBattleContrib, next.clanEventContrib], [26, 2, 5, 7]);
        assert.equal(next.dailyMissionsCompleted, kind === "daily" ? 2 : 20);
        assert.equal(next.dailyHuntsCompleted, kind === "hunt" ? 2 : 17);
    });
}

test("a mission at midnight only resets the counters covered by the daily stamp", t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T00:00:01Z") });
    const first = grant({ ...prior, totalMissionsCompleted: 98 }, "daily");
    assert.deepEqual([first.dailyMissionsCompleted, first.dailyPetWins, first.dailyFateSpins, first.dailyHollowGateRuns], [1, 0, 0, 0]);
    assert.equal(first.totalMissionsCompleted, 99);
    assert.equal(first.dailyHuntsCompleted, 17);
    const next = grant({ ...first, dailyPetWins: 3, dailyFateSpins: 1, dailyHollowGateRuns: 1 }, "daily");
    assert.deepEqual([next.dailyMissionsCompleted, next.dailyPetWins, next.dailyFateSpins, next.dailyHollowGateRuns], [2, 3, 1, 1]);
    const uncounted = grant(prior, "none");
    assert.deepEqual(uncounted, { ...prior, unspentStats: 8, ryo: 125, stamina: 100 });
});

test("an older day cannot replace newer mission, hunt or clan counters", t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-30T23:59:59Z") });
    for (const kind of ["daily", "hunt", "total"] as const) {
        const next = grant({ ...prior, totalMissionsCompleted: 98 }, kind);
        assert.deepEqual(next, { ...prior, totalMissionsCompleted: 99, unspentStats: 8, ryo: 125, stamina: 100 });
    }
});

test("a complete mission snapshot never gets the same reward mirrored a second time", () => {
    const character = { ...prior, ryo: 125, totalMissionsCompleted: 99 };
    const result = applyServerMissionReward(prior, {
        ok: true, applied: true, completion: "daily", reward: missionReceipt.reward, character, _saveVersion: 5,
    }, () => assert.fail("a stored character already includes the grant"));
    assert.deepEqual(result, character);
});

test("both an unapplied mission and an HTTP refusal show the missing rank", async t => {
    const result = { ok: true, applied: false, reason: "rank-too-low", requiredRank: "Special Jonin" } as const;
    assert.match(claimReasonMessage(result.reason, result), /Special Jonin/);
    t.mock.method(globalThis, "fetch", async () => Response.json({ error: "mission_not_eligible", reason: result.reason, requiredRank: result.requiredRank }, { status: 403 }));
    const refusal = await postClaimMission("Quill", "combat", "ridge");
    assert.equal(refusal.ok, false);
    if (!refusal.ok) assert.match(claimHttpFailureMessage(refusal), /Special Jonin/);
});


test("older combat replies count one AI win on the same server day as the mission", t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T23:59:57Z") });
    t.after(resetServerClock);
    noteServerTime(Date.parse("2027-01-01T00:00:03Z"));
    const combat = (character: Character) => applyServerMissionReward(character, {
        ok: true, applied: true, completion: "daily", reward: missionReceipt.reward,
        combat: { missionKey: "escort", aiProfileId: "scout" },
    }, c => c);
    const first = combat({ ...prior, dailyAiKills: 19, totalAiKills: 28, pendingCombatMissionClaims: ["escort", "other"] });
    assert.deepEqual([first.dailyAiKills, first.dailyMissionsCompleted, first.lastDailyReset], [1, 1, "2027-01-01"]);
    assert.equal(first.totalAiKills, 29);
    assert.deepEqual(first.pendingCombatMissionClaims, ["other"]);
    const second = combat(first);
    assert.deepEqual([second.dailyAiKills, second.dailyMissionsCompleted, second.totalAiKills], [2, 2, 30]);
    const late = combat({ ...second, lastDailyReset: "2027-01-02" });
    assert.deepEqual([late.dailyAiKills, late.dailyMissionsCompleted, late.totalAiKills], [2, 2, 31]);
});

test("an interrupted claim has a deadline and can be retried with the same mission", { concurrency: false }, async () => {
    const original = globalThis.fetch;
    const sent: Array<{ signal?: AbortSignal | null; body: unknown }> = [];
    globalThis.fetch = async (_url, init) => {
        sent.push({ signal: init?.signal, body: JSON.parse(String(init?.body)) });
        if (sent.length === 1) throw new DOMException("response timed out", "TimeoutError");
        return Response.json({ ok: true, applied: false, reason: "already-claimed" });
    };
    try {
        const claim = () => postClaimMission("HillScout", "hunt", "hunt-wild-boar");
        assert.equal(await claim(), null);
        assert.deepEqual(await claim(), { ok: true, applied: false, reason: "already-claimed" });
        assert.equal(sent.length, 2);
        assert.deepEqual(sent[0].body, sent[1].body);
        for (const call of sent) assert.ok(call.signal instanceof AbortSignal);
        assert.notEqual(sent[0].signal, sent[1].signal);
    } finally {
        globalThis.fetch = original;
    }
});

test("field claim corrections require both nonnegative whole counters", { concurrency: false }, async () => {
    const original = globalThis.fetch;
    try {
        for (const serverProgress of [null, {}, { exploreCount: 1, raidCount: -1 }, { exploreCount: 1.5, raidCount: 0 }, { exploreCount: 2, raidCount: "1" }]) {
            globalThis.fetch = async () => Response.json({ ok: true, applied: false, reason: "incomplete-progress-receipt", serverProgress });
            const result = await postClaimMission("Rill", "field", "fetch-d-supply-trail");
            assert.equal(result?.ok, false, JSON.stringify(serverProgress));
            assert.equal(result?.reason, "malformed-response");
        }
    } finally {
        globalThis.fetch = original;
    }
});
