import {
    PET_EXPEDITION_PROVISIONS,
    PET_EXPEDITION_RISKS,
    PET_EXPEDITION_TYPES,
    PET_EXPEDITION_REWARD_VERSION,
    type PetExpeditionFindChances,
    type PetExpeditionProvision,
    type PetExpeditionRisk,
    type PetExpeditionType,
} from '../../shared/pet-expedition-contract.js';
import { readPetExpeditionMaterials, type PetExpeditionMaterialReward } from '../../shared/pet-expedition-materials.js';

export { PET_EXPEDITION_TYPES } from '../../shared/pet-expedition-contract.js';
export type { PetExpeditionType } from '../../shared/pet-expedition-contract.js';

export interface PetExpeditionSeal {
    playerName: string;
    petId: string;
    expType: PetExpeditionType;
    durationMinutes: number;
    petLevel: number;
    endsAt: number;
    expRewardMult: number;
    expMaterialMult: number;
    rewardScale: number;
    tamer: boolean;
    risk: PetExpeditionRisk;
    provision: PetExpeditionProvision;
    sector: number;
    place: string;
    region: string;
    biome: string;
    choiceVersion: number;
    materialRewards?: PetExpeditionMaterialReward[];
    rewardVersion?: number;
    ryoReward?: number;
    petXpReward?: number;
    premiumChances?: PetExpeditionFindChances;
    fateShardReward?: number;
}
type RecordLike = Record<string, unknown>;

const recordOf = (value: unknown): RecordLike | null =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as RecordLike : null;

const clamped = (value: unknown, min: number, max: number) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : min;
};

/**
 * Resolve an expedition only when the request token still owns the exact saved
 * pet lease. The nested serverSeal is written for new runs; the conservative
 * fallback migrates older leases that predate it.
 */
export function petExpeditionSealForToken(
    characterRaw: unknown, token: string, playerName: string, options: { requireSeal?: boolean } = {},
): PetExpeditionSeal | null {
    const character = recordOf(characterRaw);
    if (!character || !/^[A-Za-z0-9]+$/.test(token)) return null;
    const pets = Array.isArray(character.pets) ? character.pets as unknown[] : [];
    for (const rawPet of pets) {
        const pet = recordOf(rawPet);
        const expedition = recordOf(pet?.expedition);
        if (!pet || !expedition || expedition.token !== token) continue;
        const expType = PET_EXPEDITION_TYPES.includes(expedition.type as PetExpeditionType)
            ? expedition.type as PetExpeditionType
            : null;
        const startedAt = Number(expedition.startedAt);
        const endsAt = Number(expedition.endsAt);
        const durationMinutes = Math.floor(Number(expedition.durationMs) / 60_000);
        if (!expType || !Number.isSafeInteger(startedAt) || !Number.isSafeInteger(endsAt) || endsAt <= startedAt) return null;
        if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 24 * 60) return null;

        const saved = recordOf(expedition.serverSeal);
        const isTamer = character.profession === 'petTamer';
        const maxed = Number(pet.level) >= Number(pet.maxLevel ?? 100);
        if (!saved && (options.requireSeal || (!isTamer && !maxed))) return null;
        return {
            playerName,
            petId: String(pet.id ?? ''),
            expType,
            durationMinutes,
            petLevel: Math.floor(clamped(saved?.petLevel ?? pet.level, 1, 100)),
            endsAt,
            expRewardMult: clamped(saved?.expRewardMult ?? 1, 1, 2),
            expMaterialMult: clamped(saved?.expMaterialMult ?? 1, 1, 2),
            rewardScale: clamped(saved?.rewardScale ?? (isTamer ? 1 : 0.5), 0, 1),
            tamer: saved ? saved.tamer !== false : isTamer,
            risk: PET_EXPEDITION_RISKS.includes(saved?.risk as PetExpeditionRisk)
                ? saved?.risk as PetExpeditionRisk
                : 'safe',
            provision: PET_EXPEDITION_PROVISIONS.includes(saved?.provision as PetExpeditionProvision)
                ? saved?.provision as PetExpeditionProvision
                : 'none',
            sector: Math.floor(clamped(saved?.sector ?? expedition.sector, 0, 999)),
            place: String(saved?.place ?? expedition.place ?? '').slice(0, 80),
            region: String(saved?.region ?? expedition.region ?? '').slice(0, 80),
            biome: String(saved?.biome ?? expedition.biome ?? 'central').slice(0, 24),
            choiceVersion: Math.floor(clamped(saved?.choiceVersion ?? 0, 0, 1)),
            ...(Array.isArray(saved?.materialRewards) ? { materialRewards: readPetExpeditionMaterials(saved.materialRewards) } : {}),
            ...(saved?.rewardVersion === PET_EXPEDITION_REWARD_VERSION ? {
                rewardVersion: PET_EXPEDITION_REWARD_VERSION,
                ryoReward: clamped(saved.ryoReward, 0, 100_000),
                petXpReward: clamped(saved.petXpReward, 0, 10_000),
                fateShardReward: Math.floor(clamped(saved.fateShardReward ?? 1, 1, 4)),
                premiumChances: {
                    bone: clamped(recordOf(saved.premiumChances)?.bone, 0, 1),
                    aura: clamped(recordOf(saved.premiumChances)?.aura, 0, 1),
                    fate: clamped(recordOf(saved.premiumChances)?.fate, 0, 1),
                },
            } : {}),
        };
    }
    return null;
}
