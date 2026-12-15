import assert from "node:assert/strict";
import test from "node:test";
import { coastActorMask } from "../../../../api/coast/_actor-mask";
import { coastPatrolsIn } from "../../../../api/coast/_patrols";
import { coastExits, OPEN_COAST_SECTOR_IDS } from "../../../../shared/coast-world";
import { coastPatrolMask, coastPatrolRoutes, coastRoutine, col, open, row } from "./coast-grid";

test("every coast patrol start and step leaves room for a finger at every exit", () => {
    let exits = 0, starts = 0, authored = 0;
    for (const sector of OPEN_COAST_SECTOR_IDS) {
        const ground = coastActorMask(sector), trails = coastExits(sector);
        const mask = coastPatrolMask(ground, trails);
        exits += trails.length;
        const clear = (at: number) => {
            assert(open(ground, at), sector + " off ground at " + at);
            for (const exit of trails) {
                assert(Math.abs(col(at) - col(exit.tile)) > 1 || Math.abs(row(at) - row(exit.tile)) > 1,
                    sector + " patrol " + at + " beside " + exit.id);
            }
        };
        for (let tile = 0; tile < 144; tile++) if (open(mask, tile)) clear(tile);
        if (sector === 101) continue;
        const patrols = coastPatrolsIn(sector, 1_800_000_000_000);
        // The second patrol can post at a different road cell every day.
        // Exercise every possible origin, including the reserved approaches.
        const candidates = [patrols, ...Array.from({ length: 144 }, (_, tile) => tile)
            .filter(tile => ground[row(tile)]![col(tile)] === "=")
            .map(tile => [patrols[0]!, { ...patrols[1]!, tile, round: undefined }])];
        for (const pair of candidates) {
            const routes = coastPatrolRoutes(mask, pair);
            assert.notEqual(routes[0]!.tile, routes[1]!.tile, "overlapping posts in " + sector);
            for (const [i, route] of routes.entries()) {
                assert.equal(route.id, pair[i]!.id);
                clear(route.tile);
                const steps = route.round ?? coastRoutine(mask, route.tile, true)?.frames.map(f => f[1]) ?? [route.tile];
                assert.equal(steps[0], route.tile);
                assert.equal(steps.at(-1), route.tile);
                for (const [j, at] of steps.entries()) {
                    clear(at);
                    const prev = steps[j - 1] ?? at;
                    assert(Math.abs(col(at) - col(prev)) + Math.abs(row(at) - row(prev)) <= 1,
                        "disconnected route in " + sector);
                }
                if (pair === patrols && pair[i]!.round) authored++;
            }
            starts++;
        }
    }
    assert.equal(exits, 138);
    assert(authored >= 49 && starts > 500);
});
