import { computeMapControlReward } from "../../../shared/map-control-reward";
import { playerSlug } from "./utils";
import type { VillageTreasury } from "./world-state";

export type VillageClaim = "daily-agenda" | "map-control";
type Amounts = { ryo: number; boneCharms: number; honorSeals: number; fateShards?: number };
type Request = { playerName: string; village: string; claimDate: string };
type Award = { granted: Amounts; balances: Amounts; alreadyClaimed: boolean };
type Receipt = Award & Request & {
    ok: boolean; villageMerit: number; _saveVersion: number; sectors?: number;
    personal?: Award; personalAlreadyClaimed?: boolean; treasuryAlreadyClaimed?: boolean;
    treasury?: Partial<VillageTreasury>;
};

const validAmount = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
function amounts(v: Amounts | undefined, map: boolean) {
    return !!v && validAmount(v.ryo) && validAmount(v.honorSeals) && validAmount(v.boneCharms) && (!map || validAmount(v.fateShards));
}

/** Only adopt balances for the day, player and village that initiated the claim. */
export function readVillageClaim(kind: VillageClaim, request: Request, reply: unknown) {
    const data = reply as Receipt | null;
    if (data?.ok !== true || data.playerName !== playerSlug(request.playerName) || data.claimDate !== request.claimDate
        || data.village !== request.village || !Number.isSafeInteger(data._saveVersion) || data._saveVersion < 1
        || !validAmount(data.villageMerit) || typeof data.alreadyClaimed !== "boolean") return null;
    const map = kind === "map-control";
    const award = map ? data : data.personal;
    if (!award || !amounts(award.granted, map) || !amounts(award.balances, map)) return null;
    const grant = award.granted;
    if (award.alreadyClaimed ? grant.ryo || grant.honorSeals || grant.boneCharms || (map && grant.fateShards) : !grant.ryo) return null;
    if (map) {
        if (!Number.isSafeInteger(data.sectors) || data.sectors! < (data.alreadyClaimed ? 0 : 1)) return null;
    } else if (typeof data.treasuryAlreadyClaimed !== "boolean" || typeof award.alreadyClaimed !== "boolean"
        || data.personalAlreadyClaimed !== award.alreadyClaimed
        || data.alreadyClaimed !== (award.alreadyClaimed && data.treasuryAlreadyClaimed)
        || !data.treasury || typeof data.treasury !== "object" || Array.isArray(data.treasury)
        || (!data.treasuryAlreadyClaimed && !amounts(data.treasury as Amounts, false))) return null;
    const { ryo, honorSeals, boneCharms, fateShards } = award.balances;
    return {
        version: data._saveVersion, date: data.claimDate, alreadyClaimed: data.alreadyClaimed,
        patch: { ryo, honorSeals, boneCharms, villageMerit: data.villageMerit, ...(map ? { fateShards: fateShards! } : {}) },
        sectors: map ? data.sectors : undefined,
        treasury: !map && !data.treasuryAlreadyClaimed ? data.treasury : undefined,
    };
}

export function territoryYield(sectors: number, vanguard: boolean): string {
    const { ryo, honorSeals: seals, boneCharms: charms, fateShards: shards } = computeMapControlReward(sectors, vanguard);
    if (!ryo) return "Hold a sector to earn a daily reward.";
    return [
        `+${ryo.toLocaleString()} ryo`,
        seals > 0 && `+${seals} Honor Seals`,
        shards > 0 && `+${shards} Fate Shard${shards === 1 ? "" : "s"}`,
        charms > 0 && `+${charms} Bone Charm${charms === 1 ? "" : "s"}`,
    ].filter(Boolean).join(" · ");
}
