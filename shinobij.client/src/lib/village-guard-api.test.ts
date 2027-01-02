import assert from "node:assert/strict";
import { test } from "node:test";
import { askVillageGuardPost, fetchVillageGuards, notifyVillageGuard } from "./village-guard-api";

const BODY = { attackerCharacter: { name: "Caius" }, village: "Frostfang Village", guardName: "Dopey" };
const answering = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test("only a guard the server names starts a duel", async () => {
    const guard = { name: "Dopey" };
    assert.deepEqual(await askVillageGuardPost(BODY, answering(200, { pvp: true, guardCharacter: guard })), { kind: "duel", guard });
});

test("every other answer is the garrison, including a guard whose save is missing", async () => {
    for (const body of [{ noGuard: true }, { pvp: false, guardName: "Dopey", guardLevel: 40 }, {}]) {
        assert.deepEqual(await askVillageGuardPost(BODY, answering(200, body)), { kind: "garrison" }, JSON.stringify(body));
    }
});

test("a refusal keeps the server's reason and starts nothing", async () => {
    assert.deepEqual(await askVillageGuardPost(BODY, answering(429, { error: "Too many raids." })),
        { kind: "refused", message: "Too many raids." });
});

test("a lost or unreadable reply is a refusal, never a free garrison fight", async () => {
    const lost = (async () => { throw new Error("offline"); }) as typeof fetch;
    const garbled = (async () => new Response("<html>", { status: 502 })) as typeof fetch;
    for (const fetchFn of [lost, garbled]) {
        assert.equal((await askVillageGuardPost(BODY, fetchFn)).kind, "refused");
    }
});


test("a broken success response must not silently start a garrison fight", async () => {
    for (const fetchFn of [
        async () => new Response("<html>unavailable</html>", { status: 200 }),
        ...[[], true, { ok: false }, { error: "No details" }, { pvp: 1 }, { noGuard: false },
            { pvp: true }, { pvp: true, guardCharacter: { name: "  " } },
            { pvp: true, guardName: "Dopey", guardCharacter: { name: "Someone else" } },
            { pvp: true, noGuard: true, guardCharacter: { name: "Dopey" } },
        ].map(body => answering(200, body)),
    ]) assert.equal((await askVillageGuardPost(BODY, fetchFn)).kind, "refused");
});


test("the lookup sends only the raider name and supports a different reachable guard", async () => {
    let posted = "";
    const post = await askVillageGuardPost({ ...BODY, attackerCharacter: { name: "Caius", history: "x".repeat(300_000) } }, async (_, init) => {
        posted = String(init?.body);
        return new Response(JSON.stringify({ pvp: true, guardName: "Stone Reed", guardCharacter: { name: "Stone Reed" } }));
    });
    assert.equal(post.kind, "duel");
    assert.deepEqual(JSON.parse(posted), BODY);
});

test("a stale visit or an interrupted wait never posts a live guard notice", async () => {
    const controller = new AbortController();
    const scope = { signal: controller.signal, isCurrent: () => true };
    let calls = 0;
    const send = async () => { calls++; return new Response("{}"); };
    const notice = { ...BODY, battleId: "post-guard-round" };
    assert.equal(await notifyVillageGuard(notice, 0, { ...scope, isCurrent: () => false }, send), false);
    const pending = notifyVillageGuard(notice, performance.now(), scope, send);
    controller.abort();
    assert.equal(await pending, false);
    assert.equal(calls, 0);
});

test("a guard notice needs a matching receipt and a current session", async () => {
    let current = true;
    const scope = { signal: new AbortController().signal, isCurrent: () => current };
    const selectedAt = performance.now() - 3500;
    const notice = { ...BODY, battleId: "post-guard-round" };
    const confirm = async (name: string, stillCurrent = true) => notifyVillageGuard(notice, selectedAt, scope, async (_, init) => {
        assert.deepEqual(JSON.parse(String(init?.body)), notice);
        current = stillCurrent;
        return new Response(JSON.stringify({ pvp: true, guardCharacter: { name } }));
    });
    assert.equal(await confirm("Wrong Guard"), false);
    assert.equal(await confirm("Dopey"), true);
    assert.equal(await confirm("Dopey", false), false);
});


test("the roster only displays valid guards of this village and ignores stale replies", async t => {
    const controller = new AbortController();
    const guard = { name: "Stone Reed", village: BODY.village, level: 34 };
    let list: unknown = [null, [], {}, guard, { ...guard, name: "   " }, { ...guard, level: "1" },
        { ...guard, village: "Another Village" }, { ...guard, name: "Rain", defenseBonusPercent: "2" }];
    let cancel = false;
    t.mock.method(globalThis, "fetch", async () => {
        if (cancel) controller.abort();
        return Response.json(list);
    });
    const roster = () => fetchVillageGuards(BODY.village, controller.signal);
    assert.deepEqual(await roster(), [guard]);
    for (list of [{ error: "Retry" }, "closed", null]) assert.deepEqual(await roster(), []);
    list = [guard];
    cancel = true;
    assert.deepEqual(await roster(), []);
});

test("a fresh guard selection can omit a roster hint and cannot return the raider", async () => {
    const body = { attackerCharacter: BODY.attackerCharacter, village: BODY.village };
    const result = await askVillageGuardPost(body, async (_, init) => {
        assert.deepEqual(JSON.parse(String(init?.body)), body);
        return Response.json({ pvp: true, guardCharacter: { name: "Reed" } });
    });
    assert.deepEqual(result, { kind: "duel", guard: { name: "Reed" } });
    for (const name of ["Caius", " caius "]) {
        const post = await askVillageGuardPost(body, answering(200, { pvp: true, guardCharacter: { name } }));
        assert.equal(post.kind, "refused");
    }
});
