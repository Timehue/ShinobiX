import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { hollowRifts } from '../data/hollow-rifts';
import { questRift, riftFoe } from '../../../shared/rift-guardians';
import { hollowGateBossDisplayName } from './hollow-gate-variant';
import {
    HOLLOW_GATE_ALPHA_CINEMATIC,
    HOLLOW_GATE_HOUND_COMBAT,
    hollowGateAlphaCinematicImage,
    hollowGateEncounterPresentation,
    hollowGateFloorProfile,
    victoryStory,
    hollowGateRiftFloorProfile,
    hollowGateHoundCombatImage,
    hollowGateLegacyRoomPrefabs,
    hollowGateRoomArt,
} from "./hollow-gate-presentation";

test("a floor from before the crypt board still gets a painting for every room", () => {
    // 20x6 board: room 0 is a 7x3 hall, room 1 a 3x3 cave, room 2 a 6x6 room.
    const width = 20, tiles = Array.from({ length: width * 6 }, (_, i) => {
        const x = i % width, y = Math.floor(i / width);
        const roomId = y < 3 && x < 7 ? 0 : y < 3 && x >= 8 && x < 11 ? 1 : x >= 12 && x < 18 ? 2 : null;
        return { kind: roomId == null ? "wall" : "empty", roomId };
    });
    const prefabs = hollowGateLegacyRoomPrefabs(tiles, width);
    assert.deepEqual(prefabs, { 0: "hall", 1: "small", 2: "room" });
    const art = hollowGateRoomArt(1, false, prefabs);
    assert.deepEqual(Object.keys(art ?? {}).sort(), ["0", "1", "2"]);
    assert.match(art![0], /crypt-threshold-hall-v1\.webp$/);
});

test('each quest shows its actual sentry, boss and evidence on every playable floor', () => {
    const names = new Set<string>(), clues = new Set<string>(), enemies = new Set<string>();
    const endings = new Set<string>();
    for (const quest of hollowRifts) {
        const id = questRift(quest.id)!;
        const boss = riftFoe(id, 'boss');
        const sentry = riftFoe(id, 'battle');
        assert.equal(boss.visual, quest.bossAiId);
        assert.equal(boss.name, quest.bossName);
        assert.equal(hollowGateBossDisplayName({ variant: { id } }), quest.bossName);
        enemies.add(sentry.visual);
        const ending = victoryStory(quest.floors, false, false, undefined, id);
        assert.doesNotMatch(ending, /[Aa]lpha|[Ff]erryman|[Ss]tair/);
        endings.add(ending);
        assert.equal(endings.size, enemies.size);
        for (let floor = 1; floor <= quest.floors; floor++) {
            const profile = hollowGateRiftFloorProfile(floor, quest.floors, quest.bossName, id);
            assert.equal(profile.floor, floor);
            names.add(profile.name);
            clues.add(profile.storyEcho);
            assert.equal(profile.houndName, sentry.name);
            assert.equal(profile.houndEpithet, quest.bossName);
            assert.doesNotMatch(JSON.stringify(profile), /Hollow Hound|Ferryman|Alpha Sanctum/);
            for (const kind of ['elite', 'ambush', 'battle', 'beast', 'boss'] as const) {
                const actor = hollowGateEncounterPresentation(floor, kind, false, undefined, id);
                const foe = riftFoe(id, kind);
                assert.equal(actor.name, foe.name);
                assert.equal(actor.signature, profile.signature);
                assert.equal(actor.image, foe.avatarImage);
                assert.ok(existsSync(new URL('../../public' + foe.avatarImage, import.meta.url)), foe.avatarImage);
            }
        }
    }
    assert.equal(enemies.size, hollowRifts.length);
    assert.equal(names.size, 16);
    assert.equal(clues.size, names.size);
});

test("every canonical Hollow Gate floor has a distinct authored identity", () => {
    const floors = Array.from({ length: 5 }, (_, index) => hollowGateFloorProfile(index + 1));
    assert.equal(new Set(floors.map((floor) => floor.name)).size, 5);
    assert.equal(new Set(floors.map((floor) => floor.houndName)).size, 5);
    assert.equal(new Set(floors.map((floor) => floor.signature)).size, 5);
    assert.equal(new Set(floors.map((floor) => floor.storyTitle)).size, 5);
    assert.equal(new Set(floors.map((floor) => floor.shrineTitle)).size, 5);
    assert.equal(new Set(floors.map((floor) => floor.petTrace)).size, 5);
    assert.equal(floors[4].name, "Alpha Sanctum");
    assert.equal(floors[4].houndName, "Hollow Hound Alpha");
});

test('twenty modern floor identities include three courts and distinct tablet stories', () => {
    const profiles = Array.from({ length: 20 }, (_, i) => {
        const floor = i + 1;
        const region = floor > 15 ? 'abyss' : floor > 10 ? 'sound' : floor > 5 ? 'vault' : undefined;
        const profile = hollowGateFloorProfile(floor, floor <= 5, region);
        assert.equal(profile.floor, floor);
        assert.doesNotMatch(Object.values(profile).join(' '), /hound|kennel|alpha/i);
        if (region) {
            const foe = hollowGateEncounterPresentation(floor, floor % 5 === 0 ? 'boss' : 'battle', false, region);
            assert.equal(foe.name, profile.houndName);
            assert.equal(foe.signature, profile.signature);
            assert.match(foe.image!, /^\/underground\/.*-v1\.webp$/);
        }
        return profile;
    });
    for (const key of ['name', 'storyTitle', 'storyEcho', 'lore'] as const)
        assert.equal(new Set(profiles.map(p => p[key])).size, 20, key);
});

test("encounter presentation preserves elite and ambush roles", () => {
    assert.equal(hollowGateEncounterPresentation(2, "elite").name, "Elite Veilrunner Hollow Hound");
    assert.equal(hollowGateEncounterPresentation(4, "ambush").name, "Ambushing Riftmaw Hollow Hound");
    assert.match(HOLLOW_GATE_ALPHA_CINEMATIC, /\.webp$/);
});

test("Hollow Hound art resolves canonical, published legacy, and bundled keys consistently", () => {
    assert.equal(hollowGateHoundCombatImage({ "shrine:hollow-hound": "/custom/canonical.webp" }), "/custom/canonical.webp");
    assert.equal(hollowGateHoundCombatImage({ "shrine:tile-hollow-beast": "/custom/published.webp" }), "/custom/published.webp");
    assert.equal(hollowGateHoundCombatImage({}), HOLLOW_GATE_HOUND_COMBAT);
    assert.equal(
        hollowGateAlphaCinematicImage({ "shrine:hollow-hound-alpha-cinematic": "/custom/alpha.webp" }),
        "/custom/alpha.webp",
    );
    assert.equal(hollowGateAlphaCinematicImage({}), HOLLOW_GATE_ALPHA_CINEMATIC);
});
