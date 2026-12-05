import { questItem } from "../../../shared/quest-items";
import { LEGENDARY_WAR_CRATE_ID } from "../constants/game";
import { armorReductionForItem, consolidateItemBonuses } from "../lib/equipment";
import { getAllItems, getItemById } from "../lib/items";
import { weaponTagCombatPercent } from "../lib/tags";
import { weaponEffectDisplayValue } from "../lib/weapon-effect-display";
import { petFeedXpForItem } from "../data/pet-config";
import { useEffect, useMemo, useRef, useState } from "react";
import { GameArtIcon, type GameArtIconKind } from "../components/GameArtIcon";
import "../styles/profile-skin.css";
import "../styles/inventory-aaa.css";
import "../styles/index/17-shop-inventory-loadout.css";
// The Chronicle card reader opened from the card tab lives in that stylesheet.
import "../styles/chronicle-duel.css";
import { CloseButton } from "../components/ui/CloseButton";
import { Modal } from "../components/ui/Modal";
import { ChronicleCardInspector } from "../components/ChronicleCardInspector";
import { effectiveItemLevelReq, meetsItemLevelReq } from "../../../shared/item-level-gate";
import { HUNT_MATERIAL_SELL_RYO } from "../../../shared/hunt-material-sale";
import { GEAR_STEP_SELL_RYO, isStepItemId } from "../../../shared/gear-steps";
import { NAMED_GEAR_SELL_RYO, isNamedGearId } from "../../../shared/named-gear-rules";
import { standardSaleUnitValue } from "../../../shared/crafting-recipes";
import { saleCostBasis } from "../../../shared/shop-pricing";
import {
    type Character,
    type EquipmentSlot,
    type GameItem
} from "../App";
import {
    COMBAT_ITEM_SLOTS,
    combatConsumableSlots,
    equipCombatItem,
    equipmentSlotLabel,
    equipSlotForItem,
    isCombatConsumable,
    isCombatItemSlot,
    isGloveItem,
    normalizeEquipmentSlot,
} from "../lib/equipment";
import { getCharacterElements, hasCharacterElement } from "../lib/elements";
import { AURA_SPHERE_ITEM_ID, ELEMENTAL_CORE_ID, HOLLOW_BEAST_CACHE_ID } from "../constants/game";
import { getAllTileCards, type TileCard } from "../data/tile-cards";
import { getChronicleCard, chronicleInventoryCatalog, type ChronicleInventoryCard } from "../lib/chronicle-duel";
import { addItem, countItem, removeItem, unifiedItemStacks } from "../lib/inventory";
import { ExchangeRequestError, requestExchange } from "../lib/sunscar-exchange";
import { ACADEMY_STARTER_GEAR_IDS, normalizeOnboardingStep } from "../lib/onboarding-step";
import {
    type ItemCategory,
    ITEM_CATEGORY_META,
    ITEM_CATEGORY_ORDER,
    itemCategory,
    rarityWeight,
} from "../lib/item-category";
import { formatItemBonus, presentItem } from "../lib/item-presentation";
import { settleInventorySale } from "../lib/shop-settlement";
import { AMBIGUOUS_ACTION_MESSAGE } from "../lib/ambiguous-action";
import { gameToast } from "../components/GameToast";
import { CacheRewardReveal, type CacheRevealReward } from "../components/CacheRewardReveal";
import { openHollowBeastCache, openWarCrate } from "../lib/inventory-settlement";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { useCapabilityViewAvailability } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import { storesItemSignpost } from "../lib/village-stores-signposts";
import { openMarketplaceScroll } from "../lib/marketplace-scroll-navigation";
import { handleHorizontalTabKeyDown } from "../lib/tab-keyboard";
import type { VersionedCharacterCommit } from "../types/character";
import type { Screen } from "../types/core";
import { VILLAGE_TRANSFER_SCROLL_ID } from "../../../shared/village-transfer";
import { PROFESSION_CHANGE_APPROVAL_ID } from "../../../shared/profession-change";
import { gatheringTool, gatheringToolRemaining, isGatheringToolSlot } from '../../../shared/gathering-tools';
import { resourceRequest } from '../lib/resource-api';

const ITEM_CATEGORY_ART: Record<ItemCategory, GameArtIconKind> = {
    gear: "attack", consumable: "potion", pet: "petTamer", material: "boneCharm", event: "reward",
};

function chronicleInventorySummary(id: string): string {
    const card = getChronicleCard(id);
    if (!card) return "Retired card";
    return card.cardClass === "monster"
        ? `Level ${card.level} · ATK ${card.attack}`
        : card.cardClass === "magic"
            ? "Jutsu"
            : "Snare";
}

// Reads only the item and module tables, so the backpack precomputes it once
// per stack (see backpackStacks) instead of on every render of every row.
function describeBonuses(item: GameItem) {
    const petXp = petFeedXpForItem(item.id);
    if (petXp) return `Pet XP +${petXp}`;
    // Use the shared consolidation helper so the inline card summary
    // matches what the popup shows — "All Offense +30" instead of
    // four near-identical ninjutsu/taijutsu/buki/genjutsu lines.
    const bonuses = consolidateItemBonuses(item.bonuses);
    return bonuses.length
        ? bonuses.map((b) => `${b.stat} +${b.value}`).join(", ")
        : "No bonuses";
}

export function Inventory({
    character,
    updateCharacter,
    creatorItems,
    creatorCards,
    onVersionedCharacter,
    setScreen,
}: {
    character: Character;
    // Accepts a plain replacement OR a functional updater (computing the next
    // character from the latest `prev`). The migration effects below use the
    // functional form so two of them firing in one commit don't clobber each
    // other (each derives `nextEquipment` from `prev.equipment`, not a stale
    // captured `character`). Assignable from the parent's `setCharacter`.
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    creatorItems: GameItem[];
    creatorCards: TileCard[];
    onVersionedCharacter: VersionedCharacterCommit;
    // Village Stores signposting: the item card can send a hunter straight to
    // the kitchen (or a cooked pack to the Town Hall). Optional so the screen
    // still renders anywhere it is mounted without a navigator — the affordance
    // simply stays a sentence instead of a button.
    setScreen?: (screen: Screen) => void;
}) {
    const [selectedInventoryItem, setSelectedInventoryItem] = useState<null | {
        entry: string;
        item?: GameItem;
        count: number;
        source: "backpack" | "equipped";
        equipmentSlot?: EquipmentSlot;
    }>(null);
    const [exchangeEligibility, setExchangeEligibility] = useState<{ selection: NonNullable<typeof selectedInventoryItem>; message: string } | null>(null);
    const [checkingExchange, setCheckingExchange] = useState(false);
    const [inventoryTab, setInventoryTab] = useState<"items" | "tileCards">("items");
    const [selectedTileCard, setSelectedTileCard] = useState<{ card: ChronicleInventoryCard; count: number } | null>(null);
    // Card art that fails to load shows the Card Hall glyph instead of an empty frame.
    const [brokenCardArt, setBrokenCardArt] = useState<ReadonlySet<string>>(() => new Set());
    const [slotFilter, setSlotFilter] = useState<EquipmentSlot | null>(null);
    const [categoryFilter, setCategoryFilter] = useState<"all" | ItemCategory>("all");
    const [itemSearch, setItemSearch] = useState("");
    const [salePending, setSalePending] = useState<{ quantity: number; name: string } | null>(null);
    const saleBusyRef = useRef(false);
    // A named piece is one of a kind, so its first Sell click only arms the sale.
    // The same arm covers an epic-or-better piece, a piece you are wearing, and
    // Sell All. It holds the key of the armed button (see saleArmKey below).
    const [namedSaleArmed, setNamedSaleArmed] = useState<string | null>(null);
    const [saleError, setSaleError] = useState<{ selection: NonNullable<typeof selectedInventoryItem>; message: string } | null>(null);
    const saleNoticeRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!saleError) return;
        const frame = requestAnimationFrame(() => {
            saleNoticeRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
        });
        return () => cancelAnimationFrame(frame);
    }, [saleError, selectedInventoryItem]);
    const [openingWarCrate, setOpeningWarCrate] = useState(false);
    const openingWarCrateRef = useRef(false);
    const [openingHollowBeastCache, setOpeningHollowBeastCache] = useState(false);
    const openingHollowBeastCacheRef = useRef(false);
    const hollowBeastCacheRequestIdRef = useRef<{ owner: string; id: string } | null>(null);
    const [cacheReveal, setCacheReveal] = useState<{ key: string; title: string; rewards: CacheRevealReward[] } | null>(null);
    const [attunePickFor, setAttunePickFor] = useState<string | null>(null);
    const [attuneBusy, setAttuneBusy] = useState(false);
    const [attuneMsg, setAttuneMsg] = useState("");
    // Equipping a gathering tool settles on the server, so hold one request at a time.
    const [toolBusy, setToolBusy] = useState(false);
    const toolBusyRef = useRef(false);
    const academyInventoryStep = normalizeOnboardingStep(character.onboardingStep) === "inventory";
    // Idle regen replaces `character` every second while a vital is below max;
    // the catalogs only change with their real inputs, so they stay stable and
    // the stack lists below can be keyed on them.
    const weaponElements = character.weaponElements;
    const allItems = useMemo(() => getAllItems(creatorItems, weaponElements), [creatorItems, weaponElements]);
    const allTileCards = useMemo(() => getAllTileCards(creatorCards), [creatorCards]);
    // Village Stores: BOTH destinations this signpost can send a player to gate
    // themselves on the villageWar capability — the Cafeteria hides its whole
    // kitchen behind it, and the Town Hall hides the stores rows. An ungated
    // signpost therefore promised a closed kitchen ("Cooks into Field Rations at
    // the Cafeteria") and, worse, told a ration-pack holder their pack "becomes
    // one ration in your village's stores" when in that state the donation
    // falls through to a loose treasury item instead. Read the same capability,
    // and fail CLOSED the way both destinations do: only an explicit
    // "available" signposts anything, so a cold boot stays quiet.
    const storesOpen = capabilityAdmissionAllowed(useCapabilityViewAvailability("villageWar"));

    // One-time migration: gloves used to share the weapon's "hand" slot. If a
    // glove is still equipped there (and the new "gloves" slot is free), move it
    // so it stops occupying the weapon hand. Self-terminating — once relocated
    // the condition no longer holds, so this writes at most once.
    useEffect(() => {
        const handId = character.equipment.hand;
        if (!handId || character.equipment.gloves) return;
        const handItem = getItemById(allItems, handId);
        if (!handItem || !isGloveItem(handItem)) return;
        updateCharacter((prev) => {
            if (!prev) return prev;
            // Re-check against the LATEST equipment, not the captured snapshot,
            // so a sibling migration effect in the same commit isn't clobbered.
            const equipment = prev.equipment;
            const id = equipment.hand;
            if (!id || equipment.gloves || id !== handId) return prev;
            const nextEquipment = { ...equipment, gloves: id };
            delete nextEquipment.hand;
            return { ...prev, equipment: nextEquipment };
        });
    }, [character, allItems, updateCharacter]);

    // One-time migration: combat items used to share a single "item" equipment
    // KEY, so only ONE of Attack Pill / Defense Pill / Smoke Bomb could be worn.
    // They now occupy three dedicated keys (item1/2/3). Re-home any legacy "item"
    // selection into the first open item slot and retire the bare key. Junk
    // stranded there by the old equip quirk (materials/collars) is just dropped.
    // Non-consuming, so no inventory stack changes. Self-terminating — once the
    // legacy key is cleared the guard fails.
    useEffect(() => {
        if (!character.equipment.item) return;
        updateCharacter((prev) => {
            if (!prev) return prev;
            // Derive from the LATEST equipment so a sibling migration effect in
            // the same commit isn't overwritten by a stale-snapshot write.
            const legacyId = prev.equipment.item;
            if (!legacyId) return prev;
            const nextEquipment = { ...prev.equipment };
            delete nextEquipment.item;
            const open = COMBAT_ITEM_SLOTS.find((s) => !nextEquipment[s]);
            const already = COMBAT_ITEM_SLOTS.some((s) => nextEquipment[s] === legacyId);
            const legacyItem = getItemById(allItems, legacyId);
            if (open && !already && legacyItem && isCombatConsumable(legacyItem)) {
                nextEquipment[open] = legacyId;
            }
            return { ...prev, equipment: nextEquipment };
        });
    }, [character, allItems, updateCharacter]);

    // A consumable equip slot is just a pointer at a backpack stack (single
    // shared pool — the stack is the ammo battle spends). Once the player burns
    // the last one in a fight the count hits 0, so clear the now-empty pointer
    // and leave the slot empty. Self-terminating: once cleared the guard no
    // longer matches, so this writes at most once per depletion.
    useEffect(() => {
        updateCharacter((prev) => {
            if (!prev) return prev;
            // Recompute against the LATEST character/equipment so a sibling
            // migration effect in the same commit isn't clobbered.
            const equipment = prev.equipment;
            const nextEquipment = { ...equipment };
            let changed = false;
            for (const slot of combatConsumableSlots) {
                const id = equipment[slot];
                if (id && countItem(prev, id) <= 0) {
                    nextEquipment[slot] = undefined;
                    changed = true;
                }
            }
            return changed ? { ...prev, equipment: nextEquipment } : prev;
        });
    }, [character, updateCharacter]);

    const tileCards = character.tileCards;
    const tileCardStacks = useMemo(() => {
        // First match wins, exactly like the Array.find this replaced.
        const cardsById = new Map<string, ChronicleInventoryCard>();
        for (const c of chronicleInventoryCatalog(allTileCards)) if (!cardsById.has(c.id)) cardsById.set(c.id, c);
        return Object.values(
            tileCards.reduce<Record<string, { id: string; card?: ChronicleInventoryCard; count: number }>>((stacks, cardId) => {
                const card = cardsById.get(cardId);

                if (!stacks[cardId]) {
                    stacks[cardId] = {
                        id: cardId,
                        card,
                        count: 0,
                    };
                }

                stacks[cardId].count += 1;
                return stacks;
            }, {})
        );
    }, [tileCards, allTileCards]);

    // Unified backpack stacks across BOTH stores (inventory[] uniques +
    // itemStacks counted bulk items). One row per distinct id, with its total
    // count — the UI is fully id/count based now, no array indices.
    // unifiedItemStacks reads only inventory + itemStacks.
    const { inventory: backpackInventory, itemStacks: backpackItemStacks } = character;
    const backpackStacks = useMemo(() => {
        // Id lookup first, then the legacy name fallback; first match wins in
        // both, exactly like the getItemById / Array.find pair this replaced.
        const itemsById = new Map<string, GameItem>();
        const itemsByName = new Map<string, GameItem>();
        for (const candidate of allItems) {
            if (!itemsById.has(candidate.id)) itemsById.set(candidate.id, candidate);
            if (!itemsByName.has(candidate.name)) itemsByName.set(candidate.name, candidate);
        }
        return unifiedItemStacks(character).map(({ itemId, count }) => {
            const quest = questItem(itemId);
            const item = quest ?? itemsById.get(itemId) ?? itemsByName.get(itemId);
            const category = itemCategory(itemId, item);
            // The row's type and summary lines are pure functions of the item
            // and module tables, so they are worked out here once per stack
            // rather than on every render of every visible row.
            const itemType = quest ? "Quest " + quest.kind : item
                ? presentItem(item, petFeedXpForItem(item.id)).category
                : ITEM_CATEGORY_META[category].label;
            const itemSummary = quest ? quest.description : item
                ? describeBonuses(item)
                : itemId === "Soldier Pill"
                    ? "Restores 25 stamina."
                    : itemId === "Chakra Pill"
                        ? "Restores 25 chakra."
                        : "General inventory item.";
            return { entry: itemId, item, count, stackKey: item?.id ?? itemId, category, itemType, itemSummary };
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the two fields unifiedItemStacks reads
    }, [backpackInventory, backpackItemStacks, allItems]);

    const categoryCounts = backpackStacks.reduce<Record<string, number>>(
        (counts, { category }) => {
            counts.all = (counts.all ?? 0) + 1;
            counts[category] = (counts[category] ?? 0) + 1;
            return counts;
        },
        {},
    );

    const backpackUnitCount = backpackStacks.reduce((total, stack) => total + stack.count, 0);
    const normalizedSearch = itemSearch.trim().toLowerCase();
    const visibleBackpackStacks = useMemo(() => backpackStacks
        .filter(({ item, category }) => {
            if (slotFilter) {
                return item && !questItem(item.id) && (
                    isCombatItemSlot(slotFilter)
                        ? isCombatConsumable(item)
                        : equipSlotForItem(item) === slotFilter
                );
            }
            return categoryFilter === "all" || category === categoryFilter;
        })
        .filter(({ entry, item }) => !normalizedSearch || (item?.name ?? entry).toLowerCase().includes(normalizedSearch))
        .sort((a, b) =>
            rarityWeight(b.item?.rarity) - rarityWeight(a.item?.rarity)
            || (a.item?.name ?? a.entry).localeCompare(b.item?.name ?? b.entry)),
    [backpackStacks, slotFilter, categoryFilter, normalizedSearch]);

    const academyAutoScrollStackKey = academyInventoryStep
        ? visibleBackpackStacks.find(({ item }) => item
            && ACADEMY_STARTER_GEAR_IDS.some((id) => id === item.id))?.stackKey
        : undefined;

    const backpackEmptyMessage = normalizedSearch
        ? `No items match "${itemSearch.trim()}".`
        : slotFilter
            ? `No ${equipmentSlotLabel(slotFilter)} items in inventory.`
            : categoryFilter === "all"
                ? "No items in inventory."
                : ITEM_CATEGORY_META[categoryFilter].empty;

    const visualSlots: Array<{ label: string; equipmentSlot?: EquipmentSlot; accepts?: EquipmentSlot; className: string }> = [
        { label: "Aura", equipmentSlot: "aura", accepts: "aura", className: "slot-keystone" },
        { label: "Head", equipmentSlot: "head", accepts: "head", className: "slot-head" },
        { label: "Thrown", equipmentSlot: "thrown", accepts: "thrown", className: "slot-thrown" },
        { label: "Item 1", equipmentSlot: "item1", accepts: "item1", className: "slot-left-item-1" },
        { label: "Item 2", equipmentSlot: "item2", accepts: "item2", className: "slot-right-item-1" },
        { label: "Body", equipmentSlot: "body", accepts: "body", className: "slot-chest" },
        { label: "Weapon", equipmentSlot: "hand", accepts: "hand", className: "slot-left-hand" },
        { label: "Waist", equipmentSlot: "waist", accepts: "waist", className: "slot-waist" },
        { label: "Gloves", equipmentSlot: "gloves", accepts: "gloves", className: "slot-right-hand" },
        { label: "Item 3", equipmentSlot: "item3", accepts: "item3", className: "slot-right-item-2" },
        // Relic sits in the free left-column position on the Legs row. Story
        // keepsakes and trinkets live here so they stop evicting the Aura Sphere,
        // which now has the Aura slot to itself.
        { label: "Relic", equipmentSlot: "relic", accepts: "relic", className: "slot-relic" },
        { label: "Legs", equipmentSlot: "legs", accepts: "legs", className: "slot-legs" },
        { label: "Potion", equipmentSlot: "potion", accepts: "potion", className: "slot-left-item-3" },
        { label: "Feet", equipmentSlot: "feet", accepts: "feet", className: "slot-feet" },
        // Gathering tools take the row under the feet. They are equipped for
        // fishing and mining only; every combat read drops them
        // (shared/gathering-tools.ts combatEquipment).
        { label: "Fishing", equipmentSlot: "fishingPole", accepts: "fishingPole", className: "slot-fishing-pole" },
        { label: "Mining", equipmentSlot: "pickaxe", accepts: "pickaxe", className: "slot-pickaxe" },
        { label: "Harvesting", equipmentSlot: "kama", accepts: "kama", className: "slot-kama" },
    ];

    // Combat consumables (thrown / the three item slots / potion) are spent ON
    // USE in battle, not on equip. Equipping one is a non-consuming SELECTION —
    // it points the slot at an item id without draining the inventory stack (the
    // stack is the ammo the battle screens decrement per use). All other gear
    // keeps the classic "equip pulls one copy from the backpack" swap behaviour.
    const consumableEquipSlots = new Set<EquipmentSlot>(combatConsumableSlots);

    function equippedIdForSlot(slot: EquipmentSlot) {
        const normalized = normalizeEquipmentSlot(slot);
        return character.equipment[normalized] ?? (
            normalized === "hand"
                ? character.equipment.weapon
                : normalized === "body"
                    ? character.equipment.armor
                    : normalized === "aura"
                        ? character.equipment.accessory
                        : undefined
        );
    }

    const equippedSlotCount = visualSlots.filter(({ equipmentSlot }) => {
        if (!equipmentSlot) return false;
        const equippedId = equippedIdForSlot(equipmentSlot);
        if (!equippedId) return false;
        const normalized = normalizeEquipmentSlot(equipmentSlot);
        return !consumableEquipSlots.has(normalized) || countItem(character, equippedId) > 0;
    }).length;

    function equipItem(item: GameItem) {
        if (gatheringTool(item.id)) { void changeGatheringTool(item.id, false); return; }
        if (item.weaponElement && !hasCharacterElement(character, item.weaponElement)) {
            alert(`You need the ${item.weaponElement} element to equip ${item.name}.`);
            return;
        }
        // Gear level ladder (shared/item-level-gate.ts). The save endpoint drops
        // an over-level equip silently, so — same convention as the Aura-slot
        // stop below — say it here rather than let the piece appear equipped and
        // then pop back off on the next autosave.
        if (!meetsItemLevelReq(item, character.level)) {
            alert(`${item.name} requires Level ${effectiveItemLevelReq(item)}. You are Level ${character.level}.`);
            return;
        }
        // Combat items (Attack/Defense Pill, Smoke Bomb) route into one of the
        // three dedicated item KEYS so all three can be worn together — equipping
        // a new one no longer evicts the others. Non-consuming selection (no stack
        // drain). Other slot-"item" entries (materials/collars/pet gear) are not
        // player-equippable and never reach here (their Equip button is hidden).
        if (isCombatConsumable(item)) {
            updateCharacter({ ...character, equipment: equipCombatItem(character.equipment, item.id) });
            setSelectedInventoryItem(null);
            return;
        }
        // Gloves route to the dedicated "gloves" slot so they no longer evict
        // (or get evicted by) the weapon on the shared "hand" slot.
        const slot = equipSlotForItem(item);
        // The Aura slot is the Aura Sphere's alone — it is the one
        // forever-improving keystone and its perks key off being equipped.
        // Keepsakes and trinkets go in the Relic slot. The save endpoint enforces
        // this server-side too (api/save/[name].ts); this is the friendly stop so
        // the UI never offers an equip the server would silently drop.
        if (slot === "aura" && item.id !== AURA_SPHERE_ITEM_ID) {
            alert(`The Aura slot is reserved for the Aura Sphere. ${item.name} equips to the Relic slot.`);
            return;
        }
        const previousEquipped = equippedIdForSlot(slot);
        // Combat consumables: selecting one neither drains the stack nor evicts
        // a previous pick back to it (nothing was consumed at equip). Other
        // gear pulls one copy from the backpack and returns any evicted item.
        const consumable = consumableEquipSlots.has(slot);
        let next = consumable ? character : removeItem(character, item.id, 1);
        if (!consumable && previousEquipped) next = addItem(next, previousEquipped, 1);

        updateCharacter({
            ...next,
            equipment: {
                ...character.equipment,
                [slot]: item.id,
            },
        });

        setSelectedInventoryItem(null);
    }

    async function applyElementalCore(weaponId: string, element: string) {
        if (attuneBusy) return;
        setAttuneBusy(true);
        setAttuneMsg("");
        try {
            const response = await fetch("/api/weapon/apply-elemental-core", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName: character.name, weaponId, element }),
            });
            const data = await response.json().catch(() => ({})) as {
                ok?: boolean;
                element?: string;
                character?: Character;
                _saveVersion?: number;
                error?: string;
            };
            if (!response.ok || !data.ok) {
                setAttuneMsg(`Attunement failed: ${data.error ?? "please try again."}`);
                return;
            }
            const canonicalElement = data.element ?? element;
            if (data.character) {
                // Attuned even if a newer save was adopted first and this commit is
                // refused as stale (the coordinator then reads the stored save
                // back). Returning left the picker open, and a second pick spent
                // another core.
                onVersionedCharacter(data.character, data._saveVersion);
            } else {
                updateCharacter((prev) => prev
                    ? {
                        ...removeItem(prev, ELEMENTAL_CORE_ID, 1),
                        weaponElements: { ...(prev.weaponElements ?? {}), [weaponId]: canonicalElement },
                    }
                    : prev);
            }
            setAttunePickFor(null);
            setAttuneMsg(`Attuned to ${canonicalElement}.`);
        } catch {
            setAttuneMsg("The attunement response was lost. Refresh before trying again.");
        } finally {
            setAttuneBusy(false);
        }
    }

    function unequipItem(slot: EquipmentSlot) {
        const normalized = normalizeEquipmentSlot(slot);
        const equippedId = equippedIdForSlot(normalized);
        if (!equippedId) return;
        if (gatheringTool(equippedId)) { void changeGatheringTool(equippedId, true); return; }

        // Consumable slots were a non-consuming selection — clearing one must
        // NOT mint a copy back into the backpack (that would dupe the item).
        const base = consumableEquipSlots.has(normalized) ? character : addItem(character, equippedId, 1);
        updateCharacter({
            ...base,
            equipment: {
                ...character.equipment,
                [normalized]: undefined,
                ...(normalized === "hand" ? { weapon: undefined } : {}),
                ...(normalized === "body" ? { armor: undefined } : {}),
                ...(normalized === "aura" ? { accessory: undefined } : {}),
            },
        });

        setSelectedInventoryItem(null);
    }

    function hollowBeastCacheRequestId(): string {
        const owner = character.name.toLowerCase();
        if (hollowBeastCacheRequestIdRef.current?.owner === owner) return hollowBeastCacheRequestIdRef.current.id;
        const storageKey = `hollow-beast-cache-open:${owner}`;
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved && /^[A-Za-z0-9_-]{16,80}$/.test(saved)) {
                hollowBeastCacheRequestIdRef.current = { owner, id: saved };
                return saved;
            }
        } catch { /* session continues without persisted retry state */ }
        const requestId = crypto.randomUUID();
        hollowBeastCacheRequestIdRef.current = { owner, id: requestId };
        try { localStorage.setItem(storageKey, requestId); } catch { /* session continues without persisted retry state */ }
        return requestId;
    }

    async function consumeItem(entry: string) {
        if (entry === HOLLOW_BEAST_CACHE_ID) {
            if (!requireServerSettlement("hollowBeastCacheOpen")) return;
            if (openingHollowBeastCacheRef.current) return;
            openingHollowBeastCacheRef.current = true;
            setOpeningHollowBeastCache(true);
            try {
                const requestId = hollowBeastCacheRequestId();
                const result = await openHollowBeastCache(character.name, requestId);
                if (result.ok === false) throw new Error(result.error);
                onVersionedCharacter(result.character, result._saveVersion);
                hollowBeastCacheRequestIdRef.current = null;
                try { localStorage.removeItem(`hollow-beast-cache-open:${character.name.toLowerCase()}`); } catch { /* ignore storage cleanup failure */ }
                setSelectedInventoryItem(null);
                const material = getItemById(allItems, result.rewards.materialId);
                const dungeonKeyId = result.rewards.dungeonKeyId ?? "dungeon-key";
                const dungeonKey = getItemById(allItems, dungeonKeyId);
                const rewards: CacheRevealReward[] = [
                    { id: "ryo", name: "Ryo", quantity: result.rewards.ryo, prefix: "+", iconKind: "ryo" },
                    { id: "bone-charms", name: "Bone Charm", quantity: result.rewards.boneCharms, prefix: "+", iconKind: "boneCharm" },
                    { id: result.rewards.materialId, name: material?.name ?? result.rewards.materialId, quantity: 1, ...(material?.image ? { iconSrc: material.image } : {}) },
                    ...(result.rewards.dungeonKey ? [{ id: dungeonKeyId, name: dungeonKey?.name ?? "Dungeon Key", quantity: 1, ...(dungeonKey?.image ? { iconSrc: dungeonKey.image } : {}) }] : []),
                ];
                setCacheReveal({ key: `hollow-beast:${requestId}`, title: "Hollow Beast Cache", rewards });
            } catch (error) {
                alert(error instanceof Error ? error.message : "Hollow Beast Cache could not be opened. Retry the same request.");
            } finally {
                openingHollowBeastCacheRef.current = false;
                setOpeningHollowBeastCache(false);
            }
            return;
        }
        if (entry === LEGENDARY_WAR_CRATE_ID) {
            if (!requireServerSettlement("warCrateOpen")) return;
            if (openingWarCrateRef.current) return;
            openingWarCrateRef.current = true;
            setOpeningWarCrate(true);
            try {
                const result = await openWarCrate(character.name);
                if ("error" in result) throw new Error(result.error);
                // Opened and paid even if this commit is refused as stale; say so.
                onVersionedCharacter(result.character, result._saveVersion);
                setSelectedInventoryItem(null);
                const warforgedRelic = getItemById(allItems, "warforged-relic");
                const bonusRelic = result.rewards.equippableRelicId ? getItemById(allItems, result.rewards.equippableRelicId) : undefined;
                const dungeonKeyId = result.rewards.dungeonKeyId ?? "dungeon-key";
                const dungeonKey = getItemById(allItems, dungeonKeyId);
                const rewards: CacheRevealReward[] = [
                    { id: "ryo", name: "Ryo", quantity: result.rewards.ryo, prefix: "+", iconKind: "ryo" },
                    ...(result.rewards.honorSeals > 0 ? [{ id: "honor-seals", name: "Honor Seals", quantity: result.rewards.honorSeals, prefix: "+" as const, iconKind: "crown" as const }] : []),
                    { id: "bone-charms", name: "Bone Charm", quantity: result.rewards.boneCharms, prefix: "+", iconKind: "boneCharm" },
                    { id: "warforged-relic", name: warforgedRelic?.name ?? "Warforged Relic", quantity: 1, ...(warforgedRelic?.image ? { iconSrc: warforgedRelic.image } : {}) },
                    ...(bonusRelic ? [{ id: bonusRelic.id, name: bonusRelic.name, quantity: 1, ...(bonusRelic.image ? { iconSrc: bonusRelic.image } : {}) }] : []),
                    ...(result.rewards.fateShards ? [{ id: "fate-shards", name: "Fate Shards", quantity: result.rewards.fateShards, prefix: "+" as const, iconKind: "fateShard" as const }] : []),
                    ...(result.rewards.dungeonKey ? [{ id: dungeonKeyId, name: dungeonKey?.name ?? "Dungeon Key", quantity: 1, ...(dungeonKey?.image ? { iconSrc: dungeonKey.image } : {}) }] : []),
                ];
                setCacheReveal({ key: `war-crate:${crypto.randomUUID()}`, title: "Legendary War Crate", rewards });
            } catch (error) {
                alert(error instanceof Error ? error.message : "War crate could not be opened.");
            } finally {
                openingWarCrateRef.current = false;
                setOpeningWarCrate(false);
            }
            return;
        }

        if (entry === "Soldier Pill") {
            updateCharacter({
                ...removeItem(character, "Soldier Pill", 1),
                stamina: Math.min(character.maxStamina, character.stamina + 25),
            });
            setSelectedInventoryItem(null);
            return;
        }

        if (entry === "Chakra Pill") {
            updateCharacter({
                ...removeItem(character, "Chakra Pill", 1),
                chakra: Math.min(character.maxChakra, character.chakra + 25),
            });
            setSelectedInventoryItem(null);
            return;
        }

        alert("This item cannot be used yet.");
    }

    async function changeGatheringTool(id: string, unequip: boolean) {
        if (toolBusyRef.current) return;
        toolBusyRef.current = true;
        setToolBusy(true);
        try {
            const result = await resourceRequest({ action: 'equip', playerName: character.name, itemId: id, unequip });
            if (result.character) onVersionedCharacter(result.character, result._saveVersion);
            if (!result.ok) alert(result.error ?? 'Could not change your gathering tool.');
            else setSelectedInventoryItem(null);
        } finally {
            toolBusyRef.current = false;
            setToolBusy(false);
        }
    }

    function isSellableGear(item: GameItem) {
        const slot = normalizeEquipmentSlot(item.slot);
        return item.armorQuality || ["head", "body", "waist", "legs", "feet", "hand", "gloves", "thrown", "item"].includes(slot);
    }

    function sellValueForItem(item: GameItem) {
        // Gear step drops cost 0 and sell for one flat price, the same one the server pays.
        if (isStepItemId(item.id)) return GEAR_STEP_SELL_RYO;
        // Player forged named gear costs 0 as well and sells for its own flat price.
        if (isNamedGearId(item.id)) return NAMED_GEAR_SELL_RYO;
        // Hunt drop materials are cost:0 (un-buyable); their shared table gives
        // the preview and authoritative sale the same rarity-tiered ryo value.
        if ((item.cost ?? 0) <= 0 && item.id in HUNT_MATERIAL_SELL_RYO) return HUNT_MATERIAL_SELL_RYO[item.id];
        // Half the cost, capped for crafted goods at 7/10 of their inputs' NPC
        // value: the same shared helper both sale routes price through.
        // Priced from the pre-scale cost (shared/shop-pricing.ts), as the server does.
        return standardSaleUnitValue(item.id, saleCostBasis({ cost: item.cost ?? 0, saleBasis: item.saleBasis }));
    }

    async function sellSelectedItem(count = 1) {
        if (saleBusyRef.current) return;
        if (!requireServerSettlement("inventorySale")) return;
        const selected = selectedInventoryItem;
        if (!selected?.item) return;
        const item = selected.item;
        if (!isSellableGear(item)) {
            setSaleError({ selection: selected, message: "This item cannot be sold." });
            return;
        }

        const qty = selected.source === "equipped" ? 1 : Math.max(1, Math.min(selected.count, Math.floor(count)));
        const equipmentSlot = selected.source === "equipped" && selected.equipmentSlot ? normalizeEquipmentSlot(selected.equipmentSlot) : undefined;
        saleBusyRef.current = true;
        setSalePending({ quantity: qty, name: item.name });
        setSaleError(null);
        try {
            const result = await settleInventorySale(character.name, item.id, selected.source, qty, equipmentSlot);
            if (result.ok !== true) {
                setSaleError({ selection: selected, message: result.error });
                return;
            }
            // The sale is settled even if a newer save was adopted first and this
            // commit is refused as stale, so report the receipt, not an error.
            onVersionedCharacter(result.character, result._saveVersion);
            const soldName = getItemById(allItems, result.settlement.itemId)?.name ?? result.settlement.itemId;
            gameToast(`Sold ${result.settlement.quantity} × ${soldName} for ${result.settlement.ryo.toLocaleString()} ryo.`);
            setSelectedInventoryItem((current) => current === selected ? null : current);
        } catch {
            setSaleError({ selection: selected, message: AMBIGUOUS_ACTION_MESSAGE });
        } finally {
            saleBusyRef.current = false;
            setSalePending(null);
        }
    }

    function itemBonusLines(item: GameItem) {
        // Armor hides maxChakra/maxStamina in the popup to avoid
        // double-reporting against the armor reduction effect.
        const armorExclude = item.armorQuality
            ? new Set(["maxChakra", "maxStamina"])
            : undefined;
        return consolidateItemBonuses(item.bonuses, { excludeStats: armorExclude });
    }

    function itemInitials(name: string) {
        return name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    }

    const selected = selectedInventoryItem;
    const selectedGameItem = selected?.item;
    const selectedQuest = questItem(selectedGameItem?.id);
    const selectedGatheringTool = gatheringTool(selectedGameItem?.id);
    async function checkExchangeEligibility() {
        if (!selected || checkingExchange) return;
        const itemId = selectedGameItem?.id ?? selected.entry;
        setCheckingExchange(true);
        try {
            const snapshot = await requestExchange(character.name, { action: "browse" });
            const asset = snapshot.inventory.find((row) => row.kind === "item" && row.id === itemId);
            setExchangeEligibility({ selection: selected, message: asset
                ? asset.unavailable ?? "Eligible to list at Sunscar Exchange."
                : "This item is not in your current Exchange listing inventory." });
        } catch (error) {
            setExchangeEligibility({ selection: selected, message: error instanceof ExchangeRequestError && error.uncertain
                ? "Exchange eligibility could not be checked. Try again."
                : error instanceof Error ? error.message : "Exchange eligibility is unavailable. Try again." });
        } finally {
            setCheckingExchange(false);
        }
    }
    const selectedSaleError = saleError?.selection === selected ? saleError.message : undefined;
    const saleNotice = saleError && (
        <div ref={saleNoticeRef} className="facility-inline-warning">
            <p id="inventory-sale-error" role="alert">
                <strong>{saleError.selection.item?.name ?? saleError.selection.entry} sale:</strong> {saleError.message}
            </p>
            <button type="button" className="item-action-ghost" onClick={() => setSaleError(null)}>Dismiss sale notice</button>
        </div>
    );
    const selectedPetFoodXp = petFeedXpForItem(selectedGameItem?.id);
    const selectedPresentation = selectedGameItem ? presentItem(selectedGameItem, selectedPetFoodXp) : null;
    const selectedMarketplaceScroll = selectedGameItem?.id === VILLAGE_TRANSFER_SCROLL_ID || selectedGameItem?.id === PROFESSION_CHANGE_APPROVAL_ID;
    const selectedSellValue = selectedGameItem && isSellableGear(selectedGameItem) ? sellValueForItem(selectedGameItem) : 0;
    const selectedActionCost = selectedGameItem
        ? (selectedGameItem.apCost ?? (selectedGameItem.weaponEp ? 40 : 0))
        : 0;
    // Equippable to the player? Combat items authored on "item" equip into
    // item1/2/3; other slot-"item" entries (pet food / materials / collars / pet
    // gear) are not player-equippable. Every other slot equips as before.
    const selectedEquippable = !!selectedGameItem && !selectedPetFoodXp
        && (normalizeEquipmentSlot(selectedGameItem.slot) === "item" ? isCombatConsumable(selectedGameItem) : true);
    // Village Stores: does this item feed the village loop, and where does it go
    // next? Null for the overwhelming majority of items — the card must stay
    // quiet about a kunai. Keyed on the item ID, never the display entry.
    const selectedStoresSignpost = storesOpen ? storesItemSignpost(selectedGameItem?.id ?? "") : null;
    const selectedPassiveBonuses = selectedGameItem ? itemBonusLines(selectedGameItem) : [];
    const selectedHasPassiveEffects = !!selectedGameItem?.armorQuality || selectedPassiveBonuses.length > 0;
    // Selling an EQUIPPED consumable would mint ryo without spending the stack
    // (the selection never pulled a copy from the backpack). Sell those from the
    // backpack instead, so hide sell on the equipped instance.
    const equippedConsumableSelected = selected?.source === "equipped"
        && selected.equipmentSlot != null
        && consumableEquipSlots.has(normalizeEquipmentSlot(selected.equipmentSlot));
    // A one-tap sale is final, so the pieces that hurt to lose take a second tap:
    // named gear, epic or better, anything worn, and every Sell All.
    const singleSaleNeedsArm = !!selectedGameItem && (isNamedGearId(selectedGameItem.id)
        || rarityWeight(selectedGameItem.rarity) >= rarityWeight("epic")
        || selected?.source === "equipped");
    const saleArmKey = selectedGameItem ? `${selected?.source}:${selectedGameItem.id}` : "";
    const sellAllArmKey = selectedGameItem ? `all:${selectedGameItem.id}` : "";
    const singleSaleArmedLabel = !selectedGameItem ? ""
        : isNamedGearId(selectedGameItem.id) ? `Confirm: sell this named piece for ${selectedSellValue} ryo`
            : selected?.source === "equipped" ? `Confirm: sell this equipped piece for ${selectedSellValue} ryo`
                : `Confirm: sell this ${selectedGameItem.rarity} piece for ${selectedSellValue} ryo`;
    // Equip refuses an off-element or over-level piece (equipItem), so the button
    // says why instead of offering a tap that only opens a refusal. Gathering
    // tools skip both checks there, so they skip them here too.
    const selectedEquipBlock = selectedGameItem && !selectedGatheringTool
        ? selectedGameItem.weaponElement && !hasCharacterElement(character, selectedGameItem.weaponElement)
            ? `Needs the ${selectedGameItem.weaponElement} element`
            : !meetsItemLevelReq(selectedGameItem, character.level)
                ? `Requires Lv. ${effectiveItemLevelReq(selectedGameItem)}`
                : null
        : null;

    return (
        <>
            {!selected && saleNotice}
            {cacheReveal && <CacheRewardReveal
                open
                title={cacheReveal.title}
                rewards={cacheReveal.rewards}
                onClose={() => setCacheReveal(null)}
                rewardKey={cacheReveal.key}
                intro="The cache seal gives way. Something glows inside…"
                deliveryCopy="These rewards have already been added to your character."
                revealLabel="Reveal the contents"
                autoRevealAfterMs={720}
            />}
            <div className="inventory-page">
                <section className="inventory-equipped-panel">
                    <div className="inventory-equipped-heading">
                        <div>
                            <span className="inventory-panel-kicker">Active loadout</span>
                            <h2>Equipped</h2>
                        </div>
                        <span className="inventory-panel-count" aria-label={`${equippedSlotCount} of ${visualSlots.length} equipment slots filled`}>
                            {equippedSlotCount}<small>/{visualSlots.length}</small>
                        </span>
                    </div>
                    <p className="inventory-panel-intro">Select a slot to filter compatible gear, or inspect an equipped item. Fishing and Mining tools work only for gathering and are never used in battle.</p>

                    <div className="inventory-character-layout">
                        <div className="inventory-silhouette">
                            <div className="silhouette-head"></div>
                            <div className="silhouette-body"></div>
                            <div className="silhouette-arm silhouette-arm-left"></div>
                            <div className="silhouette-arm silhouette-arm-right"></div>
                            <div className="silhouette-leg silhouette-leg-left"></div>
                            <div className="silhouette-leg silhouette-leg-right"></div>
                        </div>

                        {visualSlots.map((slot) => {
                            const equippedId = slot.equipmentSlot ? equippedIdForSlot(slot.equipmentSlot) : undefined;
                            const equippedItem = getItemById(allItems, equippedId);
                            // Consumable slots draw from a single shared pool, so the slot shows
                            // how many are left (the backpack count). When the player has spent
                            // them all the count is 0 — render the slot EMPTY (the effect above
                            // also clears the stale pointer so it stays empty).
                            const isConsumableSlot = slot.equipmentSlot
                                ? consumableEquipSlots.has(normalizeEquipmentSlot(slot.equipmentSlot))
                                : false;
                            const remaining = isConsumableSlot && equippedId ? countItem(character, equippedId) : null;
                            const equipped = equippedItem && (!isConsumableSlot || (remaining ?? 0) > 0)
                                ? equippedItem
                                : undefined;
                            // A basic gathering tool wears out, so its slot carries a
                            // durability bar. A golden tool never breaks and has none.
                            const toolSlot = isGatheringToolSlot(slot.equipmentSlot);
                            const tool = gatheringTool(equipped?.id);
                            const toolDurability = tool?.durability ?? null;
                            const toolUsesLeft = tool && toolDurability !== null ? gatheringToolRemaining(character, tool.id) ?? 0 : null;
                            const toolWear = tool
                                ? toolUsesLeft !== null && toolDurability !== null ? `, ${toolUsesLeft} of ${toolDurability} uses left` : ", never breaks"
                                : "";

                            return (
                                <button
                                    key={slot.className}
                                    type="button"
                                    className={`character-equip-slot ${slot.className} ${equipped ? `filled rarity-${equipped.rarity}` : ""}${slotFilter && slot.accepts === slotFilter ? " slot-filter-active" : ""}`}
                                    onClick={() => {
                                        if (!slot.equipmentSlot && !slot.accepts) return;
                                        const acceptSlot = slot.accepts ?? slot.equipmentSlot ?? null;
                                        if (equipped) {
                                            setSelectedInventoryItem({
                                                entry: equipped.id,
                                                item: equipped,
                                                count: isConsumableSlot ? (remaining ?? 1) : 1,
                                                source: "equipped",
                                                equipmentSlot: slot.equipmentSlot,
                                            });
                                        } else if (acceptSlot) {
                                            setInventoryTab("items");
                                            setSlotFilter((current) => (current === acceptSlot ? null : acceptSlot));
                                        }
                                    }}
                                    aria-label={`${slot.label} equipment slot${equipped ? `, equipped with ${equipped.name}` : ", empty"}${toolWear}`}
                                    title={toolSlot
                                        ? equipped
                                            ? `${equipped.name}${toolWear}. Used for ${slot.label.toLowerCase()} only, never in battle. Click to inspect.`
                                            : `Show ${equipmentSlotLabel(slot.equipmentSlot!)} items in backpack. Used for ${slot.label.toLowerCase()} only, never in battle.`
                                        : equipped ? `${equipped.name}: click to inspect` : `Show ${slot.label} items in backpack`}
                                >
                                    {equipped?.image ? (
                                        <img
                                            src={equipped.image}
                                            alt={equipped.name}
                                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                                            style={{
                                                width: "100%",
                                                height: "100%",
                                                objectFit: "contain",
                                                borderRadius: 4,
                                                position: "absolute",
                                                top: 0,
                                                left: 0,
                                                padding: 4,
                                            }}
                                        />
                                    ) : equipped ? (
                                        <span className="equip-slot-initials">{itemInitials(equipped.name)}</span>
                                    ) : null}

                                    <span className="equip-slot-label">{slot.label}</span>

                                    {equipped && (
                                        <small
                                            className="equip-slot-item-name"
                                            style={{
                                                position: "relative",
                                                zIndex: 1,
                                                background: "rgba(0,0,0,0.6)",
                                                borderRadius: 3,
                                                padding: "0 2px",
                                            }}
                                        >
                                            {equipped.name}
                                        </small>
                                    )}

                                    {equipped && isConsumableSlot && (
                                        <span
                                            className="equip-slot-count"
                                            style={{
                                                position: "absolute",
                                                top: 2,
                                                right: 2,
                                                zIndex: 2,
                                                background: "rgba(0,0,0,0.85)",
                                                color: "#fff",
                                                border: "1px solid rgba(255,255,255,0.35)",
                                                borderRadius: 8,
                                                padding: "0 5px",
                                                fontSize: "0.7rem",
                                                fontWeight: "bold",
                                                lineHeight: "1.35",
                                            }}
                                        >
                                            ×{remaining}
                                        </span>
                                    )}

                                    {toolUsesLeft !== null && toolDurability !== null && (
                                        <span className={`equip-slot-durability${toolUsesLeft <= 5 ? " low" : ""}`} aria-hidden="true">
                                            <span style={{ width: `${Math.round((toolUsesLeft / toolDurability) * 100)}%` }} />
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </section>

                <section className="inventory-backpack-panel">
                    <div className="inventory-panel-header">
                        <div className="inventory-panel-title-group">
                            <span className="inventory-panel-kicker">{inventoryTab === "items" ? "Field storage" : "Card archive"}</span>
                            <h2>{inventoryTab === "items"
                                ? (categoryFilter === "all" ? "Backpack" : `Backpack · ${ITEM_CATEGORY_META[categoryFilter].label}`)
                                : "Shinobi Chronicle Showdown Cards"}</h2>
                            <p>{inventoryTab === "items"
                                ? `${backpackStacks.length} unique · ${backpackUnitCount} total`
                                : `${tileCardStacks.length} unique · ${character.tileCards.length} total`}</p>
                        </div>

                        <div className="inventory-tabs" role="tablist" aria-label="Inventory sections">
                            <button
                                type="button"
                                id="inventory-tab-items"
                                role="tab"
                                className={inventoryTab === "items" ? "active" : ""}
                                aria-selected={inventoryTab === "items"}
                                aria-controls="inventory-panel-items"
                                tabIndex={inventoryTab === "items" ? 0 : -1}
                                onKeyDown={handleHorizontalTabKeyDown}
                                onClick={() => setInventoryTab("items")}
                            >
                                <GameArtIcon kind="supply" size={19} /> Items
                            </button>

                            <button
                                type="button"
                                id="inventory-tab-tile-cards"
                                role="tab"
                                className={inventoryTab === "tileCards" ? "active" : ""}
                                aria-selected={inventoryTab === "tileCards"}
                                aria-controls="inventory-panel-tile-cards"
                                tabIndex={inventoryTab === "tileCards" ? 0 : -1}
                                onKeyDown={handleHorizontalTabKeyDown}
                                onClick={() => setInventoryTab("tileCards")}
                            >
                                <GameArtIcon kind="cardHall" size={19} /> Chronicle Showdown
                            </button>
                        </div>
                    </div>

                    {inventoryTab === "items" && (
                        <section
                            id="inventory-panel-items"
                            role="tabpanel"
                            aria-labelledby="inventory-tab-items"
                        >
                            <div className="inventory-category-bar" role="tablist" aria-label="Backpack categories">
                                <button
                                    type="button"
                                    id="inventory-category-all"
                                    role="tab"
                                    aria-selected={categoryFilter === "all"}
                                    aria-controls="inventory-backpack-panel"
                                    tabIndex={categoryFilter === "all" ? 0 : -1}
                                    className={categoryFilter === "all" ? "active" : ""}
                                    onKeyDown={handleHorizontalTabKeyDown}
                                    onClick={() => { setCategoryFilter("all"); setSlotFilter(null); }}
                                >
                                    All <span className="cat-count">{categoryCounts.all ?? 0}</span>
                                </button>
                                {ITEM_CATEGORY_ORDER.map((category) => {
                                    const count = categoryCounts[category] ?? 0;
                                    const meta = ITEM_CATEGORY_META[category];
                                    return (
                                        <button
                                            key={category}
                                            type="button"
                                            id={`inventory-category-${category}`}
                                            role="tab"
                                            aria-selected={categoryFilter === category}
                                            aria-controls="inventory-backpack-panel"
                                            tabIndex={categoryFilter === category ? 0 : -1}
                                            className={`${categoryFilter === category ? "active" : ""}${count === 0 ? " is-empty" : ""}`}
                                            onKeyDown={handleHorizontalTabKeyDown}
                                            onClick={() => { setCategoryFilter(category); setSlotFilter(null); }}
                                            title={meta.label}
                                        >
                                            <span className="cat-icon" aria-hidden="true"><GameArtIcon kind={ITEM_CATEGORY_ART[category]} size={19} /></span>
                                            {meta.label}
                                            <span className="cat-count">{count}</span>
                                        </button>
                                    );
                                })}
                            </div>

                            <div
                                id="inventory-backpack-panel"
                                role="tabpanel"
                                aria-labelledby={`inventory-category-${categoryFilter}`}
                            >
                            <div className="inventory-search-row">
                                <input
                                    type="search"
                                    value={itemSearch}
                                    onChange={(event) => setItemSearch(event.target.value)}
                                    placeholder="Search items by name…"
                                    aria-label="Search backpack items by name"
                                />
                                {itemSearch && (
                                    <button type="button" className="inventory-search-clear" onClick={() => setItemSearch("")} aria-label="Clear search">✕</button>
                                )}
                            </div>

                            {slotFilter && (
                                <div className="slot-filter-bar">
                                    <span>Showing <strong>{equipmentSlotLabel(slotFilter)}</strong> items</span>
                                    <button type="button" onClick={() => setSlotFilter(null)}>✕ Clear</button>
                                </div>
                            )}
                            {visibleBackpackStacks.length === 0 ? (
                                <p className="inventory-empty">{backpackEmptyMessage}</p>
                            ) : (
                                <div className="backpack-grid">
                                    {visibleBackpackStacks.map(({ entry, item, count, stackKey, itemType, itemSummary }) => {
                                        const itemName = item?.name ?? entry;
                                        const rarity = item?.rarity ?? "common";
                                        const academyStarterTarget = academyInventoryStep
                                            && Boolean(item)
                                            && ACADEMY_STARTER_GEAR_IDS.some((id) => id === item?.id);
                                        return (
                                        <button
                                            type="button"
                                            className={`backpack-item ${item ? `rarity-${item.rarity}` : "rarity-common"}${academyStarterTarget ? " academy-click-target" : ""}`}
                                            data-academy-hint={academyStarterTarget ? "Next · select gear" : undefined}
                                            data-academy-autoscroll={academyStarterTarget && stackKey === academyAutoScrollStackKey ? "true" : undefined}
                                            key={stackKey}
                                            onClick={() => {
                                                setSelectedInventoryItem({
                                                    entry,
                                                    item,
                                                    count,
                                                    source: "backpack",
                                                });
                                            }}
                                            aria-label={`Inspect ${itemName}`}
                                        >
                                            <div className="backpack-item-art">
                                                <span className="backpack-item-rarity">{rarity}</span>
                                                {item?.image ? (
                                                    // Deferred like the shop grid: the backpack is an
                                                    // unbounded list and the catalog art is 512px for a
                                                    // thumbnail-sized cell. The equipped-slot images above
                                                    // stay eager — there are eight and they are on screen.
                                                    <img
                                                        src={item.image}
                                                        alt={item.name}
                                                        loading="lazy"
                                                        decoding="async"
                                                        onError={(e) => { e.currentTarget.style.display = "none"; }}
                                                    />
                                                ) : (
                                                    <span className="backpack-item-initials">{itemInitials(itemName)}</span>
                                                )}
                                                {count > 1 && <span className="stack-count">×{count}</span>}
                                            </div>

                                            <span className="backpack-item-copy">
                                                <span className="backpack-item-type">{itemType}</span>
                                                <strong>{itemName}</strong>
                                                <span className="backpack-item-summary">{itemSummary}</span>
                                            </span>

                                            <span className="backpack-item-action" aria-hidden="true">
                                                Inspect details <span>›</span>
                                            </span>
                                        </button>
                                        );
                                    })}
                                </div>
                            )}
                            </div>
                        </section>
                    )}

                    {inventoryTab === "tileCards" && (
                        <section
                            id="inventory-panel-tile-cards"
                            role="tabpanel"
                            aria-labelledby="inventory-tab-tile-cards"
                        >
                            <p className="tile-card-collection-summary">
                                Collection: <strong>{character.tileCards.length}</strong> total cards |{" "}
                                <strong>{tileCardStacks.length}</strong> unique cards
                            </p>

                            {tileCardStacks.length === 0 ? (
                                <p className="inventory-empty">
                                    No Shinobi Chronicle Showdown cards yet. Open card packs in the Card Hall.
                                </p>
                            ) : (
                                <div className="tile-card-inventory-grid">
                                    {tileCardStacks.map(({ id, card, count }) => (
                                        <button
                                            key={id}
                                            type="button"
                                            className={`tile-card-inventory-card rarity-${card?.rarity ?? "common"}`}
                                            onClick={() => {
                                                if (card) {
                                                    setSelectedTileCard({ card, count });
                                                }
                                            }}
                                        >
                                            <div className="tile-card-inventory-art">
                                                {card?.image && !brokenCardArt.has(card.image) ? (
                                                    <img src={card.image} alt={card.name} loading="lazy" decoding="async" onError={() => {
                                                        const src = card?.image ?? "";
                                                        setBrokenCardArt((prev) => prev.has(src) ? prev : new Set(prev).add(src));
                                                    }} />
                                                ) : (
                                                    <GameArtIcon kind="cardHall" size={34} />
                                                )}
                                            </div>

                                            <strong>{card?.name ?? id}</strong>

                                            <div className="tile-card-mini-stats">
                                                <span>{chronicleInventorySummary(card?.id ?? "")}</span>
                                                <span>{card?.element ?? "Unknown"}</span>
                                            </div>

                                            <small>{card?.rarity ?? "missing card"}</small>

                                            {count > 1 && (
                                                <span className="tile-card-count">x{count}</span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {selectedTileCard && (() => {
                                const clash = getChronicleCard(selectedTileCard.card.id);
                                // Retired cards are still owned but have no catalog
                                // entry, so there is no frame to enlarge — those keep
                                // the plain summary box.
                                return clash ? (
                                    <ChronicleCardInspector
                                        card={{ ...clash, image: selectedTileCard.card.image }}
                                        onClose={() => setSelectedTileCard(null)}
                                        meta={`Owned ×${selectedTileCard.count}`}
                                    />
                                ) : (
                                    <div className="summary-box tile-card-selected-detail">
                                        <CloseButton
                                            className="item-popup-close"
                                            onClick={() => setSelectedTileCard(null)}
                                            title="Close card details"
                                            label="Close card details"
                                        />
                                        <strong>{selectedTileCard.card.name}</strong>
                                        <p className="hint">
                                            {selectedTileCard.card.rarity} retired card | Owned x
                                            {selectedTileCard.count}
                                            <br />
                                            This card is not part of the current Chronicle catalog.
                                        </p>
                                    </div>
                                );
                            })()}
                        </section>
                    )}
                </section>
            </div>

            {selected && (
                <Modal
                    open
                    onClose={() => setSelectedInventoryItem(null)}
                    size="lg"
                    bare
                    ariaLabel={`${selectedGameItem?.name ?? selected.entry} item details`}
                    className="item-popup-modal"
                >
                    <div className="item-popup-card">
                        <CloseButton
                            className="item-popup-close"
                            onClick={() => setSelectedInventoryItem(null)}
                            label="Close item details"
                        />

                        {selectedQuest ? <div className="item-popup-top">
                            <div className="item-popup-art-box"><img src={selectedQuest.image} alt={selectedQuest.name} /></div>
                            <div className="item-popup-main">
                                <h2>{selectedQuest.name}</h2>
                                <p>Quest {selectedQuest.kind} · Owned ×{selected.count}</p>
                                <p>{selectedQuest.description}</p>
                            </div>
                        </div> : <>
                        <div className="item-popup-top">
                            <div className="item-popup-art-box">
                                {selectedGameItem?.image ? (
                                    <img src={selectedGameItem.image} alt={selectedGameItem.name} onError={(e) => { e.currentTarget.style.display = "none"; }} />
                                ) : (
                                    <span>{itemInitials(selectedGameItem?.name ?? selected.entry)}</span>
                                )}
                            </div>

                            <div className="item-popup-main">
                                <div className="item-popup-title-row">
                                    <h2>{selectedGameItem?.name ?? selected.entry}</h2>

                                    {selectedGameItem && (
                                        <span className={`item-popup-rarity rarity-${selectedGameItem.rarity}`}>
                                            {selectedGameItem.rarity.toUpperCase()}
                                        </span>
                                    )}
                                </div>

                                <p className="item-popup-updated">
                                    Inventory Count: {selected.count} &nbsp; Source: {selected.source === "equipped" ? "Equipped" : "Backpack"}
                                </p>

                                <p className="item-popup-description">
                                    {selectedGameItem
                                        ? selectedGameItem.description
                                        : selected.entry === "Soldier Pill"
                                            ? "A stamina pill that restores 25 stamina."
                                            : selected.entry === "Chakra Pill"
                                                ? "A chakra pill that restores 25 chakra."
                                                : "A general inventory item."}
                                </p>
                                {selected.source === "backpack" && <div className="item-popup-stores-note">
                                    <button type="button" onClick={() => void checkExchangeEligibility()} disabled={checkingExchange}>Check Exchange eligibility</button>
                                    {exchangeEligibility?.selection === selected && <p role="status">{exchangeEligibility.message}</p>}
                                </div>}

                                {selectedStoresSignpost && (
                                    <p className="item-popup-stores-note">{selectedStoresSignpost.line}</p>
                                )}

                                {selectedGameItem ? (
                                    <>
                                        <div className="item-popup-detail-grid">
                                            <p><strong>Type:</strong> {selectedPresentation?.category}</p>
                                            <p><strong>Use:</strong> {selectedPresentation?.use}</p>
                                            {selectedPresentation?.showPlayerSlot && <p><strong>Slot:</strong> {equipmentSlotLabel(equipSlotForItem(selectedGameItem))}</p>}
                                            {selectedPresentation?.showPlayerSlot && <p><strong>Level:</strong> {effectiveItemLevelReq(selectedGameItem)}+</p>}
                                            {selectedActionCost > 0 && <p><strong>Action Cost:</strong> {selectedActionCost} AP</p>}
                                            {(selectedGameItem.weaponRange ?? 0) > 0 && <p><strong>Range:</strong> {selectedGameItem.weaponRange}</p>}
                                            {selectedGameItem.weaponEp != null && <p><strong>Damage:</strong> {selectedGameItem.weaponEp} EP</p>}
                                            {selectedGameItem.weaponCooldown != null && selectedGameItem.weaponCooldown > 0 && <p><strong>Cooldown:</strong> {selectedGameItem.weaponCooldown} rounds</p>}
                                            {selectedGameItem.restoreChakra != null && <p><strong>Restores:</strong> {selectedGameItem.restoreChakra} chakra</p>}
                                            {selectedGameItem.restoreStamina != null && <p><strong>Restores:</strong> {selectedGameItem.restoreStamina} stamina</p>}
                                            {selectedGatheringTool && <p><strong>Durability:</strong> {selectedGatheringTool.durability === null ? 'Permanent · never breaks' : `${gatheringToolRemaining(character, selectedGatheringTool.id)} / ${selectedGatheringTool.durability} uses remaining`}</p>}
                                            {selectedGameItem.cost > 0 && (selectedMarketplaceScroll || selectedGatheringTool?.durability === null
                                                ? <p><strong>Marketplace price:</strong> {selectedGameItem.cost} Fate Shards</p>
                                                : <p><strong>Value:</strong> {selectedGameItem.cost} ryo</p>)}
                                            {selectedSellValue > 0 && <p><strong>Sell Value:</strong> {selectedSellValue} ryo</p>}
                                            {selectedGameItem.weaponEffect && (
                                                <p>
                                                    <strong>{selectedPresentation?.effectLabel}:</strong> {selectedGameItem.weaponEffect}
                                                    {["hand", "thrown"].includes(equipSlotForItem(selectedGameItem))
                                                        ? ` ${weaponEffectDisplayValue(selectedGameItem.weaponEffect, selectedGameItem.weaponEffectValue, selectedGameItem)}`
                                                        : selectedGameItem.weaponEffectValue != null ? ` ${weaponTagCombatPercent(selectedGameItem.weaponEffect, selectedGameItem.weaponEffectValue)}%` : ""}
                                                </p>
                                            )}
                                            {selectedGameItem.weaponEffectTarget === "both" && <p><strong>Target:</strong> both combatants</p>}
                                        </div>
                                        {selectedGameItem.weaponTags && selectedGameItem.weaponTags.length > 0 && (
                                            <div className="item-popup-effect-box">
                                                <h4>Weapon Traits</h4>
                                                <div className="item-popup-effect-grid">
                                                    {selectedGameItem.weaponTags.map((t, i) => (
                                                        <p key={i}><strong>{t.name}</strong> {weaponEffectDisplayValue(t.name, t.percent, selectedGameItem)}</p>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {selectedGameItem.flavorText && (
                                            <p className="item-popup-description item-popup-flavor">
                                                "{selectedGameItem.flavorText}"
                                            </p>
                                        )}

                                        {selectedPetFoodXp && (
                                            <div className="item-popup-effect-box">
                                                <h4>Pet Training</h4>
                                                <div className="item-popup-effect-grid">
                                                    <p><strong>Reward:</strong> +{selectedPetFoodXp} pet XP</p>
                                                    <p><strong>Consumed:</strong> after feeding</p>
                                                </div>
                                            </div>
                                        )}

                                        {selectedHasPassiveEffects && (
                                            <div className="item-popup-effect-box">
                                                <h4>While Equipped</h4>
                                                <div className="item-popup-effect-grid">
                                                    {selectedGameItem.armorQuality && (
                                                        <p><strong>Damage Reduction:</strong> {Math.round(armorReductionForItem(selectedGameItem) * 1000) / 10}%</p>
                                                    )}
                                                    {selectedPassiveBonuses.map((bonus) => (
                                                        <p key={bonus.stat}><strong>{bonus.stat}:</strong> {formatItemBonus(bonus.stat, bonus.value)}</p>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="item-popup-detail-grid">
                                        <p><strong>Type:</strong> Field Consumable</p>
                                        <p><strong>Use:</strong> From backpack</p>
                                        <p><strong>Restores:</strong> {selected.entry === "Chakra Pill" ? "25 chakra" : selected.entry === "Soldier Pill" ? "25 stamina" : "Varies by item"}</p>
                                    </div>
                                )}

                                {salePending && (
                                    <p id="inventory-sale-pending" className="hint" role="status">
                                        Selling {salePending.quantity} × {salePending.name}… You can close these details while the sale completes.
                                    </p>
                                )}
                                {saleNotice}

                                <div className="item-popup-actions">
                                    {selectedMarketplaceScroll && setScreen && selected.source === "backpack" && (
                                        <button type="button" className="item-action-primary"
                                            onClick={() => { setSelectedInventoryItem(null); openMarketplaceScroll(selectedGameItem?.id === VILLAGE_TRANSFER_SCROLL_ID ? "village" : "profession", setScreen); }}>
                                            Use scroll at Grand Marketplace
                                        </button>
                                    )}
                                    {selectedStoresSignpost && setScreen && selected.source === "backpack" && (
                                        <button
                                            type="button"
                                            className="item-action-secondary"
                                            onClick={() => { setSelectedInventoryItem(null); setScreen(selectedStoresSignpost.screen); }}
                                        >
                                            {selectedStoresSignpost.actionLabel}
                                        </button>
                                    )}

                                    {selectedGameItem?.id === LEGENDARY_WAR_CRATE_ID && selected.source === "backpack" && (
                                        <button
                                            type="button"
                                            className="item-action-primary"
                                            disabled={openingWarCrate}
                                            onClick={() => void consumeItem(selected.entry)}
                                        >
                                            {openingWarCrate ? "Opening…" : "Open crate"}
                                        </button>
                                    )}

                                    {selectedGameItem?.id === HOLLOW_BEAST_CACHE_ID && selected.source === "backpack" && (
                                        <button
                                            type="button"
                                            className="item-action-primary"
                                            disabled={openingHollowBeastCache}
                                            onClick={() => void consumeItem(selected.entry)}
                                        >
                                            {openingHollowBeastCache ? "Opening…" : "Open cache"}
                                        </button>
                                    )}

                                    {selectedGameItem && selectedEquippable && selected.source === "backpack" && selectedGameItem.id !== LEGENDARY_WAR_CRATE_ID && (
                                        <button
                                            type="button"
                                            className={`item-action-primary${academyInventoryStep && ACADEMY_STARTER_GEAR_IDS.some((id) => id === selectedGameItem.id) ? " academy-click-target" : ""}`}
                                            data-academy-hint={academyInventoryStep && ACADEMY_STARTER_GEAR_IDS.some((id) => id === selectedGameItem.id) ? "Next · equip gear" : undefined}
                                            disabled={selectedGatheringTool ? toolBusy || gatheringToolRemaining(character, selectedGatheringTool.id) === 0 : !!selectedEquipBlock || undefined}
                                            onClick={() => equipItem(selectedGameItem)}
                                        >
                                            {selectedEquipBlock ?? `Equip to ${equipmentSlotLabel(equipSlotForItem(selectedGameItem))}`}
                                        </button>
                                    )}

                                    {selectedGameItem && selected.source === "equipped" && selected.equipmentSlot && (
                                        <button
                                            type="button"
                                            className="item-action-secondary"
                                            disabled={selectedGatheringTool ? toolBusy : undefined}
                                            onClick={() => unequipItem(selected.equipmentSlot!)}
                                        >
                                            Unequip
                                        </button>
                                    )}

                                    {selectedGameItem
                                        && normalizeEquipmentSlot(selectedGameItem.slot) === "hand"
                                        && !isGloveItem(selectedGameItem)
                                        && (selectedGameItem.rarity === "legendary" || selectedGameItem.rarity === "mythic") && (
                                        <>
                                            {(() => {
                                                const weaponId = selectedGameItem.id;
                                                const currentElement = character.weaponElements?.[weaponId];
                                                const coreCount = countItem(character, ELEMENTAL_CORE_ID);
                                                const awakenedElements = getCharacterElements(character);
                                                if (attunePickFor === weaponId) {
                                                    return (
                                                        <div className="attune-picker">
                                                            <small>Choose an awakened element. This spends 1 Elemental Core.</small>
                                                            <div className="attune-picker-actions">
                                                                {awakenedElements.map((element) => (
                                                                    <button
                                                                        key={element}
                                                                        type="button"
                                                                        disabled={attuneBusy}
                                                                        onClick={() => void applyElementalCore(weaponId, element)}
                                                                    >
                                                                        {element}
                                                                    </button>
                                                                ))}
                                                                <button
                                                                    type="button"
                                                                    className="item-action-ghost"
                                                                    disabled={attuneBusy}
                                                                    onClick={() => { setAttunePickFor(null); setAttuneMsg(""); }}
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                // Shown under the button, not only in a tooltip a phone never shows.
                                                const attuneBlocked = awakenedElements.length === 0
                                                    ? "Awaken an element at the Awakening Stone first."
                                                    : coreCount < 1
                                                        ? "Forge an Elemental Core at the Crafter to attune this weapon."
                                                        : "";
                                                return (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="item-action-secondary"
                                                            disabled={!!attuneBlocked || attuneBusy}
                                                            title={attuneBlocked || "Attune this weapon to one of your awakened elements."}
                                                            onClick={() => { setAttuneMsg(""); setAttunePickFor(weaponId); }}
                                                        >
                                                            {currentElement
                                                                ? `Re-attune (currently ${currentElement}) · 1 Core`
                                                                : `Attune with Elemental Core · ${coreCount} owned`}
                                                        </button>
                                                        {attuneBlocked && !attuneMsg && <small className="attune-message">{attuneBlocked}</small>}
                                                    </>
                                                );
                                            })()}
                                            {attuneMsg && <small className="attune-message">{attuneMsg}</small>}
                                        </>
                                    )}

                                    {!selectedGameItem && selected.source === "backpack" && (
                                        <button
                                            type="button"
                                            className="item-action-primary"
                                            onClick={() => void consumeItem(selected.entry)}
                                        >
                                            {selected.entry === "Soldier Pill" || selected.entry === "Chakra Pill" ? "Use" : "Inspect"}
                                        </button>
                                    )}

                                    {selectedGameItem && selectedSellValue > 0 && !equippedConsumableSelected && (
                                        <button
                                            type="button"
                                            className="item-action-secondary"
                                            disabled={!!salePending}
                                            aria-busy={!!salePending}
                                            aria-describedby={salePending ? "inventory-sale-pending" : selectedSaleError ? "inventory-sale-error" : undefined}
                                            onClick={() => {
                                                if (singleSaleNeedsArm && namedSaleArmed !== saleArmKey) { setNamedSaleArmed(saleArmKey); return; }
                                                setNamedSaleArmed(null);
                                                void sellSelectedItem(1);
                                            }}
                                        >
                                            {singleSaleNeedsArm && namedSaleArmed === saleArmKey
                                                ? singleSaleArmedLabel
                                                : `Sell for ${selectedSellValue} ryo`}
                                        </button>
                                    )}

                                    {selectedGameItem && selected.source === "backpack" && selected.count > 1 && selectedSellValue > 0 && (
                                        <button
                                            type="button"
                                            className="item-action-secondary"
                                            disabled={!!salePending}
                                            aria-busy={!!salePending}
                                            aria-describedby={salePending ? "inventory-sale-pending" : selectedSaleError ? "inventory-sale-error" : undefined}
                                            onClick={() => {
                                                if (namedSaleArmed !== sellAllArmKey) { setNamedSaleArmed(sellAllArmKey); return; }
                                                setNamedSaleArmed(null);
                                                void sellSelectedItem(selected.count);
                                            }}
                                        >
                                            {namedSaleArmed === sellAllArmKey
                                                ? `Confirm: sell all ${selected.count} for ${selectedSellValue * selected.count} ryo`
                                                : `Sell all x${selected.count} for ${selectedSellValue * selected.count} ryo`}
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        className="item-action-ghost"
                                        onClick={() => setSelectedInventoryItem(null)}
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                        </>}
                    </div>
                </Modal>
            )}
        </>
    );
}

