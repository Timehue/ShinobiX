import { after, before, describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
    PVP_BROWSER_RECOVERY_TTL_MS,
    decidePvpCreateRecovery,
    readPvpBrowserBreadcrumb,
} from "./pvp-pending-session";
// The network half moved to pvp-pending-fetch so the startup graph stops
// carrying PvP recovery; the breadcrumb reader above stays on the boot path.
import {
    contextFromPendingPvpSession,
    fetchPendingPvpRecovery,
    fetchPendingPvpRecoveryWithRetry,
} from "./pvp-pending-fetch";
import { createPvpSessionWithRecovery } from "./pvp-session-create";
import type { PvpSessionState } from "../types/pvp-ui";
import { PVP_OPPONENT_UNAVAILABLE } from "../../../shared/pvp-cancellation";

function session(overrides: Partial<PvpSessionState> = {}): PvpSessionState {
    return {
        battleId: "pvp-recover",
        stateRevision: 4,
        p1: { name: "Alice", hp: 1, maxHp: 1, chakra: 1, maxChakra: 1, stamina: 1, maxStamina: 1, shield: 0, statuses: [], character: {}, pos: 0 },
        p2: { name: "Bob", hp: 0, maxHp: 1, chakra: 1, maxChakra: 1, stamina: 1, maxStamina: 1, shield: 0, statuses: [], character: {}, pos: 1 },
        round: 2,
        activePlayer: "p1",
        ap: { p1: 0, p2: 0 },
        actionsThisTurn: 0,
        cooldowns: { p1: {}, p2: {} },
        log: [],
        status: "done",
        winner: "p1",
        ...overrides,
    };
}

describe("pending PvP browser recovery", () => {
    // AbortSignal.timeout()'s timer is unref'd, so a request whose only pending
    // work is that deadline does NOT keep Node's event loop alive: the file's
    // process exits mid-test and node:test reports every remaining test in the
    // file as `cancelled`. That is what intermittently reddened CI here --
    // sometimes one test, sometimes the last seven, always starting at a
    // requestTimeoutMs case. Browsers have no exit-when-idle rule, so this is an
    // artifact of exercising client code under Node, not a defect in the code
    // under test. One ref'd handle for the suite's lifetime removes it.
    //
    // DO NOT REMOVE THIS AS A DUPLICATE. It has now been deleted once by exactly
    // that reasoning: #71 dropped the per-test intervals keeping this hook, #72
    // dropped this hook believing those intervals were still there, and between
    // them the file was left with no ref'd handle at all and the hang restored.
    // This is the ONLY keepalive the suite should have; if you add another,
    // delete that one, not this.
    let keepEventLoopAlive: ReturnType<typeof setInterval>;
    before(() => { keepEventLoopAlive = setInterval(() => {}, 60_000); });
    after(() => { clearInterval(keepEventLoopAlive); });
    it("a definitive boss-queue refusal still recovers an existing active fight or unpaid result", async () => {
        for (const status of ["active", "done"] as const) {
            const sealed = session({ status, winner: status === "done" ? "p1" : null });
            let creates = 0;
            const fetchFn = (async (_input: RequestInfo | URL, init?: RequestInit) => {
                if (init?.method === "POST") {
                    creates++;
                    return new Response(JSON.stringify({ error: "Players waiting for a world boss team are protected from PvP.",
                        errorCode: PVP_OPPONENT_UNAVAILABLE }), { status: 409 });
                }
                return new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 });
            }) as typeof fetch;
            const result = await createPvpSessionWithRecovery(fetchFn, "Alice", JSON.stringify({ battleId: "new-intent" }), { wait: async () => undefined });
            assert.equal(creates, 1);
            assert.equal(result.kind, "recovered");
            if (result.kind === "recovered") {
                assert.equal(result.pending.session.status, status);
                assert.equal(result.pending.battleId, sealed.battleId);
            }
        }
    });
    it("keeps lost create responses routed and adopts a published pending pointer", () => {
        const pending = {
            battleId: "pvp-published",
            role: "p1" as const,
            session: session({ battleId: "pvp-published" }),
            context: { mode: "standard" as const },
        };
        assert.deepEqual(decidePvpCreateRecovery({
            pending,
            createRejected: true,
            recoveryChecked: true,
            stableBattleId: "pvp-stable",
        }), { kind: "pending", pending });
        assert.deepEqual(decidePvpCreateRecovery({
            pending: null,
            createRejected: false,
            recoveryChecked: false,
            stableBattleId: " pvp-stable ",
        }), { kind: "stable-id", battleId: "pvp-stable" });
        assert.deepEqual(decidePvpCreateRecovery({
            pending: null,
            createRejected: true,
            recoveryChecked: true,
            stableBattleId: "pvp-rejected",
        }), { kind: "clear" });
    });

    it("retains a matching breadcrumb for the full server recovery horizon", () => {
        const now = 1_000_000_000;
        let removed = false;
        const storage = {
            getItem: () => JSON.stringify({ owner: "alice", pvpBattleId: "pvp-x", pvpRole: "p1", savedAt: now - PVP_BROWSER_RECOVERY_TTL_MS + 1 }),
            removeItem: () => { removed = true; },
        };
        assert.equal(readPvpBrowserBreadcrumb(storage, "pvp", "alice", now)?.pvpBattleId, "pvp-x");
        assert.equal(removed, false);
    });

    it("fails closed without depending on writable browser storage", () => {
        const storage = {
            getItem: () => { throw new Error("private mode"); },
            removeItem: () => { throw new Error("private mode"); },
        };
        assert.equal(readPvpBrowserBreadcrumb(storage, "pvp", "alice"), null);
    });

    it("derives world attacker role and clan/ranked modes only from the sealed session", () => {
        assert.deepEqual(contextFromPendingPvpSession(session({
            rewardAuthority: "world",
            worldAttacker: { side: "p1", name: "Alice" },
            rewardSector: 44,
        }), "p2"), {
            mode: "standard",
            sectorAttack: true,
            raidKind: "defense",
            sector: 44,
        });
        assert.equal(contextFromPendingPvpSession(session({ clanWarChallengeId: "cw-1" }), "p1").mode, "clanWar1v1");
        assert.equal(contextFromPendingPvpSession(session({ ranked: true }), "p1").mode, "ranked");
        for(const role of ['p1','p2'] as const){
            const context=contextFromPendingPvpSession(session({rewardAuthority:'road',firstPactRoad:true}),role);
            assert.equal(context.firstPactRoad,true);
            assert.equal(context.sectorAttack,true);
            assert.equal(context.raidKind,undefined);
        }
    });

    it("recovers from the authenticated server pointer when local storage is absent", async () => {
        const sealed = session();
        const fetchFn = (async () => new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 })) as typeof fetch;
        const recovered = await fetchPendingPvpRecovery(fetchFn, "Alice");
        assert.equal(recovered?.battleId, sealed.battleId);
        assert.equal(recovered?.role, "p1");
    });

    it("treats a successful empty recovery probe as no pending session", async () => {
        let requestedUrl = "";
        const fetchFn = (async (input) => {
            requestedUrl = String(input);
            return new Response(null, { status: 204 });
        }) as typeof fetch;
        assert.equal(await fetchPendingPvpRecovery(fetchFn, "Alice"), null);
        assert.match(requestedUrl, /[?&]recoveryProbeVersion=2(?:&|$)/);
    });

    it("routes the recovered body through the same structural parser as live frames", async () => {
        const malformed = { ...session(), p1: { name: "Alice" } };
        const fetchFn = (async () => new Response(JSON.stringify({
            battleId: malformed.battleId,
            role: "p1",
            session: malformed,
        }), { status: 200 })) as typeof fetch;
        await assert.rejects(
            fetchPendingPvpRecovery(fetchFn, "Alice"),
            /malformed authority/,
        );
    });

    it("reuses one stable create body across retry and adopts the authoritative response", async () => {
        const sealed = session({ battleId: "pvp-stable" });
        const bodies: string[] = [];
        let calls = 0;
        const fetchFn = (async (input, init) => {
            assert.equal(String(input), "/api/pvp/session");
            bodies.push(String(init?.body ?? ""));
            calls += 1;
            if (calls === 1) return new Response(JSON.stringify({ error: "publication pending" }), { status: 503 });
            return new Response(JSON.stringify({ battleId: sealed.battleId, session: sealed }), { status: 200 });
        }) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Alice",
            JSON.stringify({ battleId: sealed.battleId, p1Character: { name: "Alice" }, p2Character: { name: "Bob" } }),
            { wait: async () => {} },
        );
        assert.equal(result.kind, "created");
        assert.equal(bodies.length, 2);
        assert.equal(bodies[0], bodies[1]);
    });

    it("adopts the authenticated pending pointer after a lost create acknowledgement", async () => {
        const sealed = session({ battleId: "pvp-lost-ack" });
        let calls = 0;
        const fetchFn = (async (input) => {
            calls += 1;
            if (String(input) === "/api/pvp/session") throw new TypeError("network reset");
            return new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 });
        }) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Alice",
            JSON.stringify({ battleId: sealed.battleId }),
            { attempts: 1 },
        );
        assert.equal(result.kind, "created");
        assert.equal(calls, 2);
    });

    it("converges two Clan War creators onto an explicitly authenticated canonical battle", async () => {
        const canonical = session({
            battleId: "pvp-canonical",
            rewardAuthority: "clan-war",
            clanWarId: "war-1",
            clanWarChallengeId: "challenge-1",
        });
        const fetchFn = (async () => new Response(JSON.stringify({
            battleId: canonical.battleId,
            session: canonical,
            canonicalResume: true,
        }), { status: 200 })) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Bob",
            JSON.stringify({
                battleId: "pvp-local-loser",
                clanWarId: "war-1",
                clanWarChallengeId: "challenge-1",
                p1Character: { name: "Alice" },
                p2Character: { name: "Bob" },
            }),
        );
        assert.equal(result.kind, "created");
        if (result.kind === "created") {
            assert.equal(result.battleId, canonical.battleId);
            assert.equal(result.canonicalResume, true);
        }
    });

    it("rejects a different battle id without exact Clan War canonical-resume authority", async () => {
        const unrelated = session({ battleId: "pvp-unrelated", rewardAuthority: "challenge" });
        const fetchFn = (async (input) => String(input) === "/api/pvp/session"
            ? new Response(JSON.stringify({
                battleId: unrelated.battleId,
                session: unrelated,
                canonicalResume: true,
            }), { status: 200 })
            : new Response(null, { status: 404 })) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Bob",
            JSON.stringify({
                battleId: "pvp-local",
                clanWarId: "war-1",
                clanWarChallengeId: "challenge-1",
                p1Character: { name: "Alice" },
                p2Character: { name: "Bob" },
            }),
            { attempts: 1 },
        );
        assert.equal(result.kind, "ambiguous");
    });

    it("treats a post-commit request timeout as ambiguous and recovers with a fresh signal", async () => {
        const sealed = session({ battleId: "pvp-timeout-ack" });
        let createCalls = 0;
        const fetchFn = (async (input, init) => {
            if (String(input) !== "/api/pvp/session") {
                return new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 });
            }
            createCalls += 1;
            return await new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "AbortError")), { once: true });
            });
        }) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Alice",
            JSON.stringify({ battleId: sealed.battleId }),
            { attempts: 1, requestTimeoutMs: 10 },
        );
        assert.equal(result.kind, "created");
        assert.equal(createCalls, 1);
    });

    it("treats a 500 after publication as ambiguous and adopts the same pointer", async () => {
        const sealed = session({ battleId: "pvp-proxy-500" });
        const fetchFn = (async (input) => String(input) === "/api/pvp/session"
            ? new Response(JSON.stringify({ error: "proxy failure" }), { status: 500 })
            : new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 })) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Alice",
            JSON.stringify({ battleId: sealed.battleId }),
            { attempts: 1 },
        );
        assert.equal(result.kind, "created");
    });

    it("keeps an ambiguous stable id when both create acknowledgement and pending lookup are offline", async () => {
        const fetchFn = (async () => { throw new TypeError("offline"); }) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Alice",
            JSON.stringify({ battleId: "pvp-offline" }),
            { attempts: 1 },
        );
        assert.deepEqual(result, { kind: "ambiguous", battleId: "pvp-offline", error: "offline" });
    });

    it("rejects a conclusive invalid request only after pending discovery proves no obligation", async () => {
        const fetchFn = (async (input) => String(input) === "/api/pvp/session"
            ? new Response(JSON.stringify({ error: "invalid fighters" }), { status: 400 })
            : new Response(null, { status: 404 })) as typeof fetch;
        const result = await createPvpSessionWithRecovery(
            fetchFn,
            "Alice",
            JSON.stringify({ battleId: "pvp-rejected" }),
        );
        assert.deepEqual(result, { kind: "rejected", error: "invalid fighters" });
    });

    it("drops a delayed response after a same-name account epoch replacement", async () => {
        const sealed = session({ battleId: "pvp-old-epoch" });
        let currentEpoch = true;
        const fetchFn = (async () => {
            currentEpoch = false;
            return new Response(JSON.stringify({ battleId: sealed.battleId, session: sealed }), { status: 200 });
        }) as typeof fetch;
        await assert.rejects(
            createPvpSessionWithRecovery(
                fetchFn,
                "Alice",
                JSON.stringify({ battleId: sealed.battleId }),
                { isCurrent: () => currentEpoch },
            ),
            (error: unknown) => error instanceof DOMException && error.name === "AbortError",
        );
    });

    it("retries private-mode boot discovery until a delayed pointer is published", async () => {
        const sealed = session({ battleId: "pvp-delayed-pointer" });
        let calls = 0;
        const fetchFn = (async () => {
            calls += 1;
            if (calls < 3) return new Response(null, { status: calls === 1 ? 503 : 204 });
            return new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 });
        }) as typeof fetch;
        const recovered = await fetchPendingPvpRecoveryWithRetry(fetchFn, "Alice", {
            wait: async () => {},
        });
        assert.equal(recovered?.battleId, sealed.battleId);
        assert.equal(calls, 3);
    });

    it("thins the probes after clean empty answers but keeps the same window", async () => {
        const run = async (statuses: number[]) => {
            let calls = 0;
            const waits: number[] = [];
            const fetchFn = (async () => {
                const status = statuses[Math.min(calls++, statuses.length - 1)];
                return new Response(null, { status });
            }) as typeof fetch;
            const outcome = await fetchPendingPvpRecoveryWithRetry(fetchFn, "Alice", {
                wait: async (ms) => { waits.push(ms); },
            }).then((value) => value, () => "rejected" as const);
            return { calls, waits, outcome };
        };
        assert.deepEqual(await run([204]), { calls: 3, waits: [350, 700, 1050, 1400], outcome: null });
        assert.equal((await run([503])).calls, 5);
        assert.equal((await run([503])).outcome, "rejected");
        // A failure after a clean answer returns to the full cadence.
        assert.equal((await run([204, 503])).calls, 4);
    });

    it("times out one hung boot lookup and continues with a fresh attempt", async () => {
        const sealed = session({ battleId: "pvp-after-hang" });
        let calls = 0;
        const fetchFn = (async (_input, init) => {
            calls += 1;
            if (calls === 1) {
                return await new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "AbortError")), { once: true });
                });
            }
            return new Response(JSON.stringify({ battleId: sealed.battleId, role: "p1", session: sealed }), { status: 200 });
        }) as typeof fetch;
        const recovered = await fetchPendingPvpRecoveryWithRetry(fetchFn, "Alice", {
            wait: async () => {}, requestTimeoutMs: 10,
        });
        assert.equal(recovered?.battleId, sealed.battleId);
        assert.equal(calls, 2);
    });
});
