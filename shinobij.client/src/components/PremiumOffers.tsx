/*
 * Premium offers — the real-money products: Fate Shard tiers and the
 * recurring Shinobi Supporter tier.
 *
 * This section sells Fate Shards. Card packs spend them in the Card Hall.
 *
 * The server binds checkout to the signed-in player. Only an accepted save
 * can update the balance or show an active subscription after returning.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { GameIcon } from "./icons/GameIcon";
import shards35Art from "../assets/premium-shop/shards-35.webp";
import shards155Art from "../assets/premium-shop/shards-155.webp";
import shards420Art from "../assets/premium-shop/shards-420.webp";
import shards900Art from "../assets/premium-shop/shards-900.webp";
import supporterArt from "../assets/premium-shop/supporter.webp";
import {
    buildShardTiers,
    fetchShardPrices,
    formatPrice,
    openShardCheckout,
    refreshPurchasedSave,
    shardRail,
    type ShardTier,
} from "../lib/shard-store";
import { isPatreonSubscriber } from "../lib/entitlements";
import { shardPackage, SUBSCRIPTION_ID } from "../../../shared/shard-packages";
import { useWorldModelCreationAvailable } from "../lib/sector-obstacles";
import '../styles/premium-offers.css';

/*
 * Tile art. The shard COUNT is painted into each image, but the PRICE
 * deliberately is not: the price lives as live text underneath, read from the
 * storefront, so repricing a tier in the Tebex dashboard does not leave four
 * images quietly advertising the old amount.
 */
const nativePresentationStyle0 = {
                            display: "flex", flexDirection: "column", alignItems: "stretch",
                            gap: 8, padding: 8, height: "auto", textAlign: "center",
                        } satisfies import('react').CSSProperties;
const TIER_ART: Record<string, string> = {
    "shards-35": shards35Art,
    "shards-155": shards155Art,
    "shards-420": shards420Art,
    "shards-900": shards900Art,
};

// The pack size is painted into the art. Keep it readable while a lazy
// download is pending or unavailable, without moving the price beneath it.
function OfferPainting({ src, label, active }: { src: string; label: string; active?: boolean }) {
    return (
        <span className="premium-offer-painting" aria-hidden="true" data-active={active}>
            <span>{label}</span>
            <img src={src} alt="" width={512} height={768} loading="lazy"
                onError={event => { event.currentTarget.hidden = true; }} />
        </span>
    );
}

export function PremiumOffers({ character, onVersionedCharacter }: {
    character: Character;
    onVersionedCharacter: VersionedCharacterCommit;
}) {
    const [tiers, setTiers] = useState<ShardTier[]>(() => buildShardTiers([]));
    const [busyId, setBusyId] = useState<string | null>(null);
    const [status, setStatus] = useState<string>("");
    const [awaitingPurchase, setAwaitingPurchase] = useState<{ packageId: string; balance: number } | null>(null);
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => { request.current?.abort(); }, []);
    const [refreshing, setRefreshing] = useState(false);
    const worldModelCreationAvailable = useWorldModelCreationAvailable();
    const rail = shardRail();
    const isSupporter = isPatreonSubscriber(character);
    const [supporterPrice, setSupporterPrice] = useState<{ amount: number; currency: string } | null>(null);

    // Show catalog prices where available. Checkout supplies the final amount.
    useEffect(() => {
        const abort = new AbortController();
        void fetchShardPrices(abort.signal).then((prices) => {
            if (abort.signal.aborted) return;
            setTiers(buildShardTiers(prices));
            const sub = prices.find((row) => row.packageId === SUBSCRIPTION_ID);
            setSupporterPrice(sub ? { amount: sub.amount, currency: sub.currency } : null);
        });
        return () => abort.abort();
    }, []);

    const refreshBalance = useCallback(async (quiet: boolean) => {
        if (!awaitingPurchase || request.current) return;
        const pending = new AbortController();
        request.current = pending;
        setRefreshing(true);
        try {
            const fresh = await refreshPurchasedSave(character.name, pending.signal);
            if (pending.signal.aborted) return;
            if (!fresh || !onVersionedCharacter(fresh.character, fresh.version)) {
                if (!quiet) setStatus("Your purchase could not be confirmed. Check again in a moment.");
                return;
            }
            if (awaitingPurchase.packageId === SUBSCRIPTION_ID) {
                if (!isPatreonSubscriber(fresh.character)) {
                    if (!quiet) setStatus("Shinobi Supporter is not active yet. Check again shortly.");
                    return;
                }
                setStatus("Shinobi Supporter is active. Thank you for supporting Shinobi Journey.");
            } else {
                const added = fresh.character.fateShards - awaitingPurchase.balance;
                const pack = shardPackage(awaitingPurchase.packageId);
                if (!pack || added < pack.shards) {
                    if (!quiet) setStatus("The full pack is not visible in your balance yet. Check again shortly.");
                    return;
                }
                setStatus(added + " Fate Shards added. Thank you for supporting Shinobi Journey.");
            }
            setAwaitingPurchase(null);
        } finally {
            request.current = null;
            if (!pending.signal.aborted) setRefreshing(false);
        }
    }, [awaitingPurchase, character.name, onVersionedCharacter]);

    // Coming back to this tab is the signal that checkout is over — the buyer
    // finished or abandoned it in the other tab, and either way the stored save
    // is now the truth. Quiet, so an incidental tab switch says nothing.
    const refreshRef = useRef(refreshBalance);
    useEffect(() => { refreshRef.current = refreshBalance; });
    useEffect(() => {
        if (!awaitingPurchase) return;
        const onFocus = () => { void refreshRef.current(true); };
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, [awaitingPurchase]);

    async function buy(packageId: string) {
        if (request.current) return;
        // Opened SYNCHRONOUSLY, before any await: a popup blocker only trusts a
        // window opened directly from the click. The tab sits blank while the
        // basket is created, then gets pointed at checkout.
        const tab = window.open("about:blank", "_blank");
        if (tab) tab.opener = null;
        const pending = new AbortController();
        request.current = pending;
        setBusyId(packageId);
        setStatus("");
        try {
            const result = await openShardCheckout(packageId, tab, pending.signal);
            if (pending.signal.aborted) return;
            if (!result.ok) {
                setStatus(result.error ?? "Could not open checkout.");
                return;
            }
            const supporter = packageId === SUBSCRIPTION_ID;
            setAwaitingPurchase({ packageId, balance: character.fateShards ?? 0 });
            setStatus(supporter
                ? "Checkout opened. Return here to check your Supporter status."
                : "Checkout opened. Return here to check your shard balance.");
        } finally {
            request.current = null;
            if (!pending.signal.aborted) setBusyId(null);
        }
    }

    /*
     * ⛔ ONLY the web rail may render a web checkout.
     *
     * Written as `!== "web"` rather than `=== "blocked"` on purpose. The
     * original form let EVERY other rail fall through to the Tebex tiles,
     * including `"play"` — so the moment the Android build shipped with Play
     * Billing enabled, the app would have offered an external payment page for
     * digital goods. That is the exact Play policy breach shardRail() exists to
     * prevent, and grounds for removal. Enumerating the safe case instead of
     * the unsafe one means a rail added later is refused until someone
     * deliberately handles it.
     *
     * `"play"` lands here today because there are no Play products yet
     * (PROVIDER_PACKAGE_IDS.play is empty), so there is genuinely nothing to
     * sell in-app. When those exist, this branch becomes the Digital Goods
     * purchase flow — it must never become a fall-through to the web.
     */
    if (rail !== "web") {
        return (
            <div className="card" style={{ marginTop: "1rem" }}>
                <h2><GameIcon name="crystal" size={18} style={{ display: "inline-block", verticalAlign: "-3px" }} /> Fate Shards</h2>
                <p style={{ marginBottom: "0.4rem" }}>Balance: <strong>{character.fateShards}</strong> Fate Shards</p>
                <p style={{ color: "#8b98a8", fontSize: "0.85rem", marginBottom: 0 }}>
                    Fate Shard purchases are not available in this version of the app yet. Everything shards buy can
                    still be earned in game.
                </p>
            </div>
        );
    }

    return (
        <div className="card premium-offers">
            <header className="premium-offers-header">
                <h2><GameIcon name="crystal" size={22} /> Fate Shards</h2>
                <p className="premium-offers-balance"><span>Your balance</span><strong>{(character.fateShards ?? 0).toLocaleString()}</strong><span>Fate Shards</span></p>
            </header>
            <p className="premium-offers-intro">
                Fate Shards buy premium card packs in the Card Hall, plus legendary and mythic gear schematics and named forge rolls at the Grand Marketplace.
            </p>

            {/* Auto-fit rather than fixed columns: four tiles on a desktop rail,
                two on a phone, without a media query or a new stylesheet. */}
            <div className="premium-offers-grid">
                {tiers.map((tier) => (
                    <button
                        key={tier.pack.id}
                        onClick={() => void buy(tier.pack.id)}
                        disabled={busyId !== null || refreshing}
                        // The tile's words live inside the artwork, which a screen
                        // reader cannot read, so the button carries the whole offer.
                        aria-label={`Buy ${tier.pack.shards} Fate Shards${tier.bonusPercent > 0 ? `, ${tier.bonusPercent}% extra` : ""}${tier.price ? ` for ${formatPrice(tier.price)}` : ""}`}
                        style={nativePresentationStyle0}
                    >
                        <span style={{ position: "relative", display: "block" }}>
                            <OfferPainting src={TIER_ART[tier.pack.id]} label={`${tier.pack.shards} Fate Shards`} />
                            {tier.bonusPercent > 0 && (
                                <span style={{
                                    position: "absolute", top: 6, right: 6,
                                    background: "rgba(9,12,24,0.86)", color: "#e6c477",
                                    border: "1px solid rgba(230, 196, 119, 0.55)", borderRadius: 999,
                                    padding: "2px 8px", fontSize: "0.72rem", fontWeight: 700,
                                }}>+{tier.bonusPercent}% extra</span>
                            )}
                        </span>
                        <span style={{ fontSize: "0.95rem", fontWeight: 700, color: "#e8eef6" }}>
                            {tier.price
                                ? formatPrice(tier.price)
                                /* No provider price yet — labelled as an estimate
                                   rather than presented as the amount charged. */
                                : "Price at checkout"}
                        </span>
                    </button>
                ))}
            </div>

            <h2 style={{ marginTop: "1.4rem" }}>Shinobi Supporter</h2>
            <p style={{ color: "#aaa", marginBottom: "0.8rem" }}>
                A monthly subscription: one extra regular jutsu slot, an extra pet and bloodline slot, bloodline switching from your Profile, and a custom avatar.
                {worldModelCreationAvailable && " Create one custom world model per UTC month from a supported portrait."}
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "minmax(150px, 232px)", gap: 12 }}>
                <button
                    onClick={() => void buy(SUBSCRIPTION_ID)}
                    disabled={busyId !== null || refreshing || isSupporter}
                    aria-label={isSupporter ? "Shinobi Supporter is already active" : "Subscribe to Shinobi Supporter"}
                    style={nativePresentationStyle0}
                >
                    <span style={{ position: "relative", display: "block" }}>
                        <OfferPainting src={supporterArt} label="Shinobi Supporter" active={isSupporter} />
                        {isSupporter && (
                            <span style={{
                                position: "absolute", top: 6, right: 6, background: "rgba(9,12,24,0.86)",
                                color: "var(--green-300)", border: "1px solid rgba(134,239,172,0.55)", borderRadius: 999,
                                padding: "2px 8px", fontSize: "0.72rem", fontWeight: 700,
                            }}>Active</span>
                        )}
                    </span>
                    <span style={{ fontSize: "0.95rem", fontWeight: 700, color: "#e8eef6" }}>
                        {isSupporter
                            ? "Already active"
                            : supporterPrice
                                ? `${formatPrice(supporterPrice)} / month`
                                : "Monthly price at checkout"}
                    </span>
                </button>
            </div>

            {awaitingPurchase && (
                <p style={{ marginTop: "0.8rem", marginBottom: 0 }}>
                    <button onClick={() => void refreshBalance(false)} disabled={refreshing || busyId !== null}>
                        {refreshing ? "Checking…" : awaitingPurchase.packageId === SUBSCRIPTION_ID ? "Check my Supporter status" : "Check my balance"}
                    </button>
                </p>
            )}

            {status && (
                <p role="status" style={{ marginTop: "0.7rem", marginBottom: 0, color: "#aab4c2", fontSize: "0.85rem" }}>
                    {status}
                </p>
            )}

            <p style={{ color: "#8b98a8", fontSize: "0.78rem", lineHeight: 1.5, marginTop: "0.9rem", marginBottom: 0 }}>
                Payments are handled by Tebex, who are the merchant of record. Prices are listed in US dollars; if
                you pay in another currency, the exact amount and any tax are shown at checkout before you pay.
                Purchases are added to the account you are signed in as, usually within a few seconds. The
                subscription renews monthly until you cancel it, which you can do at any time from the receipt Tebex
                emails you. Everything Fate Shards buy can also be earned in game.
            </p>
        </div>
    );
}
