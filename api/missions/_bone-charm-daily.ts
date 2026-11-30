/**
 * Bone Charms pay on the FIRST field (fetch) claim and the first hunt claim of
 * each UTC day only (owner ruling 2026-11-29, full-game audit E5). They used to
 * ride every claim, up to ~80 a day at level 70, against one 100-charm forge.
 * The day is kept per claim type on the character (`boneCharmClaimDays`, a
 * server payout stamp) and written in the same save commit as the payout.
 */
export type BoneCharmClaimType = 'field' | 'hunt';

export function boneCharmDailyGate(stamp: unknown, type: BoneCharmClaimType, todayKey: string): { pay: boolean; next: Record<string, string> } {
    const days: Record<string, string> = {};
    if (stamp && typeof stamp === 'object' && !Array.isArray(stamp)) {
        for (const [key, value] of Object.entries(stamp)) if (typeof value === 'string') days[key] = value;
    }
    if (days[type] === todayKey) return { pay: false, next: days };
    return { pay: true, next: { ...days, [type]: todayKey } };
}
