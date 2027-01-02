import { serverNow } from './server-clock';
import type { Character } from '../types/character';
import { confirmedEconomySave } from './economy-request-intent';

export type WeeklyBoardReward = { ryo?: number; fateShards?: number; boneCharms?: number };
export type WeeklyBoardMission = {
    id: string;
    name: string;
    desc: string;
    target: number;
    reward: WeeklyBoardReward;
    progress: number;
    complete: boolean;
    claimed: boolean;
};
export type WeeklyBoard = { weekKey: string; endsAt: number; missions: WeeklyBoardMission[] };
export type WeeklyClaimResult = {
    ok: boolean;
    error?: string;
    reason?: string;
    requiredLevel?: number;
    requiredRank?: string;
    requiredSystem?: string;
    reward?: WeeklyBoardReward;
    character?: Character;
    balances?: { ryo: number; fateShards: number; boneCharms: number };
    _saveVersion?: number;
    weekKey?: string;
    missionId?: string;
    alreadyClaimed?: boolean;
};

function validReward(reward?: WeeklyBoardReward): reward is WeeklyBoardReward {
    if (!reward || typeof reward !== 'object') return false;
    const values = [reward.ryo, reward.fateShards, reward.boneCharms];
    return values.every(n => n === undefined || (Number.isSafeInteger(n) && n >= 0)) && values.some(n => Number(n) > 0);
}

export function isWeeklyBoard(value: unknown): value is WeeklyBoard {
    const board = value as WeeklyBoard | null;
    return !!board && typeof board.weekKey === 'string' && !!board.weekKey && Number.isSafeInteger(board.endsAt)
        && Array.isArray(board.missions) && board.missions.every(m => m && typeof m.id === 'string' && !!m.id
            && typeof m.name === 'string' && typeof m.desc === 'string' && Number.isFinite(m.target) && m.target > 0
            && Number.isFinite(m.progress) && m.progress >= 0 && typeof m.claimed === 'boolean'
            && typeof m.complete === 'boolean' && validReward(m.reward));
}

/** A read spanning Monday may return the previous week. Recheck without a tight loop. */
export function weeklyRefreshDelay(endsAt: number): number {
    const remaining = endsAt - serverNow();
    return remaining <= 0 ? 30_000 : Math.min(7 * 86_400_000 + 250, remaining + 250);
}

/** A read started before the payment can finish last. Claimed goals stay paid until Monday. */
export function mergeWeeklyBoard(previous: WeeklyBoard | null, fresh: WeeklyBoard): WeeklyBoard {
    if (previous?.weekKey !== fresh.weekKey) return fresh;
    const claimed = new Set(previous.missions.filter(m => m.claimed).map(m => m.id));
    return { ...fresh, missions: fresh.missions.map(m => claimed.has(m.id) ? { ...m, claimed: true } : m) };
}

export async function fetchWeeklyBoard(playerName: string): Promise<WeeklyBoard | null> {
    try {
        const res = await fetch(`/api/missions/weekly-board?playerName=${encodeURIComponent(playerName)}`);
        const data = await res.json().catch(() => null) as WeeklyBoard | null;
        if (!res.ok || !isWeeklyBoard(data)) return null;
        return data;
    } catch {
        return null;
    }
}

export async function claimWeeklyMission(playerName: string, missionId: string, weekKey: string): Promise<WeeklyClaimResult> {
    try {
        const res = await fetch('/api/missions/weekly-board', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, missionId, weekKey }),
        });
        const data = await res.json().catch(() => null) as WeeklyClaimResult | null;
        if (!res.ok || data?.ok !== true) return { ok: false, error: data?.error || 'Could not confirm your claim. Retry to check the reward.', reason: data?.reason, requiredLevel: data?.requiredLevel, requiredRank: data?.requiredRank, requiredSystem: data?.requiredSystem };
        const walletMatches = (['ryo', 'fateShards', 'boneCharms'] as const).every(key => {
            const amount = data.balances?.[key];
            return typeof amount === 'number' && Number.isFinite(amount) && amount === Number(data.character?.[key] ?? 0);
        });
        if (!confirmedEconomySave(data, playerName) || !walletMatches || data.weekKey !== weekKey || data.missionId !== missionId
            || (data.alreadyClaimed !== true && !validReward(data.reward))) {
            return { ok: false, error: 'Could not confirm your claim. Retry to check the reward.' };
        }
        return data;
    } catch {
        return { ok: false, error: 'Could not claim. Try again.' };
    }
}

export function weeklyClaimErrorText(result: WeeklyClaimResult): string {
    if (result.reason === "level-too-low") return result.requiredLevel ? `Unlocks at Level ${result.requiredLevel}.` : "You do not meet this mission's level requirement.";
    if (result.reason === "rank-too-low" && result.requiredRank) return `Requires the rank of ${result.requiredRank} or higher.`;
    if (result.reason === "system-locked") {
        if (result.requiredSystem === "hollowGate") return "Requires Hollow Gate access.";
        if (result.requiredSystem === "ranked") return "Requires ranked PvP.";
        return "This mission requires a system your character has not unlocked yet.";
    }
    if (result.reason === "missing-clan") return "Requires joining a clan.";
    if (result.reason === "missing-pet") return "Requires a pet.";
    if (result.error === "mission_not_eligible") return "This mission is not unlocked for your character yet.";
    return result.error || "Could not claim.";
}

export function rewardText(r: WeeklyBoardReward): string {
    return [
        r.ryo ? `+${r.ryo.toLocaleString()} ryo` : '',
        r.fateShards ? `+${r.fateShards} Fate Shards` : '',
        r.boneCharms ? `+${r.boneCharms} Bone Charms` : '',
    ].filter(Boolean).join(', ');
}
