import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPlaceFigure, loiterPositionAt } from "./wanderer-loiter";
import { sectorWandererHomeTile } from "./wanderer-placement";
import { isWalkableTile, nearestWalkableTile } from "../../../shared/sector-walk-mask";
import { WILD_SECTOR_IDS } from "../../../shared/sector-geo";

describe("loitering on authored collision", () => {
    it("never crosses ground a player cannot stand on, in any sector", () => {
        for (const sector of WILD_SECTOR_IDS) for (const id of ["chronicle-scribe", "legacy-sage", "story-one", "pet-mentor-tomoe:1"]) {
            const walkable = (tile: number) => isWalkableTile(sector, tile);
            const home = nearestWalkableTile(sector, sectorWandererHomeTile(id, sector));
            let previous = loiterPositionAt(id, home, 0, walkable);
            for (let time = 0; time <= 40_000; time += 100) {
                const pose = loiterPositionAt(id, home, time, walkable);
                // Both tiles a pose straddles must be walkable, not just its rounded tile.
                for (const col of [Math.floor(pose.col + 1e-9), Math.ceil(pose.col - 1e-9)]) for (const row of [Math.floor(pose.row + 1e-9), Math.ceil(pose.row - 1e-9)]) {
                    assert(walkable(row * 12 + col), `${id} in sector ${sector} crosses tile ${row * 12 + col} at ${time}ms`);
                }
                assert(Math.hypot(pose.col - previous.col, pose.row - previous.row) <= 0.081);
                previous = pose;
            }
        }
    });
});

describe("passive wanderer loitering", () => {
    it("uses the open side of a post even if the preferred directions are blocked", () => {
        for (const neighbor of [63, 65, 52, 76]) {
            const allowed = new Set([64, neighbor]);
            const poses = Array.from({length: 40}, (_, i) => loiterPositionAt("clerk", 64, i * 250, tile => allowed.has(tile)));
            assert.ok(poses.some(p => p.walking), String(neighbor));
            assert.ok(poses.some(p => p.col + p.row * 12 === neighbor));
        }
    });
    it("is repeatable at the same world time but changes across visits", () => {
        const at = (time: number) => loiterPositionAt("legacy-sage", 64, time);
        assert.deepEqual(at(1_000_000), at(1_000_000));
        const visited = new Set(Array.from({ length: 60 }, (_, i) => {
            const pose = at(1_000_000 + i * 1_000);
            return `${pose.col.toFixed(2)},${pose.row.toFixed(2)}`;
        }));
        assert.ok(visited.size > 12, "the same actor should be seen at several places along its route");
    });

    it("stays near its home tile and moves continuously", () => {
        for (const home of [26, 64, 105]) {
            const homeCol = home % 12;
            const homeRow = Math.floor(home / 12);
            let previous = loiterPositionAt(`actor-${home}`, home, 0);
            for (let time = 100; time <= 60_000; time += 100) {
                const pose = loiterPositionAt(`actor-${home}`, home, time);
                assert.ok(pose.col >= 1 && pose.col <= 10);
                assert.ok(pose.row >= 1 && pose.row <= 10);
                assert.ok(Math.hypot(pose.col - homeCol, pose.row - homeRow) <= 3);
                assert.ok(Math.hypot(pose.col - previous.col, pose.row - previous.row) <= 0.081,
                    "a route loop must not teleport the actor");
                previous = pose;
            }
        }
    });

    it("staggers different actors at the same home", () => {
        const a = loiterPositionAt("story-one", 64, 1_000_000);
        const b = loiterPositionAt("story-two", 64, 1_000_000);
        assert.notDeepEqual({ col: a.col, row: a.row }, { col: b.col, row: b.row });
    });
});

it("a place never strolls: with nowhere to walk it stays on its tile", () => {
    for (const figure of ["bandit-holdout", "bandit-holdout-ruin", "rift-mouth-narrow", "storehouse-hatch", "weekly-camp", "relay-post", "road-waymarker"]) assert.equal(isPlaceFigure(figure), true, figure);
    for (const figure of ["weekly-captain", "manhunt-deserter", "smuggler-buyer", undefined]) assert.equal(isPlaceFigure(figure), false, String(figure));
    for (let time = 0; time < 60_000; time += 250) {
        const pose = loiterPositionAt("bandit-holdout-x", 78, time, () => false);
        assert.deepEqual([pose.col, pose.row, pose.walking], [6, 6, false]);
    }
});
