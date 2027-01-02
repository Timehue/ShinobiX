import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { setActivePlayer } from "../authFetch";
import { claimGoogleSignIn, finishGoogleRedirect, googleStartBody, readGoogleRedirect, startGoogleSignIn } from "./google-signin";

/*
 * The ticket the OAuth callback hands back is credential-shaped: whoever holds
 * it (with the right nonce) can trade it for a session token. It arrives in the
 * URL because a top-level redirect has nowhere else to put it, which makes
 * getting it back OUT of the URL the load-bearing behaviour here — otherwise it
 * persists in history, in the referrer of the next request, and in any
 * diagnostics that record the current location.
 */

type ReplaceCall = { url: string };

let replaced: ReplaceCall[] = [];

function installWindow(url: string) {
    const parsed = new URL(url);
    replaced = [];
    (globalThis as { window?: unknown }).window = {
        location: { search: parsed.search, pathname: parsed.pathname, hash: parsed.hash },
        history: {
            replaceState: (_state: unknown, _title: string, next: string) => {
                replaced.push({ url: next });
                const resolved = new URL(next, parsed.origin);
                (globalThis as { window?: { location: Record<string, string> } }).window!.location.search = resolved.search;
            },
        },
    };
}

beforeEach(() => { replaced = []; });
afterEach(() => { delete (globalThis as { window?: unknown }).window; });

describe("readGoogleRedirect", () => {
    it("returns nothing when the URL carries no sign-in result", () => {
        installWindow("https://shinobijourney.com/?utm=x");
        assert.equal(readGoogleRedirect(), null);
        assert.deepEqual(replaced, [], "an unrelated URL must be left exactly as it is");
    });

    it("reads the outcome and ticket, then strips both from the URL", () => {
        installWindow("https://shinobijourney.com/?gauth=ok&gticket=abc123");
        const result = readGoogleRedirect();
        assert.deepEqual(result, { outcome: "ok", ticket: "abc123" });
        assert.equal(replaced.length, 1, "the URL must be rewritten immediately");
        assert.equal(replaced[0].url, "/", "no query string should survive");
        assert.ok(!replaced[0].url.includes("abc123"), "the ticket must not remain in the address bar");
    });

    it("keeps unrelated query parameters and the hash route intact", () => {
        installWindow("https://shinobijourney.com/?ref=discord&gauth=signup&gticket=t1#/village");
        const result = readGoogleRedirect();
        assert.equal(result?.outcome, "signup");
        assert.equal(replaced[0].url, "/?ref=discord#/village");
    });

    it("reports a failure outcome that carries no ticket", () => {
        installWindow("https://shinobijourney.com/?gauth=taken");
        assert.deepEqual(readGoogleRedirect(), { outcome: "taken", ticket: "" });
        assert.equal(replaced[0].url, "/");
    });

    it("consumes the result exactly once", () => {
        installWindow("https://shinobijourney.com/?gauth=ok&gticket=abc123");
        assert.ok(readGoogleRedirect());
        // The strip updated window.location.search, so a second read — a React
        // remount, say — must not re-run a sign-in that already happened.
        assert.equal(readGoogleRedirect(), null);
    });

    it("keeps the Android shell's launch parameters when it strips the result", () => {
        // The Flutter shell returns sign-ins as /?gauth…&gticket…&playNative=1&playReview=0,
        // and the review prompt reads playNative later in the session.
        installWindow("https://shinobijourney.com/?gauth=ok&gticket=abc123&playNative=1&playReview=0");
        readGoogleRedirect();
        assert.equal(replaced[0].url, "/?playNative=1&playReview=0");
    });

    it("survives a history API that refuses to rewrite", () => {
        installWindow("https://shinobijourney.com/?gauth=ok&gticket=abc123");
        (globalThis as { window: { history: { replaceState: () => void } } }).window.history.replaceState = () => {
            throw new Error("replaceState blocked");
        };
        // Failing to tidy the URL must not cost the player their sign-in.
        assert.deepEqual(readGoogleRedirect(), { outcome: "ok", ticket: "abc123" });
    });
});

describe("googleStartBody", () => {
    function withUserAgent(userAgent: string, run: () => void) {
        const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent } });
        try { run(); } finally {
            if (original) Object.defineProperty(globalThis, "navigator", original);
            else Reflect.deleteProperty(globalThis, "navigator");
        }
    }

    it("sends only the nonce and mode from a normal browser", () => {
        withUserAgent("Mozilla/5.0 (Linux; Android 16) Chrome/150.0.0.0 Mobile Safari/537.36", () => {
            assert.deepEqual(googleStartBody("n".repeat(48), "login"), { nonce: "n".repeat(48), mode: "login" });
        });
    });

    it("asks for the app return only inside the Flutter shell", () => {
        withUserAgent("Mozilla/5.0 (Linux; Android 16; wv) Chrome/150.0.0.0 Mobile Safari/537.36 ShinobiJourneyApp/1", () => {
            assert.deepEqual(googleStartBody("n".repeat(48), "link"), { nonce: "n".repeat(48), mode: "link", client: "android-app" });
        });
    });
});

describe("returning to this tab", () => {
    const nonceKey = "shinobix:googleNonce";
    const data = new Map<string, string>();
    const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    beforeEach(() => {
        data.clear();
        data.set(nonceKey, "same-tab");
        Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
            getItem: (key: string) => data.get(key) ?? null,
            setItem: (key: string, value: string) => data.set(key, value),
            removeItem: (key: string) => data.delete(key),
        } });
    });
    afterEach(() => {
        if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
        else Reflect.deleteProperty(globalThis, "sessionStorage");
    });

    it("stays in the tab if the browser cannot save the state needed to return", async t => {
        const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, url: "/unexpected" }));
        t.mock.method(sessionStorage, "setItem", () => { throw new Error("storage blocked"); });
        assert.match(String(await startGoogleSignIn()), /session storage/i);
        assert.equal(fetch.mock.callCount(), 0);
    });

    it("a late sign-in start cannot redirect the tab after another attempt", async t => {
        installWindow("https://shinobijourney.com/");
        t.mock.method(globalThis, "fetch", async () => {
            data.set(nonceKey, "other-tab-attempt");
            return Response.json({ ok: true, url: "/previous" });
        });
        assert.match(String(await startGoogleSignIn()), /another sign-in/i);
        assert.equal(data.get(nonceKey), "other-tab-attempt");
        assert.notEqual(window.location.href, "/previous");
    });

    it("leaves a replacement login in place when an earlier link request finishes", async t => {
        installWindow("https://example.invalid/");
        setActivePlayer("Kaya");
        t.mock.method(globalThis, "fetch", async () => {
            setActivePlayer(null);
            setActivePlayer("Kaya");
            return Response.json({ ok: true, url: "/outdated" });
        });
        assert.match(String(await startGoogleSignIn("link")), /session changed/i);
        assert.equal(data.has(nonceKey), false);
        assert.notEqual(window.location.href, "/outdated");
        setActivePlayer(null);
    });

    it("shares one pending claim across effect replacement and delivers it to the active listener only", async t => {
        const redirect = { outcome: "ok" as const, ticket: "same-return" };
        const answer = Promise.withResolvers<Response>();
        const fetch = t.mock.method(globalThis, "fetch", () => answer.promise);
        const entries: string[] = [];
        let active = true;
        const callbacks = {
            signedIn: (name: string) => { entries.push(name); },
            needsSignup: () => assert.fail("unexpected signup"),
            failed: (reason: string) => assert.fail(reason),
        };
        const first = finishGoogleRedirect(redirect, { ...callbacks, isCurrent: () => active });
        active = false;
        const second = finishGoogleRedirect(redirect, { ...callbacks, isCurrent: () => true });
        answer.resolve(Response.json({ ok: true, name: "Rain", token: "live" }));
        await Promise.all([first, second]);
        assert.equal(fetch.mock.callCount(), 1);
        assert.deepEqual(entries, ["Rain"]);
        assert.equal(data.has(nonceKey), false);
    });

    it("a sign-in completed after another selection cannot switch the active session", async t => {
        let active = true;
        t.mock.method(globalThis, "fetch", async () => {
            active = false;
            return Response.json({ ok: true, name: "Rain", token: "live" });
        });
        await finishGoogleRedirect({ outcome: "ok", ticket: "return" }, {
            isCurrent: () => active,
            signedIn: () => assert.fail("unexpected late session"),
            needsSignup: () => assert.fail("unexpected late handoff"),
            failed: () => assert.fail("unexpected late notice"),
        });
    });

    it("a delayed claim does not use or clear the next attempt's browser state", async t => {
        t.mock.method(globalThis, "fetch", async () => {
            data.set(nonceKey, "next");
            return Response.json({ ok: true, name: "Rain", token: "late" });
        });
        assert.equal((await claimGoogleSignIn("ok", "return")).status, "failed");
        assert.equal(data.get(nonceKey), "next");
    });

    it("requires an affirmative reply and the credential for the selected branch", async t => {
        const replies = [
            { ok: false, name: "Rain", token: "stale" },
            { ok: true, name: "Rain" },
            { ok: true, name: "Rain", token: "  " },
            { ok: true, needsSignup: true, name: "Rain", token: "stale" },
            { ok: true, needsSignup: true, signupTicket: " " },
        ];
        t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
        for (let count = replies.length; count > 0; count--) {
            data.set(nonceKey, "same-tab");
            assert.equal((await claimGoogleSignIn("ok", "return")).status, "failed");
            assert.equal(data.has(nonceKey), false);
        }
    });

    it("verified signup keeps the browser state until creation and a refusal has no handoff", async t => {
        const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
            ok: true, needsSignup: true, signupTicket: "create", suggestedName: "Rain",
        }));
        assert.deepEqual(await claimGoogleSignIn("signup", "return"), {
            status: "needs-signup", signupTicket: "create", nonce: "same-tab", suggestedName: "Rain",
        });
        assert.equal(data.get(nonceKey), "same-tab");
        fetch.mock.mockImplementation(async () => Response.json({ error: "Access refused." }, { status: 403 }));
        assert.deepEqual(await claimGoogleSignIn("ok", "return"), { status: "banned", message: "Access refused." });
        assert.equal(data.has(nonceKey), false);
        assert.equal((await claimGoogleSignIn("expired", "")).status, "failed");
        assert.equal(fetch.mock.callCount(), 2);
    });
});
