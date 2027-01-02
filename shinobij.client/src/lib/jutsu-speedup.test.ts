import assert from "node:assert/strict";
import test from "node:test";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { requestJutsuSpeedup } from "./jutsu-speedup";
import { isJutsuLesson } from "./jutsu-ryo-api";

const lesson = {
    serverToken: "start", jutsuId: "mist", label: "Mist", fromLevel: 1, toLevel: 2, ryoCost: 3000,
    startedAt: 120000, endsAt: 720000,
    next: { serverToken: "queued", jutsuId: "river", label: "River", fromLevel: 1, toLevel: 2, ryoCost: 3000, durationMs: 600000 },
};
const receipt = {
    ok: true, newEndsAt: 420000, character: { name: "Cedar", honorSeals: 31 }, _saveVersion: 47,
    activeJutsuTraining: { ...lesson, endsAt: 420000 },
    minutesReduced: 5, sealsRequested: 1, sealsSpent: 1, honorSealsRemaining: 31,
};

test("only a complete lesson and queue can replace the local training timer", () => {
    assert.equal(isJutsuLesson(lesson), true);
    assert.equal(isJutsuLesson({ ...lesson, serverToken: undefined, next: null }), true);
    for (const invalid of [null, {}, { ...lesson, endsAt: 2 }, { ...lesson, toLevel: 6 },
        { ...lesson, next: { ...lesson.next, durationMs: 0 } }, { ...lesson, next: { ...lesson.next, currency: "honorSeals" } }]) {
        assert.equal(isJutsuLesson(invalid), false);
    }
});

test("a paid speedup posts the lesson once and checks the complete committed balance, timer and owner", async t => {
    const requests: unknown[] = [];
    let patch: Record<string, unknown> = {};
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        assert.ok(init.signal);
        assert.equal(url, "/api/jutsu/speedup");
        requests.push(JSON.parse(String(init.body)));
        return Response.json({ ...receipt, ...patch });
    });
    const send = () => requestJutsuSpeedup("Cedar", lesson, 1);
    assert.deepEqual(await send(), receipt);
    assert.deepEqual(requests, [{ playerName: "Cedar", serverToken: "start", jutsuId: "mist", expectedEndsAt: 720000, seals: 1 }]);
    const bad = [
        { ok: false }, { character: { name: "Elm", honorSeals: 31 } }, { _saveVersion: 0 },
        { activeJutsuTraining: null }, { activeJutsuTraining: { ...receipt.activeJutsuTraining, serverToken: "later" } },
        { honorSealsRemaining: undefined }, { honorSealsRemaining: 30 }, { newEndsAt: 620000 },
        { sealsSpent: 2 }, { minutesReduced: 0 }, { sealsRequested: 2 },
    ];
    for (patch of bad) assert.deepEqual(await send(), { ok: false, error: AMBIGUOUS_ACTION_MESSAGE, status: 0 });
    assert.equal(requests.length, 1 + bad.length);
});

test("weekly finishes, throttling and uncertain writes keep their own outcomes", async t => {
    let count = 0;
    let status = 200;
    const free = { ...receipt, free: true, sealsSpent: 0, freeResetsAt: 7200000 };
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        count++;
        const body = JSON.parse(String(init.body));
        assert.equal(body.free, true);
        assert.equal(Object.hasOwn(body, "seals"), false);
        if (!status) throw new Error("offline");
        return Response.json(status === 200 ? free : { error: "Please wait.", retryAfterMs: 6000 }, { status });
    });
    const finish = () => requestJutsuSpeedup("Cedar", lesson, "free");
    assert.deepEqual(await finish(), free);
    status = 429;
    assert.deepEqual(await finish(), { ok: false, status, error: "Please wait.", retryAfterMs: 6000 });
    for (status of [503, 0]) assert.deepEqual(await finish(), { ok: false, error: AMBIGUOUS_ACTION_MESSAGE, status: 0 });
    assert.equal(count, 4);
});
