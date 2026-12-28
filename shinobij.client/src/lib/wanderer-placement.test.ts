import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PAINTED_GEAR_TILES, sectorStrideTile, sectorWandererHomeTile, synthSageWanderer } from "./wanderer-placement";
import { worldCanvasHiddenTile } from "../../../shared/world-canvas-hidden";
import { loiterPositionAt, loiterRouteClearsTiles } from "./wanderer-loiter";
import { synthChronicleScribe } from "./chronicle-scribe";
import { synthRiftGiver } from "./hollow-rifts";
import { synthStoryReckoningWanderer } from "./story-reckonings";
import { synthRoadWanderer } from "./story-road-events";
import { PET_MENTOR_SECTOR, petMentorWandererFor } from "./pet-tutorial-mentor";
import { rollEmissarySpawn, EMISSARY_DEFS } from "./legacy-emissaries";
import { hollowRifts } from "../data/hollow-rifts";
import { storyReckonings } from "../data/story-reckonings";
import { storyRoadEvents } from "../data/story-road-events";
import { lifeStandingTiles } from "../../../shared/sector-life-standing";
import { lifeForegroundTiles } from "../../../shared/sector-life-path";
import { isWalkableTile, nearestWalkableTile } from "../../../shared/sector-walk-mask";
import { PLAYABLE_WILD_SECTOR_IDS, WILD_SECTOR_IDS } from "../../../shared/sector-geo";
import { wandererDayBucketFromMs } from "../../../shared/wanderer-roster";
import { FRONTIER_SITES, frontierRestSpot } from "../../../shared/sector-frontier-work";
import type { Character } from "../types/character";
import type { Wanderer } from "./wanderers";

const gap = (a: number, b: number) => Math.max(Math.abs(a % 12 - b % 12), Math.abs(Math.floor(a / 12) - Math.floor(b / 12)));
/** The nearest resident standing tile, in tiles (1 = beside it, 0 = on it). */
const residentGap = (sector: number, tile: number) => lifeStandingTiles(sector).reduce((least, other) => Math.min(least, gap(tile, other)), Infinity);

/** The closest the rendered loiter walk comes to a resident standing tile, sampled
 *  over a full loop (1 = it brushes beside one, 0 = it steps onto one). */
function walkGap(id: string, sector: number, home: number) {
    const walkable = (tile: number) => isWalkableTile(sector, tile);
    let least = Infinity;
    for (let at = 0; at < 30_000; at += 100) {
        const pose = loiterPositionAt(id, home, at, walkable);
        for (const tile of lifeStandingTiles(sector)) least = Math.min(least, Math.max(Math.abs(pose.col - tile % 12), Math.abs(pose.row - Math.floor(tile / 12))));
    }
    return least;
}
const besideResidents = (sector: number) => Array.from({ length: 144 }, (_, tile) => tile).filter((tile) => residentGap(sector, tile) <= 1);
const INTERIOR = Array.from({ length: 64 }, (_, i) => (2 + Math.floor(i / 8)) * 12 + 2 + i % 8);

it("keeps each story wanderer's whole walking loop clear of the loft, mill, farmhouse and inn", () => {
    for (const sector of [7, 43, 45]) for (const event of storyRoadEvents) {
        const home = sectorWandererHomeTile(event.id, sector);
        assert(loiterRouteClearsTiles(event.id, home, t => isWalkableTile(sector, t), lifeForegroundTiles(sector)),
            `${sector}:${home} hides ${event.id}`);
    }
});

/** The actor never stands on or beside a resident's standing tile, and never walks
 *  onto one. Wherever the sector has room for it, the whole walk keeps a free tile
 *  between the actor and every resident. */
function assertClearOfResidents(wanderer: Wanderer, sector: number) {
    const label = `${wanderer.name} (${wanderer.id}) at tile ${wanderer.homeTile} in sector ${sector}`;
    const walkable = (tile: number) => isWalkableTile(sector, tile);
    assert.ok(walkable(wanderer.homeTile), `${label} stands on walkable ground`);
    assert.ok(residentGap(sector, wanderer.homeTile) >= 2, `${label} stands on or beside a resident`);
    const walk = walkGap(wanderer.id, sector, wanderer.homeTile);
    assert.ok(walk >= 1, `${label} walks onto a resident's tile`);
    const beside = besideResidents(sector);
    const room = INTERIOR.some((tile) => walkable(tile) && !worldCanvasHiddenTile(sector, tile) && loiterRouteClearsTiles(wanderer.id, tile, walkable, beside));
    if (room) assert.ok(walk >= 2, `${label} walks beside a resident although the sector has room`);
}

describe("recurring wanderer placement", () => {
    it("varies across sectors while remaining stable and inside the map", () => {
        for (const id of ["chronicle-scribe", "legacy-sage", "story-road-test", "pet-mentor-tomoe:1"]) {
            const tiles = Array.from({ length: 64 }, (_, sector) => sectorStrideTile(id, sector + 1));
            assert.equal(new Set(tiles).size, 64, `${id} should not return to the same area on nearby maps`);
            for (let sector = 1; sector <= 64; sector++) {
                const tile = tiles[sector - 1];
                assert.equal(tile, sectorStrideTile(id, sector));
                assert.equal(sectorWandererHomeTile(id, sector), sectorWandererHomeTile(id, sector));
                assert.ok(tile % 12 >= 2 && tile % 12 <= 9);
                assert.ok(Math.floor(tile / 12) >= 2 && Math.floor(tile / 12) <= 9);
            }
        }
    });

    it("is used by each formerly fixed-row story and service character", () => {
        const sources: Record<string, (sector: number) => Wanderer> = {
            scribe: synthChronicleScribe,
            sage: synthSageWanderer,
            rift: (sector) => synthRiftGiver(hollowRifts[0], sector),
            reckoning: (sector) => synthStoryReckoningWanderer(storyReckonings[0], sector),
            road: (sector) => synthRoadWanderer(storyRoadEvents[0], sector),
        };
        for (const [name, create] of Object.entries(sources)) {
            const wanderers = Array.from({ length: 8 }, (_, index) => create(index + 1));
            // Stepping off a resident can land two maps five apart on one tile
            // (adjacent stride tiles), so only neighbouring maps must differ here.
            for (let i = 1; i < wanderers.length; i++) assert.notEqual(wanderers[i].homeTile, wanderers[i - 1].homeTile,
                `${name} should appear in different areas on consecutive maps`);
            for (const wanderer of wanderers) {
                assert.equal(wanderer.movement, "stationary", `${name} should stay passive`);
                assert.deepEqual(wanderer.waypoints, [wanderer.homeTile]);
            }
        }
    });

    it("keeps the stride tile when the whole walk clears residents and foreground scenery", () => {
        for (const sector of WILD_SECTOR_IDS) for (const id of ["chronicle-scribe", "legacy-sage", ...storyRoadEvents.map((event) => event.id)]) {
            const stride = nearestWalkableTile(sector, sectorStrideTile(id, sector));
            const visible = !worldCanvasHiddenTile(sector, stride) && loiterRouteClearsTiles(id, stride, tile => isWalkableTile(sector, tile), [...lifeForegroundTiles(sector), ...(FRONTIER_SITES[sector]?.clearance ?? [])]);
            if (visible && walkGap(id, sector, stride) >= 2) assert.equal(sectorWandererHomeTile(id, sector), stride, `${id} in sector ${sector}`);
        }
    });
});

describe("quest givers and sector residents", () => {
    it("never put a story, rift, reckoning or service giver on or beside a resident's standing tile", () => {
        const mentorCharacter = { level: 100, pets: [{}] } as unknown as Pick<Character, "level" | "pets" | "petTutorialProgress">;
        for (const sector of PLAYABLE_WILD_SECTOR_IDS) {
            const givers = [
                synthChronicleScribe(sector),
                synthSageWanderer(sector),
                ...petMentorWandererFor(mentorCharacter, sector),
                ...hollowRifts.map((rift) => synthRiftGiver(rift, sector)),
                ...storyReckonings.map((quest) => synthStoryReckoningWanderer(quest, sector)),
                ...storyRoadEvents.map((event) => synthRoadWanderer(event, sector)),
            ];
            for (const giver of givers) assertClearOfResidents(giver, sector);
        }
    });

    it("never put a Legacy Emissary on or beside a resident's standing tile, in either spawn mode", () => {
        let roaming = 0, fixed = 0;
        for (let bucket = 9000; bucket < 9120; bucket++) {
            for (const sector of PLAYABLE_WILD_SECTOR_IDS) {
                const spawn = rollEmissarySpawn("aki", 60, null, bucket, sector);
                if (!spawn) continue;
                roaming++;
                assertClearOfResidents(spawn.wanderer, spawn.sector);
            }
            for (const def of EMISSARY_DEFS) {
                const spawn = rollEmissarySpawn("aki", 60, def.categories[0], bucket);
                if (!spawn) continue;
                fixed++;
                if (PLAYABLE_WILD_SECTOR_IDS.includes(spawn.sector)) assertClearOfResidents(spawn.wanderer, spawn.sector);
            }
        }
        assert.ok(roaming > 50 && fixed > 50, `probe range exercised both modes (${roaming} roaming, ${fixed} fixed)`);
    });

    it("keeps the mentor and her lesson on one clear post in Blossom Grove", () => {
        const owner = { level: 100, pets: [{}] } as unknown as Pick<Character, "level" | "pets" | "petTutorialProgress">;
        for (const sector of WILD_SECTOR_IDS) {
            const people = petMentorWandererFor(owner, sector);
            assert.equal(people.length, sector === PET_MENTOR_SECTOR ? 1 : 0);
            if (!people.length) continue;
            const [mentor] = people;
            assert.equal(mentor.homeTile, sectorWandererHomeTile(mentor.id, sector));
            assert.equal(mentor.movement, "stationary");
            assert.deepEqual(mentor.waypoints, [mentor.homeTile]);
            assertClearOfResidents(mentor, sector);
        }
    });

    it("still leaves the Hollow Road's painted gear clear after stepping off residents", () => {
        const site = FRONTIER_SITES[55], gear = [frontierRestSpot(55, 79), site.stop, site.inspection, ...site.clearance];
        const walkable = (tile: number) => isWalkableTile(55, tile);
        // Exercise the real caravan post plus every historic placement key.
        for (const id of ["post-qb-caravan", ...EMISSARY_DEFS.map(def => "legacy-emissary-" + def.slug)]) {
            const tile = sectorWandererHomeTile(id, 55);
            assert.ok(loiterRouteClearsTiles(id, tile, walkable, gear), `${id} at ${tile} crosses the Hollow Road gear`);
        }
    });

    it("moves Mapless Ojii off Gen's road stop in sector 55 (2026-10-23, 18:00-24:00 UTC)", () => {
        const bucket = wandererDayBucketFromMs(Date.UTC(2026, 9, 23, 18));
        assert.equal(rollEmissarySpawn("auditninja", 85, null, bucket, 55), null);
        const spawn = rollEmissarySpawn("auditninja", 85, null, bucket);
        assert.ok(spawn);
        assert.equal(spawn.def.slug, "mapless-ojii");
        assert.equal(spawn.sector, 25);
        assertClearOfResidents(spawn.wanderer, spawn.sector);
        const homeTile = sectorWandererHomeTile(spawn.wanderer.id, 55);
        assert.ok(lifeStandingTiles(55).includes(70), "Gen rests at tile 70");
        assert.ok(gap(homeTile, 70) >= 2, `Ojii stands at ${homeTile}, beside Gen's 70`);
        assertClearOfResidents({ ...spawn.wanderer, homeTile }, 55);
    });
});

describe("painted frontier gear", () => {
    it("matches the frontier sites' clearance", () => {
        for (const sector of [55, 60]) assert.deepEqual(PAINTED_GEAR_TILES[sector], FRONTIER_SITES[sector]?.clearance);
    });
});
