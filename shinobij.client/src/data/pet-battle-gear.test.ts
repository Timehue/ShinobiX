import { strict as assert } from "node:assert";
import test from "node:test";
import type { Pet } from "../types/pet";
import { applyPetPvpGear, petConsumableCharges, petConsumables, petPvpGear } from "./pet-battle-gear";
import {
    isPetUnlockItem, PET_SUPPLY_HOLD_CAP, petConsumableById, petPvpGearById,
    petSlotAcceptsItem, petSupplyHoldCap, stackableItemIds,
} from "./pet-config";

const pet: Pet = {
    id: "reed", name: "Reed", rarity: "rare", level: 20, xp: 0, maxLevel: 100,
    hp: 1000, attack: 100, defense: 100, speed: 100, jutsus: [], unlockedForPve: true,
};

test("the Yard and the battle worker use the same permanent gear and consumable definitions", () => {
    for (const item of petPvpGear) {
        assert.equal(petPvpGearById(item.id), item);
        assert.equal(petSlotAcceptsItem("pvp", item.id), true);
        assert.equal(petSlotAcceptsItem("consumable", item.id), false);
        assert.equal(isPetUnlockItem(item.id), true);
        assert.equal(petSupplyHoldCap(item.id), null);
        assert.equal(stackableItemIds.has(item.id), false);
        const equipped = { ...pet, loadout: { pvp: item.id } };
        const stats = applyPetPvpGear(equipped);
        assert.equal(stats.attack, 100 + (item.atkPct ?? 0), item.id);
        assert.equal(stats.defense, 100 + (item.defPct ?? 0), item.id);
        assert.equal(stats.speed, 100 + (item.spdPct ?? 0), item.id);
        assert.equal(stats.hp, 1000 + 10 * (item.hpPct ?? 0), item.id);
        assert.deepEqual(equipped, { ...pet, loadout: { pvp: item.id } });
    }
    for (const item of petConsumables) {
        assert.equal(petConsumableById(item.id), item);
        assert.equal(petSlotAcceptsItem("pvp", item.id), false);
        assert.equal(petSlotAcceptsItem("consumable", item.id), true);
        assert.equal(isPetUnlockItem(item.id), false);
        assert.equal(petSupplyHoldCap(item.id), PET_SUPPLY_HOLD_CAP);
        assert.equal(stackableItemIds.has(item.id), true);
        const charges = petConsumableCharges({ ...pet, loadout: { consumable: item.id } });
        assert.deepEqual(Object.entries(charges).filter(([, value]) => value > 0), [[item.effect, item.value ?? 1]]);
    }
});

test("empty, unknown and swapped gear and consumable slots give no extra stats or charges", () => {
    const empty = petConsumableCharges(pet);
    assert.ok(Object.values(empty).every(value => value === 0));
    for (const loadout of [{}, { pvp: "retired", consumable: "missing" },
        { pvp: petConsumables[0].id, consumable: petPvpGear[0].id }]) {
        const equipped = { ...pet, loadout };
        assert.equal(applyPetPvpGear(equipped), equipped);
        assert.deepEqual(petConsumableCharges(equipped), empty);
    }
});
