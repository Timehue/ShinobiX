/*
 * Player API POST wrappers — challenge notices + the atomic clan/village
 * treasury donation calls. Plain fetch + alert UX, extracted verbatim from
 * App.tsx (warning paydown: these were App-local helpers exported for the
 * extracted TownHall/ClanHall screens).
 */
import type { DuelChallenge } from "../App";
import type { Character } from "../types/character";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { playerSlug } from "./utils";
import { hasPlayerSave } from "./save-version";
import { CLAN_UPGRADE_MAX_LEVEL } from "../constants/clan";
import { clanSlug } from "./clan-api";
import { abortableDelay } from "./pvp-session-runtime";
import { pendingClanExchangeIntent, readPendingClanExchangeIntent } from "./clan-exchange-intent";
import { confirmedEconomySave, economyCharacterMatches, economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent";

export type PlayerChallengeNoticeOptions = {
    /** Stops retries and rejects an in-flight success when its owning UI session has retired. */
    shouldContinue?: () => boolean;
    signal?: AbortSignal;
    requestTimeoutMs?: number;
};

async function challengeConfirmed(response: Response, id: string) {
    const receipt = await response.json().catch(() => null);
    return receipt?.ok === true && !receipt.error
        && (receipt.challengeId === undefined || receipt.challengeId === id);
}

export async function postPlayerChallengeNotice(
    targetName: string,
    challenge: DuelChallenge | Pick<DuelChallenge, "id" | "fromName" | "toName" | "battleId" | "mode" | "sectorAttack" | "accepted">,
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
            if (!shouldContinue() || options.signal?.aborted) return false;
            if (res.ok && await challengeConfirmed(res, challenge.id)) return shouldContinue() && !options.signal?.aborted;
        } catch {
            // retry below
        }
        if (attempt === 2) break;
        try { await abortableDelay(350 + attempt * 500, options.signal); } catch { return false; }
        if (!shouldContinue() || options.signal?.aborted) return false;
    }
    return false;
}

/** The server resolves the original invitation and removes it from the inbox.
 * A separate DELETE can hide an unanswered invitation if this POST fails. */
export async function declinePlayerChallenge(
    { id, fromName, toName }: Pick<DuelChallenge, "id" | "fromName" | "toName">,
    scope: { isCurrent: () => boolean; signal: AbortSignal },
): Promise<"declined" | "expired" | "unconfirmed"> {
    if (!scope.isCurrent() || scope.signal.aborted) return "unconfirmed";
    try {
        const response = await fetch("/api/player/challenge", {
            method: "POST", headers: { "Content-Type": "application/json" },
            signal: AbortSignal.any([scope.signal, AbortSignal.timeout(8_000)]),
            body: JSON.stringify({
                targetName: fromName,
                challenge: { id, fromName: toName, toName: fromName, declined: true },
            }),
        });
        if (!scope.isCurrent() || scope.signal.aborted) return "unconfirmed";
        if (response.status === 404 || response.status === 409) return "expired";
        if (response.ok && await challengeConfirmed(response, id) && scope.isCurrent() && !scope.signal.aborted) return "declined";
    } catch { /* interrupted or malformed acknowledgement */ }
    return "unconfirmed";
}

// The caller retains its request ID on an interrupted payment. Never retry a
// write here. Each new attempt gets a fresh deadline, including the body read.
function postGroupAction(url: string, body: object) {
    return fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
}

function wholeBalance(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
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
    const res = await postGroupAction("/api/village/hollow-gate-unlock", { playerName, requestId: intent.requestId });
    const data = await res.json().catch(() => null) as HollowGateUnlockReply | null;
    // A 2xx with a truncated/missing body may already have charged the
    // treasury. Keep its id until the UI can confirm the unlock result.
    const confirmed = !!data && economyCharacterMatches(data.character, playerName)
        && typeof data.hollowGateUnlockedUntil === "number"
        && Number.isFinite(data.hollowGateUnlockedUntil) && data.hollowGateUnlockedUntil > 0;
    if (res.ok && !confirmed) return { ok: false, data: { error: AMBIGUOUS_ACTION_MESSAGE } };
    if (economyIntentSettled(res.status, data)) intent.complete();
    return { ok: res.ok, data };
}

export type KageChallengeDeclareReply = { ok?: boolean; error?: string; challenge?: unknown; character?: Character; _saveVersion?: number };

// Declare a Kage challenge (api/village/kage-challenge.ts action "declare").
// The Kage stake carries a retained requestId, so a retry after a
// lost answer finishes or replays the first declaration, never stakes twice.
export async function postKageChallengeDeclare(playerName: string, village: string): Promise<{ ok: boolean; data: KageChallengeDeclareReply }> {
    const intent = pendingEconomyIntent("kage-challenge-declare", stakeIntentParts(playerName, village));
    const res = await postGroupAction("/api/village/kage-challenge", { action: "declare", village, playerName, requestId: intent.requestId });
    const data = (await res.json().catch(() => null) ?? {}) as KageChallengeDeclareReply;
    const challenge = data.challenge as { challengeId?: string; challenger?: string } | undefined;
    if (res.ok && (data.ok !== true || !confirmedEconomySave(data, playerName)
        || typeof challenge?.challengeId !== "string" || !challenge.challengeId.trim()
        || !economyCharacterMatches({ name: challenge.challenger }, playerName))) {
        return { ok: false, data: { error: AMBIGUOUS_ACTION_MESSAGE } };
    }
    if (economyIntentSettled(res.status, data)) intent.complete();
    return { ok: res.ok && !!data.ok, data };
}

function confirmedDonation(data: { ok?: boolean; treasury?: unknown; character?: Character; _saveVersion?: number } | null, player: string): boolean {
    return data?.ok === true && !!data.treasury && typeof data.treasury === "object" && !Array.isArray(data.treasury)
        && confirmedEconomySave(data, player);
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
        const res = await postGroupAction("/api/village/treasury/donate", { playerName, village, ...donation, requestId: intent.requestId });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; treasury?: Record<string, unknown>; character?: Character; _saveVersion?: number; stores?: { provisions?: number; materialPoints?: number } };
        if (res.ok && !confirmedDonation(data, playerName)) { alert(AMBIGUOUS_ACTION_MESSAGE); return null; }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data?.treasury || !data.character) { alert(data?.error || AMBIGUOUS_ACTION_MESSAGE); return null; }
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
        const res = await postGroupAction("/api/clan/treasury/donate", { playerName, clan, ...donation, requestId: intent.requestId });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; treasury?: Record<string, unknown>; character?: Character; xp?: number; level?: number; _saveVersion?: number; stores?: { provisions?: number } };
        if (res.ok && !confirmedDonation(data, playerName)) { alert(AMBIGUOUS_ACTION_MESSAGE); return null; }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data?.treasury || !data.character) { alert(data?.error || AMBIGUOUS_ACTION_MESSAGE); return null; }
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
    expectedLevel?: number,
): Promise<{ upgrades: Record<string, number>; treasury: Record<string, unknown> } | null> {
    try {
        const res = await postGroupAction("/api/clan/upgrade/purchase", { playerName, clan, upgradeKey, expectedLevel });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; upgrades?: Record<string, number>; treasury?: Record<string, unknown> };
        if (!res.ok || data?.ok !== true || !data.upgrades || !data.treasury
            || !wholeBalance(data.upgrades[upgradeKey]) || data.upgrades[upgradeKey] < 1 || data.upgrades[upgradeKey] > CLAN_UPGRADE_MAX_LEVEL
            || (expectedLevel !== undefined && data.upgrades[upgradeKey] !== expectedLevel + 1)
            || !wholeBalance(data.treasury.ryo) || !wholeBalance(data.treasury.warSupply)) {
            alert(data?.error || AMBIGUOUS_ACTION_MESSAGE);
            return null;
        }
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
export type ClanMissionBoard = {
    clan: string;
    weekKey?: string;
    claimed: string[];
    paidThisWeek: string[];
    pending: string[];
    progressSinceClaim: Partial<Record<string, number>>;
};

const missionKeys = (value: unknown): value is string[] => Array.isArray(value) && value.every(key => typeof key === "string");

export async function fetchClanMissionBoard(clan: string): Promise<ClanMissionBoard | null> {
    try {
        const res = await fetch(`/api/clan/mission/claim?clan=${encodeURIComponent(clan)}`, { signal: AbortSignal.timeout(15_000) });
        const data = await res.json() as Partial<ClanMissionBoard> & { ok?: boolean };
        if (!res.ok || data?.ok !== true || !missionKeys(data.claimed)) return null;
        // The older listing includes temporarily unavailable goals.
        const { weekKey, claimed, paidThisWeek = claimed, pending = [], progressSinceClaim = {} } = data;
        if (!missionKeys(paidThisWeek) || !missionKeys(pending)
            || (weekKey !== undefined && (typeof weekKey !== "string" || !weekKey))
            || !progressSinceClaim || typeof progressSinceClaim !== "object" || Array.isArray(progressSinceClaim)
            || Object.values(progressSinceClaim).some(n => typeof n !== "number" || !Number.isSafeInteger(n) || n < 0)) return null;
        return { clan, weekKey, claimed, paidThisWeek, pending, progressSinceClaim };
    } catch { return null; }
}

export async function fetchClaimedClanMissions(clan: string): Promise<string[]> {
    return (await fetchClanMissionBoard(clan))?.claimed ?? [];
}

type ClanMissionClaim = {
    treasury: Record<string, unknown>;
    xp: number;
    level: number;
    claimed: string[];
    paidThisWeek: string[];
    character?: Character;
    _saveVersion?: number;
};

export async function postClanMissionClaim(
    playerName: string,
    clan: string,
    missionKey: string,
    weekKey?: string,
): Promise<ClanMissionClaim | null> {
    try {
        const res = await postGroupAction("/api/clan/mission/claim", { playerName, clan, missionKey, weekKey });
        const data = await res.json().catch(() => ({})) as ClanMissionClaim & { ok?: boolean; error?: string; missionKey?: string; weekKey?: string };
        const paidThisWeek = data.paidThisWeek === undefined ? data.claimed : data.paidThisWeek;
        if (!res.ok || data.ok !== true || data.missionKey !== missionKey || (weekKey && data.weekKey !== weekKey)
            || !data.treasury || typeof data.treasury !== "object" || Array.isArray(data.treasury)
            || !Number.isSafeInteger(data.level) || data.level < 1 || !Number.isSafeInteger(data.xp) || data.xp < 0
            || !missionKeys(data.claimed) || !data.claimed.includes(missionKey) || !missionKeys(paidThisWeek) || !paidThisWeek.includes(missionKey)
            || ((data.character !== undefined || data._saveVersion !== undefined) && !confirmedEconomySave(data, playerName))) {
            alert(data.error || AMBIGUOUS_ACTION_MESSAGE);
            return null;
        }
        return { treasury: data.treasury, xp: data.xp, level: data.level, claimed: data.claimed, paidThisWeek, character: data.character, _saveVersion: data._saveVersion };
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
        const res = await postGroupAction("/api/clan/exchange/purchase", { playerName, clan, itemId, ...(intent ? {requestId: intent.requestId} : {}) });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; code?: string } & Partial<ClanExchangePurchaseResponse>;
        if (!res.ok || data?.ok !== true || !data.character || !confirmedEconomySave(data, playerName)
            || !data.item || data.item.id !== itemId || !wholeBalance(data.purchaseCount) || !data.purchaseCount || !wholeBalance(data.remaining)) {
            if (!res.ok && data?.code && ['REQUEST_EXPIRED','INVALID_REQUEST_ID','INTENT_CONFLICT'].includes(data.code)) intent?.complete();
            if (recoveryRequestId === undefined) alert(data?.error || AMBIGUOUS_ACTION_MESSAGE);
            return null;
        }
        intent?.complete();
        // The save pays the purchase. A damaged optional reveal must not reopen it.
        const reveal = data.reveal;
        return {
            character: data.character,
            clan: data.clan,
            item: data.item,
            purchaseCount: data.purchaseCount,
            remaining: data.remaining,
            _saveVersion: data._saveVersion,
            reveal: reveal?.kind === "item" && [reveal.itemId, reveal.name, reveal.rarity, reveal.slot]
                .every(value => typeof value === "string" && value.trim()) ? reveal : undefined,
        };
    } catch {
        if (recoveryRequestId === undefined) alert(AMBIGUOUS_ACTION_MESSAGE);
        return null;
    }
}

// The requesting screen owns any error message. It can be closed or showing a
// different character by the time the roster and save arrive.
type ClanDeparture = {
    ok?: boolean; error?: string; members?: Array<{ name: string }>;
    character?: Character; _saveVersion?: number;
    succession?: string; newFounder?: string | null;
};

async function removeClanMember(playerName: string, clan: string, targetName?: string) {
    const fallback = "The clan server didn't confirm the change. Reopen the hall to check membership.";
    const res = await postGroupAction(targetName ? "/api/clan/kick" : "/api/clan/leave", { playerName, clan, targetName }).catch(() => null);
    const data = await res?.json().catch(() => null) as ClanDeparture | null;
    const removed = playerSlug(targetName ?? playerName);
    if (!res?.ok || data?.ok !== true || data.error || !Array.isArray(data.members)
        || data.members.some(m => typeof m?.name !== "string" || !playerSlug(m.name) || playerSlug(m.name) === removed)) {
        throw new Error(typeof data?.error === "string" && data.error || fallback);
    }
    return { ...data, members: data.members };
}

export async function postClanLeave(playerName: string, clan: string) {
    const data = await removeClanMember(playerName, clan);
    const founder = data.newFounder;
    const validSuccession = data.succession === "succeeded"
        ? typeof founder === "string" && data.members.some(m => m.name === founder)
        : (data.succession === "clan-empty" || data.succession === "not-founder") && founder === null;
    if (!validSuccession || !hasPlayerSave(data, playerName) || data._saveVersion <= 0
        || (data.character.clan != null && (typeof data.character.clan !== "string" || clanSlug(data.character.clan) === clanSlug(clan)))) {
        throw new Error("Could not confirm the saved membership. Refresh the game to check.");
    }
    return { character: data.character, _saveVersion: data._saveVersion, newFounder: founder };
}

export async function postClanKick(playerName: string, clan: string, targetName: string) {
    if (!playerSlug(targetName) || playerSlug(playerName) === playerSlug(targetName)) throw new Error("Select another clan member.");
    const { members } = await removeClanMember(playerName, clan, targetName);
    if (!members.some(m => playerSlug(m.name) === playerSlug(playerName))) throw new Error("Reopen the hall to check your membership.");
    return { members };
}

type TreasuryDonationBody =
    | { currency: string; amount: number }
    | { itemId: string; count?: number };
