import { CLAN_ASSIGNMENTS, CLAN_CONTRACTS, CLAN_PROJECT, type ClanProgramView } from '../../../shared/clan-program';
import { COMMON_GATHER_IDS } from '../../../shared/gathering-materials';
import { parseSettlementRequestId } from '../../../shared/settlement-request-id';
import { confirmedEconomySave } from './economy-request-intent';

export type PendingFund = { clan: string; weekKey?: string; itemId: string; count: number; requestId: string };

const week = (key: unknown) => typeof key === 'string' && /^\d{4}-W\d{2}$/.test(key);
const amount = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max;

/** Rebuild just the confirmed fields. A saved retry cannot supply a different action. */
export function retainedClanFund(raw: string | null): PendingFund | null {
    if (!raw) return null;
    try {
        const { clan, itemId, count, requestId, weekKey } = JSON.parse(raw) as PendingFund;
        if (typeof clan !== 'string' || !clan.trim() || !COMMON_GATHER_IDS.some(id => id === itemId)
            || !amount(count, CLAN_PROJECT.memberLimit) || count < 1 || typeof requestId !== 'string' || parseSettlementRequestId(requestId) !== requestId
            || (weekKey !== undefined && !week(weekKey))) return null;
        return { clan, itemId, count, requestId, ...(weekKey ? { weekKey } : {}) };
    } catch { return null; }
}

export function confirmedClanFund(reply: unknown, player: string, payment: PendingFund): boolean {
    const result = reply as { contribution?: PendingFund; character?: { name?: unknown }; _saveVersion?: number } | null;
    const receipt = result?.contribution;
    return !!receipt && receipt.requestId === payment.requestId && receipt.clan === payment.clan
        && receipt.count === payment.count && receipt.itemId === payment.itemId && week(receipt.weekKey)
        && (!payment.weekKey || payment.weekKey === receipt.weekKey) && confirmedEconomySave(result, player);
}

export function validClanGoals(value: unknown, clan: string): value is ClanProgramView {
    const v = value as ClanProgramView | null;
    const p = v?.project;
    return v?.clan === clan && week(v.weekKey) && Number.isFinite(v.resetsAt) && Number.isFinite(v.serverNow)
        && !!p && amount(p.progress, CLAN_PROJECT.target) && amount(p.memberUsed, Math.min(p.progress, CLAN_PROJECT.memberLimit))
        && amount(p.completedProjects, Number.MAX_SAFE_INTEGER) && typeof p.completed === 'boolean' && typeof p.hallRestored === 'boolean'
        && Array.isArray(v.contracts) && v.contracts.every(c => c && Object.hasOwn(CLAN_CONTRACTS, c.id)
            && amount(c.progress, CLAN_CONTRACTS[c.id].target) && Array.isArray(c.contributors)
            && c.contributors.every(name => typeof name === 'string') && typeof c.claimed === 'boolean' && typeof c.available === 'boolean')
        && new Set(v.contracts.map(c => c.id)).size === v.contracts.length
        && !!v.assignments && typeof v.assignments === 'object' && !Array.isArray(v.assignments)
        && Object.values(v.assignments).every(role => Object.hasOwn(CLAN_ASSIGNMENTS, role));
}

