/*
 * Clan Honor Seal pool calls (api/clan/seal-pool/donate.ts, distribute.ts).
 * Each one carries a retained requestId (see economy-request-intent): pressing
 * again after a lost answer, even after a reload, sends the same id, so the
 * server finishes or replays the first request instead of moving Seals twice.
 * A transport failure throws, and the id stays pending for that retry.
 */
import { playerSlug } from "./utils";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent";

export type SealPoolView = {
    clanName: string;
    balance: number;
    log: Array<{
        kind: "donate" | "distribute" | "distribute-refund" | "war-declare" | "war-refund";
        by: string;
        to?: string;
        amount: number;
        at: number;
    }>;
};

const named = (s: unknown): s is string => typeof s === "string" && s.trim().length > 0;
async function readClan<T extends { clanName: string }>(path: string, clan: string): Promise<T | null> {
    try {
        const response = await fetch(`/api/clan/${path}?clanName=${encodeURIComponent(clan)}`, {
            signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) return null;
        const row = await response.json() as T;
        return named(row?.clanName) && row.clanName.toLowerCase() === clan.toLowerCase() ? row : null;
    } catch { return null; }
}

export async function readSealPool(clan: string): Promise<SealPoolView | null> {
    const pool = await readClan<SealPoolView>("seal-pool/get", clan);
    if (!pool || !Number.isSafeInteger(pool.balance) || pool.balance < 0 || !Array.isArray(pool.log)) return null;
    const log = pool.log.filter(row => named(row?.by) && Number.isSafeInteger(row.at)
        && Number.isSafeInteger(row.amount) && row.amount > 0 && (row.to == null || named(row.to))
        && ["donate", "distribute", "distribute-refund", "war-declare", "war-refund"].includes(row.kind));
    return { ...pool, log };
}

export async function readClanEscorts(clan: string) {
    const list = await readClan<{ clanName: string; escorters: string[] }>("pet-escort/list", clan);
    return Array.isArray(list?.escorters) && list.escorters.every(named) ? list.escorters : null;
}

export async function changeClanEscort(playerName: string, clan: string, cancel: boolean): Promise<{ ok: boolean; error?: string }> {
    const res = await fetch(`/api/clan/pet-escort/${cancel ? "cancel" : "offer"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000), body: JSON.stringify({ playerName }),
    });
    const reply = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: named(reply?.error) ? reply.error : undefined };
    return { ok: reply?.ok === true && (cancel || (named(reply.clanName) && reply.clanName.toLowerCase() === clan.toLowerCase()
        && named(reply.petTamer) && playerSlug(reply.petTamer) === playerSlug(playerName))) };
}

export type SealPoolAnswer = {
    ok: boolean;
    data: {
        ok?: boolean;
        requestId?: string;
        error?: string;
        donated?: number;
        honorSealsRemaining?: number;
        dailyDonatedToday?: number;
        dailyDonationDate?: string;
        _saveVersion?: number;
        distributed?: number;
        recipient?: string;
        poolBalance?: number;
    };
};

function donationParts(playerName: string, clan: string, amount: number) {
    return [playerName.trim().toLowerCase(), clan.trim().toLowerCase(), amount];
}

function distributionParts(leaderName: string, clan: string, recipientName: string, amount: number) {
    return [leaderName.trim().toLowerCase(), clan.trim().toLowerCase(), recipientName.trim().toLowerCase(), amount];
}

/**
 * True while an earlier identical donation is unconfirmed. The screen skips its
 * local daily-cap refusal then: after a reload the save may already show the
 * debit whose pool credit this retry is about to finish.
 */
export function hasPendingSealDonation(playerName: string, clan: string, amount: number): boolean {
    return readPendingEconomyIntent("seal-donate", donationParts(playerName, clan, amount)) !== null;
}

/** As above, for a founder's gift and the local pool-balance refusal. */
export function hasPendingSealDistribution(leaderName: string, clan: string, recipientName: string, amount: number): boolean {
    return readPendingEconomyIntent("seal-distribute", distributionParts(leaderName, clan, recipientName, amount)) !== null;
}

type DonationReceipt = SealPoolAnswer["data"] & {
    donated: number; honorSealsRemaining: number; dailyDonatedToday: number; dailyDonationDate: string; _saveVersion: number;
};

function validDonation(data: SealPoolAnswer["data"], amount: number, id: string): data is DonationReceipt {
    return data.ok === true && data.donated === Math.floor(amount)
        && (data.requestId === undefined || data.requestId === id)
        && Number.isSafeInteger(data.honorSealsRemaining) && (data.honorSealsRemaining ?? -1) >= 0
        && Number.isSafeInteger(data.dailyDonatedToday) && (data.dailyDonatedToday ?? -1) >= 0
        && typeof data.dailyDonationDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.dailyDonationDate)
        && Number.isSafeInteger(data._saveVersion) && (data._saveVersion ?? 0) > 0;
}

export async function postSealDonation(playerName: string, clan: string, amount: number): Promise<
    { ok: true; data: DonationReceipt } | { ok: false; data: SealPoolAnswer["data"] }
> {
    const intent = pendingEconomyIntent("seal-donate", donationParts(playerName, clan, amount));
    const res = await fetch("/api/clan/seal-pool/donate", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, amount, requestId: intent.requestId }),
    });
    const data = (await res.json().catch(() => null) ?? {}) as SealPoolAnswer["data"];
    if (!res.ok) {
        if (economyIntentSettled(res.status, data)) intent.complete();
        return { ok: false, data };
    }
    if (!validDonation(data, amount, intent.requestId)) return { ok: false, data: { error: AMBIGUOUS_ACTION_MESSAGE } };
    intent.complete();
    return { ok: true, data };
}

export async function postSealDistribution(leaderName: string, clan: string, recipientName: string, amount: number): Promise<SealPoolAnswer> {
    const intent = pendingEconomyIntent("seal-distribute", distributionParts(leaderName, clan, recipientName, amount));
    const res = await fetch("/api/clan/seal-pool/distribute", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaderName, recipientName, amount, requestId: intent.requestId }),
    });
    const data = (await res.json().catch(() => null) ?? {}) as SealPoolAnswer["data"];
    if (res.ok && (data.ok !== true || data.distributed !== Math.floor(amount)
        || typeof data.recipient !== "string" || data.recipient.toLowerCase() !== playerSlug(recipientName)
        || (data.requestId !== undefined && data.requestId !== intent.requestId))) {
        return { ok: false, data: { error: AMBIGUOUS_ACTION_MESSAGE } };
    }
    if (economyIntentSettled(res.status, data)) intent.complete();
    return { ok: res.ok, data };
}
