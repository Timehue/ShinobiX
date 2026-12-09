import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COAST_EXPEDITIONS, type CoastExpeditionStage } from "../../../shared/coast-expeditions";
import { COAST_WARLORD_RUNS } from "../../../shared/coast-warlord-trials";
import type { CoastStation } from "../../../shared/coast-world-rules";
import { COAST_RUN_FLOORS, coastRunFloor, coastRunSpot } from "./coast-run-floor";

type Site = { id: string; floors?: Array<{ stations: CoastStation[] }> };
function findSite(node: unknown, id: string): Site | undefined {
    if (!node || typeof node !== "object") return undefined;
    const site = node as Site;
    if (site.id === id && site.floors) return site;
    for (const child of Object.values(node)) { const found = findSite(child, id); if (found) return found; }
    return undefined;
}
const world: unknown = JSON.parse(readFileSync(new URL("../../../shared/coast-world.json", import.meta.url), "utf8"));
const spot = (floors: NonNullable<Site["floors"]>, stage: CoastExpeditionStage, fightIndex = 0) =>
    coastRunSpot(floors[coastRunFloor(stage)!]!.stations, stage, fightIndex);

test("every expedition and trial has a floor per act and a painted spot for every stage", () => {
    for (const def of [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)]) {
        const floors = findSite(world, def.gateSite)!.floors!;
        assert.equal(floors.length, COAST_RUN_FLOORS, def.id);
        for (const stage of ["route", "act1", "check1", "detour", "shrine", "act2", "check2", "act3", "champion", "check3"] as const) {
            const name = spot(floors, stage);
            assert.ok(floors[coastRunFloor(stage)!]!.stations.some((station) => station.name === name), `${def.id} ${stage}: ${name}`);
        }
        assert.notEqual(spot(floors, "champion"), spot(floors, "act3"), `${def.id}: the champion has its own spot`);
        assert.match(spot(floors, "shrine")!, /shrine/i, def.id);
        // The camp is Hagino's, never a fight spot that happens to be named for a pack.
        for (const stage of ["check2"] as const) assert.match(spot(floors, stage)!, /hagino|camp/i, `${def.id} ${stage}`);
        assert.doesNotMatch(spot(floors, "act2")!, /hagino|shrine/i, def.id);
    }
    assert.equal(coastRunFloor("over"), undefined);
});

test("Relay Ford walks its tripwire, carts, shrine, pack and the champion's stone", () => {
    const floors = findSite(world, "brackwater-gate-113")!.floors!;
    assert.deepEqual(
        [spot(floors, "act2", 0), spot(floors, "act2", 1), spot(floors, "act2", 9), spot(floors, "shrine"), spot(floors, "check2"), spot(floors, "champion")],
        ["Tripwire", "Convoy carts", "Convoy carts", "Wayside shrine", "Hagino's pack", "Sabaki's stone"]);
});
