import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { canPreloadScreen, preloadScreen } from "./screen-preload";
import { lazyWithRetry } from "./lazyWithRetry";
import type { Screen } from "../types/core";

const VILLAGE_DESTINATIONS: Screen[] = [
    "battleArena", "storyHall", "townHall", "bank", "shop", "clan",
    "hospital", "missions", "cafeteria", "tavern", "training",
    "jutsuTraining", "worldMap", "pets", "shinobiTiles",
];

test("every Village destination supports intent preloading", () => {
    for (const screen of VILLAGE_DESTINATIONS) {
        assert.equal(canPreloadScreen(screen), true, `${screen} should have a preloader`);
    }
});

test("intent warms App's lazy screen component, even for a screen with no import entry", async (t) => {
    // endlessTower has no SCREEN_PRELOADERS entry; its only warm-up is the
    // component App registers with lazyWithRetry's warmKeys.
    const hadWindow = "window" in globalThis;
    if (!hadWindow) Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
    t.after(() => { if (!hadWindow) Reflect.deleteProperty(globalThis, "window"); });
    let attempts = 0;
    type LazyInternals = { _payload: unknown; _init: (payload: unknown) => unknown };
    const Lobby = () => null;
    const component = lazyWithRetry(async () => {
        attempts += 1;
        return { default: Lobby };
    }, "endlessTower") as unknown as LazyInternals;
    preloadScreen("endlessTower");
    preloadScreen("endlessTower");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(attempts, 1);
    assert.equal(component._init(component._payload), Lobby);
});

test("App names a warm key for every screen the preloader can import", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const preloader = readFileSync(new URL("./screen-preload.ts", import.meta.url), "utf8");
    const preloaded = [...preloader.matchAll(/^\s{4}(\w+): \(\) => import\(/gm)].map((match) => match[1]);
    const keyed = new Set([...app.matchAll(/lazyWithRetry\(.*, (\[[^\]]*\]|"\w+")\);/g)]
        .flatMap((match) => [...match[1].matchAll(/"(\w+)"/g)].map((key) => key[1])));
    assert.ok(preloaded.length > 30, "the preloader list was found");
    for (const screen of preloaded) assert.ok(keyed.has(screen), `${screen} has a preloader but no lazyWithRetry warm key in App.tsx`);
});

test("Story Hall intent warms its active village payload beside the screen chunk", () => {
    const preloader = readFileSync(new URL("./screen-preload.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const village = readFileSync(new URL("../screens/Village.tsx", import.meta.url), "utf8");
    const admin = readFileSync(new URL("../screens/AdminPanel.tsx", import.meta.url), "utf8");
    assert.match(preloader, /import\("\.\/story-content-loader"\).*preloadStoryContent/s);
    assert.match(app, /preloadScreen\(nextScreen, character\?\.storyVillage \|\| character\?\.village\)/);
    assert.match(village, /preloadScreen\(location\.screen, character\.storyVillage \|\| character\.village\)/);
    assert.match(admin, /onPointerDown=\{\(\) => \{ void requestAdminStoryContent\(\); \}\}/);
});
