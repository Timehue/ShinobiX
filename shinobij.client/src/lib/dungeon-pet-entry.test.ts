import assert from "node:assert/strict";
import test from "node:test";
import type { Character } from "../types/character";
import { activeCarriedPets } from "./entitlements";
import { activeClientBreedingParentIds, availableWarfrontPetCount, hollowGateCompanion } from "./pet";
import { dungeonPetResumeId, petChallengeChoices } from "./dungeon-pet-entry";

test("challenge eligibility keeps Hatchery parents and both expedition states out of a new fight", () => {
    const character = {
        activePetId: "parent", pets: [
            { id: "unclaimed", expedition: { endsAt: 50 } },
            { id: "away", expedition: { endsAt: 51 } },
            { id: "parent" },
            { id: "ready", training: { endsAt: 51 }, breedingSessionId: "lineage" },
        ],
    } as Character;
    const eligible = activeCarriedPets(character);
    const rows = petChallengeChoices(eligible, new Set(["parent"]), 50);
    assert.equal(rows[0].pet.id, "parent");
    assert.match(rows[0].reason!, /Hatchery/);
    assert.match(rows[1].reason!, /results unclaimed/);
    assert.match(rows[2].reason!, /On expedition/);
    assert.equal(rows.find(r => !r.reason)?.pet.id, "ready");
    assert.equal(petChallengeChoices(eligible, new Set(), 50)[0].reason, null);
});

test("only the active guardian or Hold uses its own saved battle, and Hold losses allow a fresh pick", () => {
    const run = { token: "dungeonrun01", startedAt: 1, petArenaSessionId: "guardian1", petHoldArenaSessionId: "bosshold1" };
    const seal = { kind: "dungeon-seal" as const, runToken: run.token };
    const hold = { ...seal, slot: "hold" as const };
    assert.equal(dungeonPetResumeId(run, seal), "guardian1");
    assert.equal(dungeonPetResumeId(run, hold), "bosshold1");
    assert.equal(dungeonPetResumeId(run, { ...hold, runToken: "older" }), undefined);
    assert.equal(dungeonPetResumeId(run, { kind: "story-event", eventId: "door", petId: "fox" }), undefined);
    assert.equal(dungeonPetResumeId({ token: run.token, startedAt: 1 }, seal), undefined);
    for (const petHoldLastOutcome of ["loss", "draw", "win"] as const) {
        const result = { ...run, petHoldLastProofId: "bosshold1", petHoldLastOutcome };
        assert.equal(dungeonPetResumeId(result, hold), petHoldLastOutcome === "win" ? "bosshold1" : undefined);
        assert.equal(dungeonPetResumeId(result, seal), "guardian1");
        assert.equal(dungeonPetResumeId({ ...result, petHoldArenaSessionId: "bosshold2" }, hold), "bosshold2");
    }
});

test("Hollow Gate needs its active lead while Tactical Arena counts the rest of the available team", () => {
    const lead = { id: "parent", unlockedForPve: true, training: { endsAt: 1000 } };
    const ally = { id: "ally", breedingSessionId: "lineage" };
    const resting = { id: "returned", expedition: { endsAt: 1 } };
    const character = { activePetId: lead.id, pets: [lead, ally, resting],
        petBreeding: { state: "breeding", readyAt: 100, parentIds: [lead.id, "other"] } } as unknown as Character;
    const parents = activeClientBreedingParentIds(character, 99);
    const freed = activeClientBreedingParentIds(character, 100);
    assert.match(hollowGateCompanion(character, parents)?.reason ?? "", /Hatchery/);
    assert.equal(availableWarfrontPetCount(character.pets, parents), 1);
    assert.equal(hollowGateCompanion(character, freed)?.reason, null);
    assert.equal(availableWarfrontPetCount(character.pets, freed), 2);
    assert.match(hollowGateCompanion({ ...character, activePetId: ally.id })?.reason ?? "", /PvE/);
    assert.match(hollowGateCompanion({ ...character, activePetId: resting.id })?.reason ?? "", /unclaimed/);
    assert.equal(hollowGateCompanion({ ...character, activePetId: "absent" }), null);
});
