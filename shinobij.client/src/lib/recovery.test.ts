import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAYER_ACCOUNTS_STORAGE, STORAGE } from "../constants/game";
import { recoverToStart, recoverToVillage, resetLocalSaveAndReload } from "./recovery";

function recoveryWindow() {
    const reloads: string[] = [];
    const route = { path: "" };
    function cache() {
        const map = new Map([STORAGE, PLAYER_ACCOUNTS_STORAGE, "shinobix:activeTokenPersist",
            "lastScreen.v1", "showdown.session.v1", "arena.battle.v3.maple", "unrelated"].map(key => [key, "present"]));
        return {
            setItem(key: string, value: string) { map.set(key, value); },
            removeItem(key: string) { map.delete(key); },
            get length() { return map.size; },
            key(index: number) { return Array.from(map.keys())[index]; },
            map,
        };
    }
    const page = {
        localStorage: cache(), sessionStorage: cache(),
        confirm: () => false,
        history: { replaceState(_state: unknown, _title: string, path: string) { route.path = path; } },
        location: { pathname: "/play", search: "?mode=compact", reload: () => reloads.push(route.path) },
    };
    return { page, reloads };
}

test("returning to the village keeps the character and session, and start keeps the remembered accounts", t => {
    const { page, reloads } = recoveryWindow();
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: page });
    t.after(() => { if (previous) Object.defineProperty(globalThis, "window", previous); else Reflect.deleteProperty(globalThis, "window"); });
    recoverToVillage();
    for (const { map } of [page.sessionStorage, page.localStorage]) {
        assert.equal(map.get("lastScreen.v1"), "village");
        assert.ok(map.has("shinobix:activeTokenPersist") && map.has(STORAGE));
    }
    recoverToStart();
    for (const { map } of [page.sessionStorage, page.localStorage]) {
        for (const key of ["lastScreen.v1", "shinobix:activeTokenPersist", STORAGE]) assert.equal(map.has(key), false);
        assert.ok(map.has(PLAYER_ACCOUNTS_STORAGE) && map.has("unrelated"));
    }
    assert.deepEqual(reloads, ["/play?mode=compact#/village", "/play?mode=compact#/start"]);
});

test("cancelling a reset keeps everything and an unavailable cache does not prevent recovery", t => {
    const { page, reloads } = recoveryWindow();
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: page });
    t.after(() => { if (previous) Object.defineProperty(globalThis, "window", previous); else Reflect.deleteProperty(globalThis, "window"); });
    resetLocalSaveAndReload();
    assert.equal(page.localStorage.length, 7);
    assert.deepEqual(reloads, []);
    Object.defineProperty(page, "localStorage", { get() { throw new Error("Storage unavailable"); } });
    page.confirm = () => true;
    resetLocalSaveAndReload();
    assert.deepEqual([...page.sessionStorage.map.keys()], ["unrelated"]);
    assert.deepEqual(reloads, ["/play?mode=compact#/start"]);
    recoverToVillage();
    assert.equal(page.sessionStorage.map.get("lastScreen.v1"), "village");
    assert.equal(reloads.at(-1), "/play?mode=compact#/village");
});