// The week's Clan Boss stands in its operation sector like the world boss does
// (owner, 2026-12-02), and clicking it opens the clan's own Boss lobby, where
// only clanmates can join a party.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { isWalkableTile } from "../../../shared/sector-walk-mask";
import { TAILED_BEAST_IDS } from "../../../shared/tailed-beast-art";
import { CLAN_BOSS_WALK_SHEETS, clanBossWalkSheet } from "./clan-boss-map-art";
import { clanBossPatrol, tilesAlong, worldBossPatrol, type WorldBossPatrol } from "./world-boss-patrol";
import { sectorExits } from "../../../shared/sector-links";
import { clanBossSectorTile, tileSpan, worldBossGround, worldBossSectorTile } from "./world-boss-sector-placement";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
// The four bosses' operation sectors (api/clan-boss/_storage.ts CLAN_BOSSES).
const CLAN_BOSS_SECTORS = [66, 8, 64, 40];

test("each Clan Boss stands on open ground in its sector, apart from the world boss", () => {
    const storage = read("../../../api/clan-boss/_storage.ts");
    const sectors = [...storage.matchAll(/sectorId: (\d+) \}/g)].map(match => Number(match[1]));
    assert.deepEqual(sectors.sort((a, b) => a - b), [...CLAN_BOSS_SECTORS].sort((a, b) => a - b), "a boss moved: update this list");
    for (const sector of CLAN_BOSS_SECTORS) {
        const walkable = (tile: number) => isWalkableTile(sector, tile);
        const tile = clanBossSectorTile(sector, walkable);
        assert.ok(isWalkableTile(sector, tile), `sector ${sector}: tile ${tile} is not walkable`);
        assert.equal(clanBossSectorTile(sector, walkable), tile, "placement must be deterministic");
        assert.ok(Math.floor(tile / 12) >= 3, `sector ${sector}: the boss's head would leave the board`);
        const world = worldBossSectorTile(sector, walkable);
        assert.ok(tileSpan(tile % 12 - world % 12, Math.floor(tile / 12) - Math.floor(world / 12)) >= 3, `sector ${sector}: it stands in the world boss's taps`);
        const ground = worldBossGround(sector, walkable);
        assert.ok(ground.footprint(tile).length > 0, `sector ${sector}: nothing on the board opens it`);
        assert.ok(ground.clearOfExits(tile), `sector ${sector}: it covers a road exit`);
    }
});

test("the Clan Boss shows only to a clan member and opens the clan's own Boss lobby", () => {
    const hook = read("../components/ClanBossMapOverlay.tsx");
    assert.match(hook, /view\.inClan && view\.boss && view\.myClan && !view\.myClan\.killed/, "only a clan member whose clan has not killed it this week");
    assert.match(hook, /sessionStorage\.setItem\("clan\.initialView", "boss"\)/);
    assert.match(hook, /navigate\("clan"\)/);
    const worldMap = read("../screens/WorldMap.tsx");
    assert.match(worldMap, /useClanBossMap\(globalViewOpen && Boolean\(character\.clan\), character\.name, setScreen\)/);
    assert.match(worldMap, /clanBoss=\{sectorIsCurrent \? clanBossStandeeIn\(selectedSector\) : null\}/, "only in the sector the player stands in");
    assert.match(read("../components/WorldSectorOverlayLayer.tsx"), /clanBoss && <SectorClanBossStandee/);
    // The lobby it opens is clan-only on the server.
    const party = read("../../../api/clan-boss/_party.ts");
    assert.match(party, /party\.clanName !== player\.clanName\) return \{ ok: false, status: 403, code: 'wrong-clan'/);
    assert.match(read("../../../api/clan-boss/party.ts"), /target\.clanName !== party\.clanName\) return \{ ok: false, status: 400, code: 'invalid-clanmate'/);
});

test("the Clan Boss paces its own sector on walkable ground, starting and ending on its spot", () => {
    for (const sector of CLAN_BOSS_SECTORS) {
        const walkable = (tile: number) => isWalkableTile(sector, tile);
        const patrol = clanBossPatrol(sector, walkable);
        const home = clanBossSectorTile(sector, walkable);
        assert.equal(patrol.restTile, home, `sector ${sector}: it rests where it stands without a walk sheet`);
        assert.equal(patrol.waypoints[0], home, `sector ${sector}: the walk starts from its spot`);
        assert.ok(patrol.cycleMs > 0, `sector ${sector}: it has room to walk`);
        for (let i = 1; i < patrol.waypoints.length; i += 1) {
            for (const tile of tilesAlong(patrol.waypoints[i - 1]!, patrol.waypoints[i]!)) {
                assert.ok(isWalkableTile(sector, tile), `sector ${sector}: the walk crosses blocked tile ${tile}`);
            }
        }
        const back = patrol.poseAt(patrol.cycleMs - 1);
        assert.ok(Math.abs(back.col - home % 12) < 0.01 && Math.abs(back.row - Math.floor(home / 12)) < 0.01, `sector ${sector}: the loop closes on its spot`);
        assert.deepEqual(clanBossPatrol(sector, walkable).waypoints, patrol.waypoints, "deterministic, so every clan member agrees");
    }
});

test("the clan patrol clears the world boss's entire route, including pauses and reduced motion", () => {
    const sweep = (patrol: WorldBossPatrol) => new Set([patrol.restTile,
        ...patrol.waypoints.flatMap((t, i, path) => tilesAlong(path[i - 1] ?? t, t))]);
    for (const sector of CLAN_BOSS_SECTORS) {
        const roads = [null, ...sectorExits(sector).map(exit => exit.destinationSector)];
        for (const obstacles of [true, false]) for (const from of roads) for (const to of roads) {
            const walkable = (t: number) => isWalkableTile(sector, t, obstacles);
            const world = worldBossPatrol(sector, from, to, walkable);
            const clan = clanBossPatrol(sector, walkable, world);
            const route = sweep(world);
            for (const t of sweep(clan)) {
                assert.ok(walkable(t) && clan.footprint(t).length);
                for (const w of route) {
                    assert.ok(Math.abs(t % 12 - w % 12) >= 3 || Math.abs(Math.floor(t / 12) - Math.floor(w / 12)) >= 4,
                        `${from} → ${sector} → ${to}: clan on ${t} overlaps world on ${w}`);
                }
            }
        }
    }
});

test("every Clan Boss and tailed beast has a four-frame walk sheet that exists", () => {
    const bosses = ["oni-warlord", "abyss-leviathan", "fallen-kage", "stone-golem", ...TAILED_BEAST_IDS];
    assert.deepEqual(Object.keys(CLAN_BOSS_WALK_SHEETS).sort(), [...bosses].sort());
    for (const [bossId, walk] of Object.entries(CLAN_BOSS_WALK_SHEETS)) {
        assert.equal(walk.facing, "left", `${bossId}: its .txt spec says it faces left`);
        const file = new URL(`../../public${walk.sheet}`, import.meta.url);
        assert.ok(existsSync(file), `${bossId}: ${walk.sheet} is registered but missing`);
        assert.equal(clanBossWalkSheet(bossId), walk);
    }
    assert.equal(clanBossWalkSheet("toString"), null);
    const standee = read("../components/SectorClanBossStandee.tsx");
    assert.match(standee, /if \(!walk \|\| !node \|\| patrol\.cycleMs <= 0/, "no sheet, no walk: a still painting never slides");
    assert.match(standee, /animation\.currentTime = worldBossServerNow\(\) % patrol\.cycleMs/, "on the server's clock");
    const css = read("../styles/world-boss-map.css");
    assert.match(css, /\.sector-world-boss\.is-walking \.sector-world-boss-sprite \{\s*animation: world-boss-walk [\d.]+s steps\(4, jump-none\)/,
        "every boss on the map, world or clan, steps through all four frames");
    assert.doesNotMatch(css, /world-boss-walk [\d.]+s steps\((?!4, jump-none\))/, "no walk rule may skip a frame");
});

test("the Clan Boss reuses the world boss's board layer, so it never takes a wanderer's or marker's taps", () => {
    const css = read("../styles/world-boss-map.css");
    const standee = read("../components/SectorClanBossStandee.tsx");
    assert.match(standee, /className="sector-world-boss-track"/);
    assert.match(standee, /className="sector-world-boss is-clan-boss/);
    assert.doesNotMatch(css.slice(css.indexOf(".sector-world-boss.is-clan-boss")), /z-index/, "the clan rules must not lift it over other markers");
});
