import { test } from "node:test";
import assert from "node:assert/strict";
import {
    buildHollowHoundOpponent,
    buildRunFromParsedLayout,
    hollowGateSeededRandom,
    parseHollowGateLayout,
    generateHollowGateShrineRun,
    HOLLOW_HOUND_TEMPLATE_ID,
    hollowGatePetEncounterSeed,
} from "./hollow-gate-dungeon";
import { hollowHoundEncounterId } from "../../../shared/hollow-gate-contract";
import { hollowGateReachableSet } from "./hollow-gate-bsp";
import { HOLLOW_GATE_MAX_FLOOR } from "../constants/game";

// Both the live generator and standalone layouts must work without a Shrine Key.
function keylessBlockers(tiles: { terrain?: string; kind: string }[]): Set<number> {
    const walls = new Set<number>();
    tiles.forEach((t, idx) => { if (t.terrain === "wall" || t.kind === "locked") walls.add(idx); });
    return walls;
}

test("dungeon floors: exit + descent reachable from spawn without keys", () => {
    const lastNonFinal = Math.max(1, HOLLOW_GATE_MAX_FLOOR - 1);
    for (let i = 0; i < 150; i += 1) {
        const floor = (i % lastNonFinal) + 1; // 1..maxFloor-1 → never the boss floor
        const r = generateHollowGateShrineRun(floor);
        const w = r.width, h = r.height;
        const spawnIdx = r.playerY * w + r.playerX;
        const exitIdx = r.tiles.findIndex((t) => t.kind === "exit");
        const descIdx = r.tiles.findIndex((t) => t.kind === "descend");
        assert.ok(exitIdx >= 0, `floor ${floor} iter ${i}: has a Leave tile`);
        assert.ok(descIdx >= 0, `floor ${floor} iter ${i}: has a descent`);
        const reach = hollowGateReachableSet(w, h, spawnIdx, keylessBlockers(r.tiles));
        assert.ok(reach.has(exitIdx), `floor ${floor} iter ${i}: exit reachable from spawn`);
        assert.ok(reach.has(descIdx), `floor ${floor} iter ${i}: descent reachable from spawn`);
    }
});

test("dungeon final floor: Hollow Hound Alpha reachable, no descent", () => {
    for (let i = 0; i < 50; i += 1) {
        const r = generateHollowGateShrineRun(HOLLOW_GATE_MAX_FLOOR);
        const w = r.width, h = r.height;
        const spawnIdx = r.playerY * w + r.playerX;
        const bossIdx = r.tiles.findIndex((t) => t.kind === "boss");
        assert.ok(bossIdx >= 0, "final floor has a Hollow Hound Alpha boss");
        assert.equal(r.tiles.findIndex((t) => t.kind === "descend"), -1, "no descent on final floor");
        const reach = hollowGateReachableSet(w, h, spawnIdx, keylessBlockers(r.tiles));
        assert.ok(reach.has(r.tiles.findIndex(t => t.kind === "exit")));
        assert.ok(reach.has(bossIdx), `final floor iter ${i}: boss reachable from spawn`);
    }
});

test("authored floors need one entrance, one exit and one objective", () => {
    for (const row of ["P...T..", "T...X..", "X...P..", "P.P.T.X", "P.T.T.X", "P.X.T.X", "P.#.T.X", "P.T.#.X"]) {
        assert.equal(parseHollowGateLayout("#######\n" + row + "\n#######"), null, row);
    }
});

test("preparing an alcove does not rewrite a reusable map", () => {
    const parsed = parseHollowGateLayout("\r\n##########\r\n#P..T..X.#\r\n####+#####\r\n##########\r\n##########\r\n");
    assert.ok(parsed);
    const template = structuredClone(parsed);
    for (const final of [false, true]) {
        const run = buildRunFromParsedLayout(parsed, final ? 5 : 1, final);
        assert.deepEqual(parsed, template);
        assert.equal(run.tiles[parsed.targetIdx].kind, final ? "boss" : "descend");
        assert.equal(run.tiles[34].terrain, "room_floor");
        assert.ok(["trap", "battle", "elite", "chest"].includes(run.tiles[34].kind));
    }
});

test("an optional lock cannot seal the only passage or land beside the entrance", (t) => {
    t.mock.method(Math, "random", hollowGateSeededRandom("narrow-passage", 1));
    const wall = "#".repeat(80);
    const parsed = parseHollowGateLayout([wall, "#P" + ".".repeat(75) + "TX#", wall].join("\n"));
    assert.ok(parsed);
    for (const final of [false, true]) {
        const run = buildRunFromParsedLayout(parsed, final ? 5 : 1, final);
        const reachable = hollowGateReachableSet(run.width, run.height, parsed.spawnIdx, keylessBlockers(run.tiles));
        assert.ok(reachable.has(parsed.targetIdx));
        assert.ok(reachable.has(parsed.exitIdx));
        assert.equal(run.tiles[parsed.spawnIdx + 1].kind, "empty");
    }
});

test("authored floors keep an optional lock when there is room to walk around it", (t) => {
    t.mock.method(Math, "random", hollowGateSeededRandom("open-treasury", 1));
    const parsed = parseHollowGateLayout(["P.........", ...Array<string>(8).fill(".........."), "X........T"].join("\n"));
    assert.ok(parsed);
    const run = buildRunFromParsedLayout(parsed, 1, false);
    assert.equal(run.tiles.filter(t => t.kind === "locked").length, 1);
    const reachable = hollowGateReachableSet(run.width, run.height, parsed.spawnIdx, keylessBlockers(run.tiles));
    assert.ok(reachable.has(parsed.targetIdx));
    assert.ok(reachable.has(parsed.exitIdx));
});

test("event variants: shorter gates, compact boards, variant stamped through", () => {
    // A 2-floor compact event gate: floor 1 descends, floor 2 is the boss.
    const variant = { id: "event-test", label: "Test Gate", maxFloor: 2, width: 17, height: 13, bossAiId: "boss-x", bossName: "Test Oni" };
    for (let i = 0; i < 60; i += 1) {
        const f1 = generateHollowGateShrineRun(1, variant);
        assert.equal(f1.width, 17, "variant width honored");
        assert.equal(f1.height, 13, "variant height honored");
        assert.deepEqual(f1.variant, variant, "variant stamped on the run (survives save/resume)");
        assert.ok(f1.tiles.some((t) => t.kind === "descend"), "floor 1 of 2 descends");
        assert.equal(f1.tiles.findIndex((t) => t.kind === "boss"), -1, "no boss before the final floor");

        const f2 = generateHollowGateShrineRun(2, variant);
        const spawn = f2.playerY * f2.width + f2.playerX;
        const bossIdx = f2.tiles.findIndex((t) => t.kind === "boss");
        assert.ok(bossIdx >= 0, "variant final floor has the boss");
        assert.equal(f2.tiles.findIndex((t) => t.kind === "descend"), -1, "variant final floor has no descent");
        assert.ok(hollowGateReachableSet(f2.width, f2.height, spawn, keylessBlockers(f2.tiles)).has(bossIdx), "boss reachable");
    }
    // A 1-floor gauntlet is the final floor immediately.
    for (let i = 0; i < 30; i += 1) {
        const solo = generateHollowGateShrineRun(1, { id: "event-solo", maxFloor: 1 });
        assert.ok(solo.tiles.some((t) => t.kind === "boss"), "1-floor gauntlet spawns its boss on floor 1");
        assert.equal(solo.tiles.findIndex((t) => t.kind === "descend"), -1);
        assert.equal(solo.width, 31, "omitted dims → the standard temple board");
    }
    // No variant → identical default behavior (regression guard).
    const std = generateHollowGateShrineRun(1);
    assert.equal(std.variant, undefined, "standard runs carry no variant field");
});

test("server-seeded floors regenerate byte-for-byte and vary by floor", () => {
    const seed = "sealed-run-seed-aaa-audit";
    const first = generateHollowGateShrineRun(1, undefined, seed);
    const replay = generateHollowGateShrineRun(1, undefined, seed);
    const nextFloor = generateHollowGateShrineRun(2, undefined, seed);

    assert.deepEqual(replay, first, "the same run seed and floor reproduce the exact sealed map");
    assert.equal(first.serverSeed, seed);
    assert.equal(nextFloor.serverSeed, seed);
    assert.notDeepEqual(
        nextFloor.tiles.map((tile) => [tile.kind, tile.terrain, tile.roomId, tile.decoration]),
        first.tiles.map((tile) => [tile.kind, tile.terrain, tile.roomId, tile.decoration]),
        "each floor derives a different deterministic stream from the run seed",
    );
});

test("Hollow Gate pet duels always reskin the Oni Hound and scale to the active pet", () => {
    const active = {
        id: "starter-fire",
        name: "Ember",
        rarity: "standard" as const,
        level: 12,
        xp: 0,
        maxLevel: 100,
        hp: 200,
        attack: 90,
        defense: 70,
        speed: 80,
        unlockedForPve: true,
        element: "Fire" as const,
        jutsus: [],
    };
    const oni = {
        ...active,
        id: HOLLOW_HOUND_TEMPLATE_ID,
        name: "Abyssal Oni Hound",
        rarity: "mythic" as const,
        jutsus: [{ name: "Abyss Bite", power: 210, cooldown: 2, currentCooldown: 0, kind: "damage" as const }],
    };
    const hound = buildHollowHoundOpponent([active, oni], active, 3, "/hollow.webp", 1234567890123);
    assert.ok(hound);
    assert.equal(hound.name, "Shrineback Hollow Hound");
    assert.equal(hound.id, hollowHoundEncounterId(1234567890123));
    assert.equal(hound.rarity, active.rarity);
    assert.equal(hound.level, active.level);
    assert.equal(hound.image, "/hollow.webp");
    assert.equal(hound.jutsus[0]?.name, "Abyss Bite");
    assert.ok(hound.attack < oni.attack * 2, "opponent stats come from the active pet rather than mythic base scaling");
});

test("a sealed Hollow Hound pet duel keeps the same valid seed across reconnects", () => {
    const first = hollowGatePetEncounterSeed("hgcombat-abc123");
    assert.equal(first, hollowGatePetEncounterSeed("hgcombat-abc123"));
    assert.notEqual(first, hollowGatePetEncounterSeed("hgcombat-different"));
    assert.match(String(first), /^\d{13}$/);
    assert.ok(Number.isSafeInteger(first));
});
