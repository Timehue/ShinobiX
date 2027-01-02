import test from "node:test";
import assert from "node:assert/strict";
import { CHRONICLE_FIXED_FALLBACK_DECK as cards, createMatch, projectMatchForViewer } from "../../../shared/chronicle-duel";
import { startChronicleAi, chronicleAiAction } from "./chronicle-duel";

const matchId = "hall-session-1";
const table = projectMatchForViewer(createMatch("Bay", cards, "Keeper", cards, () => 0.41, 120), "p1");
const session = { ...table, matchId, aiDifficulty: "medium", aiDeckName: "Keeper" };

test("Hall asks before replacing a server match and names the accepted match", async t => {
    const requests: Record<string, unknown>[] = [];
    const signals: AbortSignal[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        if (init.signal) signals.push(init.signal);
        if (requests.length === 1) {
            return Response.json({ error: "Resume first", interruptedMatchId: matchId }, { status: 409 });
        }
        return Response.json({ ok: true, matchId, session });
    });
    const pending = await startChronicleAi("Bay", cards);
    assert.equal(pending.ok, false);
    assert.equal(pending.interruptedMatchId, matchId);
    assert.equal(requests[0].replaceMatchId, null);
    const next = await startChronicleAi("Bay", cards, "medium", false, undefined, undefined, false, 1, undefined, matchId);
    assert.equal(next.ok, true);
    assert.equal(requests[1].replaceMatchId, matchId);
    assert.deepEqual(requests[1].hallLadder, { bout: 1 });
    await startChronicleAi("Bay", cards, "medium", true);
    assert.equal("replaceMatchId" in requests[2], false);
    const resumed = await chronicleAiAction(matchId, { action: "state" });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.session?.matchId, matchId);
    assert.equal(new Set(signals).size, 4);
});

test("a temporary refusal or malformed state keeps the interrupted match recoverable", async t => {
    const pages = [
        { ok: false, matchUnavailable: true },
        { ok: true, session: { ...session, matchId: "other" } },
        { ok: true, session: { ...session, p1: null } },
        { ok: true, session: { ...session, p2: { ...table.p2, monsterZones: null } } },
        { ok: true, session: { ...session, log: [null] } },
        { ok: true, session: { ...session, status: "lost" } },
        { ok: true, session: { ...session, viewerSide: null } },
        { ok: true, session: { ...session, activePlayer: null } },
        { ok: true, session: null },
    ];
    let status = 200;
    let body: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(body, { status }));
    for (body of pages) {
        const reply = await chronicleAiAction(matchId, { action: "state" });
        assert.equal(reply.ok, false);
        assert.ok(!reply.matchUnavailable);
    }
    body = { error: "Retry", interruptedMatchId: "wrong" };
    for (status of [401, 403, 408, 409, 429, 500, 503]) {
        const reply = await chronicleAiAction(matchId, { action: "state" });
        assert.equal(reply.ok, false);
        assert.ok(!reply.matchUnavailable);
        assert.ok(!reply.interruptedMatchId);
    }
    status = 404;
    assert.equal((await chronicleAiAction(matchId, { action: "state" })).matchUnavailable, true);
    status = 409;
    body = { retired: true };
    assert.equal((await chronicleAiAction(matchId, { action: "state" })).matchUnavailable, true);
});

test("unconfirmed starts cannot use a different match or replay broken animation steps", async t => {
    let body: unknown = { ok: true, matchId: "other", session };
    t.mock.method(globalThis, "fetch", async () => Response.json(body));
    assert.equal((await startChronicleAi("Bay", cards)).ok, false);
    body = { ok: true, matchId, session, aiSteps: [null, table] };
    const recovered = await startChronicleAi("Bay", cards);
    assert.equal(recovered.ok, true);
    assert.equal(recovered.aiSteps?.length ?? 0, 0);
});

test("a missing player hand, clock or winner never replaces the last playable board", async t => {
    let reply: object;
    t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, ...reply }));
    const bad = [
        { p1: { ...session.p1, hand: undefined } },
        { p2: { ...session.p2, name: "" } },
        { turnStartedAt: undefined },
        { responseWindow: { responder: "p2" } },
        { viewerSide: "p2", p2: { ...session.p2, hand: [] } },
        { status: "complete", winner: null },
        { winner: "p1" },
        { status: "complete", winner: "p2", winnerResult: "player" },
    ];
    for (const fields of bad) {
        reply = { session: { ...session, ...fields } };
        const recovered = await chronicleAiAction(matchId, { action: "state" });
        assert.equal(recovered.ok, false, JSON.stringify(fields));
        assert.ok(!recovered.matchUnavailable);
    }
    reply = { session: { ...session, status: "complete", winner: "p1" }, reward: { result: "draw" } };
    assert.equal((await chronicleAiAction(matchId, { action: "state" })).ok, false);
    reply = { session: { ...session, status: "complete", winner: "draw", winnerResult: "draw" } };
    assert.equal((await chronicleAiAction(matchId, { action: "state" })).ok, true);
});

test("an AI reply must belong to the requested match and player, including the first deal", async t => {
    let body: object = { ok: true, matchId, session };
    t.mock.method(globalThis, "fetch", async () => Response.json(body));
    assert.equal((await startChronicleAi("Cove", cards)).ok, false);
    assert.equal((await startChronicleAi(" bay ", cards)).ok, true);
    assert.equal((await chronicleAiAction(matchId, { action: "state" }, "Cove")).ok, false);
    body = { ok: true, matchId: "different", session };
    assert.equal((await chronicleAiAction(matchId, { action: "state" }, "Bay")).ok, false);
});

test("a malformed replay is optional even when it has both seats", async t => {
    const other = { ...table, p1: { ...table.p1, name: "Cove" } };
    const missing = { ...table, p1: { ...table.p1, hand: undefined } };
    let step = other;
    t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, matchId, session, aiSteps: [step] }));
    for (step of [other, missing]) {
        const result = await startChronicleAi("Bay", cards);
        assert.equal(result.ok, true);
        assert.equal(result.aiSteps, undefined);
    }
    step = table;
    assert.equal((await startChronicleAi("Bay", cards)).aiSteps?.length, 1);
});
