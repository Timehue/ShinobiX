import assert from "node:assert/strict";
import test from "node:test";
import { besideTile, firstTelling } from "./use-sector-mode";
import { landmarkTile } from "../../../shared/sector-landmark";
import { lifeStandingTiles } from "../../../shared/sector-life-standing";
import { isWalkableTile } from "../../../shared/sector-walk-mask";
import { sectorFloorLayout } from "../lib/sector-floor-layout";

test("an ended event is announced once per device, across reloads", () => {
    const kept = new Map<string, string>();
    const globals = globalThis as Record<string, unknown>;
    const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } } });
    try {
        assert.equal(firstTelling("run-1"), true);
        assert.equal(firstTelling("run-1"), false);
        assert.equal(firstTelling("run-2"), true);
        for (const key of kept.keys()) kept.set(key, "not json");
        assert.equal(firstTelling("run-1"), true, "an unreadable list never blocks a result");
        for (let n = 0; n < 60; n += 1) firstTelling(`many-${n}`);
        assert.equal((JSON.parse([...kept.values()][0]!) as string[]).length, 40);
    } finally {
        if (before) Object.defineProperty(globalThis, "localStorage", before); else delete globals.localStorage;
    }
});

test("someone placed beside a player stands on free ground one or two steps away", () => {
    let checked = 0, lost = 0, crowded = 0, sectors = 0;
    for (let sector = 1; sector <= 99; sector += 1) {
        if (!sectorFloorLayout(sector)) continue;
        for (let tile = 0; tile < 144; tile += 1) {
            if (!isWalkableTile(sector, tile)) continue;
            const beside = besideTile(sector, tile);
            checked += 1;
            if (beside === tile) { lost += 1; continue; }
            assert.ok(isWalkableTile(sector, beside), `sector ${sector}, tile ${tile}`);
            assert.ok(Math.abs(beside % 12 - tile % 12) <= 2 && Math.abs(Math.floor(beside / 12) - Math.floor(tile / 12)) <= 2, `sector ${sector}, tile ${tile}`);
        }
        const home = landmarkTile(sector), second = besideTile(sector, home), third = besideTile(sector, home, [home, second]);
        assert.ok(isWalkableTile(sector, home), `sector ${sector} landmark`);
        sectors += 1;
        if (lifeStandingTiles(sector).some((tile) => Math.abs(tile % 12 - home % 12) <= 1 && Math.abs(Math.floor(tile / 12) - Math.floor(home / 12)) <= 1)) crowded += 1;
        assert.equal(new Set([home, second, third]).size, 3, `sector ${sector} has room for three at its landmark`);
    }
    assert.ok(crowded <= sectors * .05, `${crowded} of ${sectors} landmarks stand right beside a resident`);
    assert.ok(checked > 1000);
    assert.ok(lost / checked < .01, `${lost} of ${checked} tiles have no free ground beside them`);
});
