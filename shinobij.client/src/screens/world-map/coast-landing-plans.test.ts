import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readLandingPlans, type LandingPlan } from "./coast-landing-plans";

function plans(): LandingPlan[] {
    return JSON.parse(readFileSync(new URL("../../../public/coast-landing/plans.json", import.meta.url), "utf8"));
}

test("visitors open the actual hall for their built tier", () => {
    const catalog = plans();
    for (const tier of [1, 2, 3]) assert.equal(readLandingPlans(catalog, tier), catalog);
    assert.deepEqual(readLandingPlans(catalog).map(p => p.floors.length), [1, 1, 2]);
    for (const tier of [0, -1, 1.5, 4]) assert.throws(() => readLandingPlans(catalog, tier), /plans/);
});

test("a partial building reply never strands a visitor or shifts a tier", () => {
    for (const value of [null, {}, [], [null], [plans()[0], {}]]) assert.throws(() => readLandingPlans(value), /plans/);
    const cases: Array<(entry: LandingPlan) => void> = [
        p => { p.floors.length = 0; },
        p => { p.floors[0].doors = []; },
        p => { p.floors[0].spawn = -1; },
        p => { p.floors[0].stations[0].target = []; },
        p => { p.floors[0].stations[0].approach = 0; },
        p => { p.floors[0].stairs[0].arrival = 0; },
        p => { p.floors[1].stairs[0].to = 1; },
        p => { p.floors[1].stairs = []; },
        p => { p.floors[1].mask = []; },
    ];
    for (const damage of cases) {
        const entries = plans();
        damage(entries[2]);
        assert.throws(() => readLandingPlans(entries, 3), /plans/);
    }
});
