import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchBattleLockWithinDeadline, pullSaveWithinDeadline, RestoreLockUnavailable, SAVE_PULL_DEADLINE_MS, SAVE_PULL_FIRST_ATTEMPT_MS, SAVE_PULL_RETRY_BACKOFF_MS } from "./save-pull";

type Step = { status: number; body?: unknown } | "network-error" | "hang";

/** A fake clock and network: a "hang" lasts until its timeout signal fires. */
function harness(steps: Step[]) {
    let clock = 1_000;
    const calls: { url: string; budget: number; at: number }[] = [];
    const sleeps: number[] = [];
    const signals = new Map<AbortSignal, { controller: AbortController; budget: number }>();
    const timeoutSignal = (ms: number) => {
        const controller = new AbortController();
        signals.set(controller.signal, { controller, budget: ms });
        return controller.signal;
    };
    const fetchImpl = async (url: string, init: RequestInit) => {
        const { controller, budget } = signals.get(init.signal as AbortSignal)!;
        calls.push({ url, budget, at: clock });
        const step = steps.shift() ?? "network-error";
        if (step === "hang") {
            clock += budget;
            controller.abort(new DOMException("timed out", "TimeoutError"));
            throw controller.signal.reason;
        }
        clock += 50;
        if (step === "network-error") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(step.body ?? null), { status: step.status });
    };
    const deps = { fetchImpl, now: () => clock, sleep: async (ms: number) => { sleeps.push(ms); clock += ms; }, timeoutSignal };
    const run = () => pullSaveWithinDeadline<{ ok: string }>("Kaya", deps);
    const lock = () => fetchBattleLockWithinDeadline<{ battleId: string }>("Kaya", deps);
    return { run, lock, calls, sleeps, elapsed: () => clock - 1_000 };
}

test("a healthy pull returns the save on the first attempt", async () => {
    const h = harness([{ status: 200, body: { ok: "yes" } }]);
    assert.deepEqual(await h.run(), { ok: "yes" });
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].url, "/api/save/kaya");
    assert.equal(h.calls[0].budget, SAVE_PULL_FIRST_ATTEMPT_MS);
});

test("a 4xx is authoritative and never retried", async () => {
    const h = harness([{ status: 401 }]);
    assert.equal(await h.run(), null);
    assert.equal(h.calls.length, 1);
});

test("a 5xx or network error retries once after a short backoff", async () => {
    for (const first of [{ status: 503 }, "network-error"] as Step[]) {
        const h = harness([first, { status: 200, body: { ok: "retry" } }]);
        assert.deepEqual(await h.run(), { ok: "retry" });
        assert.equal(h.calls.length, 2);
        assert.deepEqual(h.sleeps, [SAVE_PULL_RETRY_BACKOFF_MS]);
    }
});

test("a hung first attempt is retried at once and still lands inside the restore backstop", async () => {
    const h = harness(["hang", { status: 200, body: { ok: "second" } }]);
    assert.deepEqual(await h.run(), { ok: "second" });
    assert.deepEqual(h.sleeps, [], "no backoff after a timeout");
    assert.equal(h.calls[1].budget, SAVE_PULL_DEADLINE_MS - SAVE_PULL_FIRST_ATTEMPT_MS);
});

test("the battle-lock status gets the same deadline and retry, and a hang fails the restore", async () => {
    const h = harness(["hang", { status: 200, body: { lock: { battleId: "fight-1" } } }]);
    assert.deepEqual(await h.lock(), { battleId: "fight-1" }, "a hung first attempt is retried at once");
    assert.equal(h.calls[0].url, "/api/battle/lock");
    const none = harness([{ status: 200, body: { lock: null } }]);
    assert.equal(await none.lock(), null, "no lock is a definite answer");
    const refused = harness([{ status: 401 }]);
    assert.equal(await refused.lock(), null, "a 4xx is authoritative, as before");
    const down = harness(["hang", "hang"]);
    await assert.rejects(down.lock(), RestoreLockUnavailable, "an unreadable lock must not read as no lock");
    assert.ok(down.elapsed() <= SAVE_PULL_DEADLINE_MS);
});

test("two hung attempts give up before the 12 s restore backstop", async () => {
    const h = harness(["hang", "hang"]);
    assert.equal(await h.run(), null);
    assert.equal(h.calls.length, 2);
    assert.ok(h.elapsed() <= SAVE_PULL_DEADLINE_MS, `took ${h.elapsed()} ms`);
    assert.ok(SAVE_PULL_DEADLINE_MS < 12_000);
});
