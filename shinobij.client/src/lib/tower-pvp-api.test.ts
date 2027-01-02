import assert from "node:assert/strict";
import test from "node:test";
import { setActivePlayer } from "../authFetch";
import {
    fetchTowerPvpMatch,
    isArenaMatchView,
    fetchTowerPvpPresence,
    setTowerPvpReady,
    type TowerPvpMatch,
    joinTowerPvpQueue,
    leaveTowerPvp,
    settleAndLeaveTowerPvp,
    submitTowerPvpActionWithLostResponseRetry,
} from "./tower-pvp-api";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

const queueMatchId = "tpvp-22222222222222222222222222222222";
function finalMatch(id: string, version: number) {
    const active = queueMatch(id, version);
    return { ...active, status: "done", combat: { ...active.combat, status: "done" } };
}

function queueMatch(matchId = queueMatchId, version = 3) {
    const roster = ["hero", "rin", "sumi", "rei"].map((slug, i) => ({
        slug, displayName: slug, ready: true, actorId: "a" + i, teamId: i < 2 ? "amber" : "violet",
    }));
    return {
        matchId, version, status: "active", roster, viewer: { teamId: "amber", actorId: "a0" },
        combat: {
            runId: matchId, actionVersion: version, status: "active", actors: roster.map(m => ({ id: m.actorId })),
            log: [], turnQueue: ["a0"], objectiveState: { kind: "defeat-all" }, map: { width: 12, height: 10 },
        },
    };
}

test("a damaged queue poll cannot replace the roster or hand off an unusable board", async t => {
    const match = queueMatch();
    for (const damaged of [{ matchId: match.matchId }, { ...match, viewer: null }, { ...match, roster: [null] },
        { ...match, combat: {} }, { ...match, version: null }]) {
        const mock = t.mock.method(globalThis, "fetch", async () => jsonResponse({
            presence: { state: "matched", match: damaged, queuePosition: null },
        }));
        await assert.rejects(fetchTowerPvpPresence("hero"), /confirm/i);
        mock.mock.restore();
    }
    t.mock.method(globalThis, "fetch", async () => jsonResponse({
        presence: { state: "matched", match, queuePosition: null },
    }));
    assert.deepEqual((await fetchTowerPvpPresence("hero")).match, match);
});

test("a ready receipt for another match retries the original command and rejects a stale replacement", async t => {
    const match = { ...queueMatch(), status: "ready" } as unknown as TowerPvpMatch;
    const commands: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url, init) => {
        commands.push(JSON.parse(String(init?.body)));
        return jsonResponse({ replayed: false, match: commands.length === 1 ? queueMatch("unrelated") : queueMatch(match.matchId, 2) });
    });
    await assert.rejects(setTowerPvpReady("hero", match, true), /confirm/i);
    assert.equal(commands.length, 2);
    assert.deepEqual(commands[1], commands[0]);
});

test("a partial or wrong-match combat response is never sent to the current board", async t => {
    const match = queueMatch();
    const commands: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url, init) => {
        if (!init?.body) return jsonResponse({ match: queueMatch("unrelated") });
        commands.push(JSON.parse(String(init.body)));
        return jsonResponse({ applied: true, replayed: false, currentVersion: 3,
            match: commands.length === 1 ? { ...match, combat: {} } : match });
    });
    await assert.rejects(fetchTowerPvpMatch(queueMatchId, "hero"), /confirm/i);
    const result = await submitTowerPvpActionWithLostResponseRetry(queueMatchId, "hero", { type: "wait" }, 2);
    assert.equal(result.session.runId, queueMatchId);
    assert.equal(commands.length, 2);
    assert.deepEqual(commands[0], commands[1]);
});

test("a conflict for another player board cannot be returned as the new session", async t => {
    t.mock.method(globalThis, "fetch", async () => jsonResponse({
        applied: false, replayed: false, reason: "stale-version", currentVersion: 3, match: queueMatch("unrelated"),
    }, 409));
    await assert.rejects(submitTowerPvpActionWithLostResponseRetry(queueMatchId, "hero", { type: "wait" }, 2));
});

test("MPvP action lost-response replay reuses one move token and optimistic revision", async () => {
    const originalFetch = globalThis.fetch;
    const commands: Array<Record<string, unknown>> = [];
    globalThis.fetch = async (_input, init) => {
        commands.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (commands.length === 1) throw new TypeError("response lost");
        return jsonResponse({
            applied: true,
            replayed: true,
            currentVersion: 8,
            match: queueMatch("tpvp-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 8),
        });
    };
    try {
        const result = await submitTowerPvpActionWithLostResponseRetry(
            "tpvp-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "Hero",
            { type: "wait" },
            7,
        );
        assert.equal(result.applied, true);
        assert.equal(result.replayed, true);
        assert.equal(commands.length, 2);
        assert.equal(commands[0]?.moveToken, commands[1]?.moveToken);
        assert.equal(commands[0]?.expectedVersion, 7);
        assert.match(String(commands[0]?.moveToken), /^[A-Za-z0-9_-]{16,80}$/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("MPvP queue lost-response replay reuses one command request id", async () => {
    const originalFetch = globalThis.fetch;
    const commands: Array<Record<string, unknown>> = [];
    globalThis.fetch = async (_input, init) => {
        commands.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (commands.length === 1) throw new TypeError("response lost");
        return jsonResponse({
            replayed: true,
            presence: { state: "idle", match: null, queuePosition: null },
        });
    };
    try {
        const result = await joinTowerPvpQueue("Hero");
        assert.equal(result.replayed, true);
        assert.equal(commands.length, 2);
        assert.equal(commands[0]?.requestId, commands[1]?.requestId);
        assert.match(String(commands[0]?.requestId), /^tpvp_queue_[A-Za-z0-9_-]+$/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("MPvP action conflicts return the projected authoritative combat revision", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => jsonResponse({
        applied: false,
        replayed: false,
        reason: "stale-version",
        currentVersion: 9,
        match: {
            ...queueMatch("tpvp-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", 9),
            combat: { ...queueMatch("tpvp-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", 9).combat, activeIndex: 2 },
        },
    }, 409);
    try {
        const result = await submitTowerPvpActionWithLostResponseRetry(
            "tpvp-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            "Hero",
            { type: "wait" },
            8,
        );
        assert.equal(result.applied, false);
        assert.equal(result.reason, "stale-version");
        assert.equal(result.currentVersion, 9);
        assert.equal(result.session.actionVersion, 9);
        assert.equal(result.session.activeIndex, 2);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("terminal settlement clears the player pointer with a lost-response-safe leave", async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = async (input, init) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        calls.push({ url, body });
        if (url.endsWith("/pvp-settle")) {
            return jsonResponse({
                settled: true,
                replayed: false,
                progressionApplied: false,
                rewards: { ryo: 0, xp: 0, fateShards: 0, rating: 0 },
                match: finalMatch("tpvp-cccccccccccccccccccccccccccccccc", 11),
            });
        }
        if (calls.filter(call => call.url.endsWith("/pvp-queue")).length === 1) {
            throw new TypeError("leave response lost");
        }
        return jsonResponse({
            replayed: true,
            match: null,
            presence: { state: "idle", match: null, queuePosition: null },
        });
    };
    try {
        const result = await settleAndLeaveTowerPvp("tpvp-cccccccccccccccccccccccccccccccc", "Hero");
        assert.equal(result.settled, true);
        const leaves = calls.filter(call => call.url.endsWith("/pvp-queue"));
        assert.equal(leaves.length, 2);
        assert.equal(leaves[0]?.body.action, "leave");
        assert.equal(leaves[0]?.body.matchId, "tpvp-cccccccccccccccccccccccccccccccc");
        assert.equal(leaves[0]?.body.expectedVersion, 11);
        assert.equal(leaves[0]?.body.requestId, leaves[1]?.body.requestId);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("an unreadable or unrelated Team Arena acknowledgment cannot release the player", async t => {
    const matchId = "tpvp-cccccccccccccccccccccccccccccccc";
    let leaves = 0;
    const fetch = t.mock.method(globalThis, "fetch");
    for (const value of [{}, { settled: false, match: { matchId, version: 4 } },
        { settled: true, match: { matchId: "other", version: 4 } },
        { settled: true, match: { matchId, version: 4 } },
        { settled: true, match: finalMatch(matchId, 4) }, // Projected for Hero, not Rin.
        { settled: true, match: { ...queueMatch(matchId, 4), viewer: { actorId: "a1", teamId: "amber" } } },
        { settled: true, match: { matchId } }]) {
        fetch.mock.mockImplementation(async (url: RequestInfo | URL) => {
            if (String(url).endsWith("/pvp-queue")) leaves++;
            return jsonResponse(value);
        });
        await assert.rejects(settleAndLeaveTowerPvp(matchId, "Rin"), /confirm/i);
    }
    assert.equal(leaves, 0);
});

test('sends usable queue, board and final views to every participant', async () => {
    const {
        activateReadyTowerPvpMatch, createTowerPvpMatch, projectTowerPvpMatchForViewer, projectTowerPvpTerminal, TOWER_PVP_FLOOR,
    } = await import("../../../api/towers/_pvp-session.js");
    const { checkTowerWinner } = await import("../../../api/towers/_engine.js");
    const now = 1_800_000_000_000;
    const fighters = ["alpha", "bravo", "charlie", "delta"].map((slug, i) => ({
        slug, displayName: slug.toUpperCase(), skill: 400 - i * 100,
        character: {
            name: slug, level: 40, specialty: "Taijutsu", maxHp: 1_000, maxChakra: 100, maxStamina: 100,
            stats: { strength: 200, speed: 160, defense: 150, intelligence: 120 }, jutsu: [], pvpItems: [],
        },
    }));
    const created = createTowerPvpMatch({ matchId: queueMatchId, fighters, seed: 7, now });
    const check = () => {
        for (const member of created.roster) {
            const view = projectTowerPvpMatchForViewer(created, member.slug);
            const received = JSON.parse(JSON.stringify(view));
            assert.ok(isArenaMatchView(received, member.displayName));
            assert.equal(isArenaMatchView(received, created.roster.find(p => p.slug !== member.slug)!.slug), false);
        }
    };
    check();
    created.roster.forEach(member => { member.ready = true; });
    assert.equal(activateReadyTowerPvpMatch(created, now), true);
    check();
    created.combat.actors.filter(actor => actor.side === 'squad').forEach(actor => { actor.hp = 0; });
    checkTowerWinner(created.combat, TOWER_PVP_FLOOR);
    assert.equal(projectTowerPvpTerminal(created), true);
    check();
    assert.equal(isArenaMatchView(created), false);
});

test("queue Cancel retries the exact seat the player saw before confirming", async t => {
    const commands: Array<Record<string, unknown>> = [];
    const seat = "tpvp_queue_original_1234";
    t.mock.method(globalThis, "fetch", async (_input: unknown, init?: RequestInit) => {
        commands.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (commands.length === 1) throw new TypeError("response lost");
        return jsonResponse({
            replayed: true,
            presence: { state: "idle", match: null, queuePosition: null },
        });
    });
    await leaveTowerPvp("Hero", null, seat);
    assert.equal(commands.length, 2);
    assert.equal(commands[0]?.queueRequestId, seat);
    assert.deepEqual(commands[1], commands[0]);
});

test("Team Arena won't adopt a teammate's projection from a poll, receipt, or conflict", async t => {
    const wrong = { ...queueMatch(), viewer: { teamId: "amber", actorId: "a1" } };
    let status = 200;
    t.mock.method(globalThis, "fetch", async () => jsonResponse({
        presence: { state: "matched", match: wrong, queuePosition: null },
        applied: true, replayed: false, currentVersion: 3, match: wrong,
    }, status));
    const refused = /confirm/i;
    await assert.rejects(fetchTowerPvpPresence("Hero"), refused);
    await assert.rejects(joinTowerPvpQueue("Hero"), refused);
    await assert.rejects(setTowerPvpReady("Hero", wrong as unknown as TowerPvpMatch, true), refused);
    await assert.rejects(fetchTowerPvpMatch(queueMatchId, "Hero"), refused);
    await assert.rejects(submitTowerPvpActionWithLostResponseRetry(queueMatchId, "Hero", { type: "wait" }, 2), refused);
    status = 409;
    await assert.rejects(submitTowerPvpActionWithLostResponseRetry(queueMatchId, "Hero", { type: "wait" }, 2));
    status = 200;
    assert.deepEqual(await fetchTowerPvpMatch(queueMatchId, "Rin"), wrong);
});

test("a valid duel remains playable, duplicated seats and broken ready deadlines do not", () => {
    const match = queueMatch();
    const [a, b, c, d] = match.roster;
    assert.ok(isArenaMatchView({ ...match, roster: [a, c], rules: { teamSize: 1 } }, "Hero"));
    assert.ok(isArenaMatchView(match, "He ro"));
    for (const roster of [[a, a, c, d], [a, { ...b, slug: a.slug }, c, d], [a, b], [a, b, c]]) {
        assert.equal(isArenaMatchView({ ...match, roster }), false);
    }
    assert.equal(isArenaMatchView({ ...match, status: "ready" }), false);
    assert.ok(isArenaMatchView({ ...match, status: "ready", readyDeadlineAt: 4000 }));
    const roster = [{ ...a, ready: undefined }, b, c, d];
    assert.equal(isArenaMatchView({ ...match, roster, status: "ready", readyDeadlineAt: 4000 }), false);
    assert.equal(isArenaMatchView({ ...match, roster }), false);
});

test("a player's interrupted queue command cannot retry with the next session", async t => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        setActivePlayer(null);
        throw new TypeError("Reply lost");
    });
    await assert.rejects(joinTowerPvpQueue("Hero"));
    assert.equal(calls, 1);
});

test("a late settlement does not leave a match after a session switch", async t => {
    const urls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
        urls.push(url);
        setActivePlayer(null);
        return jsonResponse({ settled: true, match: finalMatch(queueMatchId, 9) });
    });
    await assert.rejects(settleAndLeaveTowerPvp(queueMatchId, "Hero"));
    assert.deepEqual(urls, ["/api/towers/pvp-settle"]);
});

test("a forbidden arena response cannot supply an authoritative conflict", async t => {
    t.mock.method(globalThis, "fetch", async () => jsonResponse({
        error: "Match unavailable", match: queueMatch(), currentVersion: 3,
    }, 403));
    await assert.rejects(submitTowerPvpActionWithLostResponseRetry(queueMatchId, "Hero", { type: "wait" }, 2), /Match unavailable/);
});

test("a move revision must agree with the returned combat board", async t => {
    const bodies: string[] = [];
    t.mock.method(globalThis, "fetch", async (_url, init) => {
        bodies.push(String(init?.body));
        return jsonResponse({ applied: true, replayed: bodies.length > 1, currentVersion: 8,
            match: queueMatch(queueMatchId, bodies.length === 1 ? 6 : 8) });
    });
    const result = await submitTowerPvpActionWithLostResponseRetry(queueMatchId, "Hero", { type: "wait" }, 7);
    assert.equal(result.session.actionVersion, 8);
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0], bodies[1]);
});
