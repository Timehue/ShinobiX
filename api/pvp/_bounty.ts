/*
 * Pure decision logic for the PvP bounty board (api/pvp/bounty.ts) — split out
 * so the placement gates and the board math can be unit-tested without KV / auth
 * / locks / presence (same pattern as _kick-core.ts / _kage-challenge.ts).
 *
 * Model: anyone can stake ryo on another player's head. The stake is escrowed
 * into that target's bounty pool (multiple players can pile on). Whoever then
 * beats the target in a real PvP duel claims the whole pool (cross-checked
 * server-side against the PvpSession, and voided if the two share an IP/device
 * so you can't pay your own alt). Turns anonymous fights into ongoing grudges —
 * the core small-population retention hook.
 */

// Storage keys live HERE, not in the route, because more than one settlement
// path now pays a head: the live duel (api/pvp/bounty.ts) and the sleeping-camp
// KO (api/player/sleeper-kill.ts). Two copies of this string would silently
// split the board in half — one pool nobody could claim from the other door.
import { safeName } from '../_utils.js';
import { validBountyOwnerId } from './_bounty-owner-identity.js';
import { BOUNTY_MIN_PLACE, BOUNTY_MAX_PLACE, bountyPlacementFee } from '../../shared/pvp-bounty-fee.js';

export const BOUNTY_KEY = 'pvp:bounties';
export const BOUNTY_AUDIT_PREFIX = 'audit:pvp-bounty:';

export { BOUNTY_MIN_PLACE, BOUNTY_MAX_PLACE };
export const BOUNTY_MAX_PER_TARGET = 10_000_000; // cap on a single head's pool
export const BOUNTY_BOARD_MAX = 50;           // most heads tracked at once
/**
 * A head nobody collects comes down this many days after it was FIRST posted,
 * and each backer gets their recorded stake back (the posting fee stays burned).
 * Without it a head left only when its target lost a duel or deleted their
 * account, so 50 minimum stakes on inactive accounts could fill the board for
 * good. Measured from the first posting, so a top-up cannot keep a head alive.
 */
export const BOUNTY_EXPIRY_DAYS = 14;
export const BOUNTY_EXPIRY_MS = BOUNTY_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export type BountyContribution = { owner: string; ownerId: string; amount: number };

export type Bounty = {
    target: string;          // display name of the hunted player
    amount: number;          // escrowed ryo pool on this head
    contributors: string[];  // lower-name slugs who chipped in (deduped)
    /** Account-bound stakes; absent/partial on legacy heads. Server-owned. */
    contributions?: BountyContribution[];
    updatedAt: number;
    /** When this head was first posted; legacy heads fall back to `updatedAt`. */
    postedAt?: number;
};

/**
 * When expiry shipped. A head posted before it has no `postedAt`, so its
 * clock starts here instead: otherwise every older head would come down on
 * the first board read after the deploy, before anyone saw it coming.
 */
export const BOUNTY_EXPIRY_SINCE = Date.parse('2026-12-17T00:00:00.000Z');

/** When the head was first posted: the clock BOUNTY_EXPIRY_MS runs from. */
export function bountyPostedAt(head: Pick<Bounty, 'postedAt' | 'updatedAt'>): number {
    const posted = Math.floor(Number(head.postedAt) || 0);
    return posted > 0 ? posted : Math.max(Math.floor(Number(head.updatedAt) || 0), BOUNTY_EXPIRY_SINCE);
}

/**
 * When this head comes down, or null when it never expires. Only a head whose
 * whole pool is backed by recorded stakes expires: a refund can then pay every
 * coin back. An old head with stakes nobody can attribute stays on the board,
 * as before expiry existed, so its pool is never moved somewhere no player can
 * see or claim it. Pure.
 */
export function bountyExpiresAt(head: Bounty): number | null {
    const proven = provenBountyContributions(head).reduce((sum, stake) => sum + stake.amount, 0);
    return proven === head.amount ? bountyPostedAt(head) + BOUNTY_EXPIRY_MS : null;
}

/** A board read or refund sweep can run later than the deadline itself. */
export function bountyExpired(head: Bounty, now: number): boolean {
    const expiresAt = bountyExpiresAt(head);
    return expiresAt !== null && now >= expiresAt;
}

export function expiredBounties(board: BountyBoard, now: number): Bounty[] {
    return board.bounties.filter(head => bountyExpired(head, now));
}

/**
 * A payout in flight (api/pvp/_bounty-claim.ts). The head leaves `bounties`
 * and lands here in ONE board write, before the winner is credited, so no
 * second claim can collect the same pool while the credit is outstanding.
 */
export type PendingBountyClaim = {
    /** `duel:<battleId>` or `sleeper-ko:<victim>:<nonce>`. */
    id: string;
    /** safeName of the player being paid. */
    winner: string;
    /** Required for exceptional refunds; never inferred from a reusable slug. */
    ownerId?: string;
    /** The removed head, exactly, so a claim that cannot pay can put it back. */
    head: Bounty;
    /** When the head was reserved: the earliest the credit can have landed. */
    at: number;
    /** A duel claim also owns the per-battle receipt `pvp:bounty-claimed:<battleId>`. */
    battleId?: string;
    /** Escrow requiring operator reconciliation; never automatically paid/restored. */
    refundHold?: 'unproven-contributions' | 'missing-owner';
};

export type BountyBoard = {
    bounties: Bounty[];
    pendingClaims?: PendingBountyClaim[];
    /** Placement receipts (api/_save-debit-saga.ts). Server-only. */
    settlementReceipts?: unknown[];
};

function lower(s: string): string {
    return String(s ?? '').trim().toLowerCase();
}

export function emptyBoard(): BountyBoard {
    return { bounties: [] };
}

function normalizeBounty(b: Bounty): Bounty {
    const head: Bounty = {
        target: b.target,
        amount: Math.max(0, Math.floor(Number(b.amount) || 0)),
        contributors: Array.isArray(b.contributors) ? Array.from(new Set(b.contributors.map(lower).filter(Boolean))) : [],
        updatedAt: Math.floor(Number(b.updatedAt) || 0),
        ...(Math.floor(Number(b.postedAt) || 0) > 0 ? { postedAt: Math.floor(Number(b.postedAt)) } : {}),
    };
    return b.contributions !== undefined ? { ...head, contributions: provenBountyContributions({ ...head, contributions: b.contributions }) } : head;
}

/** Amount and durable identity must both be recorded on this pool. */
export function provenBountyContributions(head: Bounty): BountyContribution[] {
    if (!Array.isArray(head.contributions)) return [];
    const owners = new Set(head.contributors.map(safeName));
    const shares = new Map<string, BountyContribution>();
    let total = 0;
    for (const stake of head.contributions) {
        if (!stake || typeof stake.owner !== 'string' || !owners.has(safeName(stake.owner))
            || !validBountyOwnerId(stake.ownerId) || !Number.isSafeInteger(stake.amount) || stake.amount <= 0) return [];
        total += stake.amount;
        if (!Number.isSafeInteger(total) || total > head.amount) return [];
        const owner = safeName(stake.owner);
        const key = owner + ':' + stake.ownerId;
        shares.set(key, { owner, ownerId: stake.ownerId, amount: (shares.get(key)?.amount ?? 0) + stake.amount });
    }
    return [...shares.values()];
}

function mergeContributions(...heads: Bounty[]): BountyContribution[] {
    const contributors = [...new Set(heads.flatMap(h => h.contributors))];
    return provenBountyContributions({ target: '', amount: heads.reduce((sum, h) => sum + h.amount, 0), contributors,
        updatedAt: 0, contributions: heads.flatMap(provenBountyContributions) });
}

function isBounty(b: unknown): b is Bounty {
    return !!b && typeof b === 'object' && typeof (b as Bounty).target === 'string';
}

/** Normalize/repair a stored board (defensive — KV could hold a malformed blob). */
export function normalizeBoard(raw: unknown): BountyBoard {
    const stored = (raw && typeof raw === 'object' ? raw : {}) as Partial<BountyBoard>;
    const list = Array.isArray(stored.bounties) ? stored.bounties : [];
    const bounties = list
        .filter(isBounty)
        .map(normalizeBounty)
        .filter((b) => b.amount > 0)
        .slice(0, BOUNTY_BOARD_MAX);
    // Every board writer goes through here, so the in-flight claims and the
    // placement receipts must survive it; dropping either would lose escrowed
    // ryo or re-open a credit to a second application.
    const pendingClaims = (Array.isArray(stored.pendingClaims) ? stored.pendingClaims : [])
        .filter((p): p is PendingBountyClaim => !!p && typeof p === 'object'
            && typeof p.id === 'string' && !!p.id
            && typeof p.winner === 'string' && (!!p.winner || (p.id.startsWith('deleted-target:') && p.refundHold === 'unproven-contributions'))
            && isBounty(p.head))
        .map((p) => ({
            id: p.id,
            winner: p.winner,
            ...(validBountyOwnerId(p.ownerId) ? { ownerId: p.ownerId } : {}),
            head: normalizeBounty(p.head),
            at: Math.floor(Number(p.at) || 0),
            ...(typeof p.battleId === 'string' && p.battleId ? { battleId: p.battleId } : {}),
            ...(p.refundHold === 'unproven-contributions' || p.refundHold === 'missing-owner' ? { refundHold: p.refundHold } : {}),
        }))
        .filter((p) => p.head.amount > 0);
    return {
        bounties,
        ...(pendingClaims.length > 0 ? { pendingClaims } : {}),
        ...(Array.isArray(stored.settlementReceipts) ? { settlementReceipts: stored.settlementReceipts } : {}),
    };
}

export function findBounty(board: BountyBoard, targetName: string): Bounty | undefined {
    return board.bounties.find((b) => lower(b.target) === lower(targetName));
}

export type PlaceInput = {
    placerName: string;   // display name
    ownerId?: string;
    targetName: string;   // display name
    amount: number;
    placerRyo: number;
    targetExists: boolean;
    board: BountyBoard;
};
export type PlaceResult = { ok: false; reason: string } | { ok: true; board: BountyBoard; amount: number; fee: number };

/**
 * Validate + apply a bounty placement. Pure: the endpoint debits the placer's
 * ryo (committed under lock) once this returns ok, and persists the new board.
 * The placer pays the stake plus a 15% posting fee; only the stake is escrowed,
 * the fee is burned (shared/pvp-bounty-fee.ts).
 */
export function placeBounty(input: PlaceInput, now: number): PlaceResult {
    const { placerName, targetName, placerRyo, targetExists, board } = input;
    const amount = Math.floor(Number(input.amount) || 0);
    if (!targetName) return { ok: false, reason: 'Missing target.' };
    if (lower(targetName) === lower(placerName)) return { ok: false, reason: "You can't put a bounty on yourself." };
    if (!targetExists) return { ok: false, reason: 'That player does not exist.' };
    if (amount < BOUNTY_MIN_PLACE) return { ok: false, reason: `Minimum bounty is ${BOUNTY_MIN_PLACE.toLocaleString()} ryo.` };
    if (amount > BOUNTY_MAX_PLACE) return { ok: false, reason: `Maximum single bounty is ${BOUNTY_MAX_PLACE.toLocaleString()} ryo.` };
    const fee = bountyPlacementFee(amount);
    if (placerRyo < amount + fee) {
        return { ok: false, reason: `You need the stake plus a 15% posting fee (${(amount + fee).toLocaleString()} ryo).` };
    }

    const existing = findBounty(board, targetName);
    if (existing && bountyExpired(existing, now)) {
        return { ok: false, reason: 'That bounty has expired. Try again after its refund is processed.' };
    }
    const currentTotal = existing?.amount ?? 0;
    if (currentTotal + amount > BOUNTY_MAX_PER_TARGET) {
        return { ok: false, reason: `This head is already near the ${BOUNTY_MAX_PER_TARGET.toLocaleString()}-ryo cap.` };
    }
    if (!existing && board.bounties.length >= BOUNTY_BOARD_MAX) {
        return { ok: false, reason: 'The bounty board is full right now.' };
    }

    const credited = creditBountyPlacement(board, { target: targetName, amount, placer: placerName, ownerId: input.ownerId }, now);
    if (!credited) return { ok: false, reason: 'The bounty board is full right now.' };
    return { ok: true, board: credited, amount, fee };
}

/** `fee` is the burned posting fee; journals written before the fee existed omit it. */
export type BountyPlacementPlan = { target: string; amount: number; placer: string; fee?: number; ownerId?: string };

/**
 * Whether the duel or KO winner funded this head. A contributor who beats the
 * target cannot reclaim their own stake (I-14): the head stays for another
 * hunter. Contributors are stored as lower-cased display names.
 */
export function isBountyContributor(head: Pick<Bounty, 'contributors'> | undefined, winnerDisplay: string, winnerSlug: string): boolean {
    if (!head) return false;
    const display = lower(winnerDisplay);
    return head.contributors.some((contributor) => (
        (display !== '' && contributor === display) || (winnerSlug !== '' && safeName(contributor) === winnerSlug)
    ));
}

/**
 * Escrow an already-paid stake onto a head. Pure, and deliberately free of the
 * placement RULES: placeBounty checks those before the placer is charged, and
 * this also runs when a retry finishes a placement whose charge already landed
 * (api/_save-debit-saga.ts), where refusing would strand paid ryo. The one
 * thing it cannot do is add a head past BOUNTY_BOARD_MAX, because
 * normalizeBoard would drop it on the next read; it returns null instead.
 */
export function creditBountyPlacement(board: BountyBoard, plan: BountyPlacementPlan, now: number): BountyBoard | null {
    const amount = Math.max(0, Math.floor(Number(plan.amount) || 0));
    const placerSlug = lower(plan.placer);
    const placed: Bounty = { target: plan.target, amount, contributors: [placerSlug], updatedAt: now,
        contributions: validBountyOwnerId(plan.ownerId) ? [{ owner: safeName(placerSlug), ownerId: plan.ownerId, amount }] : [] };
    const existing = findBounty(board, plan.target);
    if (existing) {
        return {
            ...board,
            bounties: board.bounties.map((b) => b === existing
                ? { ...b, amount: b.amount + amount, contributors: Array.from(new Set([...b.contributors, placerSlug])), contributions: mergeContributions(b, placed), updatedAt: now, postedAt: bountyPostedAt(b) }
                : b),
        };
    }
    if (board.bounties.length >= BOUNTY_BOARD_MAX) return null;
    return { ...board, bounties: [...board.bounties, { ...placed, contributions: provenBountyContributions(placed), postedAt: now }] };
}

export type ClaimResult = { ok: false; reason: string } | { ok: true; board: BountyBoard; amount: number };

/**
 * Remove the target's bounty from the board and return the pool to pay the
 * claimer. The endpoint verifies the authoritative PvpSession before calling
 * this, then uses the returned candidate payout only after the shared-device
 * gate passes. This helper itself only does the board math + payout amount.
 */
export function claimBounty(board: BountyBoard, targetName: string): ClaimResult {
    const existing = findBounty(board, targetName);
    if (!existing || existing.amount <= 0) return { ok: false, reason: 'There is no bounty on that player.' };
    const bounties = board.bounties.filter((b) => b !== existing);
    return { ok: true, board: { ...board, bounties }, amount: existing.amount };
}

/**
 * Phase 1 of a payout (issue #180): take the head off the board and record
 * the claim as pending, in ONE board write. From that write on, no other claim
 * can collect this pool, whether or not the credit that follows succeeds.
 */
export function reserveBountyClaim(
    board: BountyBoard,
    targetName: string,
    claim: { id: string; winner: string; at: number; battleId?: string },
): { ok: true; board: BountyBoard; pending: PendingBountyClaim } | { ok: false } {
    const head = findBounty(board, targetName);
    if (!head || head.amount <= 0 || bountyExpired(head, claim.at)) return { ok: false };
    const pending: PendingBountyClaim = {
        id: claim.id,
        winner: claim.winner,
        head: { ...head, contributors: [...head.contributors] },
        at: claim.at,
        ...(claim.battleId ? { battleId: claim.battleId } : {}),
    };
    return {
        ok: true,
        pending,
        board: {
            ...board,
            bounties: board.bounties.filter((b) => b !== head),
            pendingClaims: [...(board.pendingClaims ?? []).filter((p) => p.id !== claim.id), pending],
        },
    };
}

export function findPendingBountyClaim(board: BountyBoard, id: string): PendingBountyClaim | undefined {
    return (board.pendingClaims ?? []).find((p) => p.id === id);
}

/** Phase 3: the winner is paid, so the claim leaves the board. */
export function finishBountyClaim(board: BountyBoard, id: string): BountyBoard {
    const pendingClaims = (board.pendingClaims ?? []).filter((p) => p.id !== id);
    const { pendingClaims: _dropped, ...rest } = board;
    return pendingClaims.length > 0 ? { ...rest, pendingClaims } : rest;
}

/**
 * A reserved claim that can never pay (its winner's save is gone) puts the
 * pool back. A head posted on the same target since then is merged, keeping
 * the NEWER stamp so a delayed claim cannot use the restore to reach money
 * staked after its battle.
 */
export function restoreBountyClaim(board: BountyBoard, id: string): BountyBoard {
    const pending = findPendingBountyClaim(board, id);
    if (!pending || pending.id.startsWith('deleted-target:') || pending.refundHold) return board;
    const withoutClaim = finishBountyClaim(board, id);
    const current = findBounty(withoutClaim, pending.head.target);
    if (current) {
        return {
            ...withoutClaim,
            bounties: withoutClaim.bounties.map((b) => b === current
                ? {
                    ...b,
                    amount: b.amount + pending.head.amount,
                    contributors: Array.from(new Set([...b.contributors, ...pending.head.contributors])),
                    contributions: mergeContributions(b, pending.head),
                    updatedAt: Math.max(b.updatedAt, pending.head.updatedAt),
                }
                : b),
        };
    }
    return { ...withoutClaim, bounties: [...withoutClaim.bounties, { ...pending.head }] };
}

// NOTE: there is deliberately no AI-hunter claim helper. A server-spawned bounty
// hunter beating the target does NOT remove the bounty — only a real player
// winning a verified duel (claimBounty above, gated on a real PvpSession) can.
// Removing that path closed the self-clear exploit; do not re-add it.
