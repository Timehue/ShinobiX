/*
 * One retry identity per logical economy action (issue #179).
 *
 * The shrine offering, bounty placement, clan / village treasury donation,
 * clan Honor Seal pool, Hollow Gate unlock, Kage challenge and clan war
 * declaration endpoints settle each `requestId` exactly once
 * (api/_save-debit-saga.ts, api/_cross-key-settlement.ts):
 * sending the same id again returns the first result instead of charging
 * again, and finishes a charge whose second half never landed. That only helps
 * if a retry of the same action carries the same id, so the id is kept — in
 * memory and in sessionStorage, which survives a reload of the tab — until the
 * server gives an answer that cannot change on a retry. The pattern is the
 * Bank screen's (bank-transfer-intent.ts), generalized over the action.
 *
 * While an id is pending the screen must not refuse the action locally: after
 * a reload the balance may already show the charge whose credit the retry is
 * about to finish.
 */

const pending = new Map<string, string>();

export type EconomyIntentScope =
    | 'treasury-gift' | 'shrine-offer' | 'bounty-place' | 'clan-donate' | 'village-donate' | 'seal-donate' | 'seal-distribute'
    | 'hollow-gate-relic' | 'hollow-gate-unlock' | 'kage-challenge-declare' | 'clan-war-declare' | 'resource-gathering' | 'cafeteria-meal' | 'cook-rations' | 'craft-forge'
    | 'named-roll' | 'schematic-build' | 'progression' | 'coast-expedition' | 'boss-shards' | 'war-crate' | 'catacombs-shop' | 'merc-hire' | 'pet-progress' | 'pet-expedition' | 'coast-broker' | 'coast-rematch' | 'village-war-mission';

export type EconomyIntent = { requestId: string; complete: () => void };

function intentKey(scope: EconomyIntentScope, parts: readonly unknown[]): string {
    return `shinobix.economy-intent:${scope}:${JSON.stringify(parts)}`;
}

function retained(key: string, requestId: string): EconomyIntent {
    return {
        requestId,
        complete: () => {
            // A late answer to an earlier attempt must not clear a newer intent.
            if (pending.get(key) === requestId) pending.delete(key);
            try { if (sessionStorage.getItem(key) === requestId) sessionStorage.removeItem(key); } catch { /* in-memory fallback */ }
        },
    };
}

/** An action already in flight or unconfirmed, without creating a new one. */
export function readPendingEconomyIntent(scope: EconomyIntentScope, parts: readonly unknown[]): EconomyIntent | null {
    const key = intentKey(scope, parts);
    let requestId = pending.get(key);
    try { requestId = sessionStorage.getItem(key) || requestId; } catch { /* in-memory fallback */ }
    if (!requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) return null;
    pending.set(key, requestId);
    return retained(key, requestId);
}

/** Read existing requests under an exact key prefix, including ones from
 * before a reload. Callers validate the remaining fields against their catalog. */
export function pendingEconomyOrders(scope: EconomyIntentScope, prefix: readonly string[]) {
    const start = intentKey(scope, prefix).slice(0, -1) + ',';
    const keys = new Set([...pending.keys()].filter(key => key.startsWith(start)));
    try {
        for (let index = 0; index < sessionStorage.length; index++) {
            const key = sessionStorage.key(index);
            if (key?.startsWith(start)) keys.add(key);
        }
    } catch { /* Memory is sufficient when storage is disabled. */ }
    const orders: { requestId: string; fields: unknown[] }[] = [];
    for (const key of keys) {
        try {
            const parts = JSON.parse(key.slice(key.indexOf('[')));
            if (!Array.isArray(parts) || intentKey(scope, parts) !== key) continue;
            const intent = readPendingEconomyIntent(scope, parts);
            if (intent) orders.push({ requestId: intent.requestId, fields: parts.slice(prefix.length) });
        } catch { /* Ignore a damaged key without hiding other orders. */ }
    }
    return orders;
}

/** A delayed reply must belong to the original payer. */
export function economyCharacterMatches(character: { name?: unknown } | null | undefined, playerName: string): boolean {
    return typeof character?.name === "string" && !!character.name.trim()
        && character.name.trim().toLowerCase() === playerName.trim().toLowerCase();
}

export function confirmedEconomySave(data: { character?: { name?: unknown }; _saveVersion?: number } | null, player: string): boolean {
    return !!data && economyCharacterMatches(data.character, player)
        && Number.isSafeInteger(data._saveVersion) && (data._saveVersion ?? 0) > 0;
}

export function isRyoReceipt(ryo: unknown, version: unknown): boolean {
    return typeof ryo === "number" && Number.isSafeInteger(ryo) && ryo >= 0
        && typeof version === "number" && Number.isSafeInteger(version) && version > 0;
}

// Some browsers expose getRandomValues on local HTTP but reserve randomUUID
// for secure contexts. Keep the same v4 UUID format for saved retries.
export function newIntentId(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** The id to send: the pending one for this exact action, or a new one. */
export function pendingEconomyIntent(scope: EconomyIntentScope, parts: readonly unknown[]): EconomyIntent {
    const key = intentKey(scope, parts);
    const requestId = readPendingEconomyIntent(scope, parts)?.requestId ?? newIntentId();
    pending.set(key, requestId);
    try { sessionStorage.setItem(key, requestId); } catch { /* in-memory fallback */ }
    return retained(key, requestId);
}

/**
 * Whether a decoded, validated answer is final for this id. Callers reject
 * a damaged success first, as it may already have charged the payer.
 * A confirmed success is final. So is a refusal that
 * nothing about a retry can change (invalid, forbidden, missing, conflicting).
 * Everything else keeps the id: an expired login (401), a rate limit (429), a
 * 5xx — including the saga's 503 "refunded" and "pending" answers — and a
 * transport failure may all follow a charge whose answer was lost. A 409 that
 * asks for an administrator also keeps it, so pressing again repeats that
 * answer instead of starting a second charge.
 */
export function economyIntentSettled(status: number, body: unknown): boolean {
    if (status >= 200 && status < 300) return true;
    if (status === 409) return !(body && typeof body === 'object' && (body as { reconcile?: unknown }).reconcile === true);
    return status === 400 || status === 403 || status === 404 || status === 422;
}
