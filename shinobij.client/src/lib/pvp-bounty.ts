/*
 * Client wrappers for the PvP bounty board (api/pvp/bounty.ts). Plain fetch
 * (auth headers are injected by the global authFetch interceptor) + the small
 * shapes the UI needs. The server is authoritative for the ryo escrow/payout;
 * the caller reflects the returned delta locally so the autosave converges.
 */

import { bountyTargets, contractHunterIdFor } from "../../../shared/contract-hunter.js";
import { BOUNTY_MIN_PLACE, BOUNTY_MAX_PLACE } from "../../../shared/pvp-bounty-fee.js";
import { playerSlug } from "./utils.js";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action.js";
import { isRyoReceipt, economyIntentSettled, pendingEconomyIntent, pendingEconomyOrders, readPendingEconomyIntent } from "./economy-request-intent.js";

export type BountyEntry = { target: string; amount: number; backerCount?: number; /** Rolling-deploy compatibility; the server no longer returns contributor names. */ contributors?: string[]; updatedAt: number; /** When an unclaimed head comes down and its backers are refunded; absent when it never expires. */ expiresAt?: number };
export type BountyReceipt = { amount: number; target: string };

function validBounty(value: unknown): value is BountyEntry {
    const entry = value as BountyEntry | null;
    return typeof entry?.target === "string" && !!entry.target.trim()
        && Number.isSafeInteger(entry.amount) && entry.amount > 0 && Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0
        && (entry.expiresAt === undefined || (Number.isSafeInteger(entry.expiresAt) && entry.expiresAt > 0));
}

function validBoard(value: unknown): value is BountyEntry[] {
    return Array.isArray(value) && value.every(validBounty);
}

/** Only a successful read can confirm that the board is empty. */
export async function fetchBountyBoard(): Promise<BountyEntry[] | null> {
    try {
        const res = await fetch("/api/pvp/bounty", { signal: AbortSignal.timeout(12_000) });
        const data = await res.json();
        return res.ok && data?.ok !== false && !data?.error && validBoard(data?.bounties) ? data.bounties : null;
    } catch {
        return null;
    }
}

/** Read the paid receipt for a verified winner; this never attempts a new claim. */
export async function fetchBountyReceipt(playerName: string, battleId: string, signal?: AbortSignal): Promise<BountyReceipt | null> {
    const timeout = AbortSignal.timeout(8_000);
    const res = await fetch('/api/pvp/bounty', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'receipt', playerName, battleId }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null) as { ok?: boolean; amount?: number; target?: string } | null;
    return data?.ok === true && typeof data.amount === "number" && Number.isSafeInteger(data.amount) && data.amount > 0
        && typeof data.target === "string" && data.target.trim()
        ? { amount: data.amount, target: data.target } : null;
}

function bountyIntentParts(playerName: string, target: string, amount: number) {
    return [playerName.trim().toLowerCase(), target.trim().toLowerCase(), amount];
}

/** True while an earlier identical placement is unconfirmed (see economy-request-intent). */
export function hasPendingBountyPlacement(playerName: string, target: string, amount: number): boolean {
    return readPendingEconomyIntent("bounty-place", bountyIntentParts(playerName, target, amount)) !== null;
}

/** Recover a quote in this tab after a lost reply. Selecting it never posts. */
export function pendingBountyPlacements(playerName: string) {
    return pendingEconomyOrders("bounty-place", [playerName.trim().toLowerCase()]).flatMap(({ requestId, fields }) => {
        const [target, stake] = fields;
        if (fields.length !== 2 || typeof target !== "string" || !target.trim() || target !== target.trim().toLowerCase()
            || typeof stake !== "number" || !Number.isSafeInteger(stake) || stake < BOUNTY_MIN_PLACE || stake > BOUNTY_MAX_PLACE) return [];
        return [{ target, stake, requestId }];
    });
}

// The settled wallet includes the fee. Only the server can confirm the debit.
export async function placeBounty(playerName: string, target: string, amount: number): Promise<
    | { ok: true; bounties: BountyEntry[]; balances: { ryo: number }; _saveVersion: number }
    | { ok: false; error: string }
> {
    // One id per placement, kept until the server answers for good: a retry
    // after a lost answer escrows nothing a second time (api/pvp/bounty.ts).
    const intent = pendingEconomyIntent("bounty-place", bountyIntentParts(playerName, target, amount));
    try {
        const res = await fetch("/api/pvp/bounty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "place", playerName, target, amount, requestId: intent.requestId }),
            signal: AbortSignal.timeout(20_000),
        });
        const data = await res.json().catch(() => null) as {
            requestId?: string; playerName?: string; stake?: number;
            ok?: boolean; error?: string; bounties?: BountyEntry[]; balances?: { ryo: number }; _saveVersion?: number;
        } | null;
        if (res.ok && (data?.ok !== true || data.error || data.requestId !== intent.requestId
            || data.playerName !== playerSlug(playerName) || data.stake !== amount
            || !validBoard(data.bounties) || !isRyoReceipt(data.balances?.ryo, data._saveVersion))) {
            return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        if (!res.ok && (typeof data?.error !== "string" || !data.error.trim())) {
            return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data?.balances || !data.bounties || !data._saveVersion) {
            return { ok: false, error: data?.error || "Could not place the bounty." };
        }
        return { ok: true, bounties: data.bounties, balances: data.balances, _saveVersion: data._saveVersion };
    } catch {
        return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
    }
}

// Claim any bounty on the player you just beat. Returns the payout, or null if
// there was none / it was voided (shared connection). Transport and unexpected
// authorization failures throw so the durable PvP completion can retry them.
export async function claimBountyOnWin(
    playerName: string,
    battleId: string,
    signal?: AbortSignal,
    fetchFn: typeof fetch = fetch,
): Promise<{ amount: number; target: string; balances: { ryo: number } } | null> {
    const timeout = AbortSignal.timeout(20_000);
    const res = await fetchFn("/api/pvp/bounty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim", playerName, battleId }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await res.json().catch(() => null) as {
        ok?: boolean;
        error?: string;
        amount?: number;
        target?: string;
        balances?: { ryo: number };
    } | null;
    // PvP completion awaits this promise before ACKing its durable callback
    // obligation. Propagate transport/abort ambiguity so a retry can replay the
    // battle-idempotent bounty claim instead of silently stranding it.
    // Rolling-deploy compatibility: older servers returned 403 when a bounty
    // payout was voided for a shared connection. That is a valid no-payout
    // outcome, not a failure of the battle settlement, so it must not prevent
    // the PvP completion ACK. Other authorization failures remain retryable.
    if (res.status === 403
        && data?.error === "Bounty not paid: you and that player share a connection.") return null;
    // The server can pay a delayed claim while its sealed recovery snapshot is
    // alive if the bounty predates the battle. Once the recovery window expires,
    // 409 (or 404 after both session copies expire) is a final answer about this
    // optional payout. It must not wedge battle completion. Auth and throttle
    // failures remain retryable.
    if (res.status === 404 || res.status === 409) return null;
    const retry = "The bounty payout could not be settled yet. Retry in a moment.";
    if (!res.ok) throw new Error(typeof data?.error === "string" && data.error ? data.error : retry);
    // Only an explicit zero settles a successful response without a payout.
    // An unreadable receipt must remain retryable under the same battle id.
    if (data?.ok !== true) throw new Error(retry);
    if (data.amount === 0) return null;
    if (typeof data.amount !== "number" || !Number.isSafeInteger(data.amount) || data.amount < 0
        || !data.balances || !Number.isSafeInteger(data.balances.ryo) || data.balances.ryo < 0
        || typeof data.target !== "string" || !data.target.trim()) throw new Error(retry);
    return { amount: data.amount, target: data.target, balances: data.balances };
}

type HunterGate =
    | { ok: true; bounty: BountyEntry }
    | { ok: false; reason?: string; error?: string; bounty?: BountyEntry; cooldownUntil?: number };

export async function startBountyHunter(playerName: string, hunterId: string): Promise<HunterGate> {
    const lost = { ok: false as const, error: "The hunter lost the trail." };
    try {
        const res = await fetch("/api/pvp/bounty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "ai-hunter-start", playerName, hunterId }),
            signal: AbortSignal.timeout(12_000),
        });
        const data = await res.json();
        if (!res.ok || data?.error) {
            return typeof data?.error === "string" ? { ok: false, error: data.error } : lost;
        }
        if (data?.ok === false && data.reason === "no-bounty") return { ok: false, reason: "no-bounty" };
        if (data?.ok === false && data.reason === "cooldown" && Number.isSafeInteger(data.cooldownUntil) && data.cooldownUntil > 0) {
            return { ok: false, reason: "cooldown", cooldownUntil: data.cooldownUntil };
        }
        const bounty = data?.bounty;
        if (!validBounty(bounty) || !bountyTargets(bounty, playerName)) return lost;
        const current = contractHunterIdFor(bounty.target, bounty) === hunterId;
        if (data.ok === true && current) return { ok: true, bounty };
        if (data.ok === false && data.reason === "stale-hunter" && !current) return { ok: false, reason: "stale-hunter", bounty };
        return lost;
    } catch {
        return lost;
    }
}

// NOTE: there is no client "AI hunter collected the bounty" call. Losing to a
// server-spawned bounty hunter does NOT clear your bounty — only a real player
// beating you in a verified duel does (claimBountyOnWin above). The server
// ai-hunter-claim action is now a no-op kept for old clients; do not call it.
