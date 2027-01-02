import { cleanTrackerTrail } from "../../../shared/tracker-trail";
import { confirmedEconomySave } from "./economy-request-intent";
import { timedJsonPostInit } from "./json-post-init";
import type { Character } from "../types/character";

export type WandererMerchantOffer = { cost: number; boneCharms: number };
export type WandererMedicOffer = { cost: number; missingHp: number; missingChakra: number; missingStamina: number };
export type WandererFavor = { id: string; originSector: number; targetSector: number; giver: string; expiresAt: number };
export type WandererFavorReward = { ryo: number; boneCharms: number };
export type WandererTrackerTrail = { id: string; requestId: string; giver: string; originSector: number; sectors: [number, number]; step: 0 | 1; expiresAt: number };

export type WandererServiceResult = {
    character?: Character;
    action?: string;
    wandererId?: string;
    favorId?: string;
    trailId?: string;
    gift?: WandererFavorReward & { fateShards: number };
    ok: boolean;
    reason?: string;
    error?: string;
    offer?: WandererMerchantOffer | WandererMedicOffer;
    favor?: WandererFavor;
    trail?: WandererTrackerTrail;
    reward?: WandererFavorReward;
    totals?: Record<string, number>;
    cooldownUntil?: number;
    moveToSector?: number;
    /** The save version the server wrote, when this call changed the save. */
    _saveVersion?: number;
};

const amount = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;

function validService(body: Record<string, unknown>, data: WandererServiceResult) {
    const action = body.action;
    const key = action === 'favor-claim' ? 'favorId'
        : action === 'tracker-trail-step' || action === 'tracker-trail-abandon' ? 'trailId' : 'wandererId';
    const save = data.character;
    if (!save || !confirmedEconomySave(data, String(body.playerName ?? ""))
        || data.action !== action || !body[key] || data[key] !== body[key]) return false;
    if (!data.ok) {
        if (data.reason !== 'none' && data.reason !== 'expired') return true;
        return key === 'favorId' ? !save.activeWandererFavor : key === 'trailId' && !save.activeTrackerTrail;
    }
    const totals = (...keys: Array<'ryo' | 'boneCharms' | 'fateShards' | 'hp' | 'chakra' | 'stamina'>) =>
        keys.every(k => Number.isFinite(save[k]) && save[k] >= 0 && data.totals?.[k] === save[k]);
    const loot = (value?: WandererFavorReward) => amount(value?.ryo) && amount(value?.boneCharms);
    switch (action) {
        case 'gift':
            return loot(data.gift) && amount(data.gift?.fateShards) && totals('ryo', 'boneCharms', 'fateShards');
        case 'merchant':
            return data.offer && 'boneCharms' in data.offer && amount(data.offer.boneCharms)
                && amount(data.offer.cost) && totals('ryo', 'boneCharms');
        case 'medic':
            return amount(data.offer?.cost) && totals('ryo', 'hp', 'chakra', 'stamina');
        case 'favor-claim':
            return !save.activeWandererFavor && loot(data.reward) && totals('ryo', 'boneCharms');
        case 'favor-start': {
            const job = save.activeWandererFavor;
            return job && !!job.id && job.id === data.favor?.id && job.originSector === body.sector
                && job.targetSector === data.favor.targetSector && job.targetSector > 0 && Number.isFinite(job.expiresAt);
        }
        case 'tracker-trail-start':
        case 'tracker-trail-step': {
            const trail = cleanTrackerTrail(data.trail);
            const saved = cleanTrackerTrail(save.activeTrackerTrail);
            return trail && saved && trail.id === saved.id && trail.requestId === saved.requestId && trail.step === saved.step
                && trail.sectors.every((sector, index) => sector === saved.sectors[index])
                && (key === 'trailId' ? trail.id === body.trailId && trail.step === 1 : trail.originSector === body.sector);
        }
        case 'tracker-trail-abandon': return !save.activeTrackerTrail;
        default: return false;
    }
}

export async function postWandererService(body: Record<string, unknown>): Promise<WandererServiceResult> {
    const failed = { ok: false, error: "Road service unconfirmed. Check your current progress before trying again." };
    try {
        const path = body.action === 'gift' ? "/api/sector/wanderer-gift" : "/api/sector/wanderer-service";
        const res = await fetch(path, timedJsonPostInit(body));
        const data = await res.json() as WandererServiceResult;
        if (!res.ok || typeof data?.ok !== "boolean") {
            return typeof data?.error === 'string' && data.error.trim() ? { ok: false, error: data.error } : failed;
        }
        if ((data.ok || data.character || data.reason === 'none' || data.reason === 'expired' || data.reason === 'cooldown')
            && !validService(body, data)) return failed;
        return data;
    } catch {
        return failed;
    }
}

type ErrandReply = {
    ok: boolean;
    reason?: string;
    baseline?: number;
    ryo?: number;
    totalRyo?: number;
    character?: Character;
    _saveVersion?: number;
};

export async function postWandererQuest(
    character: Pick<Character, "name" | "activeWandererQuest">,
    action: "accept" | "claim" | "abandon",
    sector: number,
    wandererId?: string,
    questId?: string,
): Promise<ErrandReply> {
    const response = await fetch("/api/sector/wanderer-quest", timedJsonPostInit({
        action, sector, wandererId, questId, playerName: character.name,
        expectedQuest: action === "accept" ? undefined : character.activeWandererQuest ?? null,
    }));
    const data = await response.json() as ErrandReply;
    const valid = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
    if (!response.ok || typeof data?.ok !== "boolean"
        || ((data.ok || data.character) && !valid(data._saveVersion))
        || (data.character && data.character.name !== character.name)
        || (data.ok && action === "accept" && !valid(data.baseline))
        || (data.ok && action === "claim" && (!valid(data.totalRyo) || !valid(data.ryo)))) {
        throw new Error("Errand not confirmed");
    }
    return data;
}
