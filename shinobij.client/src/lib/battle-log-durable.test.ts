import test from "node:test";
import { strict as assert } from "node:assert";
import {
    actionCategory,
    battleLogParticipants,
    actionLabel,
    isBattleHistorySummary,
    isDurableActionReceipt,
    BASIC_CATEGORIES,
    type DurableActionReceipt,
} from "../types/battle-log";
import { fetchBattleHistory, fetchBattleLog, isAbort, mergeOlderEntries } from "./pvp-combat-log-api";
import { mergeBattleHistory, legacyBattleId } from "./battle-history-merge";
import { groupEntriesByRound, defaultOpenRounds } from "../components/DurableBattleRoundLog";
import type { BattleHistoryEntry } from "../types/character";
import type { BattleHistorySummary } from "../types/battle-log";

// Durable receipts are read back over 90 days, so most of these guard the shapes
// that ALREADY exist in storage — a renderer that assumes today's fields will
// crash on a battle fought before they were added.

function receipt(over: Partial<DurableActionReceipt> = {}): DurableActionReceipt {
    return {
        battleId: "b1",
        seq: 1,
        round: 1,
        actorRole: "p1",
        actorName: "Alice",
        targetRole: "p2",
        targetName: "Bob",
        actionId: "fireball",
        actionName: "Fireball",
        actionType: "jutsu",
        result: "applied",
        summaryLines: ["Alice uses Fireball!", "Bob takes 100 damage."],
        actorDelta: {},
        targetDelta: { hp: -100 },
        createdAt: 1,
        ...over,
    };
}

// ─── labels ───────────────────────────────────────────────────────────────────

test("actionLabel prefers the server display label", () => {
    const r = receipt({ display: { label: "Blazing Dragon Arc", category: "jutsu" } });
    assert.equal(actionLabel(r), "Blazing Dragon Arc");
});

test("actionLabel falls back to actionName on a legacy receipt", () => {
    assert.equal(actionLabel(receipt({ display: undefined })), "Fireball");
});

test("actionLabel never surfaces a raw id as the primary label", () => {
    // The pre-fix bug: a jutsu stored its ID in BOTH actionId and actionName.
    const r = receipt({ actionId: "starter-nin-fire-2", actionName: "starter-nin-fire-2", display: undefined });
    const label = actionLabel(r);
    assert.notEqual(label, "starter-nin-fire-2");
    assert.equal(label, "Jutsu");
});

test("actionCategory infers a category when display is absent", () => {
    assert.equal(actionCategory(receipt({ actionType: "move", display: undefined })), "movement");
    assert.equal(actionCategory(receipt({ actionType: "basicAttack", display: undefined })), "basic");
    assert.equal(actionCategory(receipt({ actionType: "weapon", display: undefined })), "weapon");
    assert.equal(actionCategory(receipt({ actionType: "totally-unknown", display: undefined })), "system");
});

test("a receipt with no optional metadata still resolves label and category", () => {
    const bare = receipt({ display: undefined, apSpent: undefined, winner: undefined });
    assert.doesNotThrow(() => { actionLabel(bare); actionCategory(bare); });
});

// ─── filtering ────────────────────────────────────────────────────────────────

test("hide-basic drops turn/movement/basic beats and keeps jutsu", () => {
    const entries = [
        receipt({ seq: 1, actionType: "jutsu" }),
        receipt({ seq: 2, actionType: "move", display: undefined }),
        receipt({ seq: 3, actionType: "wait", display: undefined }),
        receipt({ seq: 4, actionType: "weapon", display: undefined }),
    ];
    const kept = entries.filter((e) => !BASIC_CATEGORIES.has(actionCategory(e)));
    assert.deepEqual(kept.map((e) => e.seq), [1, 4]);
});

test("actor filter splits by the viewer's own role", () => {
    const entries = [
        receipt({ seq: 1, actorRole: "p1" }),
        receipt({ seq: 2, actorRole: "p2" }),
        receipt({ seq: 3, actorRole: "p1" }),
    ];
    const myRole: "p1" | "p2" = "p2";
    const mine = entries.filter((e) => e.actorRole === myRole);
    const theirs = entries.filter((e) => e.actorRole !== myRole);
    assert.deepEqual(mine.map((e) => e.seq), [2]);
    assert.deepEqual(theirs.map((e) => e.seq), [1, 3]);
});

// ─── ordering + pagination ────────────────────────────────────────────────────

test("timeline entries render oldest-first by seq", () => {
    const entries = [receipt({ seq: 3 }), receipt({ seq: 1 }), receipt({ seq: 2 })];
    const ordered = [...entries].sort((a, b) => a.seq - b.seq);
    assert.deepEqual(ordered.map((e) => e.seq), [1, 2, 3]);
});

test("mergeOlderEntries prepends without duplicating the boundary action", () => {
    const current = [receipt({ seq: 5 }), receipt({ seq: 6 })];
    // Pagination overlaps by design — seq 5 comes back in both pages.
    const older = [receipt({ seq: 3 }), receipt({ seq: 4 }), receipt({ seq: 5 })];
    const merged = mergeOlderEntries(current, older);
    assert.deepEqual(merged.map((e) => e.seq), [3, 4, 5, 6]);
});

// ─── round grouping ───────────────────────────────────────────────────────────

test("groupEntriesByRound groups and sorts ascending", () => {
    const groups = groupEntriesByRound([
        receipt({ seq: 4, round: 2 }),
        receipt({ seq: 1, round: 1 }),
        receipt({ seq: 3, round: 2 }),
        receipt({ seq: 2, round: 1 }),
    ]);
    assert.deepEqual(groups.map((g) => g.round), [1, 2]);
    assert.deepEqual(groups[0].entries.map((e) => e.seq), [1, 2]);
    assert.deepEqual(groups[1].entries.map((e) => e.seq), [3, 4]);
});

test("the latest two rounds open by default", () => {
    const groups = groupEntriesByRound([1, 2, 3, 4].map((r) => receipt({ seq: r, round: r })));
    const open = defaultOpenRounds(groups);
    assert.ok(open.has(4) && open.has(3), "latest two open");
    assert.ok(!open.has(2) && !open.has(1), "older rounds collapsed");
});

test("a single-round battle opens that round", () => {
    const open = defaultOpenRounds(groupEntriesByRound([receipt({ round: 1 })]));
    assert.deepEqual([...open], [1]);
});

// ─── history merge (server vs legacy save) ────────────────────────────────────

function summary(over: Partial<BattleHistorySummary> = {}): BattleHistorySummary {
    return {
        battleId: "b1", opponent: "Bob", startedAt: 1, endedAt: 100, rounds: 3,
        mode: "PvP", ranked: false, outcome: "win", winner: "p1", ...over,
    };
}
function legacy(over: Partial<BattleHistoryEntry> = {}): BattleHistoryEntry {
    return {
        id: "local-1", ts: 50, self: "Alice", opponent: "Bob", outcome: "win",
        mode: "PvE", rounds: 3, actions: [],
        ...over,
    } as BattleHistoryEntry;
}

test("server record WINS over an equivalent client-save record", () => {
    const rows = mergeBattleHistory(
        [summary({ battleId: "shared" })],
        [legacy({ id: "local-1", battleId: "shared" } as Partial<BattleHistoryEntry>)],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "server");
});

test("legacy PvE rows without a battleId are always preserved", () => {
    const rows = mergeBattleHistory([summary({ battleId: "b1" })], [legacy({ id: "pve-1" })]);
    assert.equal(rows.length, 2);
    assert.ok(rows.some((r) => r.kind === "legacy"));
});

test("merged history is newest-first across both sources", () => {
    const rows = mergeBattleHistory(
        [summary({ battleId: "old", endedAt: 10 })],
        [legacy({ id: "recent", ts: 999 })],
    );
    assert.equal(rows[0].ts, 999);
});

test("duplicate server rows collapse", () => {
    const rows = mergeBattleHistory([summary({ battleId: "x" }), summary({ battleId: "x" })], []);
    assert.equal(rows.length, 1);
});

test("legacyBattleId only reports a real battleId", () => {
    assert.equal(legacyBattleId(legacy({ id: "pve-1" })), null);
    assert.equal(legacyBattleId(legacy({ battleId: "b9" } as Partial<BattleHistoryEntry>)), "b9");
});

test("legacyBattleId reads the battleId out of a PvP row's id", () => {
    // PvpBattleScreen records `pvp-<battleId>`; there is no battleId FIELD, so
    // without this the dedupe below can never match and every finished PvP
    // fight renders twice.
    assert.equal(legacyBattleId(legacy({ id: "pvp-abc123" })), "abc123");
    assert.equal(legacyBattleId(legacy({ id: "pvp-" })), null, "prefix alone is not an id");
});

test("a finished PvP fight does NOT appear twice in Profile", () => {
    const rows = mergeBattleHistory(
        [summary({ battleId: "abc123" })],
        // The save copy the client wrote for the same fight.
        [legacy({ id: "pvp-abc123", mode: "PvP" })],
    );
    assert.equal(rows.length, 1, "server row and save copy must collapse to one");
    assert.equal(rows[0].kind, "server", "the durable record is the one kept");
});

// ─── response narrowing ───────────────────────────────────────────────────────

test("malformed rows are rejected rather than rendered", () => {
    assert.equal(isBattleHistorySummary(null), false);
    assert.equal(isBattleHistorySummary({ battleId: "" }), false);
    assert.equal(isBattleHistorySummary({ battleId: "b", opponent: "x", outcome: "nope" }), false);
    assert.equal(isBattleHistorySummary(summary()), true);

    assert.equal(isDurableActionReceipt(null), false);
    assert.equal(isDurableActionReceipt({ seq: 1 }), false);
    assert.equal(isDurableActionReceipt(receipt()), true);
});

test("history advances an offset, rejects an incomplete page and keeps only usable summaries", async (t) => {
    const replies = [
        { entries: [summary(), { ...summary({ battleId: "b2" }), mode: {} }], nextCursor: 21 },
        { entries: [summary()], nextCursor: 20 },
        {}, { entries: [null] }, { entries: [] },
    ];
    t.mock.method(globalThis, "fetch", async (url: string) => {
        assert.equal(url, "/api/pvp/combat-history?limit=20&cursor=20");
        return Response.json(replies.shift());
    });
    assert.deepEqual(await fetchBattleHistory({ limit: 20, cursor: 20 }), { ok: true, entries: [summary()], nextCursor: 21 });
    for (let i = 0; i < 3; i++) {
        const result = await fetchBattleHistory({ limit: 20, cursor: 20 });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.kind, "server");
    }
    assert.equal((await fetchBattleHistory({ limit: 20, cursor: 20 })).ok, true);
});

test("a battle record accepts only actions for its own battle and orders distinct sequences", async (t) => {
    const log = { battleId: "b1", source: "receipts", battle: null, entries: [receipt({ seq: 2 }), receipt(), receipt()] };
    const replies = [log, { ...log, battleId: "b2" }, { ...log, battle: { battleId: "b2" } },
        { ...log, entries: [receipt({ battleId: "b2" })] }, {}, { ...log, entries: null },
        { ...log, entries: [], source: "legacy-final-log", legacyLog: ["A final strike"] }];
    const urls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => { urls.push(url); return Response.json(replies.shift()); });
    const page = await fetchBattleLog(" b1 ", { limit: 20, beforeSeq: 8, actor: "self", includeBasic: false });
    assert.equal(urls[0], "/api/pvp/combat-log?id=b1&limit=20&beforeSeq=8&actor=self&includeBasic=false");
    assert.ok(page.ok);
    assert.deepEqual(page.entries.map(entry => entry.seq), [1, 2]);
    for (let i = 0; i < 5; i++) assert.equal((await fetchBattleLog("b1")).ok, false);
    const legacy = await fetchBattleLog("b1");
    assert.ok(legacy.ok);
    assert.deepEqual(legacy.legacyLog, ["A final strike"]);
});

test("cancellation stays silent and a request error retains its category", async (t) => {
    const statuses = [401, 403, 404, 500];
    const abort = new DOMException("tab closed", "AbortError");
    t.mock.method(globalThis, "fetch", async () => {
        const status = statuses.shift();
        if (!status) throw abort;
        return Response.json({}, { status });
    });
    for (const kind of ["unauthorized", "forbidden", "not-found", "server"]) {
        const response = await fetchBattleLog("b1");
        assert.ok(!response.ok);
        assert.equal(response.kind, kind);
    }
    assert.equal((await fetchBattleLog("   ")).ok, false);
    await assert.rejects(fetchBattleLog("b1"), isAbort);
    await assert.rejects(fetchBattleHistory(), isAbort);
});

test("duplicate actions within a page cannot displace a current receipt", () => {
    const current = [receipt({ seq: 5 }), receipt({ seq: 5 })];
    const older = [receipt({ seq: 3 }), receipt({ seq: 3 }), receipt({ seq: 5, actorName: "Past" })];
    assert.deepEqual(mergeOlderEntries(current, older), [older[0], current[0]]);
    assert.equal(current.length, 2);
    assert.equal(older.length, 3);
});

test("an invalid display name or action line cannot reach the battle renderer", () => {
    for (const patch of [{ seq: -1 }, { seq: 0.5 }, { summaryLines: [{}] }, { actorName: [] },
        { display: { label: {}, category: "jutsu" } }, { round: {} }]) {
        assert.equal(isDurableActionReceipt({ ...receipt(), ...patch }), false);
    }
});

test("a live record resolves both viewers from action receipts without assuming the first side", () => {
    assert.deepEqual(battleLogParticipants(null, [receipt()], " bob "), { myRole: "p2", selfName: "Bob", oppName: "Alice" });
    assert.equal(battleLogParticipants(null, [receipt()], "Alice").myRole, "p1");
    assert.equal(battleLogParticipants(null, [receipt()], "Sam").myRole, null);
    assert.equal(battleLogParticipants(null, [receipt({ targetName: "Alice" })], "Alice").myRole, null);
    assert.equal(battleLogParticipants(null, [], "").myRole, null);
});

test("damaged local history cannot hide intact fights or paint invalid action fields", () => {
    const action = { round: 1, role: "player", actor: "Alice", headline: "Strike", effectLines: ["Hit"] } as const;
    const old = legacy({ actions: [
        null, action, { ...action, round: "two" }, { ...action, actor: {} },
        { ...action, headline: {} }, { ...action, effectLines: ["Shield", null, {}] },
    ] as unknown as BattleHistoryEntry["actions"] });
    const broken = { ...old, opponent: {} } as unknown as BattleHistoryEntry;
    const rows = mergeBattleHistory([summary()], [broken, old, legacy({ id: "other", actions: {} as never })]);
    assert.equal(rows.length, 3);
    const saved = rows.filter(row => row.kind === "legacy");
    assert.deepEqual(saved[0].entry.actions, [action, { ...action, effectLines: ["Shield"] }]);
    assert.deepEqual(saved[1].entry.actions, []);
    assert.equal(old.actions.length, 6);
    assert.equal(mergeBattleHistory([summary()], {} as never).length, 1);
});

test("history and record deadlines allow a retry without aborting the active screen", async t => {
    const scope = new AbortController();
    const deadlines: AbortController[] = [];
    t.mock.method(AbortSignal, "timeout", () => {
        const timer = new AbortController();
        deadlines.push(timer);
        return timer.signal;
    });
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        deadlines.at(-1)?.abort(new DOMException("Slow page", "TimeoutError"));
        init.signal?.throwIfAborted();
        return Response.json({ entries: [summary()] });
    });
    const history = await fetchBattleHistory({ signal: scope.signal });
    const record = await fetchBattleLog("b1", { signal: scope.signal });
    for (const result of [history, record]) {
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.kind, "network");
    }
    assert.equal(deadlines.length, 2);
    assert.equal(scope.signal.aborted, false);
    scope.abort();
    await assert.rejects(fetchBattleHistory({ signal: scope.signal }), isAbort);
    await assert.rejects(fetchBattleLog("b1", { signal: scope.signal }), isAbort);
});
