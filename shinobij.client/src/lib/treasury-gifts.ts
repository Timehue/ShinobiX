import type { Character } from "../types/character";
import type { GameItem } from "../types/combat";
import { confirmedEconomySave, economyIntentSettled, pendingEconomyIntent, pendingEconomyOrders, readPendingEconomyIntent } from "./economy-request-intent";
import { playerSlug } from "./utils";

export type TreasuryOwner = { kind: "clan" | "village"; name: string; player: string };
export type CurrencyGift = { recipientName: string; currency: string; amount: number };
export type ItemGift = { recipientName: string; itemId: string };
export type TreasuryGift = CurrencyGift | ItemGift;
type GiftResult = {
    character?: Character; _saveVersion?: number; item?: GameItem;
    amount: number; burned: number; replayed: boolean;
};

const normal = (value: string) => value.trim().toLowerCase();
const prefix = (owner: TreasuryOwner) => [normal(owner.player), owner.kind, normal(owner.name)];
const fields = (gift: TreasuryGift) => [normal(gift.recipientName),
    ...("itemId" in gift ? ["item", gift.itemId] : ["currency", gift.currency, gift.amount])];

export function pendingTreasuryGifts(owner: TreasuryOwner) {
    return pendingEconomyOrders("treasury-gift", prefix(owner)).flatMap<{ gift: TreasuryGift; requestId: string }>(({ fields, requestId }) => {
        const [recipientName, type, resource, amount] = fields;
        if (typeof recipientName !== "string" || !recipientName || typeof resource !== "string" || !resource) return [];
        if (type === "item" && fields.length === 3) return [{ gift: { recipientName, itemId: resource }, requestId }];
        if (type === "currency" && fields.length === 4 && typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0
            && (["ryo", "fateShards", "boneCharms", "auraStones"].includes(resource) || (owner.kind === "village" && resource === "honorSeals"))) {
            return [{ gift: { recipientName, currency: resource, amount }, requestId }];
        }
        return [];
    });
}

/** A gift can consume the last unit in stock. A retry must still reach the
 * original settlement after the treasury poll has already removed that unit. */
export async function postTreasuryGift(owner: TreasuryOwner, gift: TreasuryGift, retryId?: string): Promise<GiftResult> {
    const key = [...prefix(owner), ...fields(gift)];
    const prior = readPendingEconomyIntent("treasury-gift", key);
    if (retryId !== undefined && (!prior || prior.requestId !== retryId)) throw new Error("This gift is no longer pending.");
    if (prior && !retryId) throw new Error("Retry the pending gift first.");
    const intent = prior ?? pendingEconomyIntent("treasury-gift", key);
    const source = owner.kind === "clan" ? { clanName: owner.name } : { village: owner.name };
    const response = await fetch(`/api/${owner.kind}/treasury/transfer`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ ...source, ...gift, requestId: intent.requestId }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (response && !response.ok && typeof data?.error === "string" && data.error.trim()) {
        if (economyIntentSettled(response.status, data)) intent.complete();
        throw new Error(data.error);
    }
    const self = normal(gift.recipientName) === normal(owner.player);
    const currency = "currency" in gift;
    const matches = currency
        ? data?.currency === gift.currency && Number.isSafeInteger(data.amount) && data.amount > 0
            && Number.isSafeInteger(data.burned) && data.burned >= 0 && data.amount + data.burned === gift.amount
        : data?.itemId === gift.itemId && (data.item == null || data.item.id === gift.itemId);
    if (!response?.ok || data?.ok !== true || data.requestId !== intent.requestId || typeof data.replayed !== "boolean"
        // The server names the recipient by account slug ("darkwolf" for "Dark Wolf").
        || typeof data.recipientName !== "string" || playerSlug(data.recipientName) !== playerSlug(gift.recipientName) || !matches || (self && !confirmedEconomySave(data, owner.player))) {
        throw new Error("Gift unconfirmed. Retry the pending gift to finish the same transfer.");
    }
    intent.complete();
    return {
        replayed: data.replayed, amount: currency ? data.amount : 1, burned: currency ? data.burned : 0,
        ...(self ? { character: data.character, _saveVersion: data._saveVersion, item: currency ? undefined : data.item } : {}),
    };
}
