// Pure, IO-free core for the server-authoritative Bank-interest claim
// (api/bank/claim-interest.ts — audit #7 / Stage 3 Phase 4f). Split out so the
// payout + eligibility math is unit-testable without storage, same pattern as
// _map-control-reward.ts / _territory-supply.ts / _xp-engine.ts.
//
// The per-level rate and amount projection are shared with the client:
//   interestPercent   = getBankInterestPercent(character)
//                     = villageUpgradeBonus(character,'bank')
//                     = clamp(floor(villageUpgrades.bank), 0, 50) * 0.1
//   nextClaimAt       = (lastBankInterestAt ?? 0) + 24h
//   canClaimInterest  = bankRyo > 0 && interestPercent > 0 && now >= nextClaimAt
//   projectedInterest = shared projectedBankInterest(bankRyo, interestPercent)
//                       (the server passes its principal-cap dial, default equal)
// The 24h gate is evaluated against the SERVER clock (not a client Date.now()),
// closing the clock-rollback claim-repeatedly vector that the sanitizer's
// lastBankInterestAt window check also guards.

import {
    BANK_INTEREST_MAX_LEVEL,
    BANK_INTEREST_PERCENT_PER_LEVEL,
    BANK_INTEREST_PRINCIPAL_CAP,
    BANK_INTEREST_WINDOW_MS,
    projectedBankInterest,
} from '../shared/bank-interest.js';
import { economyDial } from './_economy-dials.js';
export { BANK_INTEREST_WINDOW_MS, BANK_INTEREST_PRINCIPAL_CAP } from '../shared/bank-interest.js';

// Server operators can lower the interest-earning principal with this dial.
// The Bank screen previews with the shared default.
export const BANK_INTEREST_PRINCIPAL_CAP_DIAL = 'BANK_INTEREST_PRINCIPAL_CAP';
export const BANK_INTEREST_PRINCIPAL_CAP_RANGE = { min: 100_000, max: BANK_INTEREST_PRINCIPAL_CAP } as const;
export function bankInterestPrincipalCap(): number {
    return economyDial(BANK_INTEREST_PRINCIPAL_CAP_DIAL, BANK_INTEREST_PRINCIPAL_CAP, BANK_INTEREST_PRINCIPAL_CAP_RANGE);
}

type CharLike = Record<string, unknown>;

/** Mirrors villageUpgradeBonus(character, 'bank') using the shared Bank rate. */
export function bankInterestPercent(char: CharLike): number {
    const upgrades = (char.villageUpgrades && typeof char.villageUpgrades === 'object')
        ? (char.villageUpgrades as Record<string, unknown>)
        : {};
    const level = Math.min(BANK_INTEREST_MAX_LEVEL, Math.max(0, Math.floor(Number(upgrades.bank ?? 0)) || 0));
    return level * BANK_INTEREST_PERCENT_PER_LEVEL;
}

export type BankInterestResult = {
    eligible: boolean;
    interest: number;
    interestPercent: number;
    nextClaimAt: number;
    reason: 'ok' | 'no-upgrade' | 'empty' | 'cooldown' | 'too-small';
};

/**
 * Compute the bank-interest claim for `char` at server time `now`. Returns
 * `eligible:false` (with a reason) for every non-claim path so the caller can
 * report it without crediting; `eligible:true` carries the exact `interest` to
 * add to `bankRyo`. Mirrors the client's claimInterest guards in order.
 */
export function computeBankInterest(char: CharLike, now: number): BankInterestResult {
    const bankRyo = Number(char.bankRyo ?? 0) || 0;
    const lastAt = Number(char.lastBankInterestAt ?? 0);
    const interestPercent = bankInterestPercent(char);
    const nextClaimAt = (Number.isFinite(lastAt) ? lastAt : 0) + BANK_INTEREST_WINDOW_MS;
    if (interestPercent <= 0) return { eligible: false, interest: 0, interestPercent, nextClaimAt, reason: 'no-upgrade' };
    if (bankRyo <= 0) return { eligible: false, interest: 0, interestPercent, nextClaimAt, reason: 'empty' };
    if (now < nextClaimAt) return { eligible: false, interest: 0, interestPercent, nextClaimAt, reason: 'cooldown' };
    const interest = projectedBankInterest(bankRyo, interestPercent, bankInterestPrincipalCap());
    if (interest <= 0) return { eligible: false, interest: 0, interestPercent, nextClaimAt, reason: 'too-small' };
    return { eligible: true, interest, interestPercent, nextClaimAt, reason: 'ok' };
}
