export type PetStage = 0 | 1 | 2;

export function stageFromRarity(rarity: unknown): PetStage {
    if (rarity === 'legendary') return 2;
    if (rarity === 'rare') return 1;
    return 0;
}

/** Legacy starters can have a blank stage or a stage stored as a digit. */
export function currentStage(pet: { evolutionStage?: unknown; rarity?: unknown }): PetStage {
    const stage = pet.evolutionStage;
    if (stage === 0 || stage === '0') return 0;
    if (stage === 1 || stage === '1') return 1;
    if (stage === 2 || stage === '2') return 2;
    return stageFromRarity(pet.rarity);
}

export function meetsEvolutionLevel(level: unknown, requiredLevel: number): boolean {
    if (typeof level !== 'string' && typeof level !== 'number') return false;
    const saved = Number(level);
    return Number.isFinite(saved) && Math.floor(saved) >= requiredLevel;
}
