/*
 * Client wrappers for the PvP bounty board (api/pvp/bounty.ts). Plain fetch
 * (auth headers are injected by the global authFetch interceptor) + the small
 * shapes the UI needs. The server is authoritative for the ryo escrow/payout;
 * the caller reflects the returned delta locally so the autosave converges.
 */

import { economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent";

export type BountyEntry = { target: string; amount: number; backerCount?: number; /** Rolling-deploy compatibility; the server no longer returns contributor names. */ contributors?: string[]; updatedAt: number; /** When an unclaimed head comes down and its backers are refunded; absent when it never expires. */ expiresAt?: number };
export type BountyReceipt = { amount: number; target: string };

export async function fetchBountyBoard(): Promise<BountyEntry[]> {
    try {
        const res = await fetch("/api/pvp/bounty");
        const data = await res.json().catch(() => ({})) as { bounties?: BountyEntry[] };
        return Array.isArray(data.bounties) ? data.bounties : [];
    } catch {
        return [];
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
    const data = await res.json().catch(() => null) as { amount?: number; target?: string } | null;
    return data?.amount && data.target ? { amount: data.amount, target: data.target } : null;
}

function bountyIntentParts(playerName: string, target: string, amount: number) {
    return [playerName.trim().toLowerCase(), target.trim().toLowerCase(), amount];
}

/** True while an earlier identical placement is unconfirmed (see economy-request-intent). */
export function hasPendingBountyPlacement(playerName: string, target: string, amount: number): boolean {
    return readPendingEconomyIntent("bounty-place", bountyIntentParts(playerName, target, amount)) !== null;
}

// Escrow `amount` ryo onto `target`'s head. Returns the updated board on success
// (and the caller debits `amount` from its own ryo to converge), or an error.
export async function placeBounty(playerName: string, target: string, amount: number): Promise<{ ok: boolean; error?: string; bounties?: BountyEntry[]; balances?: { ryo: number } }> {
    // One id per placement, kept until the server answers for good: a retry
    // after a lost answer escrows nothing a second time (api/pvp/bounty.ts).
    const intent = pendingEconomyIntent("bounty-place", bountyIntentParts(playerName, target, amount));
    try {
        const res = await fetch("/api/pvp/bounty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "place", playerName, target, amount, requestId: intent.requestId }),
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; bounties?: BountyEntry[]; balances?: { ryo: number } };
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok || !data.ok) return { ok: false, error: data.error || "Could not place the bounty." };
        return { ok: true, bounties: data.bounties, balances: data.balances };
    } catch {
        return { ok: false, error: "Could not place the bounty." };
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
    const res = await fetchFn("/api/pvp/bounty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim", playerName, battleId }),
        ...(signal ? { signal } : {}),
    });
    const data = await res.json().catch(() => ({})) as {
        error?: string;
        amount?: number;
        target?: string;
        balances?: { ryo: number };
    };
    // PvP completion awaits this promise before ACKing its durable callback
    // obligation. Propagate transport/abort ambiguity so a retry can replay the
    // battle-idempotent bounty claim instead of silently stranding it.
    // Rolling-deploy compatibility: older servers returned 403 when a bounty
    // payout was voided for a shared connection. That is a valid no-payout
    // outcome, not a failure of the battle settlement, so it must not prevent
    // the PvP completion ACK. Other authorization failures remain retryable.
    if (res.status === 403
        && data.error === "Bounty not paid: you and that player share a connection.") return null;
    // The server can pay a delayed claim while its sealed recovery snapshot is
    // alive if the bounty predates the battle. Once the recovery window expires,
    // 409 (or 404 after both session copies expire) is a final answer about this
    // optional payout. It must not wedge battle completion. Auth and throttle
    // failures remain retryable.
    if (res.status === 404 || res.status === 409) return null;
    if (!res.ok) throw new Error(data.error || "The bounty payout could not be settled yet. Retry in a moment.");
    return (data.amount ?? 0) > 0 && data.balances ? { amount: data.amount!, target: data.target ?? "your opponent", balances: data.balances } : null;
}

export async function startBountyHunter(playerName: string, hunterId: string): Promise<{ ok: boolean; error?: string; reason?: string; bounty?: BountyEntry; cooldownUntil?: number }> {
    try {
        const res = await fetch("/api/pvp/bounty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "ai-hunter-start", playerName, hunterId }),
            signal: AbortSignal.timeout(12_000), // a stalled start must not hold the Fight/Flee choice
        });
        const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; reason?: string; bounty?: BountyEntry; cooldownUntil?: number };
        if (!res.ok || !data.ok) return { ok: false, error: data.error || "The hunter lost the trail.", reason: data.reason, bounty: data.bounty, cooldownUntil: data.cooldownUntil };
        return { ok: true, bounty: data.bounty };
    } catch {
        return { ok: false, error: "The hunter lost the trail." };
    }
}

// NOTE: there is no client "AI hunter collected the bounty" call. Losing to a
// server-spawned bounty hunter does NOT clear your bounty — only a real player
// beating you in a verified duel does (claimBountyOnWin above). The server
// ai-hunter-claim action is now a no-op kept for old clients; do not call it.
