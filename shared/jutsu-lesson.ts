/** Lesson quotes use the same rounding as settlement. The server supplies its own
 * player bonuses, village morale and event multiplier from the current save. */
const whole = (value: unknown): number => Math.max(0, Math.floor(Number(value) || 0));
export const jutsuRyoTrainingCost = (levelRaw: unknown): number => {
    const level = whole(levelRaw);
    return level < 10 ? 2500 + level * 500 : 8000 + Math.max(0, level - 10) * 1200;
};

/** Alternate ryo tuition for lessons from level 30 to 40. */
export const jutsuHighRyoTrainingCost = (fromLevel: number): number => 45_000 + Math.max(0, whole(fromLevel) - 30) * 6_000;

export const jutsuRyoTrainingDuration = (levelRaw: unknown, bonusPctRaw: unknown, moraleTimeMult: unknown = 1): number => {
    const base = whole(levelRaw) < 10 ? 10 * 60_000 : 30 * 60_000;
    const bonus = Math.max(0, Math.min(60, Number(bonusPctRaw) || 0));
    const morale = Math.max(0.5, Math.min(2, Number(moraleTimeMult) || 1));
    return Math.max(60_000, Math.floor(base * (1 - bonus / 100) * morale));
};

export const jutsuRyoFinishCost = (remainingMs: number): number =>
    Math.max(0, Math.ceil(remainingMs / 60_000)) * 500;
