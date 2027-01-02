/** The counters whose day is `lastDailyReset`. Never add dailyHuntsCompleted
 *  (its day is lastHuntReset) or dailyTowerXp (server-owned elsewhere). */
export const LAST_DAILY_RESET_COUNTERS = ['dailyPetWins', 'dailyMissionsCompleted', 'dailyFateSpins', 'dailyHollowGateRuns', 'dailyAiKills'] as const;

/**
 * The fields that stamp `todayKey` as the character's daily-reset day.
 *
 * Monotonic: a stored stamp NEWER than `todayKey` (a delayed settlement that
 * belongs to an earlier day) returns nothing, so it can never rewind the stamp
 * or zero a later day's counters, which would reopen that day's caps. The same
 * day only restamps. Only an older stored day zeroes the shared counters, and
 * only those holding a stale non-zero count, so a save gains no new fields.
 */
export function advanceLastDailyReset(char: Record<string, unknown>, todayKey: string): Record<string, unknown> {
    const stored = typeof char.lastDailyReset === 'string' ? char.lastDailyReset : '';
    if (stored > todayKey) return {};
    if (stored === todayKey) return { lastDailyReset: todayKey };
    const zeroed: Record<string, unknown> = {};
    for (const counter of LAST_DAILY_RESET_COUNTERS) {
        const value = Number(char[counter] ?? 0);
        if (!Number.isFinite(value) || value !== 0) zeroed[counter] = 0;
    }
    return { ...zeroed, lastDailyReset: todayKey };
}

/** A late victory still counts toward lifetime totals, but never toward a newer day. */
export function markDailyAiKillFields(char: Record<string, unknown>, day: string): Record<string, unknown> {
    const stored = typeof char.lastDailyReset === 'string' ? char.lastDailyReset : '';
    if (stored > day) return {};
    const prior = stored === day ? Number(char.dailyAiKills) : 0;
    return {
        ...advanceLastDailyReset(char, day),
        dailyAiKills: (Number.isFinite(prior) ? Math.max(0, Math.floor(prior)) : 0) + 1,
    };
}
