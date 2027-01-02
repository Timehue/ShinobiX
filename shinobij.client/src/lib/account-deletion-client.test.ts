import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { confirmedDeletionStatus } from "./account-deletion-client";
import { setActivePlayer } from "../authFetch";
import { deleteServerAccount } from "./mission-combat-claim";

const realFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = realFetch;
});

type RecordedCall = { url: string; init: RequestInit };

function installSuccessfulFetch(calls: RecordedCall[]): void {
    globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
        calls.push({ url: String(input), init });
        return new Response(null, { status: 204 });
    }) as typeof fetch;
}

test("passwordless deletion leaves authentication to the active session token", { concurrency: false }, async () => {
    const calls: RecordedCall[] = [];
    installSuccessfulFetch(calls);

    assert.deepEqual(await deleteServerAccount("GoogleOnly"), { ok: true });
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url, "/api/save/googleonly");
    assert.equal(calls[1]?.url, "/api/player-auth");
    assert.equal(new Headers(calls[0]?.init.headers).has("x-player-password"), false);
    assert.equal(new Headers(calls[1]?.init.headers).has("x-player-password"), false);
    assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), { action: "delete", name: "googleonly" });
});

test("password accounts send the password to both deletion endpoints", { concurrency: false }, async () => {
    const calls: RecordedCall[] = [];
    installSuccessfulFetch(calls);

    assert.deepEqual(await deleteServerAccount("PasswordUser", "StrongPass1"), { ok: true });
    assert.equal(new Headers(calls[0]?.init.headers).get("x-player-password"), "StrongPass1");
    assert.equal(new Headers(calls[1]?.init.headers).get("x-player-password"), "StrongPass1");
    assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), {
        action: "delete",
        name: "passworduser",
        password: "StrongPass1",
    });
});

test("auth deletion cannot race ahead of save deletion", { concurrency: false }, async () => {
    const calls: RecordedCall[] = [];
    let releaseSave!: () => void;
    const saveFinished = new Promise<void>((resolve) => { releaseSave = resolve; });
    globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
        calls.push({ url: String(input), init });
        if (calls.length === 1) await saveFinished;
        return new Response(null, { status: 204 });
    }) as typeof fetch;

    const deletion = deleteServerAccount("TokenUser");
    await Promise.resolve();
    assert.deepEqual(calls.map((call) => call.url), ["/api/save/tokenuser"]);
    releaseSave();
    assert.deepEqual(await deletion, { ok: true });
    assert.deepEqual(calls.map((call) => call.url), ["/api/save/tokenuser", "/api/player-auth"]);
});

test("the profile flow only prompts when the server reports a password", () => {
    const flow = readFileSync(new URL("./account-deletion-flow.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

    assert.match(app, /await requestAccountDeletion\(character\.name, accountName\)/);
    assert.match(flow, /await refreshAccountStatus\(\)/);
    assert.match(flow, /accountStatus\.name !== accountKey\(accountName\)/);
    assert.match(flow, /if \(accountStatus\.hasPassword\) \{[\s\S]*gamePasswordPrompt\(/);
    assert.match(flow, /let password = "";/, "passwordless accounts must reach token-backed deletion without a fabricated password");
});

test("interrupted or unconfirmed deletion keeps the local session intact", async () => {
    const calls: string[] = [];
    let result: () => Response;
    globalThis.fetch = async url => {
        calls.push(String(url));
        return result();
    };
    for (result of [
        () => Response.json({ ok: false, error: "retry" }),
        () => Response.json({}),
        () => new Response("unavailable"),
        () => new Response("missing", { status: 404 }),
    ]) {
        calls.length = 0;
        assert.deepEqual(await deleteServerAccount("Kaya"), { ok: false, reason: "server" });
        assert.deepEqual(calls, ["/api/save/kaya"]);
    }
    let save = true;
    const bounded: boolean[] = [];
    globalThis.fetch = async (_url, init) => {
        bounded.push(init?.signal instanceof AbortSignal);
        if (save) {
            save = false;
            return Response.json({ ok: true });
        }
        return Response.json({ ok: false });
    };
    assert.deepEqual(await deleteServerAccount("Kaya"), { ok: false, reason: "server" });
    assert.deepEqual(bounded, [true, true]);
});

test("a previous sign-in cannot continue past a late deletion response", async () => {
    const calls: string[] = [];
    globalThis.fetch = async url => {
        calls.push(String(url));
        setActivePlayer(null);
        return Response.json({ ok: true });
    };
    assert.equal((await deleteServerAccount("Kaya")).ok, false);
    assert.deepEqual(calls, ["/api/save/kaya"]);
});

test("deletion status must match the player, requested operation and server clock", () => {
    const start = 1_800_000_000_000;
    const idle = { ok: true, name: "kaya", serverNow: start, requestedAt: null, availableAt: null, ready: false };
    const waiting = { ...idle, requestedAt: start, availableAt: start + 86_400_000 };
    const ready = { ...waiting, serverNow: waiting.availableAt, ready: true };
    assert.equal(confirmedDeletionStatus(idle, "Kaya", "cancel"), true);
    assert.equal(confirmedDeletionStatus(waiting, "Kaya", "request"), true);
    assert.equal(confirmedDeletionStatus(ready, "Kaya"), true);
    assert.equal(confirmedDeletionStatus(ready, "Rill"), false);
    // The server names the account by slug, so a name with a space still matches.
    assert.equal(confirmedDeletionStatus({ ...ready, name: "darkwolf" }, "Dark Wolf"), true);
    assert.equal(confirmedDeletionStatus({ ...ready, name: "darkwolf" }, "Dark Fox"), false);
    assert.equal(confirmedDeletionStatus(idle, "Kaya", "request"), false);
    assert.equal(confirmedDeletionStatus(waiting, "Kaya", "cancel"), false);
    for (const invalid of [null, {}, { ...waiting, ready: true }, { ...ready, ready: false },
        { ...waiting, availableAt: start + 1000 }, { ...ready, availableAt: "yesterday" },
        { ...idle, ready: true }, { ...waiting, serverNow: NaN }, { ...ready, error: "offline" }]) {
        assert.equal(confirmedDeletionStatus(invalid, "Kaya"), false);
    }
});
