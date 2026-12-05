/** Each hall tier's name and the clan level it needs, as shinobij.client/src/lib/clan-math.ts clanHallTier. */
export const HALL_TIER_NAMES = ['Empty Clan Camp', 'Fortified Dojo', 'Hidden Clan Compound', 'War Fortress', 'Legendary Clan Citadel'] as const;
export const HALL_TIER_LEVELS = [1, 7, 15, 25, 40] as const;

/** Hall tier index from clan level (0 Camp … 4 Citadel), as shinobij.client/src/lib/clan-math.ts. */
export function hallTierIndex(level: unknown): number {
    const value = Number(level) || 1;
    return value >= 40 ? 4 : value >= 25 ? 3 : value >= 15 ? 2 : value >= 7 ? 1 : 0;
}

/**
 * The hall the clan has earned (owner ruling D1): the stored `hallTier`, never
 * above what its level allows. A clan not stamped yet reads its level's tier,
 * which is exactly what the one-time stamp (stampClanHallTiers) writes.
 */
export function storedHallTier(record: { level?: unknown; hallTier?: unknown } | null | undefined): number {
    const byLevel = hallTierIndex(record?.level);
    const stored = Number(record?.hallTier);
    return Number.isInteger(stored) && stored >= 0 ? Math.min(stored, byLevel) : byLevel;
}
