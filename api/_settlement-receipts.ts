import { parseSettlementRequestId } from '../shared/settlement-request-id.js';
export { parseSettlementRequestId } from '../shared/settlement-request-id.js';

export const SERVER_SETTLEMENT_RECEIPTS_FIELD = 'serverSettlementReceipts';
export const SERVER_SETTLEMENT_RECEIPT_LIMIT = 50;

export type ServerSettlementReceipt = {
    requestId: string;
    fingerprint: string;
    value: Record<string, unknown>;
    settledAt: number;
};

export type SettlementReceiptInspection =
    | { status: 'fresh'; receipts: ServerSettlementReceipt[] }
    | { status: 'replay'; receipt: ServerSettlementReceipt; receipts: ServerSettlementReceipt[] }
    | { status: 'conflict'; receipts: ServerSettlementReceipt[] }
    | { status: 'invalid'; receipts: ServerSettlementReceipt[] };

function parseReceipt(raw: unknown): ServerSettlementReceipt | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Record<string, unknown>;
    const requestId = parseSettlementRequestId(value.requestId);
    if (!requestId || typeof value.fingerprint !== 'string' || !value.fingerprint || value.fingerprint.length > 240) return null;
    if (!value.value || typeof value.value !== 'object' || Array.isArray(value.value)) return null;
    const settledAt = Number(value.settledAt);
    if (!Number.isFinite(settledAt) || settledAt <= 0) return null;
    return { requestId, fingerprint: value.fingerprint, value: value.value as Record<string, unknown>, settledAt };
}

export function readSettlementReceipts(character: Record<string, unknown>): ServerSettlementReceipt[] | null {
    const raw = character[SERVER_SETTLEMENT_RECEIPTS_FIELD];
    if (raw !== undefined && !Array.isArray(raw)) return null;
    const receipts: ServerSettlementReceipt[] = [];
    for (const entry of (raw as unknown[] | undefined) ?? []) {
        const parsed = parseReceipt(entry);
        if (!parsed) return null;
        receipts.push(parsed);
    }
    return receipts;
}

export function inspectSettlementReceipt(
    character: Record<string, unknown>,
    requestId: string,
    fingerprint: string,
): SettlementReceiptInspection {
    const receipts = readSettlementReceipts(character);
    if (!receipts) return { status: 'invalid', receipts: [] };
    const existing = receipts.find((receipt) => receipt.requestId === requestId);
    if (!existing) return { status: 'fresh', receipts };
    if (existing.fingerprint !== fingerprint) return { status: 'conflict', receipts };
    return { status: 'replay', receipt: existing, receipts };
}

/**
 * The keys a replay reads back from a receipt's `value`, and nothing else.
 * Until 2026-10 the save merge paired receipts by position, so a receipt
 * stored before then can also hold keys from the receipt that preceded it.
 * Its own keys always won, so picking them recovers exactly what it wrote.
 */
export function ownReceiptValue(value: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(value, key)) out[key] = value[key];
    }
    return out;
}

export function appendSettlementReceipt(
    character: Record<string, unknown>,
    receipts: ServerSettlementReceipt[],
    receipt: ServerSettlementReceipt,
): Record<string, unknown> {
    return {
        ...character,
        [SERVER_SETTLEMENT_RECEIPTS_FIELD]: [receipt, ...receipts.filter((entry) => entry.requestId !== receipt.requestId)]
            .slice(0, SERVER_SETTLEMENT_RECEIPT_LIMIT),
    };
}
