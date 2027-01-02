import type { Character } from '../types/character';
import type { EquipmentSlot } from '../types/combat';
import { saveConflictAccountKey } from './save-conflict';
import { economyIntentSettled } from './economy-request-intent';
import { finishShopRequest, reserveShopRequest } from './shop-request';
import { AMBIGUOUS_ACTION_MESSAGE } from './ambiguous-action';

export type ShopPackId = 'standard' | 'epic' | 'legendary';

type SettlementResponse<T> =
    | { ok: true; character: Character; settlement: T; _saveVersion?: number }
    | { ok: false; error: string };

async function postSettlement<T>(
    path: string, body: Record<string, unknown> & { playerName: string }, fallback: string,
    matches: (receipt: T) => boolean,
): Promise<SettlementResponse<T>> {
    const pendingKey = `shinobix.settlement:${path}:${JSON.stringify(body)}`;
    const { requestId } = reserveShopRequest(pendingKey);
    try {
        const response = await fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, requestId }),
        });
        const data = await response.json().catch(() => ({})) as {
            ok?: boolean;
            error?: string;
            character?: Character;
            settlement?: T;
            _saveVersion?: number;
        };
        if (!response.ok || data?.ok !== true || typeof data.character?.name !== 'string'
            || saveConflictAccountKey(data.character.name) !== saveConflictAccountKey(body.playerName)
            || (data._saveVersion !== undefined && (!Number.isSafeInteger(data._saveVersion) || data._saveVersion < 1))
            || !data.settlement || !matches(data.settlement)) {
            // A timeout or truncated success can follow a committed debit. Retry
            // the same line even if login or throttling interrupts recovery.
            const confirmedRejection = !response.ok && economyIntentSettled(response.status, data);
            if (confirmedRejection) finishShopRequest(pendingKey, requestId);
            return { ok: false, error: confirmedRejection ? data?.error || fallback : AMBIGUOUS_ACTION_MESSAGE };
        }
        finishShopRequest(pendingKey, requestId);
        return { ok: true, character: data.character, settlement: data.settlement, _saveVersion: data._saveVersion };
    } catch {
        return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
    }
}

export function settleShopItemPurchase(playerName: string, itemId: string, quantity: number) {
    return postSettlement<{ kind: 'item-purchase'; itemId: string; quantity: number; totalCost: number }>(
        '/api/shop/settle',
        { playerName, action: { type: 'purchase-item', itemId, quantity } },
        'Could not complete the purchase. Nothing was changed; please retry.',
        r => r.kind === 'item-purchase' && r.itemId === itemId && Number.isSafeInteger(r.quantity)
            && r.quantity >= 1 && r.quantity <= quantity && Number.isSafeInteger(r.totalCost) && r.totalCost >= 0,
    );
}

export function settleShopCardPack(playerName: string, packId: ShopPackId) {
    return postSettlement<{
        kind: 'card-pack'; packId: ShopPackId; drawn: string[]; totalCost: number;
        // Copies past the 3-copy playset convert server-side; absent on older receipts.
        converted?: Array<{ index: number; cardId: string; chroniclePoints: number; fateShards: number }>;
        refund?: { chroniclePoints: number; fateShards: number };
    }>(
        '/api/shop/settle',
        { playerName, action: { type: 'open-card-pack', packId } },
        'Could not open the card pack. Nothing was changed; please retry.',
        r => r.kind === 'card-pack' && r.packId === packId && Array.isArray(r.drawn) && r.drawn.length > 0
            && r.drawn.every(id => typeof id === 'string' && id.length > 0) && Number.isSafeInteger(r.totalCost) && r.totalCost >= 0,
    );
}

export function settleInventorySale(
    playerName: string,
    itemId: string,
    source: 'backpack' | 'equipped',
    quantity: number,
    equipmentSlot?: EquipmentSlot,
) {
    return postSettlement<{ kind: 'inventory-sale'; itemId: string; quantity: number; ryo: number }>(
        '/api/inventory/sell',
        { playerName, itemId, source, quantity, equipmentSlot },
        'Could not sell the item. Nothing was changed; please retry.',
        r => r.kind === 'inventory-sale' && r.itemId === itemId && r.quantity === (source === 'equipped' ? 1 : quantity)
            && Number.isSafeInteger(r.ryo) && r.ryo >= 0,
    );
}
