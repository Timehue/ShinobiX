import { playerSlug } from './utils';

type WeeklyRewardStatus = {
    rewardsDistributed?: boolean;
    creditedPlayers?: readonly string[];
    distributionSummary?: readonly { name: string }[];
};

/** An expired event or a scheduled payout alone does not prove personal delivery. */
export function weeklyBossRewardConfirmed(boss: WeeklyRewardStatus, name: string): boolean {
    const me = playerSlug(name);
    if (!me) return false;
    if (boss.creditedPlayers?.some(player => playerSlug(player) === me)) return true;
    // Historical events can omit individual markers. Their completed distribution
    // flag confirms delivery to everyone listed in the allocation summary.
    return boss.rewardsDistributed === true && boss.distributionSummary?.some(entry => playerSlug(entry.name) === me) === true;
}

/** Rank the same contributors, in the same tie order, as the weekly payout.
 * Staff test damage counts toward the public score only. */
export function weeklyBossStandings(damage: Record<string, number> = {}) {
    const ranked = Object.entries(damage)
        .filter(([name, points]) => name !== 'admin' && Number.isFinite(points) && points > 0)
        .sort(([, a], [, b]) => b - a);
    return {
        ranked,
        top25: ranked.slice(0, 25),
        staffDamage: Number.isFinite(damage.admin) && damage.admin > 0 ? damage.admin : 0,
    };
}

export function weeklyBossExpiry(boss: { startedAt?: number; expiresAt?: number }, now: number) {
    return boss.expiresAt ?? ((boss.startedAt ?? now) + 72 * 60 * 60 * 1000);
}

/** A null boss is a confirmed quiet week. A missing or partial status is retryable. */
export function validWeeklyBossStatus(value: unknown) {
    if (value === null) return true;
    const boss = value as {
        weekKey?: string; aiId?: string; startedAt?: number; expiresAt?: number; bossName?: string;
        rewardCaps?: { playerRyo: number; mvpRyo: number };
        attemptsByPlayer?: Record<string, number>; rewardsDistributed?: boolean;
        damageByPlayer?: Record<string, number>; creditedPlayers?: string[];
        distributionSummary?: { name: string; ryo: number; ryoCappedAt?: number }[];
    };
    const caps = boss?.rewardCaps, payouts = boss?.distributionSummary, attempts = boss?.attemptsByPlayer;
    const counter = (n: number) => Number.isSafeInteger(n) && n >= 0;
    return typeof boss?.weekKey === 'string' && !!boss.weekKey && typeof boss.aiId === 'string' && !!boss.aiId
        && Number.isFinite(boss.startedAt) && (boss.expiresAt == null || Number.isFinite(boss.expiresAt))
        && (boss.bossName == null || typeof boss.bossName === 'string')
        && !!boss.damageByPlayer && typeof boss.damageByPlayer === 'object' && !Array.isArray(boss.damageByPlayer)
        && Object.values(boss.damageByPlayer).every(counter)
        && (attempts == null || (typeof attempts === 'object' && !Array.isArray(attempts) && Object.values(attempts).every(counter)))
        && (boss.rewardsDistributed == null || typeof boss.rewardsDistributed === 'boolean')
        && (caps == null || (counter(caps.playerRyo) && counter(caps.mvpRyo)))
        && (boss.creditedPlayers == null || (Array.isArray(boss.creditedPlayers) && boss.creditedPlayers.every(p => typeof p === 'string')))
        && (payouts == null || (Array.isArray(payouts) && payouts.every(p => typeof p?.name === 'string'
            && counter(p.ryo) && (p.ryoCappedAt === undefined || counter(p.ryoCappedAt)))));
}
