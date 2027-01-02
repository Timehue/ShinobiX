import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import {
    getSocketAuth, installAuthFetch, SAVE_VERSION_EVENT, SESSION_EXPIRED_EVENT, setActivePlayer, setActiveToken,
} from "./authFetch";
import { beginNpcPossession, mountNpcPossessionBar, STASH_KEY } from "./lib/npc-possession";

function browser(t: TestContext) {
    const storage = () => {
        const rows = new Map<string, string>();
        return {
            getItem: (key: string) => rows.get(key) ?? null,
            setItem: (key: string, value: string) => { rows.set(key, String(value)); },
            removeItem: (key: string) => { rows.delete(key); },
        };
    };
    const requests: Array<{ headers: Headers; finish: (reply: Response) => void }> = [];
    const transport = (_url: string, init?: RequestInit) => new Promise<Response>(finish => {
        requests.push({ headers: new Headers(init?.headers), finish });
    });
    const location = { origin: "https://example.invalid", href: "https://example.invalid/", reloads: 0, reload() { this.reloads++; } };
    const win = Object.assign(new EventTarget(), { fetch: transport, location });
    const elements: Array<{ onclick?: () => void; disabled?: boolean }> = [];
    const document = {
        readyState: "loading",
        createElement() {
            const node = { style: {}, setAttribute() {}, remove() {}, appendChild: (child: unknown) => child };
            elements.push(node as typeof elements[number]);
            return node;
        },
        body: { appendChild() {} },
    };
    for (const [key, value] of Object.entries({
        window: win, document, location, fetch: transport, sessionStorage: storage(), localStorage: storage(),
    })) {
        const prior = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
        t.after(() => {
            if (prior) Object.defineProperty(globalThis, key, prior);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    return { requests, location, elements };
}

const nextTask = () => new Promise<void>(resolve => setImmediate(resolve));
const reply = (token: string) => Response.json({ _saveVersion: 10 }, { headers: { "x-player-token-refresh": token } });

test("only the requesting session can renew its token or receive an expiry notification", async t => {
    const { requests } = browser(t);
    installAuthFetch();
    const versions: string[] = [];
    let expired = 0;
    window.addEventListener(SAVE_VERSION_EVENT, e => versions.push((e as CustomEvent).detail.accountName));
    window.addEventListener(SESSION_EXPIRED_EVENT, () => { expired++; });
    const signIn = (name: string, token: string) => { setActivePlayer(name); setActiveToken(token); };
    const send = (headers?: Record<string, string>) => {
        const pending = window.fetch("/api/player/heartbeat", { headers });
        const entry = requests.shift()!;
        return { ...entry, complete: async (response: Response) => {
            entry.finish(response);
            assert.equal(await pending, response);
            await nextTask();
        } };
    };
    signIn("Kaya", "first");
    await t.test("only game API addresses receive session headers or renew the session", async () => {
        const local = new URL("/api/player/heartbeat", window.location.href);
        for (const address of [local, new Request(local)]) {
            const pending = window.fetch(address);
            const entry = requests.shift()!;
            entry.finish(new Response());
            await pending;
            assert.equal(entry.headers.get("x-player-token"), "first");
        }
        const outside = new URL("/api/player/heartbeat", "https://unrelated.invalid/");
        for (const address of [outside, new Request(outside), outside.href, new URL("/images/test", local)]) {
            const pending = window.fetch(address);
            const entry = requests.shift()!;
            entry.finish(reply("ignored"));
            await pending;
            assert.deepEqual([...entry.headers.keys()], []);
            assert.equal(getSocketAuth().token, "first");
        }
    });

    const auto = send();
    assert.equal(auto.headers.get("x-player-token"), "first");
    const manual = send({ "x-player-name": "Kaya", "x-player-token": "first" });
    signIn("Rill", "second");
    await auto.complete(reply("late"));
    await manual.complete(reply("manual-late"));
    assert.equal(getSocketAuth().token, "second");
    assert.deepEqual(versions, []);
    const renewed = send();
    const older = send();
    await renewed.complete(reply("current"));
    await older.complete(reply("older"));
    assert.equal(getSocketAuth().token, "current");
    assert.deepEqual(versions, ["Rill", "Rill"]);
    await send({ "x-player-name": "Rill", "x-player-token": "current" }).complete(reply("manual"));
    assert.equal(getSocketAuth().token, "manual");
    await send({ "x-player-name": "Kaya", "x-player-token": "first" }).complete(reply("foreign"));
    assert.equal(getSocketAuth().token, "manual");
    const beforeLogout = send();
    setActivePlayer(null);
    await beforeLogout.complete(reply("after-logout"));
    assert.equal(getSocketAuth().token, null);
    signIn("Kaya", "v2.test.1.unusable");
    const rejected = send();
    signIn("Rill", "fresh");
    await rejected.complete(new Response(null, { status: 401 }));
    assert.equal(expired, 0);
    signIn("Kaya", "v2.test.1.unusable");
    await send().complete(new Response(null, { status: 401 }));
    assert.equal(expired, 1);
});

const npc = { name: "Fenn", slug: "fenn", token: "controlled", expiresAt: Date.now() + 60_000 };

test("leaving control twice cannot sign back in after a different player takes the tab", async t => {
    const { requests, location, elements } = browser(t);
    setActivePlayer("Rill");
    setActiveToken("return-session");
    await beginNpcPossession(npc);
    assert.equal(location.reloads, 1);
    assert.equal(getSocketAuth().name, npc.name);
    const timers: Array<() => void> = [];
    t.mock.method(globalThis, "setTimeout", (callback: () => void) => { timers.push(callback); return 1; });
    mountNpcPossessionBar();
    const button = elements.find(e => e.onclick);
    assert.ok(button?.onclick);
    button.onclick();
    timers[0]();
    assert.equal(requests.length, 1);
    setActivePlayer(null);
    setActivePlayer("Bloom");
    setActiveToken("replacement");
    requests[0].finish(Response.json({ ok: true }));
    await nextTask();
    assert.equal(getSocketAuth().name, "Bloom");
    assert.equal(getSocketAuth().token, "replacement");
    assert.equal(location.reloads, 1);
});

test("a malformed return record cannot defeat the current player or disrupt the next return", async t => {
    const { requests, location } = browser(t);
    setActivePlayer("Rill");
    setActiveToken("return-session");
    localStorage.setItem(STASH_KEY, "{}");
    mountNpcPossessionBar();
    assert.equal(localStorage.getItem(STASH_KEY), null);
    await beginNpcPossession(npc);
    assert.equal(getSocketAuth().name, npc.name);
    const saved = JSON.parse(localStorage.getItem(STASH_KEY)!);
    localStorage.setItem(STASH_KEY, JSON.stringify({ ...saved, expiresAt: Date.now() - 1 }));
    mountNpcPossessionBar();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers.get("x-player-token"), npc.token);
    requests[0].finish(Response.json({ ok: true }));
    await nextTask();
    assert.equal(getSocketAuth().name, "Rill");
    assert.equal(getSocketAuth().token, "return-session");
    assert.equal(location.reloads, 2);
    assert.equal(localStorage.getItem(STASH_KEY), null);
});
