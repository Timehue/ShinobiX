import type { WeeklyBossRoamInput } from "../../../shared/weekly-boss-roam";
import { playerSlug } from "./utils";
export * from "../../../shared/weekly-boss-roam";

// The whole roaming layer — world-map marker, in-sector encounter, and the
// tracker reskin — is live for everyone: the weekly boss is fought by HUNTING it
// in the sector it's roaming. Kept as a function so call sites compile unchanged.
export function isWeeklyBossRoamEnabled(): boolean {
    return true;
}

// Per-player back-off after a roaming-boss encounter, so it doesn't immediately
// re-lunge when you re-enter its sector. Stored in `character.wandererCooldowns`
// under this key (reuses that self-pruning map; keyed by spawn so it resets
// each spawn). This is UX pacing only — the hard 3-attempt cap is enforced
// server-side by /api/weekly-boss.
export function weeklyBossRoamCooldownId(weekKey: string, spawnId?: string): string {
    return `weeklyboss-${spawnId || weekKey}`;
}
// Brief per-player back-off after engaging (fight OR flee) so the boss doesn't
// instantly re-lunge and spam the Stand/Flee prompt. Deliberately SHORT: the boss
// must stay reliably PRESENT in the sector the map points you to — the hard
// limiter is the server-enforced 3-attempt cap, not a long lockout. (Was 35 min,
// which hid the boss for the whole visit after a single attempt — players
// travelled to the highlighted sector and found nothing there.)
export const WEEKLY_BOSS_ROAM_REENGAGE_COOLDOWN_MS = 45 * 1000;

// The subset of the weekly-boss server state the roam UI needs: the position
// input (weekKey + startedAt [+ expiresAt]) plus the boss's identity/portrait and
// per-player attempts. (Formerly declared in WeeklyBossRoamOverlay, which was
// removed in favour of an in-place highlight on the boss's current sector.)
export type RoamingBoss = WeeklyBossRoamInput & {
    aiId: string;
    spawnId?: string;
    bossName?: string;
    attemptsByPlayer?: Record<string, number>;
};

/** The tracker can still show the global location while the personal encounter is unavailable. */
export function weeklyBossBackoff(boss: RoamingBoss, player: string, cooldowns: Record<string, number> | undefined, now: number) {
    if ((boss.attemptsByPlayer?.[playerSlug(player)] ?? 0) >= 3) return "All three attempts used.";
    const remaining = (cooldowns?.[weeklyBossRoamCooldownId(boss.weekKey, boss.spawnId)] ?? 0) - now;
    if (remaining <= 0) return null;
    return `You can challenge it again in ${remaining < 60_000 ? Math.ceil(remaining / 1000) + "s" : Math.ceil(remaining / 60_000) + "m"}.`;
}
