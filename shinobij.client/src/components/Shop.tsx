import { capturePlayerSession } from "../authFetch";
import { activeElderFocus } from "../lib/village-elder-focus";
import "../styles/index/17-shop-inventory-loadout.css";
/**
 * Shop family — item/equipment shop (ryo, with Town-Hall discount) and the
 * Grand Marketplace (Fate-Shard legendary/mythic items).
 * ShopBase is the shared workhorse; Shop/GrandMarketplace are thin wrappers.
 * Prop-driven, extracted verbatim from App.tsx with no behavior change
 * (prices/discount formulas unchanged).
 */
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { effectiveItemLevelReq, meetsItemLevelReq } from "../../../shared/item-level-gate";
import { lowbankSells } from '../../../shared/shop-purchase-contract';
import { wildBindingSeal } from "../../../shared/wild-binding";
import { isCraftOnlyPetFood } from "../../../shared/pet-food";
import { getAllItems } from "../lib/items";
import { weaponEffectDisplayValue } from "../lib/weapon-effect-display";
import { countItem, itemCountsById } from "../lib/inventory";
import { gatheringTool } from '../../../shared/gathering-tools';
import { normalizeEquipmentSlot, equipmentSlotLabel, armorReductionForItem, consolidateItemBonuses, consumableHoldCap } from "../lib/equipment";
import { petFeedXpForItem, petSupplyHoldCap, stackableItemIds } from "../data/pet-config";
import { formatItemBonus, itemBonusIsPercent } from "../lib/item-presentation";
import { getShopDiscountPercent, discountCost } from "../lib/village-upgrades";
import { isSchematicOnlyGear, isSchematicSupplyId, parseSchematicItemId, SCHEMATIC_HOLD_CAP } from "../../../shared/schematic-roll";
import { SchematicOdds } from "./SchematicParts";
import { GameIcon, type GameIconName } from "./icons/GameIcon";
import { restoreShopImage, shopThumbnail } from "../lib/shop-thumbnail";
import { GameArtIcon } from "./GameArtIcon";
import { CentralDestinationHeader } from "./CentralDestinationHeader";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { GameItem, EquipmentSlot } from "../types/combat";
import { pendingShopQuantity, purchaseShopItem } from "../lib/shop-purchase-api";
import { expectGearDropReveal } from "../lib/gear-drop-store";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { AMBIGUOUS_ACTION_MESSAGE } from "../lib/ambiguous-action";
import { Modal } from "./ui/Modal";
import { VillageTransfer } from "./VillageTransfer";
import { ProfessionChange } from "./ProfessionChange";
import { PROFESSION_CHANGE_APPROVAL_ID } from "../../../shared/profession-change";
import { VILLAGE_TRANSFER_SCROLL_ID } from "../../../shared/village-transfer";
import { takeMarketplaceScrollHint } from "../lib/marketplace-scroll-navigation";

function shopArtworkIcon(item: GameItem): GameIconName {
    switch (normalizeEquipmentSlot(item.slot)) {
        case "head":
        case "body":
        case "waist":
        case "legs":
        case "feet":
            return "shield";
        case "hand":
        case "weapon":
        case "thrown":
            return "sword";
        case "potion":
            return "hp";
        case "aura":
            return "chakra";
        case "accessory":
            return "sigil";
        default:
            return "bag";
    }
}

const SHOP_SLOTS: EquipmentSlot[] = ["head", "body", "waist", "legs", "feet", "hand", "aura", "relic", "weapon", "thrown", "item", "potion", "accessory", "fishingPole", "pickaxe", "kama", "axe"];

// Combat consumables (the throwable pills + any potion) share one
// "Consumables" shop section even though they sit on different equip slots
// ("item" for the pills, "potion" for the Rejuvenation Potion). Identified by
// weaponEffect / restore fields so other "item"-slot entries (pet treats,
// crafting mats, evo stones, keys) stay out.
function isShopConsumable(item: GameItem) {
    const s = normalizeEquipmentSlot(item.slot);
    return s === "potion" || (s === "item" && (!!item.weaponEffect || item.restoreChakra != null || item.restoreStamina != null));
}

// How many of an item the shop lets you hold: the combat-consumable caps, then
// the pet supplies (treats, PvE gear, battle consumables, evolution stones),
// which buy in bulk to the same 50. Mirrors the cap in api/shop/_purchase.ts.
// Null keeps an item a single, one-off purchase.
function shopHoldCap(item: GameItem): number | null {
    return isSchematicSupplyId(item.id) ? SCHEMATIC_HOLD_CAP : consumableHoldCap(item) ?? petSupplyHoldCap(item.id);
}

const SHOP_SLOT_GROUPS: { label: string; slots: EquipmentSlot[]; consumables?: boolean; beastSeals?: boolean; schematics?: boolean }[] = [
    { label: "Schematics", slots: ["item"], schematics: true },
    { label: "Gathering Tools", slots: ["fishingPole", "pickaxe", "kama", "axe"] },
    { label: "Head", slots: ["head"] },
    { label: "Chest", slots: ["body", "armor"] },
    { label: "Waist", slots: ["waist"] },
    { label: "Legs", slots: ["legs"] },
    { label: "Feet", slots: ["feet"] },
    { label: "Weapon / Hand", slots: ["hand", "weapon", "thrown"] },
    { label: "Aura / Accessory", slots: ["aura", "accessory", "item"] },
    { label: "Relic", slots: ["relic"] },
    { label: "Beast Seals", slots: ["item"], beastSeals: true },
    { label: "Consumables", slots: ["potion", "item"], consumables: true },
];

// Module constants (not inline literals) so ShopBase's listing memo stays stable.
const VILLAGE_SHOP_RARITIES: GameItem["rarity"][] = ["common", "uncommon", "rare", "epic"];
const GRAND_MARKETPLACE_RARITIES: GameItem["rarity"][] = ["legendary", "mythic"];

function ShopItemArtwork({ item, detail = false }: { item: GameItem; detail?: boolean }) {
    return (
        <span className={`shop-item-visual rarity-${item.rarity}`} aria-hidden="true">
            <GameIcon name={shopArtworkIcon(item)} size={36} className="shop-item-glyph" />
            {item.image && (
                <img
                    key={item.image}
                    srcSet={detail ? undefined : shopThumbnail(item.image)}
                    src={item.image}
                    alt=""
                    className="shop-item-thumb"
                    loading="lazy"
                    decoding="async"
                    onError={event => restoreShopImage(event.currentTarget)}
                />
            )}
        </span>
    );
}

function ShopBase({
    character, creatorItems, title, subtitle, filterRarities, lowbank = false, currency = "ryo", onBack, backLabel, onVersionedCharacter,
}: {
    character: Character; creatorItems: GameItem[];
    title: string; subtitle: string; filterRarities: GameItem["rarity"][];
    lowbank?: boolean; currency?: "ryo" | "fateShards"; onBack: () => void; backLabel?: string; onVersionedCharacter: VersionedCharacterCommit;
}) {
    const [selectedItem, setSelectedItem] = useState<GameItem | null>(null);
    // Bulk-buy quantity for capped consumables/throwables/potions. Reset to 1
    // whenever a different item popup opens. "" while the field is cleared, so
    // typing 25 over a 1 does not read as 125; it counts as 1 only at purchase.
    const [buyQty, setBuyQty] = useState<number | "">(1);
    const [purchase, setPurchase] = useState<{ itemId: string; retryQty: number | null } | null>(null);
    const purchaseBusy = purchase !== null;
    const selection = useRef(0);
    const purchaseBusyRef = useRef(false);
    const scrollsRef = useRef<HTMLDivElement>(null);

    // The scroll cards sit below every item group, so when the backpack's
    // "Use scroll" sent the player here, bring that scroll's card into view.
    useEffect(() => {
        if (currency !== "fateShards") return;
        const card = takeMarketplaceScrollHint();
        if (!card) return;
        scrollsRef.current?.querySelector(card === "village" ? "#village-transfer-title" : "#profession-change-title")
            ?.closest("section")?.scrollIntoView({ block: "start", behavior: "instant" });
    }, [currency]);

    /*
     * Not gated on purchaseBusyRef: an escape hatch a busy flag can disable is no hatch at
     * all. Escape, the "×" button, the "Close" button and the backdrop all went dead together while
     * buy() was in flight. Keep these controls available while the shop waits
     * for its receipt or times out.
     * Closing mid-purchase is safe: Shop itself stays mounted, so the response
     * still applies the character update, and purchaseBusyRef independently
     * blocks a second purchase, so reopening the item and confirming again is
     * a no-op rather than a double-spend.
     * The backdrop stays guarded because it is easy to hit by accident and is
     * not the only way out.
     */
    const closeItem = useCallback(() => { setSelectedItem(null); }, []);

    // Open an item's popup, resetting the bulk-buy quantity to 1 for a fresh
    // start. (The render also clamps the shown qty to what's buyable, so a stale
    // value can never overflow the cap/wallet even before this resets it.)
    const openItem = (item: GameItem) => { selection.current++; setSelectedItem(item); setBuyQty(1); };

    // The catalog and its per-group listings only change with creatorItems and
    // this shop's rarity band, so they are not rebuilt on every render (idle
    // regen re-renders the screen every second while a vital is below max).
    const allItems = useMemo(() => getAllItems(creatorItems), [creatorItems]);
    const shopItems = useMemo(() => allItems.filter((item) => {
        // Rare gear and above is built from a schematic, never sold finished
        // (owner ruling 2026-12-23). The server refuses it by the same rule.
        // Drops, crafting materials, and keys ship with cost: 0 because they're
        // earned in-game, not bought. Exclude them from shop listings.
        return (!lowbank || lowbankSells(item.id)) && SHOP_SLOTS.includes(item.slot)
            && !isCraftOnlyPetFood(item.id)
            && item.id !== VILLAGE_TRANSFER_SCROLL_ID
            && item.id !== PROFESSION_CHANGE_APPROVAL_ID
            && filterRarities.includes(item.rarity)
            && !isSchematicOnlyGear(item)
            && item.cost > 0;
    }), [allItems, filterRarities, lowbank]);
    const groupedShopItems = useMemo(() => SHOP_SLOT_GROUPS.map((group) => ({
        group,
        items: shopItems.filter((item) =>
            group.schematics ? isSchematicSupplyId(item.id) : isSchematicSupplyId(item.id) ? false
                : group.beastSeals ? Boolean(wildBindingSeal(item.id))
                : group.consumables ? isShopConsumable(item)
                    : group.slots.includes(normalizeEquipmentSlot(item.slot)) && !isShopConsumable(item) && !wildBindingSeal(item.id)),
    })), [shopItems]);
    // Per-row ownership lookups, rebuilt only when the stores they read change.
    // ownedGearIds holds exactly the ids alreadyOwned searched with includes()
    // (inventory[] plus every equipped id; Set.has and includes() compare the
    // same way), and bagCounts.get(id) ?? 0 equals countItem(character, id).
    const { inventory, itemStacks, equipment } = character;
    const ownedGearIds = useMemo(() => new Set([...inventory, ...Object.values(equipment)]), [inventory, equipment]);
    const bagCounts = useMemo(() => itemCountsById({ inventory, itemStacks }), [inventory, itemStacks]);
    const bagCount = (id: string) => bagCounts.get(id) ?? 0;

    const rarityIcon: Record<string, string> = {
        common: "○",
        uncommon: "◔",
        rare: "✦",
        epic: "✦",
        legendary: "✦",
        mythic: "✦"
    };

    const qualityColor: Record<string, string> = {
        Standard: "#aaa",
        Reinforced: "#4fc3f7",
        Rare: "#81c784",
        Elite: "#ffb74d",
        Legendary: "#ce93d8"
    };

    const currencyLabel = currency === "fateShards" ? "Fate Shards" : "ryo";
    const currencyIcon = currency === "fateShards"
        ? <GameIcon name="shard" size={12} style={{ display: "inline-block", verticalAlign: "-2px", color: "#ce93d8" }} />
        : null;
    const wallet = currency === "fateShards" ? character.fateShards : character.ryo;
    const shopDiscountPercent = currency === "ryo" ? getShopDiscountPercent(character) : (activeElderFocus(character) === "trade" ? 5 : 0);
    const getShopCost = (cost: number, id?: string) => gatheringTool(id)?.durability === null ? 50 : discountCost(cost, shopDiscountPercent);

    const pendingQty = selectedItem && purchase?.itemId !== selectedItem.id ? pendingShopQuantity(character.name, selectedItem.id, lowbank) : null;

    async function buy(item: GameItem, qty = 1) {
        if (!requireServerSettlement("shopPurchase")) return;
        const finalCost = getShopCost(item.cost, item.id);
        // Use the shared ladder, not the raw levelReq — most high-rarity items
        // author no requirement at all, so reading the field directly would show
        // "no requirement" here and then be refused by the server.
        if (pendingQty == null && !meetsItemLevelReq(item, character.level)) return alert(`Requires Level ${effectiveItemLevelReq(item)}. You are Level ${character.level}.`);

        // Consumables/throwables/potions and pet supplies buy in bulk up to a
        // per-item hold cap (single shared pool — what you own is the ammo battle
        // spends). Other gear stays single-purchase. Clamp the requested amount to
        // what's left under the cap so a bulk buy can never overflow it.
        const cap = shopHoldCap(item);
        let n = pendingQty ?? (cap == null ? 1 : Math.max(1, Math.floor(qty)));
        if (cap != null && pendingQty == null) {
            const capLeft = Math.max(0, cap - countItem(character, item.id));
            if (capLeft <= 0) return alert(`You can only carry ${cap} ${item.name}.`);
            n = Math.min(n, capLeft);
        }

        const total = finalCost * n;
        if (pendingQty == null && wallet < total) return alert(`Not enough ${currencyLabel}.`);
        if (purchaseBusyRef.current) return;
        purchaseBusyRef.current = true;
        const currentSession = capturePlayerSession();
        const startedOn = selection.current;
        setPurchase({ itemId: item.id, retryQty: pendingQty });
        try {
            const { response, result } = await purchaseShopItem({ playerName: character.name, itemId: item.id, ...(lowbank ? { merchant: "lowbank" as const } : { qty: n }) });
            // The API retires a paid order for its owner. Reveal and commit only in that session.
            if (!currentSession()) return;
            if (!response.ok || !result?.character) return alert(result?.error || AMBIGUOUS_ACTION_MESSAGE);
            // A bought schematic is not a drop: keep the drop card quiet for each copy.
            for (let copy = 0; copy < result.purchase.qty; copy += 1) expectGearDropReveal(item.id);
            // The server has settled this purchase. A request it settled later (an
            // achievement sync, a settle pushed over the socket) can have its newer
            // save adopted before this reply lands, so the commit may be refused as
            // stale; the coordinator then reads the stored save back. The purchase
            // is still paid, so finish the step: an open popup offers to buy again.
            onVersionedCharacter(result.character, result._saveVersion);

            // Keep the popup open for capped consumables so the player can watch the
            // owned/cap count update and keep buying; close it for one-off gear.
            if (cap == null) setSelectedItem(current => current === item ? null : current);
            else if (selection.current === startedOn) setBuyQty(1);
        } catch {
            if (currentSession()) alert(AMBIGUOUS_ACTION_MESSAGE);
        } finally {
            purchaseBusyRef.current = false;
            setPurchase(null);
        }
    }

    const alreadyOwned = (item: GameItem) =>
        stackableItemIds.has(item.id) || shopHoldCap(item) != null ? false : ownedGearIds.has(item.id);

    function itemBonusLines(item: GameItem) {
        // Armor blocks maxChakra/maxStamina visually so the popup doesn't
        // double-report them alongside the armor reduction effect.
        const armorExclude = item.armorQuality
            ? new Set(["maxChakra", "maxStamina"])
            : undefined;
        return consolidateItemBonuses(item.bonuses, { excludeStats: armorExclude });
    }

    return (
        <div className={`card shop-screen${currency === "fateShards" ? " grand-marketplace-screen" : ""}`}>
            <CentralDestinationHeader
                art={currency === "fateShards" ? "/ui/menu-v1/market.webp" : "/ui/menu-v1/shop.webp"}
                backLabel={backLabel?.replace(/^←\s*/, "") ?? (currency === "fateShards" ? "Central" : "Village")}
                eyebrow={currency === "fateShards" ? "The Thousand Gates · Merchant Quarter" : backLabel ?? "Village Quartermaster · Approved Stock"}
                icon={<GameIcon name={currency === "fateShards" ? "crystal" : "bag"} size={30} />}
                onBack={onBack}
                statusLabel={currency === "fateShards" ? "Fate Shards" : "Ryo wallet"}
                statusValue={wallet.toLocaleString()}
                subtitle={subtitle}
                title={title}
                tone={currency === "fateShards" ? "violet" : "gold"}
            />

            {/* Display only: prices still use the exact percent (getShopCost). */}
            {currency === "ryo" && shopDiscountPercent > 0 && (
                <p className="shop-discount-note">Town Hall discount <strong>{shopDiscountPercent.toLocaleString(undefined, { maximumFractionDigits: 1 })}%</strong></p>
            )}

            {groupedShopItems.map(({ group, items: groupItems }) => {
                if (groupItems.length === 0) return null;

                return (
                    <div key={group.label} style={{ marginBottom: "1.2rem" }}>
                        <h3 style={{ marginBottom: "0.4rem", color: "var(--accent, #e0a000)" }}>{group.label}</h3>

                        <div className="location-grid">
                            {groupItems.map((item) => {
                                const owned = alreadyOwned(item);
                                const cap = shopHoldCap(item);
                                const held = bagCount(item.id);
                                const finalCost = getShopCost(item.cost, item.id);
                                const canAfford = wallet >= finalCost;
                                const levelLocked = !meetsItemLevelReq(item, character.level);

                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        className="location-button shop-item-button"
                                        onClick={() => openItem(item)}
                                        data-available={!owned && canAfford && !levelLocked && (cap == null || held < cap)}
                                    >
                                        <ShopItemArtwork item={item} />

                                        <span>{rarityIcon[item.rarity]} {item.name}</span>

                                        {item.armorQuality && (
                                            <small style={{ color: qualityColor[item.armorQuality] }}>
                                                {item.armorQuality}
                                            </small>
                                        )}

                                        <small>{wildBindingSeal(item.id)
                                            ? `Wild binding · ×${wildBindingSeal(item.id)!.power} odds`
                                            : isSchematicSupplyId(item.id) ? "Crafter build" : isShopConsumable(item) ? "Consumable" : equipmentSlotLabel(item.slot)}</small>

                                        {levelLocked
                                            ? <small style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "var(--red-300)", fontWeight: "bold" }}><GameArtIcon kind="key" size={13} /> Lv.{effectiveItemLevelReq(item)} Required</small>
                                            : <small style={{ fontWeight: "bold" }}>{currencyIcon} {finalCost.toLocaleString()} {currencyLabel}{shopDiscountPercent > 0 ? ` (was ${item.cost.toLocaleString()})` : ""}{owned ? " (Owned)" : ""}</small>
                                        }

                                        {cap != null && (
                                            <small className="shop-held">
                                                In bag: {held} / {cap}
                                            </small>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                );
            })}

            {currency === "fateShards" && <div className="marketplace-scrolls" ref={scrollsRef}>
                <VillageTransfer key={`village-${character.name}`} character={character} onVersionedCharacter={onVersionedCharacter} />
                <ProfessionChange key={`profession-${character.name}`} character={character} onVersionedCharacter={onVersionedCharacter} />
            </div>}

            {selectedItem && (
                <Modal open onClose={closeItem} ariaLabel={`${selectedItem.name} item details`} size="lg" bare className={`item-popup-card${gatheringTool(selectedItem.id) ? ' item-popup-card--tool' : ''}`} disableBackdropClose={purchaseBusy}>
                        <button
                            type="button"
                            className="item-popup-close"
                            onClick={closeItem}
                            aria-label="Close"
                        >
                            ×
                        </button>

                        <div className="item-popup-top">
                            <div className="item-popup-art-box">
                                <ShopItemArtwork item={selectedItem} detail />
                            </div>

                            <div className="item-popup-main">
                                <div className="item-popup-title-row">
                                    <h2>{selectedItem.name}</h2>
                                    <span className={`item-popup-rarity rarity-${selectedItem.rarity}`}>
                                        {selectedItem.rarity.toUpperCase()}
                                    </span>
                                </div>

                                <p className="item-popup-description">
                                    {selectedItem.description}
                                </p>

                                {parseSchematicItemId(selectedItem.id) ? <>
                                    <div className="item-popup-detail-grid">
                                        <p><strong>Required Level:</strong> {effectiveItemLevelReq(selectedItem)}</p>
                                        <p><strong>Shop Price:</strong> {currencyIcon} {getShopCost(selectedItem.cost).toLocaleString()} {currencyLabel}{shopDiscountPercent > 0 ? ` (was ${selectedItem.cost.toLocaleString()})` : ""}</p>
                                    </div>
                                    <div className="item-popup-effect-box" data-testid="schematic-odds">
                                        <SchematicOdds {...parseSchematicItemId(selectedItem.id)!} />
                                    </div>
                                </> : gatheringTool(selectedItem.id) ? <div className="item-popup-detail-grid">
                                    <p><strong>Equipment slot:</strong> {equipmentSlotLabel(selectedItem.slot)}</p>
                                    <p><strong>Durability:</strong> {gatheringTool(selectedItem.id)!.durability === null ? 'Permanent · never breaks' : `${gatheringTool(selectedItem.id)!.durability} gathering attempts`}</p>
                                    <p><strong>Use:</strong> Equip in Inventory before visiting a world node</p>
                                    <p><strong>Shop Price:</strong> {currencyIcon} {getShopCost(selectedItem.cost, selectedItem.id).toLocaleString()} {currencyLabel}</p>
                                </div> : wildBindingSeal(selectedItem.id) ? <div className="item-popup-detail-grid">
                                    <p><strong>Use:</strong> Bind a wild pet during an Explore or Caravan encounter</p>
                                    <p><strong>Seal strength:</strong> ×{wildBindingSeal(selectedItem.id)!.power} binding odds</p>
                                    <p><strong>Best used:</strong> After you weaken the pet. Its odds rise as its HP falls.</p>
                                    <p><strong>Owned:</strong> {bagCount(selectedItem.id)} / {consumableHoldCap(selectedItem)}</p>
                                    <p><strong>Consumed:</strong> One per attempt</p>
                                    <p><strong>Shop Price:</strong> {currencyIcon} {getShopCost(selectedItem.cost).toLocaleString()} {currencyLabel}{shopDiscountPercent > 0 ? ` (was ${selectedItem.cost.toLocaleString()})` : ""}</p>
                                </div> : <div className="item-popup-detail-grid">
                                    <p><strong>Battle Type:</strong> PvE / PvP</p>
                                    <p><strong>Rarity:</strong> {selectedItem.rarity}</p>
                                    <p><strong>Item Type:</strong> {equipmentSlotLabel(selectedItem.slot)}</p>
                                    <p><strong>Hidden:</strong> no</p>
                                    <p><strong>Range:</strong> {selectedItem.weaponRange ?? (normalizeEquipmentSlot(selectedItem.slot) === "thrown" ? 4 : 0)}</p>
                                    <p><strong>Destroy on use:</strong> {stackableItemIds.has(selectedItem.id) ? "yes" : "no"}</p>
                                    <p><strong>Action Usage:</strong> {selectedItem.apCost != null || selectedItem.weaponEp ? `${selectedItem.apCost ?? 40} AP` : "0%"}</p>
                                    <p><strong>Target:</strong> {normalizeEquipmentSlot(selectedItem.slot) === "thrown" ? "opponent" : "self"}</p>
                                    <p><strong>Method:</strong> single</p>
                                    <p><strong>Weapon:</strong> {normalizeEquipmentSlot(selectedItem.slot) === "hand" ? "yes" : "none"}</p>
                                    <p><strong>Equip:</strong> {!stackableItemIds.has(selectedItem.id) && ["head", "body", "waist", "legs", "feet", "hand", "aura", "relic", "thrown"].includes(normalizeEquipmentSlot(selectedItem.slot)) ? "yes" : "no"}</p>
                                    <p><strong>Required Level:</strong> {effectiveItemLevelReq(selectedItem)}</p>
                                    <p><strong>Shop Price:</strong> {currencyIcon} {getShopCost(selectedItem.cost).toLocaleString()} {currencyLabel}{shopDiscountPercent > 0 ? ` (was ${selectedItem.cost.toLocaleString()})` : ""}</p>
                                </div>}

                                {petFeedXpForItem(selectedItem.id) && (
                                    <div className="item-popup-effect-box">
                                        <h4>Effect 1: Pet XP Food</h4>
                                        <div className="item-popup-effect-grid">
                                            <p><strong>Rounds:</strong> Instant</p>
                                            <p><strong>Calculation:</strong> flat</p>
                                            <p><strong>Effect Power:</strong> +{petFeedXpForItem(selectedItem.id)} pet XP</p>
                                            <p><strong>Target:</strong> selected pet</p>
                                            <p><strong>Effect Power / Lvl:</strong> 0</p>
                                            <p><strong>Stats:</strong> Pet experience</p>
                                        </div>
                                    </div>
                                )}

                                {selectedItem.armorQuality && (
                                    <div className="item-popup-effect-box">
                                        <h4>Effect 1: Damage Reduction</h4>
                                        <div className="item-popup-effect-grid">
                                            <p><strong>Rounds:</strong> Passive</p>
                                            <p><strong>Calculation:</strong> percentage</p>
                                            <p><strong>Effect Power:</strong> {Math.round(armorReductionForItem(selectedItem) * 1000) / 10}%</p>
                                            <p><strong>Target:</strong> self</p>
                                            <p><strong>Effect Power / Lvl:</strong> 0</p>
                                            <p><strong>Stats:</strong> All incoming damage</p>
                                        </div>
                                    </div>
                                )}

                                {itemBonusLines(selectedItem).map((bonus, index) => (
                                    <div className="item-popup-effect-box" key={`${bonus.stat}-${index}`}>
                                        <h4>Effect {selectedItem.armorQuality ? index + 2 : index + 1}: {bonus.stat}</h4>
                                        <div className="item-popup-effect-grid">
                                            <p><strong>Rounds:</strong> Passive</p>
                                            <p><strong>Calculation:</strong> {itemBonusIsPercent(bonus.stat) ? "percentage" : "flat"}</p>
                                            <p><strong>Effect Power:</strong> {formatItemBonus(bonus.stat, bonus.value)}</p>
                                            <p><strong>Target:</strong> self</p>
                                            <p><strong>Effect Power / Lvl:</strong> 0</p>
                                            <p><strong>Stats:</strong> {bonus.stat}</p>
                                        </div>
                                    </div>
                                ))}

                                {selectedItem.weaponEffect && (
                                    <div className="item-popup-effect-box">
                                        <h4>Weapon Effect: {selectedItem.weaponEffect}</h4>
                                        <div className="item-popup-effect-grid">
                                            <p><strong>Trigger:</strong> On use</p>
                                            {["hand", "thrown"].includes(normalizeEquipmentSlot(selectedItem.slot)) ? (
                                                // A weapon's flat Heal/Shield/Drain and its capped percentages,
                                                // as the server resolves them — not the stored number.
                                                <p><strong>Effect Power:</strong> {weaponEffectDisplayValue(selectedItem.weaponEffect, selectedItem.weaponEffectValue, selectedItem)}</p>
                                            ) : (
                                                <>
                                                    <p><strong>Calculation:</strong> {typeof selectedItem.weaponEffectValue === "number" && selectedItem.weaponEffectValue > 100 ? "flat" : "percentage"}</p>
                                                    <p><strong>Effect Power:</strong> {selectedItem.weaponEffectValue}{typeof selectedItem.weaponEffectValue === "number" && selectedItem.weaponEffectValue <= 100 ? "%" : ""}</p>
                                                </>
                                            )}
                                            <p><strong>Target:</strong> self / enemy</p>
                                            <p><strong>Damage EP:</strong> {selectedItem.weaponEp ?? 0}</p>
                                            <p><strong>Cooldown:</strong> {selectedItem.weaponCooldown ?? 0} rounds</p>
                                        </div>
                                    </div>
                                )}

                                <div className="item-popup-actions">
                                    {(() => {
                                        const cap = shopHoldCap(selectedItem);
                                        const unit = getShopCost(selectedItem.cost, selectedItem.id);
                                        // buy() refuses an over-level item, so the button says so
                                        // up front instead of opening a refusal.
                                        const levelLocked = !meetsItemLevelReq(selectedItem, character.level);
                                        const levelLabel = `Requires Lv. ${effectiveItemLevelReq(selectedItem)}`;

                                        // The wallet and bag can already reflect a paid order on reload.
                                        // Keep the receipt check visible until the server answers.
                                        if (purchase?.itemId === selectedItem.id && purchase.retryQty !== null) {
                                            return <button type="button" className="shop-buy" disabled aria-busy="true">
                                                Checking order for {purchase.retryQty}…
                                            </button>;
                                        }

                                        // Only this original order can be retried. The server may
                                        // already have delivered it and spent the displayed funds.
                                        if (pendingQty !== null) {
                                            return (
                                                <div className="shop-bulk-buy">
                                                    <small role="status">No receipt yet. Retry to collect it or complete the original order.</small>
                                                    <button type="button" className="shop-buy" disabled={purchaseBusy} onClick={() => { void buy(selectedItem, pendingQty); }}>
                                                        Retry {pendingQty} for {currencyIcon} {(unit * pendingQty).toLocaleString()} {currencyLabel}
                                                    </button>
                                                </div>
                                            );
                                        }

                                        // Lowbank sells one seal at a time. At capacity use the same
                                        // limit message as the main shop, after the receipt check.
                                        if (cap == null || (lowbank && bagCount(selectedItem.id) < cap)) {
                                            return (
                                                <button
                                                    type="button"
                                                    className="shop-buy"
                                                    onClick={() => { void buy(selectedItem); }}
                                                    disabled={purchaseBusy || alreadyOwned(selectedItem) || wallet < unit || levelLocked}
                                                    aria-busy={purchaseBusy}
                                                >
                                                    {alreadyOwned(selectedItem)
                                                        ? "Owned"
                                                        : levelLocked
                                                            ? levelLabel
                                                            : purchaseBusy
                                                                ? "Buying…"
                                                                : wallet < unit
                                                                    ? `Need more ${currencyLabel}`
                                                                    : <>Buy for {currencyIcon} {unit.toLocaleString()} {currencyLabel}</>}
                                                </button>
                                            );
                                        }

                                        // Capped consumable: bulk-buy stepper. Cap the selectable
                                        // amount to whatever's left under the hold cap AND what the
                                        // wallet can afford (and a 99 ceiling per the spec).
                                        const owned = bagCount(selectedItem.id);
                                        const capLeft = Math.max(0, cap - owned);
                                        const affordable = unit > 0 ? Math.floor(wallet / unit) : 0;
                                        const maxBuyable = Math.min(99, capLeft, affordable);
                                        const qty = Math.min(Math.max(1, buyQty === "" ? 1 : buyQty), Math.max(1, maxBuyable));

                                        return (
                                            <div className="shop-bulk-buy" style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
                                                <small className="shop-held">In bag: {owned} / {cap}</small>

                                                {levelLocked ? (
                                                    <button type="button" disabled>{levelLabel}</button>
                                                ) : capLeft <= 0 ? (
                                                    <button type="button" disabled>At carry limit ({cap})</button>
                                                ) : maxBuyable < 1 ? (
                                                    <button type="button" disabled>Need more {currencyLabel}</button>
                                                ) : (
                                                    <>
                                                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                            <button type="button" aria-label="Less" onClick={() => setBuyQty(Math.max(1, qty - 1))} disabled={qty <= 1}>−</button>
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                max={maxBuyable}
                                                                value={buyQty === "" ? "" : qty}
                                                                onChange={(e) => setBuyQty(e.target.value === "" ? "" : Math.max(1, Math.min(maxBuyable, Math.floor(Number(e.target.value) || 1))))}
                                                                onBlur={() => { if (buyQty === "") setBuyQty(1); }}
                                                                style={{ width: 64, textAlign: "center" }}
                                                            />
                                                            <button type="button" aria-label="More" onClick={() => setBuyQty(Math.min(maxBuyable, qty + 1))} disabled={qty >= maxBuyable}>+</button>
                                                            <button type="button" onClick={() => setBuyQty(maxBuyable)} disabled={qty >= maxBuyable}>Max</button>
                                                        </div>
                                                        <button type="button" className="shop-buy" disabled={purchaseBusy} aria-busy={purchaseBusy} onClick={() => { void buy(selectedItem, qty); }}>
                                                            {purchaseBusy ? "Buying…" : <>Buy {qty} for {currencyIcon} {(unit * qty).toLocaleString()} {currencyLabel}</>}
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    <button
                                        type="button"
                                        className="danger-button"
                                        onClick={closeItem}
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                </Modal>
            )}
        </div>
    );
}

export function Shop({ character, creatorItems, onBack, onVersionedCharacter, settlement }: { settlement?: string; character: Character; creatorItems: GameItem[]; onBack: () => void; onVersionedCharacter: VersionedCharacterCommit }) {
    return (
        <>
            <ShopBase
                key={character.name}
                character={character}
                creatorItems={creatorItems}
                title={settlement ? "Provisions shop" : "Shop"} backLabel={settlement}
                subtitle="Standard gear for everyday shinobi."
                filterRarities={VILLAGE_SHOP_RARITIES}
                currency="ryo"
                onBack={onBack}
                onVersionedCharacter={onVersionedCharacter}
            />
        </>
    );
}

const sealStock:GameItem[]=[];
export function LowbankSealShop({character,onBack,onVersionedCharacter}:{
    character:Character;onBack:()=>void;onVersionedCharacter:VersionedCharacterCommit;
}){
    return <ShopBase key={character.name} lowbank character={character} creatorItems={sealStock} title="The porter's seal box"
        subtitle="“Worn ones on the left. Brass clasps on the reinforced ones.”" filterRarities={VILLAGE_SHOP_RARITIES}
        backLabel="Return to Lowbank" onBack={onBack} onVersionedCharacter={onVersionedCharacter}/>;
}

export function GrandMarketplace({ character, creatorItems, onBack, onVersionedCharacter }: { character: Character; creatorItems: GameItem[]; onBack: () => void; onVersionedCharacter: VersionedCharacterCommit }) {
    return (
        <>
            <ShopBase
                key={character.name}
                character={character}
                creatorItems={creatorItems}
                title="Grand Marketplace"
                subtitle="Legendary and Mythic equipment from across the shinobi world. All items cost Fate Shards"
                filterRarities={GRAND_MARKETPLACE_RARITIES}
                currency="fateShards"
                onBack={onBack}
                backLabel="← Central Hub"
                onVersionedCharacter={onVersionedCharacter}
            />
        </>
    );
}
