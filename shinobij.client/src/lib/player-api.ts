/*
 * Player API POST wrappers — challenge notices + the atomic clan/village
 * treasury donation calls. Plain fetch + alert UX, extracted verbatim from
 * App.tsx (warning paydown: these were App-local helpers exported for the
 * extracted TownHall/ClanHall screens).
 */
import type { DuelChallenge } from "../App";
import type { Character } from "../types/character";
import type { WeatherType } from "../types/core";
import type { SectorTerritory, TerritoryBuffStat } from "./world-state";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { abortableDelay } from "./pvp-session-runtime";
import { pendingClanExchangeIntent, readPendingClanExchangeIntent } from "./clan-exchange-intent";
import { economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent";

export type PlayerChallengeNoticeOptions = {
    /** Stops retries and rejects an in-flight success when its owning UI session has retired. */
    shouldContinue?: () => boolean;
    signal?: AbortSignal;
    requestTimeoutMs?: number;
};

export async function postPlayerChallengeNotice(
    targetName: string,
    challenge: DuelChallenge,
    options: PlayerChallengeNoticeOptions = {},
) {
    const shouldContinue = options.shouldContinue ?? (() => true);
    const requestTimeoutMs = Math.max(10, Math.min(15_000, Math.floor(options.requestTimeoutMs ?? 8_000)));
    for (let attempt = 0; attempt < 3; attempt += 1) {
        if (!shouldContinue() || options.signal?.aborted) return false;
        try {
            const timeout = AbortSignal.timeout(requestTimeoutMs);
            const res = await fetch('/api/player/challenge', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetName, challenge }),
                signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
            });
            if (res.ok) return shouldContinue() && !options.signal?.aborted;
        } catch {
            // retry below
        }
        if (attempt === 2) break;
        try { await abortableDelay(350 + attempt * 500, options.signal); } catch { return false; }
        if (!shouldContinue() || options.signal?.aborted) return false;
    }
    return false;
}

function donationIntentParts(playerName: string, group: string, donation: TreasuryDonationBody) {
    const what = "currency" in donation ? ["currency", donation.currency, donation.amount] : ["item", donation.itemId, donation.count ?? 1];
    return [playerName.trim().toLowerCase(), group.trim().toLowerCase(), ...what];
}

/**
 * True while an earlier identical donation is unconfirmed (see
 * economy-request-intent). The screens skip their local balance and ownership
 * refusals then: after a reload the save may already show the debit whose
 * treasury credit this retry is about to finish.
 */
export function hasPendingTreasuryDonation(kind: "village" | "clan", playerName: string, group: string, donation: TreasuryDonationBody): boolean {
    return readPendingEconomyIntent(kind === "village" ? "village-donate" : "clan-donate", donationIntentParts(playerName, group, donation)) !== null;
}

function stakeIntentParts(playerName: string, village: string) {
    return [playerName.trim().toLowerCase(), village.trim().toLowerCase()];
}

/** True while an earlier Hollow Gate unlock is unconfirmed; Town Hall skips its local seal check then. */
export function hasPendingHollowGateUnlock(playerName: string, village: string): boolean {
    return readPendingEconomyIntent("hollow-gate-unlock", stakeIntentParts(playerName, village)) !== null;
}

export type HollowGateUnlockReply = { character?: Character; hollowGateUnlockedUntil?: number; treasuryHonorSeals?: number; error?: string; _saveVersion?: number };

// The Kage opens or extends the Hollow Gate (api/village/hollow-gate-unlock.ts).
// The retained requestId makes pressing again after a lost answer return the
// first result instead of buying a second 30 days, and finishes an unlock
// whose outcome was unknown. Throws on a transport failure; the id stays.
export async function postHollowGateUnlock(playerName: string, village: string): Promise<{ ok: boolean; data: HollowGateUnlockReply | null }> {
    const intent = pendingEconomyIntent("hollow-gate-unlock", stakeIntentParts(playerName, village));
    const res = await fetch("/api/village/hollow-gate-unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, requestId: intent.requestId }),
    });
    const data = await res.json().catch(() => null) as HollowGateUnlockReply | null;
    // A 2xx with a truncated/missing body may already have charged the
    // treasury. Keep its id until the UI can confirm the unlock result.
    const confirmed = !!data?.character && typeof data.character === "object" && !Array.isArray(data.character)
        && typeof data.hollowGateUnlockedUntil === "number"
        && Number.isFinite(data.hollowGateUnlockedUntil) && data.hollowGateUnlockedUntil > 0;
    if (!res.ok || confirmed) {
        if (economyIntentSettled(res.status, data)) intent.complete();
    }
    return { ok: res.ok, data };
}

export type KageChallengeDeclareReply = { ok?: boolean; error?: string; challenge?: unknown; character?: Character; _saveVersion?: number };

// Declare a Kage challenge (api/village/kage-challenge.ts action "declare").
// The Kage stake carries a retained requestId, so a retry after a
// lost answer finishes or replays the first declaration, never stakes twice.
export async function postKageChallengeDeclare(playerName: string, village: string): Promise<{ ok: boolean; data: KageChallengeDeclareReply }> {
    const intent = pendingEconomyIntent("kage-challenge-declare", stakeIntentParts(playerName, village));
    const res = await fetch("/api/village/kage-challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "declare", village, playerName, requestId: intent.requestId }),
    });
    const data = await res.json().catch(() => ({})) as KageChallengeDeclareReply;
    if (economyIntentSettled(res.status, data)) intent.complete();
    return { ok: res.ok && !!data.ok, data };
}

// Atomic village-treasury donation — village twin of the clan helper above
// (api/village/treasury/donate.ts). Returns the server-credited treasury
// (the notice stays client-side; the server counts contributionPoints and
// Town Hall's own +N is only a preview until the next read), or null on failure.
// `stores` is present when the Village Stores routed an item donation
// (ration-pack → provisions, hunt-*/relics → material points); a 429 daily-cap
// rejection surfaces as the server's `error` text through the same alert.
// The donation carries a retained requestId, so pressing again after a lost
// answer finishes or replays it rather than donating twice.
export async function postVillageTreasuryDonation(playerName: string, village: string, donation: TreasuryDonationBody): Promise<{ treasury: Record<string, unknown>; character: Character; _saveVersion?: number; stores?: { provisions?: number; materialPoints?: number } } | null> {
    const intent = pendingEconomyIntent("village-donate", donationIntentParts(playerName, village, donation));
    try {
        const res = await fetch("/api/village/treasury/donate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, village, ...donation, requestId: intent.requestId }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; treasury?: Record<string, unknown>; character?: Character; _saveVersion?: number; stores?: { provisions?: number; materialPoints?: number } };
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data.ok || !data.treasury || !data.character) { alert(data.error || AMBIGUOUS_ACTION_MESSAGE); return null; }
        return { treasury: data.treasury, character: data.character, _saveVersion: data._saveVersion, ...(data.stores ? { stores: data.stores } : {}) };
    } catch {
        alert(AMBIGUOUS_ACTION_MESSAGE);
        return null;
    }
}

// Atomic clan-treasury donation. Debits the donor AND credits the clan
// treasury server-side under dual locks (api/clan/treasury/donate.ts), closing
// the old "credit treasury without a matching debit" gap. Returns the
// server-credited treasury (clan XP / clanEventContrib are still applied
// client-side on top of it), or null on failure (alerts the player).
// `stores` is present only when the donation ROUTED into the Village Stores
// clan mirror (a ration-pack → clanTreasury.provisions). Its absence is
// meaningful: the packs stayed loose treasury items, so the confirmation must
// not claim a rations credit that never happened.
export async function postClanTreasuryDonation(playerName: string, clan: string, donation: TreasuryDonationBody): Promise<{ treasury: Record<string, unknown>; character: Character; xp: number; level: number; _saveVersion?: number; stores?: { provisions?: number } } | null> {
    const intent = pendingEconomyIntent("clan-donate", donationIntentParts(playerName, clan, donation));
    try {
        const res = await fetch("/api/clan/treasury/donate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, clan, ...donation, requestId: intent.requestId }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; treasury?: Record<string, unknown>; character?: Character; xp?: number; level?: number; _saveVersion?: number; stores?: { provisions?: number } };
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data.ok || !data.treasury || !data.character) { alert(data.error || AMBIGUOUS_ACTION_MESSAGE); return null; }
        return { treasury: data.treasury, character: data.character, xp: data.xp ?? 0, level: data.level ?? 1, _saveVersion: data._saveVersion, ...(data.stores ? { stores: data.stores } : {}) };
    } catch {
        alert(AMBIGUOUS_ACTION_MESSAGE);
        return null;
    }
}

// Server-authoritative clan upgrade purchase (api/clan/upgrade/purchase.ts):
// debits the clan treasury (ryo + warSupply) under a lock and increments the
// building level. Returns the new { upgrades, treasury } on success, or null on
// failure (alerts the player). Only clan leadership may purchase (enforced
// server-side).
export async function postClanUpgradePurchase(
    playerName: string,
    clan: string,
    upgradeKey: string,
): Promise<{ upgrades: Record<string, number>; treasury: Record<string, unknown> } | null> {
    try {
        const res = await fetch("/api/clan/upgrade/purchase", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, clan, upgradeKey }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; upgrades?: Record<string, number>; treasury?: Record<string, unknown> };
        if (!res.ok || !data.ok || !data.upgrades || !data.treasury) { alert(data.error || AMBIGUOUS_ACTION_MESSAGE); return null; }
        return { upgrades: data.upgrades, treasury: data.treasury };
    } catch {
        alert(AMBIGUOUS_ACTION_MESSAGE);
        return null;
    }
}

// Clan-mission reward claim (api/clan/mission/claim.ts). The server recomputes
// the mission's progress from the trusted clan record + territory sectors,
// verifies the target, and credits the shared treasury + clan XP under a lock
// with a single-use latch. GET lists already-claimed missions so the UI can
// hide the button.
export async function fetchClaimedClanMissions(clan: string): Promise<string[]> {
    try {
        const res = await fetch(`/api/clan/mission/claim?clan=${encodeURIComponent(clan)}`);
        const data = await res.json().catch(() => ({})) as { claimed?: string[] };
        return Array.isArray(data.claimed) ? data.claimed : [];
    } catch { return []; }
}
export async function postClanMissionClaim(
    playerName: string,
    clan: string,
    missionKey: string,
): Promise<{ treasury: Record<string, unknown>; xp: number; level: number; claimed: string[]; character?: Character; _saveVersion?: number } | null> {
    try {
        const res = await fetch("/api/clan/mission/claim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, clan, missionKey }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; treasury?: Record<string, unknown>; xp?: number; level?: number; claimed?: string[]; character?: Character; _saveVersion?: number };
        if (!res.ok || !data.ok || !data.treasury) { alert(data.error || AMBIGUOUS_ACTION_MESSAGE); return null; }
        return { treasury: data.treasury, xp: data.xp ?? 0, level: data.level ?? 1, claimed: Array.isArray(data.claimed) ? data.claimed : [], character: data.character, _saveVersion: data._saveVersion };
    } catch {
        alert(AMBIGUOUS_ACTION_MESSAGE);
        return null;
    }
}

export type ClanExchangePurchaseResponse = {
    character: Character;
    clan?: { xp?: number; level?: number; treasury?: Record<string, unknown> };
    item: Record<string, unknown>;
    purchaseCount: number;
    remaining: number;
    _saveVersion?: number;
    reveal?: { kind: "item"; itemId: string; name: string; rarity: string; slot: string };
};

export async function postClanExchangePurchase(
    playerName: string,
    clan: string,
    itemId: string,
    recoveryRequestId?: string,
): Promise<ClanExchangePurchaseResponse | null> {
    const intent = itemId === 'warSupplyGrant' || itemId === 'greaterWarSupplyGrant'
        ? recoveryRequestId !== undefined
            ? readPendingClanExchangeIntent(playerName, clan, itemId)
            : pendingClanExchangeIntent(playerName, clan, itemId) : null;
    // A background continuation may only submit the exact retained request.
    if (recoveryRequestId !== undefined && intent?.requestId !== recoveryRequestId) return null;
    try {
        const res = await fetch("/api/clan/exchange/purchase", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, clan, itemId, ...(intent ? {requestId: intent.requestId} : {}) }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; code?: string } & Partial<ClanExchangePurchaseResponse>;
        if (!res.ok || !data.ok || !data.character) {
            if (data.code && ['REQUEST_EXPIRED','INVALID_REQUEST_ID','INTENT_CONFLICT'].includes(data.code)) intent?.complete();
            if (recoveryRequestId === undefined) alert(data.error || AMBIGUOUS_ACTION_MESSAGE);
            return null;
        }
        intent?.complete();
        return {
            character: data.character,
            clan: data.clan,
            item: data.item ?? {},
            purchaseCount: data.purchaseCount ?? 0,
            remaining: data.remaining ?? 0,
            _saveVersion: data._saveVersion,
            reveal: data.reveal,
        };
    } catch {
        if (recoveryRequestId === undefined) alert(AMBIGUOUS_ACTION_MESSAGE);
        return null;
    }
}

// Server-authoritative clan kick (api/clan/kick.ts): removes the member from the
// shared clan record AND clears their character.clan on their own save (the
// cross-save write the client can't do, which is why a blob-only "kick" doesn't
// stick). Leadership-only, enforced server-side. Returns the updated member
// list on success, or null on failure (alerts the actor).
/**
 * Server-authoritative "leave clan". Replaces a two-write client flow whose
 * roster removal was best-effort (`.catch(() => {})`), so a failed write left a
 * ghost member on the roster. It also promotes a successor when the FOUNDER
 * leaves — otherwise the clan kept a founder who was no longer in it, and
 * dissolution, doctrine and seal-pool distribution became unreachable for
 * everyone still there.
 */
export async function postClanLeave(
    playerName: string,
    clan: string,
): Promise<{ members: Array<Record<string, unknown>>; newFounder: string | null; character: Record<string, unknown> | null; _saveVersion: number } | null> {
    try {
        const res = await fetch("/api/clan/leave", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, clan }),
        });
        const data = await res.json().catch(() => ({})) as {
            ok?: boolean; error?: string;
            members?: Array<Record<string, unknown>>;
            newFounder?: string | null;
            character?: Record<string, unknown> | null;
            _saveVersion?: number;
        };
        if (!res.ok || !data.ok || !data.members) {
            alert(data.error || "Couldn't leave the clan. Please try again.");
            return null;
        }
        return {
            members: data.members,
            newFounder: data.newFounder ?? null,
            character: data.character ?? null,
            _saveVersion: Number(data._saveVersion ?? 0),
        };
    } catch {
        alert("Couldn't leave the clan. Please try again.");
        return null;
    }
}

export async function postClanKick(
    playerName: string,
    clan: string,
    targetName: string,
): Promise<{ members: Array<Record<string, unknown>> } | null> {
    try {
        const res = await fetch("/api/clan/kick", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, clan, targetName }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; members?: Array<Record<string, unknown>> };
        if (!res.ok || !data.ok || !data.members) { alert(data.error || "Couldn't remove that member. Please try again."); return null; }
        return { members: data.members };
    } catch {
        alert("Couldn't remove that member. Please try again.");
        return null;
    }
}

export type ClanTerritoryAssignmentResponse = {
    territory: SectorTerritory;
    treasury: Record<string, unknown>;
    captured: boolean;
    spent: number;
    replayed?: boolean;
};

// Replay-safe, server-authoritative territory-scroll spend. One request id is
// retained across the automatic network retry, so a response lost after the
// commit cannot charge the clan twice.
export async function postClanTerritoryAssignment(
    playerName: string,
    clan: string,
    sector: number,
    count: 1 | 5 | 75,
    weather: WeatherType,
    terrainBuffStat: TerritoryBuffStat,
): Promise<ClanTerritoryAssignmentResponse | null> {
    const requestId = crypto.randomUUID();
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const res = await fetch("/api/clan/territory/assign-scrolls", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName, clan, sector, count, weather, terrainBuffStat, requestId }),
            });
            const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string } & Partial<ClanTerritoryAssignmentResponse>;
            if (res.ok && data.ok && data.territory && data.treasury) {
                return {
                    territory: data.territory,
                    treasury: data.treasury,
                    captured: data.captured === true,
                    spent: data.spent ?? count,
                    replayed: data.replayed,
                };
            }
            if (res.status >= 500 && attempt === 0) {
                await abortableDelay(350);
                continue;
            }
            alert(data.error || AMBIGUOUS_ACTION_MESSAGE);
            return null;
        } catch {
            if (attempt === 0) {
                await abortableDelay(350);
                continue;
            }
        }
    }
    alert(AMBIGUOUS_ACTION_MESSAGE);
    return null;
}

type TreasuryDonationBody =
    | { currency: string; amount: number }
    | { itemId: string; count?: number };
