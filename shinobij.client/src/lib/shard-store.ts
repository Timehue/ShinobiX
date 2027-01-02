/*
 * Fate Shard storefront — the client half.
 *
 * Talks to api/tebex/* and nothing else. It never decides what a purchase is
 * worth: it names a package, the server binds the basket to the signed-in
 * player, Tebex takes the money, and the webhook credits the shards. Nothing
 * here can grant currency, and nothing here should ever try to.
 *
 * ⛔ PLAY POLICY LIVES IN `shardRail()`. Inside the Android app, offering a web
 * checkout for digital goods breaches Play's billing policy and is grounds for
 * removal. So the app surface gets Play Billing or it gets NOTHING — never the
 * web rail as a fallback. On the open web there is no such restriction.
 */
import { SHARD_PACKAGES, shardBonusPercent, type ShardPackage } from "../../../shared/shard-packages";
import type { Character } from "../types/character";
import { readPlayerSaveSnapshot } from "./save-api";
import { canUsePlayBilling, isPlayApp } from "./surface";

export type ShardRail =
    /** Android app with the Digital Goods API — Play Billing is the only legal rail. */
    | "play"
    /** Open web — Tebex hosted checkout. */
    | "web"
    /** Android app WITHOUT Play Billing. Show no purchase path at all. */
    | "blocked";

export function shardRail(): ShardRail {
    if (!isPlayApp()) return "web";
    return canUsePlayBilling() ? "play" : "blocked";
}

/** A tier as the shop should render it, price included when Tebex has one. */
export interface ShardTier {
    pack: ShardPackage;
    bonusPercent: number;
    /** Catalog price, or null if the shop could not confirm it. */
    price: { amount: number; currency: string } | null;
}

export interface CataloguePriceRow {
    packageId: string;
    amount: number;
    currency: string;
}

/** An unavailable catalog leaves each pack visible with its price deferred to checkout. */
export async function fetchShardPrices(signal?: AbortSignal): Promise<CataloguePriceRow[]> {
    try {
        const response = await fetch("/api/tebex/catalogue", { signal, cache: "no-cache" });
        const body = await response.json().catch(() => ({})) as { prices?: CataloguePriceRow[] };
        if (!response.ok || !Array.isArray(body?.prices)) return [];
        return body.prices.filter(row => typeof row?.packageId === "string" && row.packageId
            && Number.isFinite(row.amount) && row.amount > 0
            && typeof row.currency === "string" && /^[a-z]{3}$/i.test(row.currency));
    } catch {
        return [];
    }
}

/** Join the catalogue to whatever prices came back. Order follows the catalogue. */
export function buildShardTiers(prices: CataloguePriceRow[]): ShardTier[] {
    const byId = new Map(prices.map((row) => [row.packageId, row]));
    return SHARD_PACKAGES.map((pack) => {
        const row = byId.get(pack.id);
        return {
            pack,
            bonusPercent: shardBonusPercent(pack),
            price: row ? { amount: row.amount, currency: row.currency } : null,
        };
    });
}

/** Render the currency returned with this catalog price. */
export function formatPrice(price: { amount: number; currency: string }): string {
    try {
        return new Intl.NumberFormat(undefined, { style: "currency", currency: price.currency }).format(price.amount);
    } catch {
        // An unrecognised currency code must not blank the price out.
        return `${price.amount.toFixed(2)} ${price.currency}`;
    }
}

export interface CheckoutResult {
    ok: boolean;
    checkoutUrl?: string;
    error?: string;
}

/** The click handler opens the tab synchronously. Only this basket can use it. */
export async function openShardCheckout(packageId: string, tab: Window | null, signal?: AbortSignal): Promise<CheckoutResult> {
    if (!tab) return { ok: false, error: "Your browser blocked the checkout window. Allow pop-ups and try again." };
    const closed = { ok: false, error: "The checkout window was closed." };
    if (tab.closed) return closed;
    try {
        const timeout = AbortSignal.timeout(30_000);
        const response = await fetch("/api/tebex/basket", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ packageId }),
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        const body = await response.json().catch(() => null);
        if (tab.closed) return closed;
        if (signal?.aborted || !response.ok || body?.ok !== true || body.packageId !== packageId
            || typeof body.checkoutUrl !== "string" || new URL(body.checkoutUrl).protocol !== "https:") {
            tab.close();
            return { ok: false, error: typeof body?.error === "string" ? body.error : "Could not open checkout." };
        }
        tab.location.href = body.checkoutUrl;
        return { ok: true, checkoutUrl: body.checkoutUrl };
    } catch {
        tab.close();
        return { ok: false, error: "Could not reach the shop. Check your connection and try again." };
    }
}

/**
 * The webhook credits the stored wallet or activates Supporter. Accept only a
 * versioned read of this account. The caller still checks for newer local state.
 */
export async function refreshPurchasedSave(
    playerName: string,
    signal?: AbortSignal,
): Promise<{ character: Character; version: number } | null> {
    try {
        const timeout = AbortSignal.timeout(20_000);
        const response = await fetch(`/api/save/${encodeURIComponent(playerName.toLowerCase())}`, {
            cache: "no-cache", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (!response.ok) return null;
        const { character, _saveVersion: version } = await readPlayerSaveSnapshot<{ character: Character }>(
            await response.json(), playerName,
        );
        if (signal?.aborted || !version || !Number.isSafeInteger(character.fateShards) || character.fateShards < 0) return null;
        return { character, version };
    } catch {
        return null;
    }
}
