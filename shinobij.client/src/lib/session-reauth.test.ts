import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { GOOGLE_REAUTH_MESSAGE, reauthenticate } from "./session-reauth";
import { rememberGuestSession, resumeGuestFor } from "./guest-play";

function installLocalStorage() {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, String(value)); },
        removeItem: (key: string) => { store.delete(key); },
    };
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("session-expired re-authentication", () => {
    beforeEach(() => installLocalStorage());

    it("resumes a guest from this browser's credential without a password", async () => {
        rememberGuestSession({ name: "Rill", resume: "resume-key-for-rill-0001" });
        const sent: string[] = [];
        const original = globalThis.fetch;
        globalThis.fetch = (async (_url: string, init?: RequestInit) => {
            sent.push(String(init?.body));
            return reply(200, { ok: true, name: "rill", token: "fresh-guest-token" });
        }) as typeof fetch;
        try {
            const outcome = await reauthenticate("rill", "", async () => { throw new Error("verify must not run for a guest"); }, resumeGuestFor);
            assert.deepEqual(outcome, { status: "ok", token: "fresh-guest-token" });
            assert.match(sent[0], /"action":"guest-resume"/);
        } finally {
            globalThis.fetch = original;
        }
    });

    it("resumes a guest whose name has a space, which the server answers as a slug", async () => {
        rememberGuestSession({ name: "Dark Wolf", resume: "resume-key-for-dark-wolf-01" });
        const original = globalThis.fetch;
        globalThis.fetch = (async () => reply(200, { ok: true, name: "darkwolf", token: "fresh-guest-token" })) as typeof fetch;
        try {
            const outcome = await reauthenticate("dark wolf", "", async () => { throw new Error("verify must not run for a guest"); }, resumeGuestFor, () => true, "Dark Wolf");
            assert.deepEqual(outcome, { status: "ok", token: "fresh-guest-token" });
            // The caller enters the game under the remembered name, not the slug.
            assert.deepEqual(await resumeGuestFor("Dark Wolf", (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()), { name: "dark wolf", token: "fresh-guest-token" });
        } finally {
            globalThis.fetch = original;
        }
    });

    it("refuses a guest resume answered for a different account", async () => {
        rememberGuestSession({ name: "Dark Wolf", resume: "resume-key-for-dark-wolf-01" });
        const original = globalThis.fetch;
        globalThis.fetch = (async () => reply(200, { ok: true, name: "brook", token: "someone-elses-token" })) as typeof fetch;
        try {
            assert.equal(await resumeGuestFor("Dark Wolf", (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()), null);
        } finally {
            globalThis.fetch = original;
        }
    });

    it("tells a Google-only account how to get back in instead of 'Incorrect password'", async () => {
        const outcome = await reauthenticate("kaida", "", async () => reply(200, { ok: false, passwordless: true }), resumeGuestFor);
        assert.deepEqual(outcome, { status: "refused", message: GOOGLE_REAUTH_MESSAGE });
    });

    it("keeps a ban apart from a wrong password", async () => {
        const banned = await reauthenticate("kaida", "pw", async () => reply(403, { ok: false, error: "Account is banned." }), resumeGuestFor);
        assert.deepEqual(banned, { status: "refused", message: "Account is banned." });
        const wrong = await reauthenticate("kaida", "pw", async () => reply(401, { ok: false }), resumeGuestFor);
        assert.deepEqual(wrong, { status: "refused", message: "Incorrect password. Try again." });
        const ok = await reauthenticate("kaida", "pw", async () => reply(200, { ok: true, token: "t" }), resumeGuestFor);
        assert.deepEqual(ok, { status: "ok", token: "t" });
    });
});

describe("interrupted re-entry", () => {
    it("ignores an unexpected guest and an invalid verification response", async () => {
        const verify = async () => reply(200, { ok: "yes", token: {} });
        const wrong = await reauthenticate("Rill", "", verify, async () => ({ name: "Brook", token: "test-only" }));
        assert.equal(wrong.status, "refused");
        assert.equal((await reauthenticate("Rill", "", verify, async () => null)).status, "refused");
        assert.equal((await reauthenticate("Rill", "", async () => reply(200, { ok: true, token: [] }), async () => null)).status, "refused");
        assert.equal((await reauthenticate("Rill", "", async () => reply(200, { ok: true }), async () => null)).status, "ok");
    });

    it("puts a deadline on guest resume as well as the password request", async () => {
        rememberGuestSession({ name: "Brook", resume: "practice-only-brook-resume" });
        const original = globalThis.fetch;
        let bounded = false;
        globalThis.fetch = async (_, init) => {
            bounded = init?.signal instanceof AbortSignal;
            return reply(200, { ok: true, name: "Brook", token: "test-only" });
        };
        try {
            const result = await reauthenticate("brook", "", async () => reply(401, {}), resumeGuestFor);
            assert.equal(result.status, "ok");
            assert.equal(bounded, true);
        } finally { globalThis.fetch = original; }
    });
});

it("stops before verifying or applying a login after the player leaves", async () => {
    let active = true;
    let calls = 0;
    const verify = async () => { calls++; active = false; return reply(200, { ok: true, token: "test-only" }); };
    const first = await reauthenticate("Brook", "", verify, async () => { active = false; return null; }, () => active);
    assert.equal(first.status, "refused");
    assert.equal(calls, 0);
    active = true;
    const second = await reauthenticate("Brook", "", verify, async () => null, () => active);
    assert.equal(second.status, "refused");
    assert.equal(calls, 1);
});

it("uses a renamed account for password verification and its stable character for guest resume", async () => {
    let lookup = "";
    const resume = async (name: string) => { lookup = name; return null; };
    const result = await reauthenticate("NewPublicName", "sample", async (_, init) => {
        assert.equal(JSON.parse(String(init.body)).name, "newpublicname");
        return reply(200, { ok: true, name: "brook", token: "test-only" });
    }, resume, () => true, "Brook");
    assert.equal(lookup, "Brook");
    assert.equal(result.status, "ok");
    const mismatch = await reauthenticate("NewPublicName", "sample",
        async () => reply(200, { ok: true, name: "Rill", token: "test-only" }), resume, () => true, "Brook");
    assert.equal(mismatch.status, "refused");
    const wrong = await reauthenticate("Brook", "sample", async () => reply(200, { ok: false }), resume);
    assert.deepEqual(wrong, { status: "refused", message: "Incorrect password. Try again." });
});
