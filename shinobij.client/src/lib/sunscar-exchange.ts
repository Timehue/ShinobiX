import { playerSlug } from './utils';
import { exchangeCurrency, isExchangeMarketPage, type ExchangeListing, type ExchangeMarketPage, type ExchangeMarketQuery, type ExchangeOwnedAsset, type ExchangePurchaseReadiness } from '../../../shared/sunscar-exchange';
import type { Character } from '../types/character';
import type { GameItem } from '../types/combat';

export type ExchangeSnapshot = {
    ok: true;
    listing?: ExchangeListing;
    /** One server-built page of the open market (servers with market paging). */
    market?: ExchangeMarketPage;
    /** Every active listing — only from a server without market paging. */
    listings?: ExchangeListing[];
    activity: ExchangeListing[];
    inventory: ExchangeOwnedAsset[]; character: Character; _saveVersion: unknown;
    creatorItems: GameItem[]; recoveryErrors: string[];
};
export type ExchangeRequest = { action: 'browse' | 'list' | 'buy' | 'cancel' | 'bid'; [key: string]: unknown };
export class ExchangeRequestError extends Error {
    readonly uncertain: boolean;
    constructor(message: string, uncertain: boolean) { super(message); this.uncertain = uncertain; }
}
// A balance snapshot alone cannot confirm a write. A listing may already have
// sold or been returned by the time its seller gets the original receipt.
function confirmsTrade(player: string, request: ExchangeRequest, listing?: ExchangeListing): boolean {
    if (request.action === 'browse') return true;
    if (!listing?.id || typeof listing.id !== 'string') return false;
    const currency = exchangeCurrency(listing);
    if (request.action === 'list') {
        const auction = request.listingType === 'auction';
        return listing.seller === player && !!listing.asset && listing.asset.id === request.assetId && listing.asset.kind === request.kind
            && listing.quantity === request.quantity && currency === (request.currency ?? 'ryo')
            && (listing.listingType === 'auction') === auction
            && ['active', 'sold', 'cancelled'].includes(listing.state)
            && (listing.price === request.price || (auction && listing.state === 'sold' && listing.price > Number(request.price)));
    }
    if (listing.id !== request.listingId) return false;
    if (request.action === 'cancel') return listing.seller === player && listing.state === 'cancelled';
    if (currency !== (request.expectedCurrency ?? 'ryo')) return false;
    if (request.action === 'bid') return listing.state === 'active' && listing.listingType === 'auction'
        && listing.highestBid?.player === player && listing.highestBid.amount === request.expectedPrice;
    return listing.state === 'sold' && listing.buyer === player && listing.price === request.expectedPrice;
}

export async function requestExchange(playerName: string, action: ExchangeRequest, signal?: AbortSignal, market?: ExchangeMarketQuery): Promise<ExchangeSnapshot> {
    let response: Response;
    try {
        const timeout = AbortSignal.timeout(30_000);
        response = await fetch('/api/festival/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...action, playerName, ...(market ? { market } : {}) }), signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new ExchangeRequestError('Connection interrupted. Retry the saved trade to check its outcome safely.', true);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true) {
        // A timeout, re-authentication prompt or throttle on a retry says
        // nothing about a trade whose first response never arrived.
        const refused = [400, 403, 404, 409, 422].includes(response.status) && !data?.pending
            && typeof data?.error === 'string' && data.error.trim().length > 0;
        throw new ExchangeRequestError(data?.error || 'The Exchange could not be reached. Please retry.', !refused);
    }
    const marketOk = isExchangeMarketPage(data.market) || Array.isArray(data.listings);
    const player = playerSlug(playerName);
    if (!player || typeof data.character?.name !== 'string' || playerSlug(data.character.name) !== player
        || !confirmsTrade(player, action, data.listing) || !Number.isSafeInteger(data._saveVersion)
        || !marketOk || !Array.isArray(data.inventory) || !Array.isArray(data.activity)) {
        throw new ExchangeRequestError('The trade response was incomplete. Retry to confirm its outcome safely.', true);
    }
    return data as ExchangeSnapshot;
}
/** One page of the open market. A read — never part of a trade. */
export async function requestExchangeMarket(playerName: string, market: ExchangeMarketQuery, signal: AbortSignal): Promise<ExchangeMarketPage> {
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch('/api/festival/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'market', market, playerName }), signal: AbortSignal.any([signal, timeout]) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok || !isExchangeMarketPage(data.market)) throw new ExchangeRequestError(data?.error || 'The market could not be loaded. Please retry.', false);
    return data.market;
}
/** Advisory read for one inspected listing. Final purchase always revalidates. */
export async function requestExchangeReadiness(playerName: string, listingId: string, signal: AbortSignal): Promise<ExchangePurchaseReadiness> {
    // Let a same-turn unmount cancel its check before a replacement starts one.
    await Promise.resolve();
    signal.throwIfAborted();
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch('/api/festival/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'readiness', playerName, listingId }), signal: AbortSignal.any([signal, timeout]) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok || !data.readiness || data.readiness.listingId !== listingId) {
        throw new ExchangeRequestError(data?.error || 'Purchase readiness could not be checked. Try again.', false);
    }
    return data.readiness as ExchangePurchaseReadiness;
}
const pendingKey = (player: string) => `sunscar-exchange:pending:${player.trim().toLowerCase()}`;
export function pendingExchangeRequest(player: string): ExchangeRequest | null {
    try {
        const raw = JSON.parse(sessionStorage.getItem(pendingKey(player)) || 'null');
        return raw && ['list', 'buy', 'cancel', 'bid'].includes(raw.action) ? raw as ExchangeRequest : null;
    } catch { return null; }
}
export function savePendingExchangeRequest(player: string, request: ExchangeRequest | null): void {
    try { if (request) sessionStorage.setItem(pendingKey(player), JSON.stringify(request)); else sessionStorage.removeItem(pendingKey(player)); } catch { /* In-memory retry remains available. */ }
}
