/** Quality is clamped to this range so a long hunt can't stack an extreme opening. */
export const HUNT_QUALITY_MIN = -3;
export const HUNT_QUALITY_MAX = 3;
/** At or beyond these, the fight opens in the player's / the beast's favour. */
export const HUNT_QUALITY_CORNERED_AT = 2;
export const HUNT_QUALITY_ENRAGED_AT = -2;

export type HuntQualityTier = 'cornered' | 'even' | 'enraged';

export function clampHuntQuality(quality: unknown): number {
    const n = Math.floor(Number(quality) || 0);
    return Math.max(HUNT_QUALITY_MIN, Math.min(HUNT_QUALITY_MAX, n));
}

export function huntQualityTier(quality: number): HuntQualityTier {
    const q = clampHuntQuality(quality);
    if (q >= HUNT_QUALITY_CORNERED_AT) return 'cornered';
    if (q <= HUNT_QUALITY_ENRAGED_AT) return 'enraged';
    return 'even';
}

// These modifiers belong to the contract target after its normal stats are set.
export const HUNT_CORNERED_HP_MULT = 0.80;
export const HUNT_ENRAGED_STAT_BONUS = 6;

export function corneredHuntHp(maxHp: number): number {
    return Math.max(1, Math.floor(maxHp * HUNT_CORNERED_HP_MULT));
}

export function enragedHuntStats<T extends object>(base: T): T {
    const stats = { ...base };
    for (const key of Object.keys(stats) as Array<keyof T>) {
        const value = Number(stats[key]);
        if (Number.isFinite(value)) stats[key] = (value + HUNT_ENRAGED_STAT_BONUS) as T[typeof key];
    }
    return stats;
}
