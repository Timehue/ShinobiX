import assert from "node:assert/strict";
import { test } from "node:test";
import {
    findAccounts, moderationLists, openReports, resolvePlayerReport, reviewPlayer, submitModeration, villageMessages,
} from "./moderation-client";

const password = "qa-review-staff";
process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";
process.env.ADMIN_PASSWORD = password;

test("staff reads and acknowledgements round trip through the isolated moderation and report handlers", async t => {
    const { kv } = await import("../../../api/_storage");
    const service = await import("../../../api/admin/moderation");
    const report = (await import("../../../api/report")).default;
    const { villageChatKey } = await import("../../../api/village/_chat-key");
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        const handler = url === "/api/report" ? report : service.default;
        assert.ok(url === "/api/report" || url === "/api/admin/moderation");
        const request = {
            method: init.method, headers: init.headers, body: init.body ? JSON.parse(String(init.body)) : {},
            socket: { remoteAddress: "127.0.0.98" }, query: {},
        };
        let code = 200;
        let body;
        const res = {
            setHeader() { return res; }, status(n: number) { code = n; return res; },
            json(value: unknown) { body = value; return res; }, end() { return res; },
        };
        await handler(request as never, res as never);
        return Response.json(body, { status: code });
    });
    const ip = "192.0.2.42", fp = "ab".repeat(16), village = "Frostfang Village";
    for (const player of ["Blue Wren", "Lark"]) {
        await service.recordClientIp(player, ip);
        await service.recordClientFingerprint(player, fp);
    }
    await kv.set("save:bluewren", { character: { level: 7, village, ryo: 152 } });
    const read = () => reviewPlayer(password, "Blue Wren");
    const { lookup, snapshot } = await read();
    assert.equal(lookup.target, "bluewren");
    assert.equal(snapshot.snapshot?.ryo, 152);
    assert.deepEqual(lookup.linkedByBoth, ["lark"]);
    assert.equal((await reviewPlayer(password, "Lark")).snapshot.exists, false);
    assert.ok((await findAccounts(password, "ip", ip)).names.includes("bluewren"));
    assert.ok((await findAccounts(password, "fp", fp.toUpperCase())).names.includes("lark"));
    const line = { author: "Lark", ts: 222, text: "Gather at the gate." };
    await kv.set(villageChatKey(village), [line]);
    assert.deepEqual(await villageMessages(password, village), [line]);
    await submitModeration(password, "delete-chat-message", { village, ...line });
    assert.deepEqual(await villageMessages(password, village), []);
    await submitModeration(password, "silence", { target: "Blue Wren", days: 1, reason: "Review" });
    assert.equal((await read()).snapshot.silence?.reason, "Review");
    assert.equal((await moderationLists(password)).silences[0].name, "bluewren");
    await submitModeration(password, "unsilence", { target: "Blue Wren" });
    const lists = await moderationLists(password);
    assert.equal(lists.silences.length, 0);
    assert.equal(lists.paymentReversalsUnavailable, undefined);
    assert.deepEqual(lists.paymentReversals, []);
    const scan = kv.keys;
    t.mock.method(kv, "keys", async (pattern: string) => {
        if (pattern.startsWith("tebex:reversal:")) throw new Error("Simulated ledger outage");
        return scan(pattern);
    });
    const partial = await moderationLists(password);
    assert.equal(partial.paymentReversalsUnavailable, true);
    assert.ok(partial.audit.some(row => row.action === "unsilence"));
    const entry = { id: "report-1", reporter: "Lark", targetName: "Blue Wren", targetType: "player", category: "other", createdAt: 1 };
    await kv.hset("reports:queue", { [entry.id]: entry });
    assert.deepEqual(await openReports(password), [entry]);
    await resolvePlayerReport(password, entry.id);
    assert.deepEqual(await openReports(password), []);
});

test("stale, malformed and incomplete staff replies never enable unrelated actions", async t => {
    let response: unknown;
    const lookup = { target: "wren", linkedByIp: [], linkedByFp: [], linkedByBoth: [], perIp: [], perFp: [] };
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        const kind = init.body && JSON.parse(String(init.body)).kind;
        return Response.json(kind === "lookup" ? lookup : response);
    });
    response = { target: "lark", exists: false };
    await assert.rejects(reviewPlayer(password, "Wren"), /mismatched/);
    response = { target: "wren", exists: true, snapshot: {} };
    await assert.rejects(reviewPlayer(password, "Wren"), /incomplete/);
    response = { ip: "192.0.2.50", names: [] };
    await assert.rejects(findAccounts(password, "ip", "192.0.2.10"), /mismatched/);
    response = { village: "other", messages: [] };
    await assert.rejects(villageMessages(password, "Frostfang Village"), /mismatched/);
    for (response of [null, {}, { ok: false }, { ok: true, error: "busy" }]) {
        await assert.rejects(openReports(password));
        await assert.rejects(moderationLists(password));
        await assert.rejects(resolvePlayerReport(password, "case"));
        await assert.rejects(submitModeration(password, "kick", { target: "wren" }));
    }
    response = { ok: true, releaseFailures: ["seat"] };
    assert.equal((await submitModeration(password, "ban", { target: "wren", days: "permanent" })).releaseIncomplete, true);
});
