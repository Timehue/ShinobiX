/**
 * The numbers of the three professions inside the Catacombs. Kept apart from shared/catacombs.ts so the
 * fight screen can read them without loading the floor generator.
 */
/** Owner ruling 2026-12-06: a Vanguard deals this much more damage to the Catacombs' opponents. */
export const CATACOMBS_VANGUARD_DAMAGE_PCT = 10;
/** Owner ruling 2026-12-06: a Healer's Basic Heal in the Catacombs costs 1 chakra for this much HP restored. */
export const CATACOMBS_HEAL_HP_PER_CHAKRA = 5;

/** Between fights the percentage is a portion of the patient's maximum HP.
 * Only actual healing is charged, including the final incomplete group of five. */
export type CatacombsHealPercent = 50 | 100;
export type CatacombsHealChoice = { percent: CatacombsHealPercent; restored: number; cost: number };
export type CatacombsHealPreview = {
    target: string; hp: number; maxHp: number; chakraLeft: number; choices: CatacombsHealChoice[];
};
export function catacombsHealAmount(hp: number, maxHp: number, chakraLeft: number, percent: CatacombsHealPercent): CatacombsHealChoice {
    const cap = Math.max(0, Math.floor(maxHp));
    const missing = Math.max(0, cap - Math.max(0, Math.floor(hp)));
    const available = Math.max(0, Math.floor(chakraLeft)) * CATACOMBS_HEAL_HP_PER_CHAKRA;
    const restored = Math.min(missing, available, percent === 50 ? Math.ceil(cap / 2) : cap);
    return { percent, restored, cost: Math.ceil(restored / CATACOMBS_HEAL_HP_PER_CHAKRA) };
}

export function catacombsHealChoices(hp: number, maxHp: number, chakraLeft: number): CatacombsHealChoice[] {
    const half = catacombsHealAmount(hp, maxHp, chakraLeft, 50);
    const full = catacombsHealAmount(hp, maxHp, chakraLeft, 100);
    if (!full.restored) return [];
    return half.restored < full.restored ? [half, full] : [full];
}
