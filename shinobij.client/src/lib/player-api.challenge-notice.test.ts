import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { declinePlayerChallenge, postPlayerChallengeNotice } from "./player-api";

const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
const challenge = { id: "challenge-session-fence" } as Parameters<typeof postPlayerChallengeNotice>[1];

afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
});

function makeBackoffsImmediate(onBackoff: () => void = () => {}): void {
    globalThis.setTimeout = ((callback: (...args: unknown[]) => void, _delay?: number, ...args: unknown[]) => {
        onBackoff();
        callback(...args);
        return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;
}

describe("postPlayerChallengeNotice continuation authority", () => {
    it("cancels later retries when a failed attempt retires its same-name session epoch", async () => {
        let sessionIsCurrent = true;
        let fetchCalls = 0;
        let backoffs = 0;
        makeBackoffsImmediate(() => {
            backoffs += 1;
            sessionIsCurrent = false;
        });
        globalThis.fetch = (async () => {
            fetchCalls += 1;
            return { ok: false } as Response;
        }) as typeof fetch;

        const notified = await postPlayerChallengeNotice("opponent", challenge, {
            shouldContinue: () => sessionIsCurrent,
        });

        assert.equal(notified, false);
        assert.equal(fetchCalls, 1, "the replacement session must not issue attempt two");
        assert.equal(backoffs, 1, "the predicate must be rechecked after the failed attempt's backoff");
    });

    it("rejects a successful response that settles after its session retires", async () => {
        let sessionIsCurrent = true;
        let fetchCalls = 0;
        globalThis.fetch = (async () => {
            fetchCalls += 1;
            sessionIsCurrent = false;
            return { ok: true } as Response;
        }) as typeof fetch;

        const notified = await postPlayerChallengeNotice("opponent", challenge, {
            shouldContinue: () => sessionIsCurrent,
        });

        assert.equal(notified, false);
        assert.equal(fetchCalls, 1);
    });

    it("retries an incomplete delivery and reports only the original invitation", async () => {
        makeBackoffsImmediate();
        for (const body of [null, { ok: false }, { ok: "yes" }, { ok: true, challengeId: "another" }, { ok: true, error: "expired" }]) {
            const posted: string[] = [];
            globalThis.fetch = async (_url, options) => {
                posted.push(String(options?.body));
                return body ? Response.json(body) : new Response("incomplete");
            };
            assert.equal(await postPlayerChallengeNotice("opponent", challenge), false);
            assert.equal(posted.length, 3);
            assert.equal(new Set(posted).size, 1);
        }
        let calls = 0;
        globalThis.fetch = async () => ++calls === 1 ? new Response("offline")
            : Response.json({ ok: true, challengeId: challenge.id, replay: true });
        assert.equal(await postPlayerChallengeNotice("opponent", challenge), true);
        assert.equal(calls, 2);
    });

    it("keeps two-argument callers backward compatible", async () => {
        let fetchCalls = 0;
        let backoffs = 0;
        makeBackoffsImmediate(() => { backoffs += 1; });
        globalThis.fetch = (async () => {
            fetchCalls += 1;
            return Response.json({ ok: fetchCalls === 2 }, { status: fetchCalls === 2 ? 200 : 503 });
        }) as typeof fetch;

        const notified = await postPlayerChallengeNotice("opponent", challenge);

        assert.equal(notified, true);
        assert.equal(fetchCalls, 2);
        assert.equal(backoffs, 1);
    });
});

describe("answering an invitation", () => {
    const invitation = { id: "spar-pending-1", fromName: "Birch", toName: "Fennel" };
    const active = () => ({ signal: new AbortController().signal, isCurrent: () => true });

    it("declines only the invitation shown and lets the server retire the inbox row", async () => {
        const calls: unknown[] = [];
        globalThis.fetch = async (url, options) => {
            calls.push([url, options?.method, JSON.parse(String(options?.body))]);
            return Response.json({ ok: true, replay: true });
        };
        assert.equal(await declinePlayerChallenge(invitation, active()), "declined");
        assert.deepEqual(calls, [["/api/player/challenge", "POST", {
            targetName: "Birch",
            challenge: { id: "spar-pending-1", fromName: "Fennel", toName: "Birch", declined: true },
        }]]);
    });

    it("keeps interrupted declines retryable and retires closed invitations", async () => {
        for (const status of [404, 409, 429, 503]) {
            globalThis.fetch = async () => Response.json({ ok: false }, { status });
            assert.equal(await declinePlayerChallenge(invitation, active()), status < 410 ? "expired" : "unconfirmed");
        }
        for (const response of [new Response("offline"), Response.json({ ok: false }), Response.json({ ok: "true" }), Response.json({ ok: true, challengeId: "different" })]) {
            globalThis.fetch = async () => response;
            assert.equal(await declinePlayerChallenge(invitation, active()), "unconfirmed");
        }
        globalThis.fetch = async () => { throw new Error("interrupted"); };
        assert.equal(await declinePlayerChallenge(invitation, active()), "unconfirmed");
    });

    it("ignores a late acknowledgement and never starts a new request as the next player", async () => {
        let current = true, writes = 0;
        const scope = { ...active(), isCurrent: () => current };
        globalThis.fetch = async () => { writes++; current = false; return Response.json({ ok: true }); };
        assert.equal(await declinePlayerChallenge(invitation, scope), "unconfirmed");
        assert.equal(await declinePlayerChallenge(invitation, scope), "unconfirmed");
        assert.equal(writes, 1);
    });
});
