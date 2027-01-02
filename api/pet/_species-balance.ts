import { petJutsuPowerCeil } from '../_pet-stat-ceil.js';
import { alignOwnedPetElement, petTechniqueName, previousElementTemplate } from '../../shared/pet-element-history.js';
import { PET_CATALOG } from './_catalog.js';
import { normalizePetGrowth, petGrowthBaseStats } from './_growth.js';
import { PREVIOUS_PET_SPECIES_BASES } from './_species-balance-v1.js';

/** Apply species tuning once, independently of level/point migration. Sealed
 * battles retain their snapshots; owned roster reads/mutations persist this
 * through the existing versioned save boundary. */
export function rebalanceOwnedPetSpecies(
    pet: Record<string, unknown>,
    templateId: string,
): { pet: Record<string, unknown>; changed: boolean } {
    const template = PET_CATALOG[templateId];
    const previous = PREVIOUS_PET_SPECIES_BASES[templateId];
    const version = Number(template?.speciesBalanceVersion) || 0;
    if (!template || pet.rarity !== template.rarity || pet.origin === 'admin') return { pet, changed: false };
    const project = (value: Record<string, unknown>) =>
        alignOwnedPetElement(value, template, petJutsuPowerCeil(value.rarity));
    if (!previous || !version || Number(pet.speciesBalanceVersion) >= version) {
        const current = project(pet);
        return { pet: current, changed: current !== pet };
    }

    const base = petGrowthBaseStats(pet);
    const stats = ['hp', 'attack', 'defense', 'speed'] as const;
    // Preserve any authored base adjustment proportionally. Earned levels and
    // allocations remain separate, so neither can be erased or applied twice.
    const growthBaseStats = Object.fromEntries(stats.map((stat, index) => [
        stat, Math.max(1, Math.round(base[stat] * Number(template[stat]) / previous[index])),
    ]));
    // A pre-tuning save first receives its original species adjustment,
    // then the new affinity, with its earned power applied only once.
    const source = pet.element === template.element ? template : previousElementTemplate(template, pet.element);
    const canonical = source.jutsus as Array<Record<string, unknown>>;
    const byName = new Map(canonical.map((move, index) => [petTechniqueName(templateId, String(move.name)), { move, oldPower: previous[index + 4] }]));
    const jutsus = Array.isArray(pet.jutsus) ? pet.jutsus.map((raw: Record<string, unknown>) => {
        const entry = byName.get(petTechniqueName(templateId, String(raw.name)));
        if (!entry || entry.oldPower === undefined || Number(entry.move.power) <= 0) return raw;
        const earned = Math.max(0, Number(raw.power) - entry.oldPower);
        if (!Number.isFinite(earned)) return raw;
        return { ...raw, power: Math.min(petJutsuPowerCeil(pet.rarity), Number(entry.move.power) + earned) };
    }) : pet.jutsus;
    return {
        pet: project(normalizePetGrowth({ ...pet, growthBaseStats, jutsus, speciesBalanceVersion: version })),
        changed: true,
    };
}
