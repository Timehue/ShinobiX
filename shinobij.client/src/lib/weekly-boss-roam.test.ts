import { sectorExits } from "../../../shared/sector-links";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    weeklyBossRoamState,
    weeklyBossBackoff,
    weeklyBossRoamCooldownId,
    roamNeighbors,
    WEEKLY_BOSS_HOP_INTERVAL_MS,
    WEEKLY_BOSS_TRAIL_LEN,
} from "./weekly-boss-roam";
import { CINDERHOLD_SECTORS, FESTIVAL_SECTOR, MAX_WILD_SECTOR } from "../../../shared/sector-geo";

const T0 = 1_783_124_683_778; // a fixed spawn time (Ashen Dragon, 2026-W27)
const boss = (over: Partial<{ weekKey: string; startedAt: number; expiresAt: number }> = {}) => ({
    weekKey: "2026-W27",
    startedAt: T0,
    expiresAt: T0 + 72 * 60 * 60 * 1000,
    ...over,
});

// ── Guard / null handling ────────────────────────────────────────────────────

test("the personal map cue returns when the back-off ends, unless all attempts were spent", () => {
    const live = { ...boss(), aiId: "ashen-dragon", attemptsByPlayer: { ash: 2, rain: 3 } };
    const cooldowns = { [weeklyBossRoamCooldownId(live.weekKey)]: T0 + 30 * 60_000 };
    assert.match(weeklyBossBackoff(live, "Ash", cooldowns, T0)!, /30m/);
    assert.match(weeklyBossBackoff(live, "Ash", cooldowns, T0 + 30 * 60_000 - 1)!, /1s/);
    assert.equal(weeklyBossBackoff(live, "Ash", cooldowns, T0 + 30 * 60_000), null);
    assert.equal(weeklyBossBackoff(live, "Ash", undefined, T0), null);
    assert.match(weeklyBossBackoff(live, "Rain", undefined, T0)!, /attempts/);
    assert.match(weeklyBossBackoff(live, "Ra In", undefined, T0)!, /attempts/);
    assert.equal(weeklyBossBackoff({ ...live, weekKey: "2026-W28" }, "Ash", cooldowns, T0), null);
});

test("returns null for missing or malformed boss state", () => {
    assert.equal(weeklyBossRoamState(null, T0), null);
    assert.equal(weeklyBossRoamState(undefined, T0), null);
    assert.equal(weeklyBossRoamState({ weekKey: "", startedAt: T0 }, T0), null);
    assert.equal(weeklyBossRoamState({ weekKey: "2026-W27", startedAt: NaN }, T0), null);
});

// ── Determinism (the whole point: no sync, every client agrees) ──────────────

test("is fully deterministic for identical inputs", () => {
    const now = T0 + 5 * WEEKLY_BOSS_HOP_INTERVAL_MS + 12345;
    const a = weeklyBossRoamState(boss(), now);
    const b = weeklyBossRoamState(boss(), now);
    assert.deepEqual(a, b);
});

test("path depends only on weekKey, not on startedAt (same week → same route)", () => {
    // Two spawns of the same week, different startedAt, each sampled at hop 3.
    const a = weeklyBossRoamState(boss({ startedAt: T0 }), T0 + 3 * WEEKLY_BOSS_HOP_INTERVAL_MS);
    const later = T0 + 999_999;
    const b = weeklyBossRoamState(boss({ startedAt: later }), later + 3 * WEEKLY_BOSS_HOP_INTERVAL_MS);
    assert.ok(a && b);
    assert.equal(a.currentSector, b.currentSector);
    assert.equal(a.nextSector, b.nextSector);
});

test("different weeks generally produce different start sectors", () => {
    const weeks = ["2026-W20", "2026-W21", "2026-W22", "2026-W23", "2026-W24", "2026-W25"];
    const starts = new Set(weeks.map((w) => weeklyBossRoamState(boss({ weekKey: w }), T0)!.currentSector));
    assert.ok(starts.size >= 3, `expected varied starts across weeks, got ${starts.size}`);
});

// ── Sector range ─────────────────────────────────────────────────────────────

test("current + next sectors are always standard wild sectors (never 99)", () => {
    for (let h = 0; h <= 400; h += 1) {
        const s = weeklyBossRoamState(boss(), T0 + h * WEEKLY_BOSS_HOP_INTERVAL_MS)!;
        assert.ok(s.currentSector >= 1 && s.currentSector <= MAX_WILD_SECTOR, `current ${s.currentSector} @hop ${h}`);
        assert.ok(s.nextSector >= 1 && s.nextSector <= MAX_WILD_SECTOR, `next ${s.nextSector} @hop ${h}`);
        assert.notEqual(s.currentSector, FESTIVAL_SECTOR, `Sunscar at hop ${h}`);
        assert.notEqual(s.nextSector, FESTIVAL_SECTOR, `Sunscar next at hop ${h}`);
    }
});

// ── Connected walk: every hop moves to a real neighbour, no teleporting ───────

test("nextSector is always adjacent to currentSector", () => {
    for (let h = 0; h <= 200; h += 1) {
        const s = weeklyBossRoamState(boss(), T0 + h * WEEKLY_BOSS_HOP_INTERVAL_MS)!;
        assert.ok(
            roamNeighbors(s.currentSector).includes(s.nextSector),
            `hop ${h}: ${s.nextSector} not a neighbour of ${s.currentSector}`,
        );
    }
});

test("consecutive hops step between adjacent sectors (connected path)", () => {
    let prev = weeklyBossRoamState(boss(), T0)!.currentSector;
    for (let h = 1; h <= 200; h += 1) {
        const cur = weeklyBossRoamState(boss(), T0 + h * WEEKLY_BOSS_HOP_INTERVAL_MS)!.currentSector;
        assert.ok(
            roamNeighbors(prev).includes(cur),
            `hop ${h}: ${prev} → ${cur} is not an adjacency step`,
        );
        prev = cur;
    }
});

test("neighbours are real, distinct sectors and never self", () => {
    for (let id = 1; id <= MAX_WILD_SECTOR; id += 1) {
        const ns = roamNeighbors(id);
        if (id === FESTIVAL_SECTOR) {
            assert.deepEqual(ns, [], "Sunscar has no roaming encounters");
            continue;
        }
        if (CINDERHOLD_SECTORS.includes(id)) {
            assert.deepEqual(ns, [], "the boss never roams Cinderhold, the NPC village's home");
            continue;
        }
        assert.ok(ns.length > 0, `sector ${id} has no neighbours`);
        const roads = sectorExits(id).map(exit => exit.destinationSector);
        assert.ok(ns.every(next => roads.includes(next)), `off-road hop from ${id}`);
        assert.ok(!ns.includes(id), `sector ${id} lists itself`);
        assert.equal(new Set(ns).size, ns.length, `sector ${id} has duplicate neighbours`);
        for (const n of ns) {
            assert.ok(n >= 1 && n <= MAX_WILD_SECTOR, `sector ${id} neighbour ${n} out of range`);
            assert.notEqual(n, FESTIVAL_SECTOR);
            assert.ok(!CINDERHOLD_SECTORS.includes(n), `sector ${id} roams into Cinderhold (${n})`);
        }
    }
});

// ── Hop timing + countdown ────────────────────────────────────────────────────

test("hopIndex advances one per interval", () => {
    assert.equal(weeklyBossRoamState(boss(), T0)!.hopIndex, 0);
    assert.equal(weeklyBossRoamState(boss(), T0 + WEEKLY_BOSS_HOP_INTERVAL_MS - 1)!.hopIndex, 0);
    assert.equal(weeklyBossRoamState(boss(), T0 + WEEKLY_BOSS_HOP_INTERVAL_MS)!.hopIndex, 1);
    assert.equal(weeklyBossRoamState(boss(), T0 + 7 * WEEKLY_BOSS_HOP_INTERVAL_MS + 5)!.hopIndex, 7);
});

test("nextHopInMs counts down within a hop and resets on the boundary", () => {
    assert.equal(weeklyBossRoamState(boss(), T0)!.nextHopInMs, WEEKLY_BOSS_HOP_INTERVAL_MS);
    const half = WEEKLY_BOSS_HOP_INTERVAL_MS / 2;
    assert.equal(weeklyBossRoamState(boss(), T0 + half)!.nextHopInMs, half);
    // Just before a boundary → ~1ms left; on the boundary → full interval again.
    assert.equal(weeklyBossRoamState(boss(), T0 + WEEKLY_BOSS_HOP_INTERVAL_MS - 1)!.nextHopInMs, 1);
    assert.equal(weeklyBossRoamState(boss(), T0 + WEEKLY_BOSS_HOP_INTERVAL_MS)!.nextHopInMs, WEEKLY_BOSS_HOP_INTERVAL_MS);
});

test("current sector actually changes over the roam window", () => {
    const seen = new Set<number>();
    for (let h = 0; h <= 60; h += 1) seen.add(weeklyBossRoamState(boss(), T0 + h * WEEKLY_BOSS_HOP_INTERVAL_MS)!.currentSector);
    assert.ok(seen.size >= 4, `boss should visit several sectors, saw ${seen.size}`);
});

// ── active flag lifecycle ─────────────────────────────────────────────────────

test("active is true only within [startedAt, expiresAt)", () => {
    assert.equal(weeklyBossRoamState(boss(), T0 - 1)!.active, false, "before spawn");
    assert.equal(weeklyBossRoamState(boss(), T0)!.active, true, "at spawn");
    assert.equal(weeklyBossRoamState(boss(), T0 + 60 * 60 * 1000)!.active, true, "mid-window");
    assert.equal(weeklyBossRoamState(boss(), T0 + 72 * 60 * 60 * 1000)!.active, false, "at expiry");
    assert.equal(weeklyBossRoamState(boss(), T0 + 100 * 60 * 60 * 1000)!.active, false, "after expiry");
});

test("still returns a placed position even when inactive (marker can show 'despawned')", () => {
    const s = weeklyBossRoamState(boss(), T0 + 100 * 60 * 60 * 1000)!;
    assert.equal(s.active, false);
    assert.ok(s.currentSector >= 1 && s.currentSector <= MAX_WILD_SECTOR);
});

// ── Trail ─────────────────────────────────────────────────────────────────────

test("trail excludes the current sector and is capped at TRAIL_LEN", () => {
    const early = weeklyBossRoamState(boss(), T0)!;
    assert.deepEqual(early.trail, [], "hop 0 has no trail");

    const s = weeklyBossRoamState(boss(), T0 + 10 * WEEKLY_BOSS_HOP_INTERVAL_MS)!;
    assert.ok(s.trail.length <= WEEKLY_BOSS_TRAIL_LEN);
    assert.ok(!s.trail.includes(s.currentSector), "trail must not contain the current sector");
    // The most recent trail entry is adjacent to the current sector.
    if (s.trail.length) {
        const last = s.trail[s.trail.length - 1];
        assert.ok(roamNeighbors(last).includes(s.currentSector), "trail is continuous with current");
    }
});

// ── Interval override ─────────────────────────────────────────────────────────

test("honours a custom hop interval", () => {
    const interval = 60 * 1000; // 1 min
    const s = weeklyBossRoamState(boss(), T0 + 5 * interval, interval)!;
    assert.equal(s.hopIndex, 5);
    assert.equal(s.hopIntervalMs, interval);
});

test("flee cooldowns belong to the encountered spawn even within a single week", () => {
    const first = { ...boss(), aiId: "ashen-dragon", spawnId: "first" };
    const cooldown = { [weeklyBossRoamCooldownId(first.weekKey, first.spawnId)]: T0 + 10000 };
    assert.ok(weeklyBossBackoff(first, "Ash", cooldown, T0));
    assert.equal(weeklyBossBackoff({ ...first, spawnId: "second" }, "Ash", cooldown, T0), null);
});

test("a despawned boss stays in its last occupied sector, including on a later map visit", () => {
    const deadline = T0 + 3 * WEEKLY_BOSS_HOP_INTERVAL_MS;
    const timed = boss({ expiresAt: deadline });
    const before = weeklyBossRoamState(timed, deadline - 1)!;
    for (const now of [deadline, deadline + 60 * 60_000, deadline + 30 * 86_400_000]) {
        const closed = weeklyBossRoamState(timed, now)!;
        assert.equal(closed.active, false);
        assert.equal(closed.currentSector, before.currentSector);
        assert.equal(closed.hopIndex, before.hopIndex);
        assert.deepEqual(closed.trail, before.trail);
        assert.equal(closed.nextHopInMs, 0);
    }
});

test("old bosses use the same three-day deadline on the map and tracker", () => {
    const old = { weekKey: 'autumn', startedAt: T0 };
    assert.equal(weeklyBossRoamState(old, T0 + 72 * 60 * 60_000 - 1)?.active, true);
    assert.equal(weeklyBossRoamState(old, T0 + 72 * 60 * 60_000)?.active, false);
    assert.equal(weeklyBossRoamState(boss(), NaN), null);
    assert.equal(weeklyBossRoamState(boss({ expiresAt: NaN }), T0), null);
});
