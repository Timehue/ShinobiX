import { test } from "node:test";
import assert from "node:assert/strict";
import { FORGOT_PASSWORD_HINT, releaseIncompleteRegistration, saveLoadFailure, verifyPlayerCredentials } from "./player-login";

// A save pull can fail three ways and they need three different answers. The
// bug this pins: 401 (the session token expired) was falling into the same
// branch as everything else and telling the player "No save found for that
// name. Check spelling or create a new character." — advice that, followed,
// would have had them abandon a character that was never in any danger.

test("401 and 403 are the credential dying, not the save", () => {
    assert.equal(saveLoadFailure(401), "expired");
    assert.equal(saveLoadFailure(403), "expired");
});

test("404 is the only status that means the save is really gone", () => {
    assert.equal(saveLoadFailure(404), "no-save");
});

test("server-side failures never claim anything about the save", () => {
    for (const status of [500, 502, 503, 429, 413]) {
        assert.equal(saveLoadFailure(status), "unreachable", `status ${status}`);
    }
});

// A wrong password answers 200 { ok: false }. Before 2026-11-04 every other
// refusal (a 500, a second 503 during maintenance) also told the player their
// name or password was wrong, and some of them went off to reset it.
async function verifyAgainst(status: number, body: unknown) {
    const real = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return new Response(JSON.stringify(body), { status }); }) as typeof fetch;
    try { return { verdict: await verifyPlayerCredentials("kaze", "pw", () => true), calls }; }
    finally { globalThis.fetch = real; }
}

test("a wrong password still gets the password hint", async () => {
    const { verdict } = await verifyAgainst(200, { ok: false });
    assert.deepEqual(verdict, { status: "rejected", message: FORGOT_PASSWORD_HINT });
});

test("a server failure is not reported as a wrong password", async () => {
    const { verdict } = await verifyAgainst(500, {});
    assert.equal(verdict.status, "rejected");
    assert.notEqual((verdict as { message: string }).message, FORGOT_PASSWORD_HINT);
});

test("maintenance is named after one retry instead of blaming the connection", async () => {
    const error = "Shinobi Journey is down for maintenance. Please try again in a few minutes.";
    const { verdict, calls } = await verifyAgainst(503, { ok: false, code: "maintenance_mode", error });
    assert.equal(calls, 2);
    assert.deepEqual(verdict, { status: "rejected", message: error });
});

test("malformed successful replies never become credentials or wrong-password advice", async () => {
    for (const body of [null, {}, { ok: "yes" }, { ok: true, name: [] }, { ok: true, token: " " },
        { ok: true, token: {} }, { ok: true, name: "" }, { ok: true, error: "refused" }]) {
        const { verdict } = await verifyAgainst(200, body);
        assert.equal(verdict.status, "rejected");
        if (verdict.status === "rejected") assert.notEqual(verdict.message, FORGOT_PASSWORD_HINT);
    }
    const renamed = await verifyAgainst(200, { ok: true, token: "token", name: "oldname" });
    assert.deepEqual(renamed.verdict, { status: "ok", name: "oldname", token: "token" });
    const local = await verifyAgainst(200, { ok: true, name: "kaze" });
    assert.equal(local.verdict.status, "ok");
});

test("only a confirmed release makes an incomplete registration reusable", async t => {
    let response: Response | null = null;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        assert.equal(url, "/api/player-auth");
        assert.ok(init.signal instanceof AbortSignal);
        assert.deepEqual(JSON.parse(String(init.body)), { action: "delete", name: "rain" });
        if (!response) throw new Error("offline");
        return response;
    });
    for (response of [null, Response.json({ ok: true }, { status: 409 }), Response.json({}),
        Response.json({ ok: false }), new Response("unavailable"), Response.json({ ok: true, error: "busy" })]) {
        assert.equal(await releaseIncompleteRegistration("Rain"), false);
    }
    response = Response.json({ ok: true });
    assert.equal(await releaseIncompleteRegistration("Rain"), true);
});


test("password sign-in accepts a verified reply with no issued session token", async () => {
    for (const body of [{ ok: true }, { ok: true, token: null }]) {
        const { verdict } = await verifyAgainst(200, body);
        assert.deepEqual(verdict, { status: "ok", token: undefined });
    }
    const passwordless = await verifyAgainst(200, { ok: false, passwordless: true, google: true });
    assert.equal(passwordless.verdict.status, "passwordless");
    const badPassword = await verifyAgainst(200, { ok: false, token: null });
    assert.deepEqual(badPassword.verdict, { status: "rejected", message: FORGOT_PASSWORD_HINT });
    const limited = await verifyAgainst(429, { ok: false });
    assert.equal(limited.verdict.status, "rejected");
    if (limited.verdict.status === "rejected") assert.notEqual(limited.verdict.message, FORGOT_PASSWORD_HINT);
});
