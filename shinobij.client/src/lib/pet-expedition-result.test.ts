import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Pet } from "../types/pet";
import { petXpNeeded } from "./pet-balance";
import type { Character } from "../types/character";
import { authoritativePetExpeditionGains, matchesPetHaul, savedDeparture, type DepartureReply, type HaulReply } from "./pet-expedition-result";

function pet(overrides: Partial<Pet> = {}): Pet {
  return {
    id: "pet-1",
    name: "Ember Fox",
    element: "Fire",
    rarity: "standard",
    level: 20,
    maxLevel: 100,
    xp: 25,
    hp: 100,
    attack: 20,
    defense: 18,
    speed: 16,
    happiness: 80,
    jutsus: [],
    ...overrides,
  } as Pet;
}

describe("authoritative expedition reward presentation", () => {
  it("derives exact stat deltas from the returned server pet", () => {
    const result = authoritativePetExpeditionGains(
      pet(),
      pet({ xp: 145, hp: 110, attack: 22, defense: 21, speed: 17 }),
    );
    assert.deepEqual(result, {
      xp: 120,
      leveledUp: false,
      statSummary: "+2 ATK · +3 DEF · +1 SPD · +10 HP",
    });
  });

  it("counts XP correctly across a level boundary", () => {
    const needed = petXpNeeded(20);
    const result = authoritativePetExpeditionGains(
      pet({ level: 20, xp: needed - 10 }),
      pet({ level: 21, xp: 35 }),
    );
    assert.equal(result.xp, 45);
    assert.equal(result.leveledUp, true);
  });

  it("never presents negative progress when authority returns a correction", () => {
    const result = authoritativePetExpeditionGains(pet({ xp: 500 }), pet({ xp: 100 }));
    assert.equal(result.xp, 0);
    assert.equal(result.statSummary, "");
  });
});


describe("matching a companion expedition to its saved trip", () => {
  const player = "Wren";
  const launchId = "12300000-0000-4000-8000-000000000003";
  const token = launchId.replaceAll("-", "");
  const choice = { type: "scout", risk: "safe", provision: "none" } as const;
  const trip = { ...choice, token, startedAt: 12_000, endsAt: 2_712_000, durationMs: 2_700_000 };
  const departure = {
    ok: true, token, endsAt: trip.endsAt, durationMinutes: 45, replayed: false, _saveVersion: 3,
    character: { name: player, pets: [pet({ expedition: trip })] } as Character,
  };
  const haul = {
    ok: true, expeditionToken: token, petId: "pet-1", returnChoice: "secure", returnOutcome: "secured",
    expeditionXp: 0, ryoEarned: 36, foundBone: 1, foundAura: 0, foundFate: 0, petXpEarned: 120,
    materialRewards: [{ itemId: "hunt-wolf-fang", count: 1 }], happinessCost: 0, missionsCompleted: [],
  } satisfies HaulReply;

  it("accepts the saved route and only recovers different settings on a replay", () => {
    const verify = (fields: Partial<DepartureReply>) => savedDeparture({ ...departure, ...fields }, " wREN ", "pet-1", launchId, choice);
    assert.deepEqual(verify({}), trip);
    for (const fields of [{ ok: false }, { endsAt: 1 }, { token: null }, { durationMinutes: 30 },
      { _saveVersion: 0 }, { replayed: undefined }, { character: { ...departure.character, name: "Finch" } },
      { character: { ...departure.character, pets: [pet()] } }]) assert.equal(verify(fields), undefined);
    assert.equal(savedDeparture(departure, player, "pet-2", launchId, choice), undefined);
    assert.equal(savedDeparture(departure, player, "pet-1", launchId + "a", choice), undefined);
    const changed = { ...choice, risk: "bold" } as const;
    assert.equal(savedDeparture(departure, player, "pet-1", launchId, changed), undefined);
    assert.deepEqual(savedDeparture({ ...departure, replayed: true }, player, "pet-1", launchId, changed), trip);
  });

  it("checks the original decision and complete reward before reporting any payout", () => {
    const verify = (fields: Partial<HaulReply>) => matchesPetHaul({ ...haul, ...fields }, "pet-1", token, "secure");
    assert.ok(verify({}));
    assert.ok(verify({ expeditionXp: 135, escortXp: 23 }));
    assert.equal(verify({ expeditionXp: 135, escortXp: 136 }), false);
    assert.equal(verify({ escortXp: -1 }), false);
    assert.equal(verify({ escortXp: 0.1 }), false);
    assert.ok(verify({ replayed: true, returnChoice: "investigate", returnOutcome: "setback" }));
    assert.ok(verify({ replayed: true, returnChoice: "investigate", returnOutcome: "discovery" }));
    for (const delta of [
      { ok: false }, { reason: "failed" }, { petId: "pet-2" }, { expeditionToken: "other" },
      { returnChoice: "investigate", returnOutcome: "discovery" }, { returnOutcome: "setback" },
      { ryoEarned: -1 }, { expeditionXp: Number.NaN }, { foundFate: 0.25 }, { petXpEarned: Infinity },
      { materialRewards: [null] }, { materialRewards: [{ itemId: "", count: 1 }] },
      { missionsCompleted: [{ name: "Return", xpReward: -1 }] },
    ]) assert.equal(verify(delta as Partial<HaulReply>), false, JSON.stringify(delta));
    assert.equal(matchesPetHaul(haul, "pet-1", undefined, "secure"), false);
  });
});
