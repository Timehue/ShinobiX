// Client helper for the "sleeping target" KO (see api/player/sleeper-kill.ts).
// A logged-out player standing in a wild sector is struck down via a single
// server-authoritative call — there is no interactive fight. The server grants
// the same capped PvP rewards to the attacker and sends the victim to the
// hospital + back to their village. Lives here (not App.tsx) per the project's
// "new helpers go in their own module" rule.
import type { Dispatch, SetStateAction } from "react";
import { gameConfirm } from "../components/GameAlert";
import type { Character, PlayerRecord } from "../types/character";

type SleeperReward = { ryo: number; xp: number; seals: number; rewardEligible: boolean; target: string; bounty?: number };
type SleeperKillResponse = {
    ok?: boolean;
    error?: string;
    character?: Character & { pvpShieldUntil?: number };
    reward?: SleeperReward;
    /** Present when this attack wrote the attacker's save, including a shield spend. */
    _saveVersion?: number;
};

// Tombstone: names we just struck down → when to stop suppressing them. After a
// KO the server relocates the victim to the village (sector 0), but the roster
// endpoint is edge-cached for ~60s, so a poll can briefly serve the pre-KO
// snapshot and flicker the victim back into the sector. We suppress them in the
// sleeper list until the cache is guaranteed to have refreshed.
const STRUCK_DOWN_SUPPRESS_MS = 90_000;
const struckDownUntil = new Map<string, number>();

/** Mark a player as just struck down so the stale roster cache can't flicker them back. */
export function markStruckDown(name: string): void {
    struckDownUntil.set(name.toLowerCase(), Date.now() + STRUCK_DOWN_SUPPRESS_MS);
}

/** True while a just-KO'd player should stay hidden from the sleeper list. */
export function isRecentlyStruckDown(name: string): boolean {
    const until = struckDownUntil.get(name.toLowerCase());
    if (!until) return false;
    if (Date.now() > until) { struckDownUntil.delete(name.toLowerCase()); return false; }
    return true;
}

type SleeperAttack = {
    opponent: PlayerRecord;
    attackerName: string;
    isTraveling: boolean;
    setCharacter: Dispatch<SetStateAction<Character | null>>;
    setPlayerRoster: Dispatch<SetStateAction<PlayerRecord[]>>;
    /**
     * Adopt the save version the server bumped when it credited the KO. Returns
     * false for a stale/foreign version, in which case we must NOT paint the
     * mirrored character — the snapshot belongs to a save we no longer own.
     * Optional so existing callers (and tests) keep working unchanged.
     */
    onServerVersion?: (version: unknown) => boolean;
};

export function adoptSleeperReward(
    data: SleeperKillResponse,
    { attackerName, setCharacter, onServerVersion }: Pick<SleeperAttack, "attackerName" | "setCharacter" | "onServerVersion">,
) {
    // A knockout can move only the target. Its untouched attacker snapshot
    // must never replace a newer balance, even if the target left the map.
    const sc = data.character;
    if (!sc || !Number.isSafeInteger(data._saveVersion) || (data._saveVersion ?? 0) <= 0) return;
    const owner = attackerName.trim().toLowerCase();
    if (typeof sc.name !== "string" || sc.name.trim().toLowerCase() !== owner) return;
    if (onServerVersion?.(data._saveVersion) === false) return;
    setCharacter(prev => prev?.name.trim().toLowerCase() === owner ? {
        ...prev,
        ...(sc.pvpShieldUntil === 0 ? { pvpShieldUntil: 0 } : {}),
        ryo: sc.ryo ?? prev.ryo,
        xp: sc.xp ?? prev.xp,
        level: sc.level ?? prev.level,
        rankTitle: sc.rankTitle ?? prev.rankTitle,
        maxHp: sc.maxHp ?? prev.maxHp,
        maxChakra: sc.maxChakra ?? prev.maxChakra,
        maxStamina: sc.maxStamina ?? prev.maxStamina,
        unspentStats: sc.unspentStats ?? prev.unspentStats,
        honorSeals: sc.honorSeals ?? prev.honorSeals,
        professionXp: sc.professionXp ?? prev.professionXp,
        professionRank: sc.professionRank ?? prev.professionRank,
        totalPvpKills: sc.totalPvpKills ?? prev.totalPvpKills,
        monthlyPvpKills: sc.monthlyPvpKills ?? prev.monthlyPvpKills,
        pvpKillMonth: sc.pvpKillMonth ?? prev.pvpKillMonth,
        dailyHonorSealsEarned: sc.dailyHonorSealsEarned ?? prev.dailyHonorSealsEarned,
        dailyHonorSealsByTarget: sc.dailyHonorSealsByTarget ?? prev.dailyHonorSealsByTarget,
        vanguardDailyResetDate: sc.vanguardDailyResetDate ?? prev.vanguardDailyResetDate,
    } : prev);
}

export async function strikeDownSleeper(opts: SleeperAttack): Promise<void> {
    const { opponent, attackerName, isTraveling, setPlayerRoster } = opts;
    if (isTraveling) { alert("You cannot attack while traveling."); return; }
    if (!(await gameConfirm(`${opponent.name} sleeps, defenseless, in this sector.\n\nStrike them down? They'll wake battered in their village's hospital.`, { danger: true, confirmLabel: "Strike" }))) return;

    try {
        // attackerName lets an admin-authed session (no player identity of its
        // own) act as the character it's playing; the server ignores it for
        // regular players and uses their authed identity instead.
        const res = await fetch('/api/player/sleeper-kill', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetName: opponent.name, attackerName }),
        });
        const data = await res.json().catch(() => null) as SleeperKillResponse | null;
        if (!res.ok || !data?.ok) {
            alert(data?.error || "Could not strike them down.");
            return;
        }

        adoptSleeperReward(data, opts);

        // Optimistically drop the KO'd player out of this sector (they're now in
        // the village). The tombstone keeps them hidden even if a stale (edge-
        // cached) roster poll briefly re-reports them at their old sector.
        markStruckDown(opponent.name);
        setPlayerRoster(prev => prev.map(p => p.name.toLowerCase() === opponent.name.toLowerCase() ? { ...p, currentSector: 0 } : p));

        const r = data.reward;
        // Character XP is retired — a sleeper kill pays ryo (+ Vanguard seals),
        // plus any bounty standing on that head. Name the bounty separately: it
        // is the loudest thing that can happen here and is often far larger than
        // the base ryo, so folding it into one number would just look like a bug.
        const gains = r ? [
            r.ryo ? `+${r.ryo.toLocaleString()} ryo` : "",
            r.bounty ? `+${r.bounty.toLocaleString()} ryo BOUNTY on their head` : "",
            r.seals ? `+${r.seals} Honor Seals` : "",
        ].filter(Boolean).join(", ") : "";
        alert(`You struck down ${r?.target ?? opponent.name}! They've been sent to the hospital.`
            + (gains ? `\n${gains}` : (r && !r.rewardEligible ? "\n(No rewards: same household or device.)" : "")));
    } catch {
        alert("Could not reach the server. Try again.");
    }
}
