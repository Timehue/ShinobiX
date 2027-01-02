import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { loadGuestSession, rememberGuestSession, signupRequestBody } from "./guest-play";
import { rememberAccountToken } from "./player-accounts";
import { beginSessionLoad } from "./session-load-authority";
import { continueRememberedPlayer, fetchPlayerSave, SESSION_ENDED_MESSAGE } from "./player-login";

function guestPicker(t: TestContext) {
    const data = new Map<string, string>();
    const messages: string[] = [];
    const entries: string[] = [];
    const generation = { current: 0 };
    for (const [key, value] of Object.entries({
        localStorage: {
            getItem: (k: string) => data.get(k) ?? null,
            setItem: (k: string, v: string) => data.set(k, v),
            removeItem: (k: string) => data.delete(k),
        },
        alert: (message: string) => messages.push(message),
    })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, key, previous);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    const enter = async (name: string, token?: string) => {
        beginSessionLoad(generation, name);
        entries.push(name + "/" + token);
        return token === "revoked" ? "expired" as const : "ok" as const;
    };
    rememberGuestSession({ name: "Rain", resume: "first" });
    rememberGuestSession({ name: "Leaf", resume: "second" });
    return { entries, messages, generation, pick: (name: string) => continueRememberedPlayer(name, enter, generation) };
}

test("registration sends only the chosen sign-in method for the requested name", () => {
    assert.deepEqual(signupRequestBody(" Rain ", { mode: "guest" }), { name: "rain", action: "guest" });
    assert.deepEqual(signupRequestBody(" Rain ", { mode: "password", password: "example" }),
        { name: "rain", action: "register", password: "example" });
    assert.deepEqual(signupRequestBody(" Rain ", { mode: "google", signupTicket: "ticket", nonce: "once" }),
        { name: "rain", action: "register-google", signupTicket: "ticket", nonce: "once" });
});

const ok = (name: string) => Response.json({ ok: true, name, token: "fresh" });

test("a late guest reply cannot switch back after another remembered character was selected", async t => {
    const picker = guestPicker(t);
    const slow = Promise.withResolvers<Response>();
    const fetch = t.mock.method(globalThis, "fetch", () => slow.promise);
    const first = picker.pick("Rain");
    fetch.mock.mockImplementation(async () => ok("leaf"));
    await picker.pick("Leaf");
    slow.resolve(ok("rain"));
    await first;
    assert.deepEqual(picker.entries, ["leaf/fresh"]);
    assert.deepEqual(picker.messages, []);
});

test("a late guest expiry cannot clear a replacement or interrupt a new login", async t => {
    const picker = guestPicker(t);
    const slow = Promise.withResolvers<Response>();
    t.mock.method(globalThis, "fetch", () => slow.promise);
    const first = picker.pick("rain");
    beginSessionLoad(picker.generation, "rain");
    rememberGuestSession({ name: "Rain", resume: "replacement" });
    slow.resolve(new Response(null, { status: 410 }));
    await first;
    assert.equal(loadGuestSession("Rain")?.resume, "replacement");
    assert.deepEqual(picker.entries, []);
    assert.deepEqual(picker.messages, []);
});

test("failed guest recovery keeps the guest and distinguishes retry from expiry", async t => {
    const picker = guestPicker(t);
    const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
    await picker.pick("rain");
    assert.match(picker.messages[0], /try again/i);
    assert.equal(loadGuestSession("rain")?.resume, "first");
    fetch.mock.mockImplementation(async () => new Response(null, { status: 410 }));
    await picker.pick("rain");
    assert.equal(picker.messages[1], SESSION_ENDED_MESSAGE);
    assert.equal(loadGuestSession("rain"), null);
    assert.equal(loadGuestSession("leaf")?.resume, "second");
});

test("guest recovery requires confirmation for the selected character", async t => {
    const picker = guestPicker(t);
    const replies = [ok("leaf"), Response.json({ ok: false, name: "rain" }), Response.json({ ok: true, name: "rain" })];
    t.mock.method(globalThis, "fetch", async () => replies.shift()!);
    for (let attempt = 0; attempt < 3; attempt++) await picker.pick("rain");
    assert.deepEqual(picker.entries, []);
    assert.equal(loadGuestSession("rain")?.resume, "first");
});

test("revoked remembered access can fall back to the matching guest while valid access skips recovery", async t => {
    const picker = guestPicker(t);
    rememberAccountToken("rain", "revoked");
    rememberAccountToken("leaf", "active");
    const fetch = t.mock.method(globalThis, "fetch", async () => ok("rain"));
    await picker.pick("rain");
    await picker.pick("leaf");
    assert.deepEqual(picker.entries, ["rain/revoked", "rain/fresh", "leaf/active"]);
    assert.deepEqual(picker.messages, []);
    assert.equal(fetch.mock.callCount(), 1);
});

test("a foreign save retries once and returns only the matching snapshot, still readable", async t => {
    const replies = ["leaf", "rain"];
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ character: { name: replies.shift() } }));
    const save = await fetchPlayerSave("Rain", () => true);
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(await save?.json(), { character: { name: "rain" } });
});

test("save recovery stops on a definitive response or a superseding selection", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
    assert.equal((await fetchPlayerSave("rain", () => true))?.status, 404);
    let current = true;
    fetch.mock.mockImplementation(async () => { current = false; return ok("rain"); });
    assert.equal(await fetchPlayerSave("rain", () => current), null);
    assert.equal(await fetchPlayerSave("rain", () => current), null);
    assert.equal(fetch.mock.callCount(), 2);
});
