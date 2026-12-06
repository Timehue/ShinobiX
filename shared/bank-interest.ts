/** Public bank projection rules shared by the screen and authoritative claim.
 * Input normalization, eligibility, and server-clock checks stay with callers. */
export const BANK_INTEREST_WINDOW_MS = 24 * 60 * 60 * 1000;

export const BANK_INTEREST_PAYOUT_CAP = 1_000_000;
export const BANK_INTEREST_PERCENT_PER_LEVEL = 0.1;
export const BANK_INTEREST_MAX_LEVEL = 50;
export const BANK_INTEREST_MAX_PERCENT = BANK_INTEREST_MAX_LEVEL * BANK_INTEREST_PERCENT_PER_LEVEL;
/** At the maximum Bank rate of 5%, 20M banked ryo earns the full payout. */
export const BANK_INTEREST_PRINCIPAL_CAP = 20_000_000;

export function projectedBankInterest(
    bankRyo: number,
    interestPercent: number,
    principalCap: number = BANK_INTEREST_PRINCIPAL_CAP,
): number {
    const principal = Math.min(bankRyo, principalCap);
    const interest = Math.floor(principal * (interestPercent / 100));
    return Math.min(BANK_INTEREST_PAYOUT_CAP, Math.max(0, interest));
}
