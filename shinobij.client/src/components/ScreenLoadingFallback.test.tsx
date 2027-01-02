import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ScreenLoadingFallback, ScreenStatus } from "./ScreenLoadingFallback";
import type { Screen } from "../types/core";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

// A refresh mid-trip reopens the World Map, which is a lazy chunk. The trip keeps
// running in real time while it downloads, so on a slow load the generic card used
// to cover the entire remaining trip and "Traveling" never appeared at all.

test("the World Map fallback shows the traveling mask during a trip", () => {
    const html = renderToStaticMarkup(<ScreenLoadingFallback screen="worldMap" travelingUntil={Date.now() + 3_000} />);
    assert.match(html, /<h2>Traveling<\/h2>/);
    assert.doesNotMatch(html, /Loading World Map/);
});

test("the World Map fallback is the ordinary loading card when no trip is running", () => {
    const html = renderToStaticMarkup(<ScreenLoadingFallback screen="worldMap" travelingUntil={0} />);
    assert.match(html, /Loading World Map/);
    assert.doesNotMatch(html, /Traveling/);
    assert.match(renderToStaticMarkup(<ScreenLoadingFallback screen="worldMap" />), /Loading World Map/);
});

test("only the mobile atlas reserves the compact HUD before its map chunk arrives", () => {
    const win = Object.getOwnPropertyDescriptor(globalThis, "window");
    const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    let mobile = true;
    let flag: string | null = null;
    const render = (screen: Screen, travelingUntil = 0) =>
        renderToStaticMarkup(<ScreenLoadingFallback screen={screen} travelingUntil={travelingUntil} />);
    try {
        Object.defineProperty(globalThis, "window", { configurable: true, value: { matchMedia: () => ({ matches: mobile }) } });
        Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => flag } });
        assert.match(render("worldMap"), /class="lazy-screen-fallback atlas-pending"/);
        assert.doesNotMatch(render("worldMap", Date.now() + 10_000), /atlas-pending/);
        assert.doesNotMatch(render("tavern"), /atlas-pending/);
        flag = "0";
        assert.doesNotMatch(render("worldMap"), /atlas-pending/);
        flag = "1";
        mobile = false;
        assert.doesNotMatch(render("worldMap"), /atlas-pending/);
    } finally {
        if (win) Object.defineProperty(globalThis, "window", win);
        else Reflect.deleteProperty(globalThis, "window");
        if (storage) Object.defineProperty(globalThis, "localStorage", storage);
        else Reflect.deleteProperty(globalThis, "localStorage");
    }
});

test("only the World Map borrows the mask; other screens keep their own card", () => {
    const html = renderToStaticMarkup(<ScreenLoadingFallback screen="bank" travelingUntil={Date.now() + 3_000} />);
    assert.match(html, /Loading Bank/);
    assert.doesNotMatch(html, /Traveling/);
});

test("all named destinations have an accessible loading message", () => {
    const types = readFileSync(new URL("../types/core.ts", import.meta.url), "utf8");
    const screens = types.split("export type Screen =")[1].split(";")[0].matchAll(/"([^"]+)"/g);
    const visited = new Set<string>();
    for (const [, screen] of screens) {
        const html = renderToStaticMarkup(<ScreenLoadingFallback screen={screen as Screen} />);
        assert.match(html, /role="status"/, screen);
        assert.match(html, /aria-live="polite"/, screen);
        assert.match(html, /<svg class="screen-seal"/, screen);
        assert.doesNotMatch(html, /<(?:img|image|use)\b/, screen);
        assert.match(html, /<strong>[^<]+<\/strong>/, screen);
        assert.doesNotMatch(html, /Loading…|One moment…/, screen);
        visited.add(screen);
    }
    assert.ok(visited.size >= 71);
    assert.match(renderToStaticMarkup(<ScreenLoadingFallback screen="userHub" />), /Loading Users/);
});

test("an unknown route still has plain loading copy", () => {
    const html = renderToStaticMarkup(<ScreenLoadingFallback screen={"future" as Screen} />);
    assert.match(html, /Loading…/);
    assert.doesNotMatch(html, /Loading Screen|Restoring the next view/);
    assert.match(renderToStaticMarkup(<ScreenLoadingFallback screen="pets" />), /Loading Pet Yard/);
    assert.match(renderToStaticMarkup(<ScreenLoadingFallback screen="shinobiTiles" />), /Loading Card Hall/);
});

test("App hands the fallback the live trip deadline, and nothing once it has ended", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    assert.match(app, /<ScreenLoadingFallback screen=\{screen\} travelingUntil=\{isTraveling \? travelingUntil : 0\} \/>/);
});

test("a recovery check can show a polite status in place of the paused scene", () => {
    const html = renderToStaticMarkup(<ScreenStatus message="Checking for an unfinished battle…" />);
    assert.match(html, /role="status" aria-live="polite" aria-busy="true"/);
    assert.match(html, /Checking for an unfinished battle…/);
    assert.doesNotMatch(html, /atlas-pending|Traveling|Loading World Map/);
});
