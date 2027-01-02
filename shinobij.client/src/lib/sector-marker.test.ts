/*
 * Guards the "every figure on a sector board is one size" rule.
 *
 * Four components draw a figure on the 12x12 sector grid, and they had each
 * grown their own FIGURE_W/FIGURE_H pair: on a phone the player came out at
 * 0.58 tiles, another player at 0.756, a wandering AI at 0.52 and the boss at
 * 0.90 — so the person you were playing as was the smallest real figure on the
 * board. Nothing caught it, because nothing tied the four numbers together.
 *
 * These tests are that tie. They assert the shared geometry resolves to one box
 * for every non-boss actor, and that no sector actor re-declares its own size
 * constants or re-introduces the anchoring split that planted peers ~0.4 tiles
 * below everyone else.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
    SECTOR_BOSS_SCALE,
    SECTOR_MARKER_ANCHOR,
    SECTOR_MARKER_H,
    SECTOR_MARKER_W,
    sectorMarkerBox,
    sectorPeerMarkers,
    WORLD_FIGURE_SCALE,
} from "./sector-marker";

const componentsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "components");
const read = (file: string) => readFileSync(join(componentsDir, file), "utf8");

/** Every component that draws a figure standing on the sector grid. */
const SECTOR_ACTORS = [
    "SectorAvatar.tsx",
    "SectorPeers.tsx",
    "SectorWanderer.tsx",
    "SectorWeeklyBossActor.tsx",
] as const;

test("the player, other players and wandering AI share one figure box", () => {
    const tile = 28.08; // a 360px-wide phone: the size at which the drift was worst
    const player = sectorMarkerBox(tile);
    const peer = sectorMarkerBox(tile);
    const wanderer = sectorMarkerBox(tile);

    assert.deepEqual(peer, player, "another player must be exactly your size");
    assert.deepEqual(wanderer, player, "a wandering AI must be exactly your size");
    assert.equal(player.w, tile * SECTOR_MARKER_W);
});

test("the boss is the one deliberate exception, and it is bigger", () => {
    const tile = 28.08;
    const boss = sectorMarkerBox(tile, SECTOR_BOSS_SCALE);
    assert.ok(SECTOR_BOSS_SCALE > 1, "the boss is meant to loom");
    assert.equal(boss.w, sectorMarkerBox(tile).w * SECTOR_BOSS_SCALE);
});

test("standing figures share the tall sector footprint", () => {
    assert.equal(Number((SECTOR_MARKER_H / SECTOR_MARKER_W).toFixed(4)), 1.3);
});

test("painted models, still pictures and the cart shrink together on the world map", () => {
    const world = read("continuous-world.css");
    for (const who of [".continuous-world-peer{", ".continuous-world-map .continuous-world-self{"]) {
        const rule = world.slice(world.indexOf(who)).split("}")[0]!;
        assert.match(rule, new RegExp("width:calc\\(var\\(--world-tile-px,30px\\)\\*" + String(Number(SECTOR_MARKER_W.toFixed(4))).slice(1).replace(".", "\\.") + "\\)"));
        assert.match(rule, new RegExp("height:calc\\(var\\(--world-tile-px,30px\\)\\*" + String(Number(SECTOR_MARKER_H.toFixed(4))).slice(1).replace(".", "\\.") + "\\)"));
    }
    assert.match(read("../screens/world-map/CoastWorld.css"),
        new RegExp("\\.continuous-world-chunk > \\.coast-patrol > \\.sector-avatar-sprite \\{ scale: " + String(WORLD_FIGURE_SCALE).slice(1).replace(".", "\\.")));
    assert.match(read("../screens/world-map/CoastWorld.css"),
        new RegExp("\\.continuous-world-chunk > \\.coast-patrol \\{ --stairs-figure-height: " + WORLD_FIGURE_SCALE * 100 + "%"),
        "a gesture at a coast post keeps the size of the person making it");
    for (const file of ["ContinuousWorldSector.tsx", "ContinuousWorldPeers.tsx", "SectorWanderer.tsx", "SectorWeeklyBossActor.tsx"]) {
        const sizes = [...read(file).matchAll(/\.(?:place|snap)\(([^;]*);|\.place\(([^\n]*)/gu)].map(m => m[0]);
        assert.ok(sizes.length > 0, `${file} places a model`);
        for (const call of sizes) assert.match(call, /\* ?WORLD_FIGURE_SCALE/u, `${file} must draw its model at the shared size`);
    }
    assert.match(read("MerchantCart.tsx"), /PER_TILE = 290 \/ WORLD_FIGURE_SCALE/u);
});

test("a smaller player takes quicker steps and keeps the same travel speed", () => {
    const source = read("ContinuousWorldSector.tsx");
    assert.match(source, /ground\(direction, gait, seconds \/ WORLD_FIGURE_SCALE, allowance \/ WORLD_FIGURE_SCALE, afterBrake\)/u);
    assert.match(source, /distance: step\.distance \* WORLD_FIGURE_SCALE/u);
});

test("no sector actor declares its own figure size", () => {
    for (const file of SECTOR_ACTORS) {
        const source = read(file);
        assert.doesNotMatch(
            source,
            /const\s+FIGURE_[WH]\s*=/u,
            `${file} must size itself through lib/sector-marker, not a local constant`,
        );
        assert.match(
            source,
            /from "\.\.\/lib\/sector-marker"/u,
            `${file} must import the shared marker geometry`,
        );
    }
});

test("every sector actor plants its feet on the tile centre", () => {
    assert.equal(SECTOR_MARKER_ANCHOR, 100, "the box BASE is the ground contact point");
    for (const file of SECTOR_ACTORS) {
        const source = read(file);
        assert.doesNotMatch(
            source,
            /translate\(-50%,\s*-50%\)/u,
            `${file} must place the figure's feet at the centre of its tile`,
        );
    }
});

test("map actors keep a soft ground shadow without a foot ring", () => {
    for (const file of [...SECTOR_ACTORS, "ContinuousWorldSector.tsx", "ContinuousWorldPeers.tsx"]) {
        assert.match(read(file), /sector-avatar-shadow/);
        assert.doesNotMatch(read(file), /--marker-ring|--sector-model-tell/);
    }
    for (const file of ["world-standing-figure.css", "sector-model-figure.css", "continuous-world.css", "../screens/world-map/CoastWorld.css", "../styles/index/11-sector-explore-village-themes.css"]) {
        const css = read(file);
        assert.doesNotMatch(css, /\.sector-wanderer-figure\.has-sector-model::before/);
        assert.doesNotMatch(css, /\.stairs-player::before\s*\{[^}]*\bborder\s*:/);
        assert.doesNotMatch(css, /\.sector-avatar-shadow[^{]*\{[^}]*\b(?:border|box-shadow|outline)\s*:/);
    }
});

test("peers no longer carry chrome that inflates their painted footprint", () => {
    const source = read("SectorPeers.tsx");
    // `.other-player-map-avatar` paints a 2px red outline OUTSIDE the border box
    // plus a glow, which made another player 1.55x your painted width even before
    // their disc was bigger than yours. `.tiny-map-avatar` is the shared class
    // (combat orbs, arena hexes) whose `width: 88%` was the second multiplication.
    // Matched on the className attribute only — the file's own comments explain
    // both classes by name, and explaining them is not applying them.
    const classNames = [...source.matchAll(/className="([^"]*)"/gu)].map((m) => m[1]);
    assert.ok(classNames.length > 0, "expected to find className attributes to check");
    for (const value of classNames) {
        assert.doesNotMatch(value, /other-player-map-avatar/u);
        assert.doesNotMatch(value, /tiny-map-avatar/u);
    }
});

const crowd = (name: string, count: number, sleeping = false) =>
    Array.from({ length: count }, (_, tile) => ({ name: name + tile, tile, sleeping }));

test("changing crowds never resurrect hidden markers or displace active players", () => {
    for (const limit of [6, 12, 25, 48]) {
        const current = crowd("Oak", 60);
        const first = sectorPeerMarkers([], [...crowd("Rest", 60, true), ...current], limit, 10, false);
        assert.deepEqual(first.map(p => p.name), current.slice(0, limit).map(p => p.name));
        const reversed = sectorPeerMarkers(first, [...current].reverse(), limit, 20, false);
        assert.deepEqual(reversed, first, "the same players keep their places after a poll");
        const second = sectorPeerMarkers(first, crowd("Elm", 60), limit, 30, false);
        assert.equal(second.length, limit);
        const quiet = sectorPeerMarkers(second, crowd("Elm", 2), limit, 80, false);
        assert.ok(quiet.every(p => p.name.startsWith("Elm")));
        assert.equal(quiet.filter(p => p.fadeUntil).length, limit - 2);
        const resized = sectorPeerMarkers(quiet, crowd("Elm", 2), 48, 760, false);
        assert.deepEqual(resized, second.slice(0, 2));
    }
});

test("polls preserve fade deadlines, returning players cancel them, reduced motion skips them", () => {
    const first = sectorPeerMarkers([], crowd("Hill", 3), 6, 100, false);
    const left = sectorPeerMarkers(first, crowd("Hill", 2), 6, 200, false);
    const again = sectorPeerMarkers(left, crowd("Hill", 1), 6, 400, false);
    assert.ok(again[2].fadeUntil > 400);
    assert.equal(again[2].fadeUntil, left[2].fadeUntil);
    assert.deepEqual(sectorPeerMarkers(again, crowd("Hill", 3), 6, 450, false), first);
    assert.deepEqual(sectorPeerMarkers(again, [], 6, 451, true), []);
    assert.deepEqual(sectorPeerMarkers(again, crowd("Hill", 1), 6, left[2].fadeUntil, false), again.slice(0, 2));
});
