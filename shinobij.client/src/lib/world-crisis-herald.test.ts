import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { WorldCrisisProjection } from "../../../shared/world-crisis";
import type { WorldCrisis80Projection } from "../../../shared/world-crisis-80";
import { activeWorldCrises, crisisHeraldUnseen, markCrisisHeraldSeen } from "./world-crisis-herald";

const crisis = (status: string, runId = "run-37") =>
    ({ status, runId, awakenedBy: "Kaito" }) as unknown as WorldCrisisProjection;
const reckoning = (status: string, runId = "run-80") =>
    ({ status, runId, awakenedBy: null }) as unknown as WorldCrisis80Projection;

describe("world crisis herald", () => {
    const store = new Map<string, string>();
    beforeEach(() => {
        store.clear();
        (globalThis as { localStorage?: unknown }).localStorage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
        };
    });
    afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

    it("lists only active crises, the Reckoning first, in one announcement", () => {
        assert.deepEqual(activeWorldCrises(null, null), []);
        assert.deepEqual(activeWorldCrises(crisis("armed"), reckoning("ended")), []);
        const both = activeWorldCrises(crisis("active"), reckoning("active"));
        assert.deepEqual(both.map((entry) => entry.level), [80, 37]);
        assert.equal(both[0].awakenedBy, "A shinobi", "a missing name still reads as a sentence");
        assert.equal(both[1].awakenedBy, "Kaito");
    });

    it("shows each crisis run once, and again for a new run", () => {
        const [entry] = activeWorldCrises(crisis("active"), null);
        assert.equal(crisisHeraldUnseen(entry), true);
        markCrisisHeraldSeen(entry);
        assert.equal(crisisHeraldUnseen(entry), false);
        const [next] = activeWorldCrises(crisis("active", "run-37b"), null);
        assert.equal(crisisHeraldUnseen(next), true);
    });

    it("keeps the two crises' seen marks apart", () => {
        const [high, low] = activeWorldCrises(crisis("active"), reckoning("active"));
        markCrisisHeraldSeen(high);
        assert.equal(crisisHeraldUnseen(high), false);
        assert.equal(crisisHeraldUnseen(low), true);
    });
});
