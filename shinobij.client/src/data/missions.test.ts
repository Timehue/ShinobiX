import { test } from "node:test";
import assert from "node:assert/strict";
import { builtinFetchMissions, builtinHuntMissions, fieldMissionNextAction, fieldMissionNotice, fieldMissionSteps, fieldMissionRaidNeeded, nextFieldMissionObjective, sortFieldMissions } from "./missions";
import type { CreatorMission, MissionRank } from "../types/missions";

function mission(id: string, rank: MissionRank, name = id): CreatorMission {
    return {
        id,
        name,
        rank,
        description: "Test field contract",
        type: "fetchExplore",
        targetSector: 1,
        exploreCount: 1,
        levelReq: 1,
        xpReward: 1,
        ryoReward: 1,
        staminaReward: 0,
    };
}

test("hunt descriptions never name a sector, because the trail starts away from the beast", () => {
    assert.equal(builtinHuntMissions.length, 10);
    for (const hunt of builtinHuntMissions) {
        assert.doesNotMatch(hunt.description, /Sector \d/, hunt.id);
        assert.match(hunt.description, /follow the hunt trail/, hunt.id);
    }
});

test("field missions follow shinobi progression order and alphabetize within a rank", () => {
    const source = [
        mission("s", "S Rank"),
        mission("a-zulu", "A Rank", "Zulu"),
        mission("d", "D Rank"),
        mission("b", "B Rank"),
        mission("c", "C Rank"),
        mission("a-alpha", "A Rank", "Alpha"),
    ];

    assert.deepEqual(
        sortFieldMissions(source).map((entry) => entry.id),
        ["d", "c", "b", "a-alpha", "a-zulu", "s"],
    );
    assert.equal(source[0].id, "s", "sorting does not mutate the supplied mission catalog");
});

test("field mission suggests the next objective while allowing either progress order", () => {
    const contract = { ...mission("fetch-d-supply-trail", "D Rank"), targetSector: 18, exploreCount: 3, raidCount: 1 };
    assert.equal(nextFieldMissionObjective(contract, 0, 0), "explore");
    assert.equal(nextFieldMissionObjective(contract, 3, 0), "raid");
    assert.equal(nextFieldMissionObjective(contract, 3, 1), "claim");
    assert.equal(nextFieldMissionObjective(contract, 99, 99), "claim");
    assert.equal(fieldMissionRaidNeeded(contract, 0), true);
    assert.equal(fieldMissionRaidNeeded(contract, 1), false);
    assert.deepEqual(fieldMissionNextAction(contract, 0, 0, 0), {
        objective: "explore", instruction: "World Map → Sector 18 → Explore.", label: "Explore Sector 18",
    });
    assert.deepEqual(fieldMissionNextAction(contract, 3, 0, 0), {
        objective: "raid", instruction: "Travel to one of the other three villages and raid its village guard from the outskirts.", label: "Go to an enemy village",
    });
    assert.deepEqual(fieldMissionNextAction(contract, 3, 0, 18), {
        objective: "raid", instruction: "Travel to one of the other three villages and raid its village guard from the outskirts.", label: "Go to an enemy village",
    });
    assert.equal(fieldMissionNextAction(contract, 3, 1, 18).label, "Claim reward");
    assert.equal(fieldMissionNextAction(contract, 0, 1, 18).objective, "explore");
});

test("a field contract names the sector, guard location and place to claim", () => {
    const contract = { ...mission("trail", "D Rank", "Supply Trail"), targetSector: 18, exploreCount: 3, raidCount: 1 };
    assert.equal(fieldMissionNotice(contract),
        "Supply Trail accepted. Explore 3 times in Sector 18. Raid another village's guard from the outskirts once. Claim your reward at the Mission Hall.");
    assert.equal(fieldMissionSteps(mission("sweep", "D Rank"), 0, 0), "Explore once in Sector 1.");
});

test("a corrected field receipt only asks for tasks that are still open", () => {
    const contract = { ...mission("trail", "C Rank"), targetSector: 32, exploreCount: 5, raidCount: 2 };
    assert.equal(fieldMissionNotice(contract, { exploreCount: 5, raidCount: 1 }),
        "The Mission Hall recorded 5/5 sweeps and 1/2 guard raids. Raid another village's guard from the outskirts once more.");
    assert.equal(fieldMissionSteps(contract, 4, 2), "Explore once more in Sector 32.");
    assert.equal(fieldMissionSteps(contract, 1, 2), "Explore 4 more times in Sector 32.");
    assert.equal(fieldMissionSteps(contract, 6, 3), "");
    assert.doesNotMatch(fieldMissionNotice(mission("sweep", "D Rank"), { exploreCount: 0, raidCount: 0 }), /raid/i);
});

test("every built-in field mission points to its own World Map sector", () => {
    for (const contract of builtinFetchMissions) {
        assert.equal(
            fieldMissionNextAction(contract, 0, 0, 0).instruction,
            `World Map → Sector ${contract.targetSector} → Explore.`,
        );
    }
    const customContract = { ...mission("custom-field", "C Rank"), targetSector: 27 };
    assert.equal(fieldMissionNextAction(customContract, 0, 0, 0).instruction, "World Map → Sector 27 → Explore.");
});
