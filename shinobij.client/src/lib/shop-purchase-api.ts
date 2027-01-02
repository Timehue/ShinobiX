import { timedJsonPostInit } from './json-post-init';
import { apiErrorContract, type ContractType } from '../../../shared/api-contract';
import { shopPurchaseRequestContract, shopPurchaseResponseContract, type ShopPurchaseRequest, type ShopPurchaseResponse } from '../../../shared/shop-purchase-contract';
import type { Character } from '../types/character';
import { economyIntentSettled } from './economy-request-intent';
import { finishShopRequest, readShopRequest, reserveShopRequest } from './shop-request';

type PurchaseResult = (Omit<ShopPurchaseResponse, 'character'> & { character: Character; error?: undefined })
    | (ContractType<typeof apiErrorContract> & { character?: undefined; _saveVersion?: undefined });

export function readShopPurchaseReply(response: Pick<Response, 'ok'>, raw: unknown, request: ShopPurchaseRequest): PurchaseResult | null {
    if (!response.ok) {
        const error = apiErrorContract.safeParse(raw);
        return error.success ? error.data : null;
    }
    const parsed = shopPurchaseResponseContract.safeParse(raw);
    if (!parsed.success) return null;
    const result = parsed.data;
    const accountKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9\-_]/g, '').slice(0, 32);
    if (result.purchase.id !== request.itemId || result.purchase.qty > ('qty' in request ? request.qty ?? 1 : 1)
        || accountKey(result.character.name) !== accountKey(request.playerName)) return null;
    // The transport validates the receipt and spent balance. Other character
    // fields keep their server-owned shape; the coordinator orders snapshots.
    return result as PurchaseResult;
}

function orderKey(player: string, item: string, lowbank: boolean): string {
    return `shinobix.shop-order:${JSON.stringify([player.trim().toLowerCase(), item, lowbank])}`;
}

export function pendingShopQuantity(player: string, item: string, lowbank: boolean): number | null {
    return readShopRequest(orderKey(player, item, lowbank))?.qty ?? null;
}

type ShopOrder = { playerName: string; itemId: string; requestId?: string } & ({ qty: number } | { merchant: 'lowbank' });

export async function purchaseShopItem(request: ShopOrder) {
    const lowbank = 'merchant' in request;
    const key = orderKey(request.playerName, request.itemId, lowbank);
    const quantity = 'qty' in request ? request.qty : 1;
    // Preserve explicit request ids from existing callers. The shop retries
    // the original quantity, including after a refresh changed the hold cap.
    let requestId = request.requestId;
    if (requestId === undefined) {
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) throw new Error('Invalid shop quantity.');
        const order = reserveShopRequest(key, quantity);
        if (order.qty !== quantity) throw new Error('Retry this order with the original quantity.');
        requestId = order.requestId;
    }
    const body = shopPurchaseRequestContract.parse({ ...request, requestId });
    const response = await fetch('/api/shop/purchase', timedJsonPostInit(body));
    const raw: unknown = await response.json().catch(() => null);
    const result = readShopPurchaseReply(response, raw, body);
    if (result && (response.ok || economyIntentSettled(response.status, raw))) {
        finishShopRequest(key, body.requestId);
    }
    return { response, result };
}
