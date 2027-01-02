/*
 * The reset's confirmation is the last thing standing between the admin and an
 * irreversible wipe, so the property that matters is: nothing is destroyed
 * until a dry run has succeeded AND the admin has said yes to numbers that came
 * from that dry run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatResetNamespaces, resetConfirmMessage, resetDoneMessage, runServerReset, type ResetPreview } from "./admin-server-reset.js";

type Call = { dryRun: boolean };

function harness(responses: Array<{ ok: boolean; status?: number; body: unknown }>) {
    const calls: Call[] = [];
    const messages: string[] = [];
    let confirmedWith: string | null = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { dryRun?: boolean };
        calls.push({ dryRun: body.dryRun === true });
        const next = responses.shift();
        if (!next) throw new Error("unexpected extra fetch");
        return { ok: next.ok, status: next.status ?? (next.ok ? 200 : 500), json: async () => next.body } as Response;
    }) as typeof globalThis.fetch;
    return {
        calls,
        messages,
        get confirmedWith() { return confirmedWith; },
        restore() { globalThis.fetch = originalFetch; },
        deps: (confirmAnswer: boolean) => ({
            adminPw: "pw",
            setMessage: (m: string) => { messages.push(m); },
            onPlayersCleared: () => {},
            confirm: async (message: string) => { confirmedWith = message; return confirmAnswer; },
        }),
    };
}

const PREVIEW: ResetPreview = {
    ok: true,
    dryRun: true,
    subscriptionsToCancel: [],
    subscriptionCancelConfigured: true,
    totalKeys: 10369,
    deletedCount: 1161,
    preservedCount: 9208,
    wouldDeleteByNamespace: { receipt: 449, save: 127, auth: 125, other: 460 },
    wouldPreserveByNamespace: { "save-snapshot": 6329, shared: 1360, other: 1519 },
};

test("a failed preview destroys nothing and never asks for confirmation", async () => {
    const h = harness([{ ok: false, status: 500, body: { error: "boom" } }]);
    try {
        await runServerReset(h.deps(true));
    } finally { h.restore(); }
    assert.deepEqual(h.calls, [{ dryRun: true }], "only the dry run may be sent");
    assert.equal(h.confirmedWith, null, "must not confirm against numbers it never got");
    assert.match(h.messages.at(-1) ?? "", /nothing was deleted/);
});

test("declining the confirmation destroys nothing", async () => {
    const h = harness([{ ok: true, body: PREVIEW }]);
    try {
        await runServerReset(h.deps(false));
    } finally { h.restore(); }
    assert.deepEqual(h.calls, [{ dryRun: true }], "the real reset must not be sent");
});

test("confirming sends exactly one real reset after the dry run", async () => {
    const h = harness([
        { ok: true, body: PREVIEW },
        { ok: true, body: { ...PREVIEW, dryRun: false, sessionsRevoked: 125, subscriptionsCancelled: [], subscriptionsParked: [] } },
    ]);
    try {
        await runServerReset(h.deps(true));
    } finally { h.restore(); }
    assert.deepEqual(h.calls, [{ dryRun: true }, { dryRun: false }]);
    assert.match(h.messages.at(-1) ?? "", /1161 records wiped, 9208 kept, 125 sessions revoked/);
    assert.match(h.messages.at(-1) ?? "", /start a new Ranked Season/);
});

test("the confirmation quotes the dry run's real counts", () => {
    const message = resetConfirmMessage(PREVIEW);
    assert.match(message, /1161 of 10369 stored records will be DELETED/);
    assert.match(message, /9208 will be KEPT/);
    assert.match(message, /receipt — 449/);
    assert.match(message, /save-snapshot — 6329/);
    assert.match(message, /CANNOT be undone/);
});

// Paid Supporter subscriptions are cancelled by the reset (issue #181). The
// admin has to see who is affected before confirming, and must be told plainly
// afterwards if anyone is still being billed.

test("the confirmation names the Supporter subscriptions the reset will cancel", () => {
    const message = resetConfirmMessage({ ...PREVIEW, subscriptionsToCancel: ["alpha", "beta"], subscriptionCancelConfigured: true });
    assert.match(message, /2 paid Supporter subscriptions will be CANCELLED at Tebex first \(alpha, beta\)/);
    assert.doesNotMatch(message, /TEBEX_CHECKOUT_API_KEY/);
});

test("the confirmation warns when subscriptions cannot be cancelled automatically", () => {
    const message = resetConfirmMessage({ ...PREVIEW, subscriptionsToCancel: ["alpha"], subscriptionCancelConfigured: false });
    assert.match(message, /1 paid Supporter subscription will be CANCELLED/);
    assert.match(message, /TEBEX_CHECKOUT_API_KEY is not set/);
    assert.match(message, /tebex:orphaned-subscriptions/);
});

test("the confirmation says so when no subscription is affected", () => {
    assert.match(resetConfirmMessage({ ...PREVIEW, subscriptionsToCancel: [] }), /No paid Supporter subscriptions/);
});

test("the done message reports cancelled and uncancelled subscriptions", () => {
    const message = resetDoneMessage({
        ...PREVIEW,
        subscriptionsCancelled: ["alpha"],
        subscriptionsParked: [{ slug: "beta", reason: "unreachable" }],
    });
    assert.match(message, /Cancelled 1 Supporter subscription \(alpha\)/);
    assert.match(message, /1 subscription could NOT be cancelled \(beta: unreachable\)/);
    assert.match(message, /start a new Ranked Season/, "the ranked reminder still ends the message");
    assert.doesNotMatch(resetDoneMessage(PREVIEW), /subscription/, "silent when there were none");
});

test("namespace formatting ranks by size and caps the list", () => {
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`ns${i}`, i]));
    const formatted = formatResetNamespaces(many);
    assert.equal(formatted.split("\n").length, 9, "8 rows plus an overflow line");
    assert.match(formatted, /ns11 — 11/);
    assert.match(formatted, /…and 4 more groups/);
    assert.equal(formatResetNamespaces(undefined), "  (none)");
    assert.equal(formatResetNamespaces({}), "  (none)");
});

test("an incomplete or inconsistent preview cannot reach confirmation", async () => {
    for (const patch of [
        { ok: 1 }, { dryRun: false }, { dryRun: undefined }, { totalKeys: undefined }, { totalKeys: PREVIEW.totalKeys! + 1 },
        { deletedCount: -1 }, { preservedCount: 1.5 }, { wouldDeleteByNamespace: null }, { wouldPreserveByNamespace: {} },
        { wouldDeleteByNamespace: { save: -1, other: PREVIEW.deletedCount! + 1 } },
        { subscriptionsToCancel: undefined }, { subscriptionsToCancel: [42] }, { subscriptionCancelConfigured: undefined },
    ]) {
        const h = harness([{ ok: true, body: { ...PREVIEW, ...patch } }]);
        try { await runServerReset(h.deps(true)); } finally { h.restore(); }
        assert.equal(h.confirmedWith, null, JSON.stringify(patch));
        assert.deepEqual(h.calls, [{ dryRun: true }]);
        assert.match(h.messages.at(-1)!, /preview|confirm/i);
    }
});

test("the preview and reset confirmation belong to the staff screen that started them", async () => {
    for (const stage of ["closed", "preview", "confirm"]) {
        const controller = new AbortController();
        if (stage === "closed") controller.abort();
        const h = harness([{ ok: true, body: PREVIEW }]);
        let confirmed = false;
        const deps = { ...h.deps(true), signal: controller.signal, confirm: async () => {
            confirmed = true;
            controller.abort();
            return true;
        } };
        try {
            const run = runServerReset(deps);
            if (stage === "preview") controller.abort();
            await run;
        } finally { h.restore(); }
        assert.deepEqual(h.calls, stage === "closed" ? [] : [{ dryRun: true }], stage);
        assert.equal(confirmed, stage === "confirm");
    }
});

test("a preview, wrong HTTP status or damaged completion cannot clear the player list or claim a reset", async () => {
    const receipt = { ...PREVIEW, dryRun: false, sessionsRevoked: 125, subscriptionsCancelled: [], subscriptionsParked: [] };
    for (const outcome of [
        { ok: true, body: PREVIEW }, { ok: false, status: 503, body: receipt }, { ok: true, body: { ok: true } },
        { ok: true, body: { ...receipt, sessionsRevoked: -1 } },
        { ok: true, body: { ...receipt, subscriptionsParked: [{}] } }, { ok: true, body: null }, undefined,
    ]) {
        const h = harness([{ ok: true, body: PREVIEW }, ...(outcome ? [outcome] : [])]);
        let cleared = false;
        try { await runServerReset({ ...h.deps(true), onPlayersCleared: () => { cleared = true; } }); } finally { h.restore(); }
        assert.equal(cleared, false);
        assert.deepEqual(h.calls, [{ dryRun: true }, { dryRun: false }]);
        assert.match(h.messages.at(-1)!, /unconfirmed.*audit/i);
        assert.doesNotMatch(h.messages.at(-1)!, /complete/i);
    }
});

test("a local refresh failure after a confirmed reset still reports the outcome", async () => {
    const receipt = { ...PREVIEW, dryRun: false, sessionsRevoked: 125,
        subscriptionsCancelled: [], subscriptionsParked: [{ slug: "marble", reason: "waiting" }] };
    const h = harness([{ ok: true, body: PREVIEW }, { ok: true, body: receipt }]);
    try { await runServerReset({ ...h.deps(true), onPlayersCleared() { throw new Error("view closed"); } }); }
    finally { h.restore(); }
    assert.match(h.messages.at(-1)!, /reset complete.*marble.*refresh/i);
    assert.equal(h.calls.length, 2);
});
