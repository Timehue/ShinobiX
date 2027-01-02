import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { getSocketAuth, setActivePlayer, setActiveToken } from "../authFetch";
import { forgetAccountToken, loadPlayerAccounts, rememberAccountToken } from "./player-accounts";
import { postAccountSetting } from "./settings-account-request";

function setup(t: TestContext) {
    const values = new Map<string, string>();
    for (const key of ["sessionStorage", "localStorage"]) {
        const prior = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value: {
            getItem: (k: string) => values.get(k) ?? null,
            setItem: (k: string, v: string) => values.set(k, v),
            removeItem: (k: string) => values.delete(k),
        } });
        t.after(() => {
            if (prior) Object.defineProperty(globalThis, key, prior);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    setActivePlayer("Kaya", null);
    setActiveToken("first");
    return values;
}

const change = { action: "change", name: "Kaya", newPassword: "ExampleOnly1" } as const;
const devices = { action: "logout-others", name: "Kaya" } as const;
const issue = { action: "recovery-issue", name: "Kaya" } as const;
const unlink = { action: "google-unlink", name: "Kaya", password: "ExampleOnly2" } as const;
const recoveryCode = "12345-6789A-BCDEF-GHJKM";

test("changes share a request slot only within one sign-in, even for the same player", async t => {
    setup(t);
    const replies: Array<(response: Response) => void> = [];
    t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
        assert.equal(url, "/api/player-auth");
        assert.ok(init.signal instanceof AbortSignal);
        return new Promise<Response>(resolve => replies.push(resolve));
    });
    const old = postAccountSetting(change);
    assert.equal((await postAccountSetting(issue)).status, 409);
    setActivePlayer(null);
    setActivePlayer("Kaya");
    setActiveToken("second");
    const active = postAccountSetting(devices);
    assert.equal(replies.length, 2);
    replies[0](Response.json({ ok: true, token: "late", recoveryCode }));
    const stale = await old;
    assert.equal(stale.ok, false);
    assert.equal(stale.recoveryCode, undefined);
    assert.equal(getSocketAuth().token, "second");
    assert.equal((await postAccountSetting(unlink)).status, 409);
    replies[1](Response.json({ ok: true, token: "fresh" }));
    assert.equal((await active).ok, true);
    assert.equal(getSocketAuth().token, "fresh");
});

test("only a confirmed change for this account can rotate credentials", async t => {
    const values = setup(t);
    let answer: unknown = {};
    let status = 200;
    const transport = t.mock.method(globalThis, "fetch", async () => Response.json(answer, { status }));
    assert.equal((await postAccountSetting({ ...change, name: "Rill" })).ok, false);
    assert.equal(transport.mock.callCount(), 0);
    for (answer of [null, { ok: "true" }, { ok: true }, { ok: true, token: " " },
        { ok: true, token: {} }, { ok: true, token: "wrong", error: "refused" }]) {
        assert.equal((await postAccountSetting(change)).ok, false);
    }
    answer = { ok: true, token: "rotated", recoveryCode };
    status = 429;
    assert.equal((await postAccountSetting(unlink)).ok, false);
    assert.equal(getSocketAuth().token, "first");
    status = 200;
    assert.equal((await postAccountSetting(issue)).recoveryCode, recoveryCode);
    assert.equal(getSocketAuth().token, "first");
    assert.equal((await postAccountSetting(change)).recoveryCode, recoveryCode);
    assert.equal(getSocketAuth().token, "rotated");
    answer = { ok: true, recoveryCode: {} };
    assert.equal((await postAccountSetting(issue)).ok, false);
    assert.ok(![...values.values()].includes(recoveryCode));
});

test("an interrupted response releases the form and tokenless sign-ins stay in memory", async t => {
    const values = setup(t);
    setActiveToken(null);
    let offline = true;
    t.mock.method(globalThis, "fetch", async () => {
        if (offline) throw new DOMException("Timed out", "TimeoutError");
        return Response.json({ ok: true });
    });
    await assert.rejects(postAccountSetting(change), { name: "TimeoutError" });
    offline = false;
    assert.equal((await postAccountSetting(change)).ok, true);
    assert.equal(getSocketAuth().password, change.newPassword);
    assert.ok(![...values.values()].includes(change.newPassword));
    setActivePlayer(null);
});

test("rotation updates only this remembered sign-in and never enrolls another player", async t => {
    setup(t);
    rememberAccountToken("Kaya", "first");
    rememberAccountToken("Rill", "other-session");
    let token = "second";
    t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, token }));
    assert.equal((await postAccountSetting(devices)).ok, true);
    assert.equal(loadPlayerAccounts().kaya?.token, "second");
    assert.equal(loadPlayerAccounts().rill?.token, "other-session");
    rememberAccountToken("Kaya", "another-tab");
    token = "third";
    assert.equal((await postAccountSetting(unlink)).ok, true);
    assert.equal(loadPlayerAccounts().kaya?.token, "another-tab");
    forgetAccountToken("Kaya");
    token = "fourth";
    assert.equal((await postAccountSetting(change)).ok, true);
    assert.equal(loadPlayerAccounts().kaya?.token, undefined);
});
