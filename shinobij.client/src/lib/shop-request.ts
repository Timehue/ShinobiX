import { parseSettlementRequestId } from '../../../shared/settlement-request-id';

const pending = new Map<string, string>();

function freshId(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID().replaceAll('-', '');
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function read(key: string): string | undefined {
    let value = pending.get(key);
    try { value = sessionStorage.getItem(key) || value; } catch { /* in-memory fallback */ }
    if (value) pending.set(key, value);
    return value;
}

// Older sales already use the exact line as the key and store just the id.
// Shop orders retain the quantity too, since the balance or hold cap can
// change before the player opens this item again.
export function readShopRequest(key: string) {
    const [id, amount, extra] = read(key)?.split(':') ?? [];
    const requestId = parseSettlementRequestId(id);
    const qty = Number(amount ?? 1);
    if (!requestId || extra !== undefined || !Number.isSafeInteger(qty) || qty < 1 || qty > 99) return null;
    return { requestId, qty };
}

export function reserveShopRequest(key: string, quantity?: number) {
    const existing = readShopRequest(key);
    if (existing) return existing;
    const requestId = freshId();
    const value = quantity === undefined ? requestId : `${requestId}:${quantity}`;
    pending.set(key, value);
    try { sessionStorage.setItem(key, value); } catch { /* in-memory fallback */ }
    return { requestId, qty: quantity ?? 1 };
}

export function finishShopRequest(key: string, requestId: string): void {
    // A late duplicate can only finish the order it acknowledged.
    if (pending.get(key)?.split(':')[0] === requestId) pending.delete(key);
    try {
        if (sessionStorage.getItem(key)?.split(':')[0] === requestId) sessionStorage.removeItem(key);
    } catch { /* in-memory fallback */ }
}
