import assert from "node:assert/strict";
import test from "node:test";
import { setActivePlayer } from "../authFetch";
import {
    createTowerMoveToken,
    mutateTowerPartyWithLostResponseRetry,
    fetchMyRunStatus,
    startTowerRun,
    submitTowerAction,
    submitTowerActionWithLostResponseRetry,
    TowerTransportError,
    withTowerRequestDeadline,
    type TowerActionCommandMeta,
    type TowerActionResponse,
    type TowerSession,
} from "./towers-api";

const response: TowerActionResponse = {
    applied: true,
    replayed: true,
    currentVersion: 8,
    session: { actionVersion: 8 } as TowerSession,
};

test("lost Tower action responses retry once with the exact same command token", async () => {
    const commands: TowerActionCommandMeta[] = [];
    const request: typeof submitTowerAction = async (_runId, _playerName, _action, metadata) => {
        assert.ok(metadata);
        commands.push(metadata);
        if (commands.length === 1) throw new TowerTransportError("response lost");
        return response;
    };

    const result = await submitTowerActionWithLostResponseRetry("run-1", "Hero", { type: "wait" }, 7, request);
    assert.equal(result.replayed, true);
    assert.equal(commands.length, 2);
    assert.strictEqual(commands[0], commands[1], "the retry must reuse the original metadata object");
    assert.equal(commands[0]?.expectedVersion, 7);
    assert.match(commands[0]?.moveToken ?? "", /^[A-Za-z0-9_-]{16,80}$/);
});

test("Tower action retries are transport-only and capped at one replay", async () => {
    let calls = 0;
    const rejectedRequest: typeof submitTowerAction = async () => {
        calls += 1;
        throw new Error("HTTP rejection");
    };
    await assert.rejects(
        submitTowerActionWithLostResponseRetry("run-2", "Hero", { type: "wait" }, 3, rejectedRequest),
        /HTTP rejection/,
    );
    assert.equal(calls, 1);
    assert.match(createTowerMoveToken(), /^[A-Za-z0-9_-]{16,80}$/);
});

test("direct Story starts send a host-only contract with no borrowed allies field", async () => {
    const originalFetch = globalThis.fetch;
    let requestBody: Record<string, unknown> | null = null;
    globalThis.fetch = async (input, init) => {
        assert.equal(String(input), "/api/towers/start");
        requestBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ runId: "tower-solo", session: { runId: "tower-solo" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        });
    };
    try {
        const result = await startTowerRun("Hero", 4);
        assert.equal(result.runId, "tower-solo");
        assert.deepEqual(requestBody, { hostName: "Hero", floor: 4, routeChoice: "rest-shrine" });
        assert.equal("allies" in (requestBody ?? {}), false);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("Tower request deadlines abort a hung transport and surface a retryable error", async () => {
    const startedAt = Date.now();
    await assert.rejects(
        withTowerRequestDeadline<never>(signal => new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        }), undefined, 5),
        (error: unknown) => error instanceof TowerTransportError && /timed out/i.test(error.message),
    );
    assert.ok(Date.now() - startedAt < 1_000, "the deadline must settle instead of leaving the UI busy forever");
});

test("action conflicts adopt the authoritative session instead of trapping a stale local turn", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({
        error: "The turn already advanced.",
        errorCode: "stale-version",
        currentVersion: 9,
        session: {
            runId: "run-afk", status: "active", floor: 1, round: 2, actionVersion: 9, activeIndex: 2,
            map: { width: 12, height: 10, blockedTiles: [], hazardTiles: [], objectiveTiles: [] },
            turnQueue: ["ally", "opponent", "hero"], objectiveState: {}, log: [],
            actors: ["hero", "ally", "opponent"].map(id => ({
                id, name: id, hp: 80, maxHp: 100, side: id === "opponent" ? "enemy" : "squad", ownerSlug: id, statuses: [],
            })),
        },
    }), { status: 409, headers: { "Content-Type": "application/json" } });
    try {
        const result = await submitTowerAction("run-afk", "Hero", { type: "wait" }, { moveToken: "tower_conflict_token", expectedVersion: 8 });
        assert.equal(result.applied, false);
        assert.equal(result.reason, "stale-version");
        assert.equal(result.currentVersion, 9);
        assert.equal(result.session.actionVersion, 9);
        assert.equal(result.session.activeIndex, 2);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("Tower deadline settles even when a transport ignores AbortSignal", async () => {
    await assert.rejects(
        withTowerRequestDeadline(() => new Promise<never>(() => {}), undefined, 5),
        (error: unknown) => error instanceof TowerTransportError,
    );
});

test("caller cancellation releases a pending Tower request even if the transport ignores it", async () => {
    const controller = new AbortController();
    const request = withTowerRequestDeadline(() => new Promise<never>(() => {}), controller.signal);
    controller.abort();
    await assert.rejects(request, { name: "AbortError" });
    let called = false;
    await assert.rejects(withTowerRequestDeadline(async () => { called = true; }, controller.signal), { name: "AbortError" });
    assert.equal(called, false, "an already cancelled request must not start a mutation");
});

test("only a confirmed empty or released Tower lease clears a remembered entry", async t => {
    let response = Response.json({ errorCode: "run-recovery-pending" }, { status: 503 });
    t.mock.method(globalThis, "fetch", async () => response);
    await assert.rejects(fetchMyRunStatus("Hero"), TowerTransportError);
    for (const body of [null, {}, [], { runId: "" }, { runId: 10 }, { runId: null, recoveryPending: true },
        { runId: "tower-1", leaseReleased: "false" }, { runId: null, session: {} }]) {
        response = Response.json(body);
        await assert.rejects(fetchMyRunStatus("Hero"), TowerTransportError);
    }
    response = Response.json({ runId: null });
    assert.equal(await fetchMyRunStatus("Hero"), null);
    for (const body of [{ runId: null, leaseReleased: true }, { runId: "tower-1", recoveryPending: true },
        { runId: null, pvpMatchId: "mpvp-1", pvpMatchKind: "ranked-2v2" }]) {
        response = Response.json(body);
        assert.deepEqual(await fetchMyRunStatus("Hero"), body);
    }
});

test("Tower move and ready room retries end with the player session", async () => {
    let calls = 0;
    const interrupted = async () => {
        calls++;
        setActivePlayer(null);
        throw new TowerTransportError("Interrupted");
    };
    await assert.rejects(submitTowerActionWithLostResponseRetry("run-1", "Hero", { type: "wait" }, 7, interrupted));
    assert.equal(calls, 1);
    await assert.rejects(mutateTowerPartyWithLostResponseRetry("Hero", { action: "leave", partyId: "tower-1", expectedVersion: 1 }, interrupted));
    assert.equal(calls, 2);
});
