import assert from "node:assert/strict";
import test from "node:test";
import { dutyNames, onDutyName, roadDuties, routeStop } from "./road-duties.js";
import { sectorExits } from "./sector-links.js";
import { CINDERHOLD_SECTORS, PLAYABLE_WILD_SECTOR_IDS } from "./sector-geo.js";
import { rollWanderers, wandererRelocationSector } from "./wanderer-roster.js";
import { rollTradeWanderer } from "./wanderer-extra-slots.js";

test("every named duty stays at one connected stop and reverses at the end of its route", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(b => routeStop([2, 8, 7], b)), [2, 8, 7, 8, 2, 8]);
    const names = new Set<string>();
    for (const [role, duty] of Object.entries(roadDuties)) {
        for (const [name, stops] of Object.entries(duty.routes)) {
            assert.ok(!names.has(name), name);
            names.add(name);
            for (let bucket = 0; bucket < 2 * stops.length; bucket++) {
                const at = routeStop(stops, bucket);
                const next = routeStop(stops, bucket + 1);
                assert.ok(PLAYABLE_WILD_SECTOR_IDS.includes(at));
                assert.ok(at === next || sectorExits(at).some(e => e.destinationSector === next), name);
                assert.equal(onDutyName(role, at, bucket, name), name);
                assert.notEqual(onDutyName(role, at, bucket, name, [{ name }]), name);
                for (const other of stops.filter(s => s !== at)) assert.notEqual(onDutyName(role, other, bucket, name), name);
            }
        }
        assert.ok(!dutyNames(role).includes("Saji Two-Coins") && !dutyNames(role).includes("Old Hermit Roku"));
    }
});

test("no double shifts or teleporting home, including trade posts and the garrison boundary", () => {
    const named = new Set(Object.values(roadDuties).flatMap(d => Object.keys(d.routes)));
    for (let bucket = 82000; bucket < 82036; bucket++) {
        const seen = new Set<string>();
        for (const sector of PLAYABLE_WILD_SECTOR_IDS) {
            const next = wandererRelocationSector(`w-${sector}-${bucket}-0`, sector);
            assert.ok(sectorExits(sector).some(e => e.destinationSector === next));
            assert.equal(CINDERHOLD_SECTORS.includes(sector), CINDERHOLD_SECTORS.includes(next));
            for (const w of [...rollWanderers(sector, bucket), rollTradeWanderer(sector, bucket)]) {
                if (!w || !named.has(w.name)) continue;
                assert.ok(!seen.has(w.name), w.name);
                seen.add(w.name);
                assert.equal(routeStop(roadDuties[w.archetype].routes[w.name], bucket), sector);
            }
        }
    }
    assert.equal(onDutyName("medic", 1, 0, ""), "Harbor Medic");
    assert.equal(onDutyName("medic", 1, 0, "", [{name: "Harbor Medic"}]), "Relief Medic");
});
