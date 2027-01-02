import assert from "node:assert/strict";
import test from "node:test";
import type { CoastRematchView } from "../../../../shared/coast-rematch";
import { depotAction, sectorRematches } from "./coast-rematch-view";

function rematch(props: Partial<CoastRematchView> = {}): CoastRematchView {
    return {
        id: "crm-" + "a".repeat(24), side: "holders", phase: "open", sector: 102, sectorName: "Strand",
        raiders: "Tidewatch", holders: "Saltborn", opensAt: 100, closesAt: 200, now: 150,
        raidMarks: 0, defenseMarks: 0, winner: null,
        depots: [25, 91, 111].map((tile, index) => ({ index, tile, raidedBy: null, suppliedBy: null, defendedBy: null })),
        ...props,
    };
}

test("depot actions follow this side's marks, supply and time window", () => {
    for (const side of ["raiders", "holders"] as const) {
        for (const phase of ["notice", "open", "closed"] as const) {
            for (let marks = 0; marks < 8; marks++) {
                const view = rematch({ side, phase });
                Object.assign(view.depots[0]!, {
                    raidedBy: marks & 1 ? "Echo" : null,
                    suppliedBy: marks & 2 ? "Dawn" : null,
                    defendedBy: marks & 4 ? "Rose" : null,
                });
                const unscored = !(marks & (side === "raiders" ? 1 : 4));
                const next = side === "raiders" ? "guard" : marks & 2 ? "ambush" : "supply";
                assert.equal(depotAction(view, 0), phase === "open" && unscored ? next : null, [side, phase, marks].join(" "));
                assert.equal(depotAction(view, 3), null);
            }
        }
    }
});

test("a previous result cannot cover an open depot or an incoming contest in the same sector", () => {
    const old = rematch({ id: "crm-" + "b".repeat(24), phase: "closed", opensAt: 30, closesAt: 100 });
    const older = rematch({ id: "crm-" + "e".repeat(24), phase: "closed", opensAt: 10, closesAt: 20 });
    const next = rematch({ id: "crm-" + "c".repeat(24), phase: "notice", opensAt: 160, closesAt: 260 });
    const live = rematch();
    const other = rematch({ id: "crm-" + "d".repeat(24), sector: 103 });
    const rows = [older, old, next, other, live];
    assert.deepEqual(sectorRematches(rows, 102), [live, next]);
    assert.deepEqual(sectorRematches(rows, 103), [other]);
    assert.deepEqual(sectorRematches(rows, 106), []);
    assert.deepEqual(sectorRematches([old, older], 102), [old]);
    assert.throws(() => sectorRematches([rematch({ depots: [] })], 102));
    assert.throws(() => sectorRematches([rematch({ now: NaN })], 102));
});
