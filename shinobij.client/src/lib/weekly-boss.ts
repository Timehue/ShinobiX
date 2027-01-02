import { observeServerDeadline, serverNow } from "./server-clock";
import { validWeeklyBossStatus, weeklyBossExpiry } from "./weekly-boss-reward-presentation";

type BossCard = { bossId: string; badge: string; active: boolean };
const unknown: BossCard = { bossId: "", badge: "View hunts", active: false };
let card = unknown;
const listeners = new Set<() => void>();
let stopClock: (() => void) | undefined;

export function subscribeWeeklyBossCard(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function weeklyBossCardSnapshot(): BossCard {
    return card;
}

function show(next: BossCard) {
    if (next.bossId === card.bossId && next.badge === card.badge && next.active === card.active) return;
    card = next;
    for (const listener of listeners) listener();
}

/** The signed-in reward check already reads the public event. Keep only the
 * card fields and follow the server clock between reads, including corrections. */
export function publishWeeklyBossCard(value: unknown) {
    stopClock?.();
    stopClock = undefined;
    if (value === null) return show({ bossId: "", badge: "Weekly idle", active: false });
    if (!validWeeklyBossStatus(value)) return show(unknown);
    const { aiId: bossId, startedAt, expiresAt, rewardsDistributed } = value as {
        aiId: string; startedAt: number; expiresAt?: number; rewardsDistributed?: boolean;
    };
    const end = weeklyBossExpiry({ startedAt, expiresAt }, serverNow());
    const refresh = () => {
        const now = serverNow();
        if (rewardsDistributed || now >= end) show({ bossId, badge: "Weekly ended", active: false });
        else if (now < startedAt) show({ bossId, badge: "Weekly soon", active: false });
        else show({ bossId, badge: "Weekly live", active: true });
    };
    refresh();
    if (!rewardsDistributed) {
        const stopStart = observeServerDeadline(startedAt, refresh);
        const stopEnd = observeServerDeadline(end, refresh);
        stopClock = () => { stopStart(); stopEnd(); };
    }
}
