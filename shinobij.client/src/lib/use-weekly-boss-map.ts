import { useEffect, useState } from "react";
import { visiblePoll } from "./poll";
import { sameJsonValue } from "./pvp-session-runtime";
import { serverNow } from "./server-clock";
import { isWeeklyBossRoamEnabled, weeklyBossRoamState, type RoamingBoss } from "./weekly-boss-roam";

/** The server supplies the spawn. The map derives its sector between reads. */
export function useWeeklyBossMap(available: boolean) {
    const enabled = available && isWeeklyBossRoamEnabled();
    const [boss, setBoss] = useState<RoamingBoss | null>(null);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        const load = async () => {
            try {
                const response = await fetch("/api/weekly-boss", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]), cache: "no-store" });
                if (!response.ok) return;
                const data = await response.json();
                const next: RoamingBoss | null = data?.boss?.aiId && !data.boss.rewardsDistributed ? data.boss : null;
                if (!controller.signal.aborted) setBoss(prev => sameJsonValue(prev, next) ? prev : next);
            } catch { /* The last known spawn still expires on the server clock. */ }
        };
        const stop = visiblePoll(load, 45_000, 0.1, { immediate: true });
        const stopClock = visiblePoll(() => setTick(t => t + 1), 15_000, 0);
        return () => { controller.abort(); stop(); stopClock(); };
    }, [enabled]);
    // Wake at the actual road crossing, even if the next poll is seconds away.
    useEffect(() => {
        if (!enabled || !boss) return;
        const now = serverNow();
        const route = weeklyBossRoamState(boss, now);
        if (!route?.active) return;
        const delay = Math.min(route.nextHopInMs, (boss.expiresAt ?? Infinity) - now);
        const timer = window.setTimeout(() => setTick(t => t + 1), delay + 1);
        return () => window.clearTimeout(timer);
    }, [enabled, boss, tick]);
    return { roamingBoss: enabled ? boss : null, roamBossTick: tick };
}
