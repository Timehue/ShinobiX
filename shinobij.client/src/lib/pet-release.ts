import { petConsumableById, petPveGearById } from "../data/pet-config";
import { petDisplayName } from "./pet";
import type { Pet } from "../types/pet";

/** Summon gear is spent on install. The unused battle item goes back in the bag. */
export function petReleasePrompt(pet: Pet, sanctuary = false): string {
    const { pve, pveDurability = 0, consumable } = pet.loadout ?? {};
    const item = petConsumableById(consumable);
    const lines = [`Release ${petDisplayName(pet)}${sanctuary ? " from your Sanctuary" : ""}? This cannot be undone.`];
    if (pve && pveDurability > 0) {
        lines.push(`${petPveGearById(pve)?.name ?? "Summon gear"} will be discarded with ${pveDurability} summon${pveDurability === 1 ? "" : "s"} left.`);
    }
    if (item) lines.push(`${item.name} will return to your bag.`);
    return lines.join(" ");
}
