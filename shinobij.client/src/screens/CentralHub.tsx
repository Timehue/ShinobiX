import { jutsuArtSrc } from "../lib/jutsu-art";
import { GameLettering } from "../components/GameLettering";
import { BannerRewards } from "../components/BannerRewards";
import { FIRST_PACT_MIN_LEVEL } from "../../../shared/first-pact-entry";
import { TrailInvite } from "../components/TrailInvite";
import { useActivitySection, useActivitySectionRequests } from "../lib/use-activity-section";
import "../styles/jutsu-frames.css";
import { HOLLOW_GATE_KEY_DUNGEON_KEY_COST, HOLLOW_GATE_KEY_FATE_SHARD_COST } from "../lib/hollow-gate-prices";
/* eslint-disable react-hooks/purity */
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { usePublicBloodlines } from "../lib/use-public-bloodlines";
import { serverNow } from "../lib/server-clock";
import { NAMED_ITEM_LEVEL_REQ } from "../../../shared/item-level-gate";
import { isStepItemId } from "../../../shared/gear-steps";
import { BLOODLINE_FORGE_COSTS } from "../../../shared/bloodline-forge-costs";
import {
    canPayNamedForge,
    NAMED_FORGE_FATE_SHARD_COST,
    namedForgeFateShardTotal,
} from "../../../shared/named-forge-economy";
import type { CSSProperties, Dispatch, ReactElement, SetStateAction } from "react";
import "../styles/central-skin.css";
import "../styles/central-hub-forge.css";
import { CraftIngredientChecklist } from "../components/CraftIngredientChecklist";
import { craftChecklistRows, type CraftChecklistRow } from "../lib/craft-ingredient-checklist";
// Compact local location and material glyphs shared with the rest of the game.
import {
    GiCrossedSwords, GiDragonHead, GiBookshelf,
    GiCrystalBall, GiBlacksmith, GiDungeonGate, GiScrollUnfurled,
    GiTempleGate, GiSparkles, GiStoneStack, GiFlame, GiBreastplate,
    // Craft-material + recipe glyphs (forge tab).
    GiSwapBag, GiAnimalHide, GiFeather, GiFangs, GiHornInternal, GiMeat, GiSnowflake1,
    GiClawSlashes, GiWolfHead, GiFishScales, GiSpikedDragonHead, GiCrystalGrowth,
    GiSpinalCoil, GiGems, GiCrystalCluster, GiHood,
} from "../components/icons/LightweightGameIcons";
import { ELEMENTAL_DUNGEONS, dungeonKeysFor, totalDungeonKeys } from "../../../shared/elemental-dungeons";
import type { IconType } from "../components/icons/LightweightGameIcons";
// Currency/material rewards reuse the game's own emblem set so they match the HUD.
import { GameIcon, ShinobiCurrencyIcon } from "../components/icons/GameIcon";
import { GameArtIcon } from "../components/GameArtIcon";
import { ElementSigil } from "../components/icons/ElementSigil";
import centralCommandHero from "../assets/menu/capital-gate.webp";
import arenaDistrictArt from "../assets/central/destinations/arena-district.webp";
import councilHallArt from "../assets/central/destinations/council-hall.webp";
import grandMarketplaceArt from "../assets/central/destinations/grand-marketplace.webp";
import hunterGuildArt from "../assets/central/destinations/shinobi-outpost.webp";
import hallOfLegendsArt from "../assets/central/destinations/hall-of-legends.webp";
import ancientArchivesArt from "../assets/central/destinations/ancient-archives.webp";
import awakeningStoneArt from "../assets/central/destinations/awakening-stone.webp";
import crafterForgeArt from "../assets/central/destinations/crafter.webp";
import petColosseumArt from "../assets/central/destinations/pet-colosseum.webp";
import relicDungeonArt from "../assets/central/destinations/relic-dungeons.webp";
import celestialTowerArt from "../assets/central/destinations/celestial-tower.webp";
import firstPactArt from "../assets/menu/campaign-court.webp";
import towerClimbArt from "../assets/towers/endless-tower-hero.webp";
import echoesArt from "../assets/menu/campaign-echoes.webp";
import { weeklyBossCardFallback, weeklyBossFigure } from "../lib/weekly-boss-art";
// Inline glyph style for section headers — sized to the heading text, nudged onto the baseline.
const HDR_ICON = { verticalAlign: "-0.12em", marginRight: "0.35rem" } as const;
// Small inline glyph for currency/cost lines.
const COST_ICON = { verticalAlign: "-2px", marginRight: "3px" } as const;
import { visiblePoll } from "../lib/poll";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { CreatorAi } from "../types/creator-ai";
import type { ArmorQuality, EquipmentSlot, GameItem, ReviewBloodline, SavedBloodline } from "../types/combat";
import type { Rank, Screen } from "../types/core";
import { AWAKENING_ELEMENTS, AWAKENING_FREE_LV20_ID, AWAKENING_FREE_LV2_ID, AWAKENING_PAID_BOTH_ID, AWAKENING_PAID_SINGLE_ID, DAILY_MISSION_LIMIT, DUNGEON_LEGENDARY_FRAGMENT_ID, DUNGEON_LEGENDARY_RELIC_ID, ELEMENTAL_CORE_ID, ELEMENTAL_SHARD_ID, ELEMENTAL_SHARDS_PER_CORE, HOLLOW_GATE_KEY_ID, VEIL_OF_THE_HOLLOW_ID, WARFORGED_RELIC_ID, WEEKLY_BOSS_CORE_ID, COMBAT_RESOURCES_V2 } from "../constants/game";
import { PET_PVE_DURABILITY, petConsumables, petPveGear } from "../data/pet-config";
import { armorReductionForItem, armorReductionForQuality, consumableHoldCap, equipmentSlotLabel, normalizeEquipmentSlot } from "../lib/equipment";
import { craftDungeonEvents } from "../data/vn-events";
import { dungeonElementForEvent } from "../data/elemental-dungeon-events";
import { getCharacterElements } from "../lib/elements";
import { getAllItems, resolveItemArtwork } from "../lib/items";
import { countItem, unifiedItemStacks } from "../lib/inventory";
import { publishSharedImage, readImageFile } from "../lib/shared-images";
import { starterSavedBloodlines } from "../data/jutsu";
import { WEAPON_POISON_TAG_CAP } from "../lib/tags";
import { WEAPON_DRAIN_TICK_SOLO, WEAPON_DRAIN_TICK_SPLIT, WEAPON_FLAT_TAG_SOLO, WEAPON_FLAT_TAG_SPLIT, namedRollTagValue, weaponEffectDisplayValue } from "../lib/weapon-effect-display";
import { weeklyBossSchedule } from "../lib/weekly-boss";
import {
    type CreatorEvent
} from "../App";
import { sharedWeeklyBossAiIdCache } from "../lib/world-state";
import { type VillageWarRecord } from "../lib/world-state";
import { SceneAmbience } from "../components/SceneAmbience";
import { SceneCritters } from "../components/SceneCritters";
import { DayNightSky } from "../components/DayNightSky";
import { NextGoalPin } from "../components/NextGoalPin";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { forgeServer, hasPendingForgeCraft, hasPendingNamedForgeRoll, rollNamedForgeServer, type NamedRollResult } from "../lib/craft-api";
import { forgeHollowGateKeyServer } from "../lib/hollow-gate-forge-api";
import { gameToast } from "../components/GameToast";
import { gameConfirm } from "../components/GameAlert";
import { effectiveItemLevelReq } from "../../../shared/item-level-gate";
import { VILLAGE_SUPPLY_GOODS } from "../../../shared/gathering-materials";
import { namedForgeIngredients, namedForgeShortfall } from '../../../shared/named-forge-materials';
import { CRAFT_MATERIAL_NAMES, SUPPLY_CRAFT_RECIPES, gearCraftIngredients, planCraftIngredients, craftIngredientProgress, type CraftMaterialSelection } from '../../../shared/crafting-recipes';
import { CraftMaterialPicker, type CraftPickerRecipe } from '../components/CraftMaterialPicker';
import { gearCraftRyo, supplyCraftRyo } from '../../../shared/craft-fees';
import { Modal } from "../components/ui/Modal";
import { NamedForgeRevealModal, type NamedForgeAnimation } from "../components/NamedForgeRevealModal";
import {
    NAMED_WEAPON_EP_VALUES, NAMED_WEAPON_RANGES, NAMED_WEAPON_OFFENSE,
    NAMED_WEAPON_TAGS, NAMED_WEAPON_TAG_STRENGTH, NAMED_WEAPON_WOUND_STRENGTH, NAMED_WEAPON_TAG_COUNTS,
    NAMED_WEAPON_TAG_APPEARANCE_PERCENT, NAMED_ARMOR_QUALITIES, NAMED_ARMOR_STATS,
    NAMED_GAUNTLET_OFFENSE, NAMED_ARMOR_SPECIALS, namedForgeUniformPercent,
} from "../../../shared/named-forge-roll";
import { AWAKENING_REROLL_COST, awakeningFreeRollOddsText, awakeningRerollOddsText } from "../../../shared/awakening-roll";
import { rollAwakeningServer } from "../lib/awakening-api";
import { purchaseBloodlineForge } from "../lib/bloodline-forge";
import { bloodlineTagPercentChoices, jutsuCountForRank, pointBudgetForRank } from "../lib/jutsu-points";
import { CentralAwakeningCinematic } from "../components/CentralAwakeningCinematic";
import { BloodlineAwakeningCinematic, type BloodlineRitualRank } from "../components/BloodlineAwakeningCinematic";
import { playGameSfx, primeGameAudio } from "../lib/game-audio";
import { primeCentralAwakeningArtwork } from "../lib/central-awakening-artwork";
import { IMAGE_GUARD_ATTRIBUTE } from "../lib/imageErrorGuard";
import { dailyMissionsCompleted } from "../lib/character-progress";


// Fantasy glyph per craft material — gives the forge's material list real
// imagery instead of plain rows, with the catalog rarity as its accent colour.
const MATERIAL_ICON: Record<string, IconType> = {
    "hunt-torn-hide": GiAnimalHide,
    "hunt-wild-feather": GiFeather,
    "hunt-small-fang": GiFangs,
    "hunt-cracked-horn": GiHornInternal,
    "hunt-beast-meat": GiMeat,
    "hunt-frost-pelt": GiSnowflake1,
    "hunt-shadow-claw": GiClawSlashes,
    "hunt-wolf-fang": GiWolfHead,
    "hunt-ash-scale": GiFishScales,
    "hunt-ember-scale": GiSpikedDragonHead,
    "hunt-shadow-pelt": GiAnimalHide,
    "hunt-ancient-beast-core": GiCrystalGrowth,
    "hunt-titan-bone": GiSpinalCoil,
    "hunt-legendary-material": GiGems,
    [WEEKLY_BOSS_CORE_ID]: GiCrystalCluster,
    [DUNGEON_LEGENDARY_RELIC_ID]: GiDragonHead,
    [WARFORGED_RELIC_ID]: GiCrossedSwords,
    [VEIL_OF_THE_HOLLOW_ID]: GiHood,
};

// The server's reroll prices (api/awakening/_roll.ts reads the same table).
const { single: ONE_COST, both: BOTH_COST } = AWAKENING_REROLL_COST;

const BLOODLINE_AWAKENING_TIERS = [
    { rank: "B Rank", rankMark: "B", className: "rank-b", materialKey: "boneCharms", materialName: "Bone Charms", currencyIcon: "bone", artwork: "/assets/awakening-bone-altar-v1.webp" },
    { rank: "A Rank", rankMark: "A", className: "rank-a", materialKey: "auraStones", materialName: "Aura Stones", currencyIcon: "crystal", artwork: "/assets/awakening-aura-altar-v1.webp" },
    { rank: "S Rank", rankMark: "S", className: "rank-s", materialKey: "mythicSeals", materialName: "Mythic Seals", currencyIcon: "sigil", artwork: "/assets/awakening-mythic-altar-v1.webp" },
] as const;

export function CentralHub({
    character,
    updateCharacter,
    setScreen,
    savedBloodlines,
    triggeredEvents,
    setTriggeredEvents,
    onStartDungeon,
    onOpenBloodlineMaker,
    onVersionedCharacter,
    onServerVersion,
    creatorItems,
    setCreatorItems,
    playableAis,
    sharedImages = {},
    openAwakeningOnMount = false,
    onAwakeningRequestHandled,
}: {
    character: Character;
    updateCharacter: (character: Character) => void;
    setScreen: (screen: Screen) => void;
    savedBloodlines: SavedBloodline[];
    triggeredEvents: string[];
    setTriggeredEvents: React.Dispatch<React.SetStateAction<string[]>>;
    onStartDungeon: (event: CreatorEvent, relayCode?: string) => void;
    onOpenBloodlineMaker: (rank: Rank, element?: string) => void;
    onVersionedCharacter?: VersionedCharacterCommit;
    onServerVersion?: (version?: number) => void;
    creatorItems: GameItem[];
    setCreatorItems: Dispatch<SetStateAction<GameItem[]>>;
    playableAis: CreatorAi[];
    sharedImages?: Record<string, string>;
    openAwakeningOnMount?: boolean;
    onAwakeningRequestHandled?: () => void;
}) {
    const commitServerCharacter = (nextCharacter: Character, version: unknown): boolean => {
        if (onVersionedCharacter) return onVersionedCharacter(nextCharacter, version);
        onServerVersion?.(typeof version === "number" ? version : undefined);
        updateCharacter(nextCharacter);
        return true;
    };
    const [centralLog, setCentralLog] = useState(
        "Welcome to Central, the neutral heart of the shinobi world."
    );
    const [showArchives, setShowArchives] = useState(false);
    const publicPlayerBloodlines = usePublicBloodlines(showArchives, character.name);
    const initialPanel = useActivitySection("centralHub.initialPanel", ["crafter", "awakening"], "closed");
    const [showAwakening, setShowAwakening] = useState(initialPanel === "awakening");
    const [awakeningMsg, setAwakeningMsg] = useState("");
    // With two elements, "Reroll element" first asks which one the stone replaces.
    const [rerollPickOpen, setRerollPickOpen] = useState(false);
    const awakeningOpen = showAwakening || openAwakeningOnMount;
    const closeAwakening = () => {
        setRerollPickOpen(false);
        setShowAwakening(false);
        onAwakeningRequestHandled?.();
    };
    const [awakeningCinematic, setAwakeningCinematic] = useState<{
        elements: string[];
        mode: "awakening" | "reroll";
    } | null>(null);
    const [showCelestialPanel, setShowCelestialPanel] = useState(false);
    const [showDungeonPanel, setShowDungeonPanel] = useState(false);
    const [relayCode, setRelayCode] = useState('');
    const [showCrafter, setShowCrafter] = useState(initialPanel === "crafter");
    const selectRequestedPanel = useCallback((panel: "crafter" | "awakening") => {
        if (panel === "awakening") {
            setAwakeningMsg("");
            setShowAwakening(true);
        } else {
            setShowCrafter(true);
        }
    }, []);
    useActivitySectionRequests("centralHub.initialPanel", ["crafter", "awakening"], selectRequestedPanel);
    const [crafterTab, setCrafterTab] = useState<"supplies" | "weapons" | "armor">("supplies");
    // Batch-craft size for the Supplies tab — craft up to this many per click,
    // with every listed ingredient scaled by the same factor.
    const [craftQty, setCraftQty] = useState(1);
    const [elementalCoreBusy, setElementalCoreBusy] = useState(false);
    const [craftBusy, setCraftBusy] = useState(false);
    const [pendingCraft, setPendingCraft] = useState<(CraftPickerRecipe & { opener: HTMLElement }) | null>(null);
    const pendingCraftRef = useRef<typeof pendingCraft>(null);
    useEffect(() => { pendingCraftRef.current = pendingCraft; }, [pendingCraft]);
    const craftOwnerRef = useRef({ name: character.name, active: true });
    useEffect(() => {
        const owner = { name: character.name, active: true };
        craftOwnerRef.current = owner;
        return () => { owner.active = false; };
    }, [character.name]);
    const [awakeningBusy, setAwakeningBusy] = useState(false);
    const [bloodlineForgeBusy, setBloodlineForgeBusy] = useState(false);
    const [bloodlineCinematic, setBloodlineCinematic] = useState<{
        rank: BloodlineRitualRank;
        element: string;
        resumed: boolean;
    } | null>(null);
    const awakeningRequestRef = useRef(false);
    const ritualBusy = awakeningBusy || bloodlineForgeBusy || Boolean(awakeningCinematic) || Boolean(bloodlineCinematic);
    useEffect(() => {
        if (awakeningOpen) primeCentralAwakeningArtwork();
    }, [awakeningOpen]);
    function beginCraft(): boolean {
        if (craftBusy) return false;
        setCraftBusy(true);
        return true;
    }
    function endCraft() {
        setCraftBusy(false);
    }
    const [weaponInfoItem, setWeaponInfoItem] = useState<GameItem | null>(null);
    // Active-war banner — fetches the world-state once on mount and
    // refreshes every 15s so the banner doesn't lag the war screen.
    // The dismiss is persistent per-war-ID via localStorage: once you
    // dismiss the banner for war X you never see it again, but a NEW
    // war (different war.id) gets a fresh banner that hasn't been
    // dismissed yet. Storage key holds a JSON array of war IDs.
    const [activeWarBanner, setActiveWarBanner] = useState<VillageWarRecord | null>(null);
    const [dismissedWarIds, setDismissedWarIds] = useState<Set<string>>(() => {
        try {
            const raw = localStorage.getItem("dismissedWarBanners.v1");
            if (!raw) return new Set();
            const parsed = JSON.parse(raw) as unknown;
            return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
        } catch { return new Set(); }
    });
    function dismissWarBanner(warId: string) {
        const next = new Set(dismissedWarIds);
        next.add(warId);
        setDismissedWarIds(next);
        try { localStorage.setItem("dismissedWarBanners.v1", JSON.stringify([...next])); } catch { /* ignore */ }
    }
    useEffect(() => {
        let alive = true;
        async function fetchWar() {
            try {
                const r = await fetch("/api/world-state");
                if (!r.ok) return;
                const data = await r.json() as { wars?: VillageWarRecord[] };
                if (!alive) return;
                const myVillage = (character.village ?? "").trim();
                const mine = (data.wars ?? []).find(w =>
                    !w.endedAt && Array.isArray(w.villages) && w.villages.includes(myVillage)
                );
                setActiveWarBanner(mine ?? null);
            } catch { /* silent */ }
        }
        // 15s matches the war screen's poll cadence so the banner doesn't
        // lag the actual state by up to a minute (previously 60s, which
        // meant winners could sit on a stale "at war" banner for a full
        // poll cycle after victory).
        const stop = visiblePoll(fetchWar, 15_000, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, [character.village]);

    // Named Weapon forge state
    type NamedWeaponRoll = { ep: number; range: 3 | 4 | 5; offenseVal: number; tags: Array<{ name: string; percent: number }> };
    const [namedWeaponRoll, setNamedWeaponRoll] = useState<NamedWeaponRoll | null>(null);
    const [namedWeaponName, setNamedWeaponName] = useState("Unnamed Blade");
    const [namedWeaponImage, setNamedWeaponImage] = useState("");
    const [namedWeaponFlavorText, setNamedWeaponFlavorText] = useState("");
    const [namedWeaponFateCord, setNamedWeaponFateCord] = useState<0 | 1 | 2>(0);
    const [namedForgeBusy, setNamedForgeBusy] = useState(false);
    const [namedForgeAnimation, setNamedForgeAnimation] = useState<NamedForgeAnimation | null>(null);
    const namedWeaponRollButtonRef = useRef<HTMLButtonElement>(null);
    const namedArmorRollButtonRef = useRef<HTMLButtonElement>(null);
    function beginNamedForge(): boolean {
        if (namedForgeBusy) return false;
        setNamedForgeBusy(true);
        return true;
    }
    function endNamedForge() {
        setNamedForgeBusy(false);
    }

    useEffect(() => {
        if (!namedForgeAnimation) return;
        if (namedForgeAnimation.phase === "rolling") {
            playGameSfx("omen", { gain: 0.58, playbackRate: namedForgeAnimation.kind === "weapon" ? 1.04 : 0.94 });
            return;
        }

        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        playGameSfx("reveal", { gain: 0.78, playbackRate: namedForgeAnimation.kind === "weapon" ? 1.06 : 0.96 });
        const mythicTimer = window.setTimeout(() => playGameSfx("mythic", { gain: 0.74 }), reducedMotion ? 0 : 520);
        if (!reducedMotion) {
            try { navigator.vibrate?.([28, 42, 72]); } catch { /* optional feedback */ }
        }
        return () => {
            window.clearTimeout(mythicTimer);
        };
    }, [namedForgeAnimation]);

    // Owner ruling 2026-10-15: the price is paid to ROLL and every roll is kept.
    // There is no discard; an unwanted piece is sold on the Sunscar Exchange.
    function namedRollBlocker(kind: "weapon" | "armor"): string | null {
        if (namedForgeLocked) return namedForgeLockMessage;
        // A lost reply can follow a paid roll. Let its same scoped request ID
        // reach the server receipt before checking the refreshed wallet again.
        if (hasPendingNamedForgeRoll(character.name, kind, kind === "armor" ? namedArmorSlot : undefined)) return null;
        if (!namedForgePaymentReady) return namedForgePaymentError;
        const short = namedForgeShortfall(kind, (id) => countItem(character, id));
        return short ? `A named ${kind} roll needs ${short.count} ${short.label}.` : null;
    }

    /** Every roll's price, with what the player holds of each. */
    function renderNamedRollCost(kind: "weapon" | "armor") {
        const rows = [
            { label: "Fate Shards", have: namedForgePts, need: NW_COST },
            ...namedForgeIngredients(kind).map((ingredient) => ({
                label: ingredient.label,
                have: ingredient.ids.reduce((sum, id) => sum + countItem(character, id), 0),
                need: ingredient.count,
            })),
        ];
        return (
            <div className="nw-cost">
                <div className="nw-label">Each roll costs (the piece is always kept)</div>
                {rows.map((row) => (
                    <div key={row.label} className={`no-row${row.have < row.need ? " nw-cost-short" : ""}`}>
                        <span>{row.need}× {row.label}</span>
                        <span className="no-pct">{Math.floor(row.have)} / {row.need}</span>
                    </div>
                ))}
                <div className="no-row"><span>Don&apos;t want a roll? List it on the Sunscar Exchange before you equip it.</span></div>
            </div>
        );
    }

    /** Commit a paid roll's kept item; returns the item, or null after alerting. */
    function keepNamedRoll(result: NamedRollResult<unknown>, kind: "weapon" | "armor", image: string): GameItem | null {
        if (result.replayed && result.character && !result.item) {
            // A retry of a roll the server already settled whose definition has
            // since aged out of the save: it was paid and kept, not lost.
            commitServerCharacter(result.character, result._saveVersion);
            gameToast(`That named ${kind} roll was already forged and is in your inventory.`);
            return null;
        }
        if (!result.character || !result.item) {
            alert(result.error || `The named ${kind} roll failed.`);
            return null;
        }
        const item: GameItem = { ...result.item, ...(image ? { image } : {}) };
        // Paid and kept even if a newer save was adopted first (see completeCraft).
        commitServerCharacter(result.character, result._saveVersion);
        setCreatorItems((current) => [...current.filter((entry) => entry.id !== item.id), item]);
        if (image) {
            // Stays a Notice: the player chose that image and needs to know it is gone.
            void publishSharedImage(`item:${item.id}`, image).then((ok) => {
                if (!ok) alert(`${item.name} was forged, but its image could not be saved.`);
            });
        }
        gameToast(`${item.name} was forged and added to your inventory.`);
        return item;
    }

    async function rollNamedWeapon() {
        if (!requireServerSettlement("creatorItemCraft")) return;
        const blocker = namedRollBlocker("weapon");
        if (blocker) return alert(blocker);
        if (!beginNamedForge()) return;
        primeGameAudio(["omen", "reveal", "mythic"]);
        setNamedForgeAnimation({ kind: "weapon", phase: "rolling" });
        try {
            const fateCord = namedWeaponFateCord && (character.coastGoods?.["fate-cord"] ?? 0) > 0 ? namedWeaponFateCord : undefined;
            const result = await rollNamedForgeServer<NamedWeaponRoll>(character.name, "weapon", { name: namedWeaponName, flavorText: namedWeaponFlavorText, fateCord });
            if (!keepNamedRoll(result, "weapon", namedWeaponImage)) {
                setNamedForgeAnimation(null);
                return;
            }
            setNamedWeaponRoll(result.roll ?? null);
            setNamedWeaponName("Unnamed Blade");
            setNamedWeaponImage("");
            setNamedWeaponFlavorText("");
            setNamedWeaponFateCord(0);
            setNamedForgeAnimation(result.roll ? { kind: "weapon", phase: "reveal" } : null);
        } finally {
            endNamedForge();
        }
    }

    // Named weapons and every armor slot pay the same Fate Shards per roll.
    const NW_COST = NAMED_FORGE_FATE_SHARD_COST;
    const namedForgeLocked = Math.max(1, Math.floor(Number(character.level) || 1)) < NAMED_ITEM_LEVEL_REQ;
    const namedForgeLockMessage = `Named forging unlocks at Level ${NAMED_ITEM_LEVEL_REQ}. You are Level ${character.level}.`;

    const { namedForgePts, namedForgePaymentReady } = useMemo(() => ({
        namedForgePts: namedForgeFateShardTotal(character),
        namedForgePaymentReady: canPayNamedForge(character),
    }), [character]);
    const namedForgePaymentError = `Not enough Fate Shards. A named roll costs ${NW_COST} Fate Shards.`;

    // ── Named Armor forge ───────────────────────────────────────────────
    // Mirrors the Named Weapon flow but produces a master-forged armor
    // piece. Player picks a slot from a dropdown; each paid roll keeps a piece
    // with randomized stats. Both kinds pay the same Fate Shards; their
    // materials differ (shared/named-forge-materials.ts).
    type NamedArmorRoll = {
        slot: EquipmentSlot;
        armorQuality: ArmorQuality; // Elite / Legendary / Mythic (6 / 7 / 8 %)
        offenseVal: number;         // 25 – 35 (gauntlets 65 – 85), applied to all 4 offense stats
        defenseVal: number;         // 25 – 35, applied to all 4 defense stats
        special: { kind: string; value: number; bonusKey: string };
    };
    const [namedArmorRoll, setNamedArmorRoll] = useState<NamedArmorRoll | null>(null);
    const [namedArmorName, setNamedArmorName] = useState("Unnamed Vestige");
    const [namedArmorImage, setNamedArmorImage] = useState("");
    const [namedArmorFlavorText, setNamedArmorFlavorText] = useState("");
    const [namedArmorSlot, setNamedArmorSlot] = useState<EquipmentSlot>("body");

    const NAMED_ARMOR_SLOTS: Array<{ value: EquipmentSlot; label: string }> = [
        { value: "head",  label: "Head" },
        { value: "body",  label: "Chest" },
        { value: "waist", label: "Waist" },
        { value: "legs",  label: "Legs" },
        { value: "feet",  label: "Feet" },
        // Gloves ride the hand slot — isArmorOrGloveItem checks for
        // /glove|gauntlet/i in the name, so forgeNamedArmor enforces a
        // "Gauntlets" suffix when this slot is chosen.
        { value: "hand",  label: "Gloves" },
    ];

    async function rollNamedArmor() {
        if (!requireServerSettlement("creatorItemCraft")) return;
        const blocker = namedRollBlocker("armor");
        if (blocker) return alert(blocker);
        if (!beginNamedForge()) return;
        primeGameAudio(["omen", "reveal", "mythic"]);
        setNamedForgeAnimation({ kind: "armor", phase: "rolling" });
        try {
            const result = await rollNamedForgeServer<NamedArmorRoll>(character.name, "armor", { slot: namedArmorSlot, name: namedArmorName, flavorText: namedArmorFlavorText });
            if (!keepNamedRoll(result, "armor", namedArmorImage)) {
                setNamedForgeAnimation(null);
                return;
            }
            setNamedArmorRoll(result.roll ?? null);
            setNamedArmorName("Unnamed Vestige");
            setNamedArmorImage("");
            setNamedArmorFlavorText("");
            setNamedForgeAnimation(result.roll ? { kind: "armor", phase: "reveal" } : null);
        } finally {
            endNamedForge();
        }
    }

    const claimedAwakenings = new Set([...(character.claimedAwakenings ?? []), ...triggeredEvents]);
    const freeAwakeningKind = character.level >= 2 && !claimedAwakenings.has(AWAKENING_FREE_LV2_ID)
        ? AWAKENING_FREE_LV2_ID
        : character.level >= 20 && !claimedAwakenings.has(AWAKENING_FREE_LV20_ID)
            ? AWAKENING_FREE_LV20_ID
            : null;

    async function rollAwakening(kind: string, target?: string) {
        if (awakeningRequestRef.current || ritualBusy) return;
        awakeningRequestRef.current = true;
        setAwakeningBusy(true);
        try {
            const previous = getCharacterElements(character);
            const result = await rollAwakeningServer(character.name, kind, target);
            // Rolled and paid even if a newer save was adopted first and this commit
            // is refused as stale (see completeCraft): reveal the result rather than
            // leave a paid reroll looking like it never happened.
            commitServerCharacter(result.character, result._saveVersion);
            setTriggeredEvents((current) => Array.from(new Set([
                ...current,
                ...(result.character.claimedAwakenings ?? []),
            ])));
            const next = getCharacterElements(result.character);
            const revealed = next.find(element => !previous.includes(element));
            const isPaidSingle = kind === AWAKENING_PAID_SINGLE_ID;
            const isPaidBoth = kind === AWAKENING_PAID_BOTH_ID;
            // The single reroll replaces the chosen slot, which may be the secondary.
            setAwakeningCinematic({
                elements: isPaidSingle ? (revealed ? [revealed] : next.slice(0, 1)) : isPaidBoth ? next.slice(0, 2) : revealed ? [revealed] : next,
                mode: isPaidSingle || isPaidBoth ? "reroll" : "awakening",
            });
            setAwakeningMsg(isPaidSingle
                ? `Awakened: The stone swirls and reveals ${revealed ?? next[0]}! Your other element was preserved (-${ONE_COST} Fate Shards).`
                : isPaidBoth
                    ? `Awakened: The stone surges and reveals: ${next.slice(0, 2).join(" / ")}! Both elements were rerolled (-${BOTH_COST} Fate Shards).`
                    : `Awakened: The stone pulses${revealed ? ` with ${revealed} chakra` : ""}! Your awakened elements: ${next.join(" / ")}.`);
        } catch (error) {
            setAwakeningMsg(`Error: ${error instanceof Error ? error.message : "Elemental awakening failed."}`);
        } finally {
            awakeningRequestRef.current = false;
            setAwakeningBusy(false);
        }
    }

    function awakeningFreeRoll() {
        if (freeAwakeningKind) void rollAwakening(freeAwakeningKind);
    }

    // A paid reroll spends Fate Shards and replaces an element at random, which can
    // leave element-bound gear and jutsu unusable, so it asks first. With two
    // elements the first tap opens a picker for which one the stone replaces.
    // The confirm repeats the odds (shared/awakening-roll.ts) before the debit.
    async function awakeningPaidRoll(pick?: string) {
        if (character.fateShards < ONE_COST) {
            setAwakeningMsg(`Error: Not enough Fate Shards. You need ${ONE_COST} to reroll your element.`);
            return;
        }
        if (awakeningRequestRef.current || ritualBusy) return;
        const owned = getCharacterElements(character);
        if (!pick && owned[1]) return setRerollPickOpen(open => !open);
        setRerollPickOpen(false);
        const primary = pick ?? owned[0];
        const other = owned.find(element => element !== primary);
        const odds = awakeningRerollOddsText(owned, "single");
        if (!(await gameConfirm(
            primary
                ? `Reroll your ${primary} element for ${ONE_COST} Fate Shards? The stone picks a different random element to replace it${other ? `, and your ${other} element stays` : ""}. ${odds} You cannot choose the result. Gear and jutsu that need ${primary} may stop working.`
                : `Roll an element for ${ONE_COST} Fate Shards? The stone picks one at random. ${odds} You cannot choose the result.`,
            { title: "Reroll element", confirmLabel: "Reroll", danger: true },
        ))) return;
        void rollAwakening(AWAKENING_PAID_SINGLE_ID, primary);
    }

    async function awakeningPaidBothRoll() {
        const owned = getCharacterElements(character);
        if (owned.length < 2) {
            setAwakeningMsg("Error: Awaken your second element before rerolling both elements.");
            return;
        }
        if (character.fateShards < BOTH_COST) {
            setAwakeningMsg(`Error: Not enough Fate Shards. You need ${BOTH_COST} to reroll both elements.`);
            return;
        }
        if (awakeningRequestRef.current || ritualBusy) return;
        if (!(await gameConfirm(
            `Reroll your ${owned[0]} and ${owned[1]} elements for ${BOTH_COST} Fate Shards? The stone picks a new pair of elements; you never get the same pair back. ${awakeningRerollOddsText(owned, "both")} You cannot choose the result. Gear and jutsu that need ${owned[0]} or ${owned[1]} may stop working.`,
            { title: "Reroll both elements", confirmLabel: "Reroll both", danger: true },
        ))) return;
        void rollAwakening(AWAKENING_PAID_BOTH_ID);
    }

    async function awakeningCreateBloodline(rank: BloodlineRitualRank, materialKey: "boneCharms" | "auraStones" | "mythicSeals", cost: number, resumeOnly = false) {
        if (awakeningRequestRef.current || ritualBusy) return;
        if (!resumeOnly && (character[materialKey] ?? 0) < cost) {
            const label = materialKey === "boneCharms" ? "Bone Charms" : materialKey === "auraStones" ? "Aura Stones" : "Mythic Seals";
            setAwakeningMsg(`Error: Not enough ${label}. You need ${cost}.`);
            return;
        }
        awakeningRequestRef.current = true;
        setBloodlineForgeBusy(true);
        try {
            const result = await purchaseBloodlineForge(character.name, rank, resumeOnly);
            if (!result.ok || !result.character) throw new Error(result.error || "The Bloodline Awakening ritual rejected this purchase.");
            if (result.rank !== rank) throw new Error("The Bloodline Awakening ritual returned a mismatched grade. No builder was opened.");
            // Paid even if this commit is refused as stale (see completeCraft).
            commitServerCharacter(result.character, result._saveVersion);
            closeAwakening();
            setCentralLog(`${rank} Bloodline Awakening ${result.resumed ? "resumed" : "attuned"}. Finish shaping your legacy in Bloodline Awakening.`);
            setBloodlineCinematic({ rank, element: getCharacterElements(result.character)[0] ?? "", resumed: Boolean(result.resumed) });
        } catch (error) {
            setAwakeningMsg(`Error: ${error instanceof Error ? error.message : "Bloodline Awakening is unavailable."}`);
        } finally {
            awakeningRequestRef.current = false;
            setBloodlineForgeBusy(false);
        }
    }

    const hasFreeRoll = freeAwakeningKind !== null;
    const weeklyBossOverrideAi = sharedWeeklyBossAiIdCache ? playableAis.find(ai => ai.id === sharedWeeklyBossAiIdCache) ?? null : null;
    // Surface the current server-wide hunt in the hub so players can tell whether
    // the destination is live before committing to the route.
    const weeklyBoss = weeklyBossSchedule(character, Date.now(), weeklyBossOverrideAi);
    const [failedBossPortrait, setFailedBossPortrait] = useState<string>();
    const customBossPortrait = weeklyBossOverrideAi?.image;
    const useCustomBossPortrait = customBossPortrait && customBossPortrait !== failedBossPortrait;
    const weeklyBossArtwork = useCustomBossPortrait
        ? customBossPortrait
        : weeklyBossFigure(weeklyBoss.bossId) ?? weeklyBossCardFallback;
    // Idle regen replaces `character` every second while a vital is below max,
    // so the catalog and the owned counts are keyed on what they actually read.
    const allHubItems = useMemo(() => getAllItems(creatorItems), [creatorItems]);
    // Id lookup over the same catalog, built once instead of a linear scan per
    // recipe card. The first entry with an id wins, exactly as `.find` did.
    const hubItemsById = useMemo(() => {
        const byId = new Map<string, GameItem>();
        for (const item of allHubItems) if (!byId.has(item.id)) byId.set(item.id, item);
        return byId;
    }, [allHubItems]);
    const itemImage = (id?: string): string =>
        id ? resolveItemArtwork(sharedImages["item:" + id], hubItemsById.get(id)?.image) : "";
    // Owned count per item id across BOTH stores, built once per inventory
    // change. unifiedItemStacks sums inventory[] entries plus the cleaned
    // itemStacks, which is exactly what countItem adds up for a single id.
    const { inventory: ownedInventory, itemStacks: ownedItemStacks } = character;
    const ownedItemCounts = useMemo(
        () => new Map(unifiedItemStacks(character).map(({ itemId, count }) => [itemId, count] as const)),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the two fields unifiedItemStacks reads
        [ownedInventory, ownedItemStacks],
    );
    const ownedCount = (itemId: string) => ownedItemCounts.get(itemId) ?? 0;

    // Rewards are auto-distributed by the weekly-boss API at the 24h
    // despawn (top 10 → core, top 25 → key, all contributors → ryo/xp
    // share with MVP 2× bonus). No client-side claim handler is needed.

    // All workshop tabs use the server's material-specific recipe definitions.
    // Fees live in shared/craft-fees.ts, the table the server charges from.
    const craftRyoForRarity = gearCraftRyo;
    const supplyFeeFor = (id: string) => supplyCraftRyo(id, allHubItems.find(item => item.id === id)?.cost ?? 0, SUPPLY_CRAFT_RECIPES[id]?.count ?? 1);
    function recipeIngredients(id: string) {
        const supply = SUPPLY_CRAFT_RECIPES[id];
        if (supply) return supply.ingredients;
        const item = hubItemsById.get(id);
        return item ? gearCraftIngredients(item) : [];
    }

    function gatheredIngredientsReady(id: string, quantity = 1): boolean {
        return recipeIngredients(id).length > 0 && planCraftIngredients(recipeIngredients(id), ownedCount, quantity) !== null
            && character.ryo >= supplyFeeFor(id) * quantity;
    }
    function gatheredIngredientRows(id: string, quantity = 1) {
        return craftChecklistRows(recipeIngredients(id), ownedCount, quantity);
    }
    const readyCountLine = (rows: readonly CraftChecklistRow[]) =>
        rows.length ? ` · ${rows.filter(row => row.state === 'done').length} of ${rows.length} gathered` : '';
    function recipeProgress(id: string, quantity = 1): number {
        return craftIngredientProgress(recipeIngredients(id), ownedCount, quantity);
    }
    function selectCraftMaterials(kind: CraftPickerRecipe['kind'], id: string, name: string, quantity: number, opener: HTMLElement) {
        const item = hubItemsById.get(id);
        const craft = { kind, recipeId: id, name, quantity, opener, ingredients: recipeIngredients(id), image: itemImage(id),
            materialImages: Object.fromEntries(recipeIngredients(id).flatMap(group => group.ids).map(material =>
                [material, itemImage(material)])),
            output: (SUPPLY_CRAFT_RECIPES[id]?.count ?? SUPPLY_CRAFT_RECIPES[id]?.amount ?? 1) * quantity,
            ryo: (kind === 'supply' ? supplyFeeFor(id) : craftRyoForRarity(item?.rarity ?? 'rare')) * quantity };
        setPendingCraft(craft);
    }
    async function completeCraft(materials: CraftMaterialSelection): Promise<string | undefined> {
        if (!pendingCraft || !requireServerSettlement("creatorItemCraft") || !beginCraft()) return 'The forge is unavailable.';
        const owner = craftOwnerRef.current;
        try {
            const result = await forgeServer(character.name, pendingCraft.kind, pendingCraft.recipeId, pendingCraft.quantity, materials);
            if (!result.character) return result.error || 'The forge could not complete this craft.';
            if (!owner.active || owner !== craftOwnerRef.current) return 'Check the inventory of the character who submitted this craft.';
            if (!Number.isSafeInteger(result._saveVersion) || (result._saveVersion ?? 0) <= 0 || result.character.name !== owner.name) return 'Refresh your inventory to check this craft.';
            // Realtime may already have adopted this craft (or a newer save).
            // Keep that newer inventory; the successful reply still confirms the craft.
            commitServerCharacter(result.character, result._saveVersion);
            if (pendingCraftRef.current !== pendingCraft) gameToast(`Crafted ${pendingCraft.name} (batch ×${pendingCraft.quantity}).`);
        } finally {
            endCraft();
        }
    }

    // Gear step drops copy their base's rarity and EP but are never a recipe; the
    // server refuses them, so listing one would be a payable button that errors.
    const craftableWeapons = useMemo(() => allHubItems
        .filter((item) => item.slot === "hand" && item.weaponEp != null && ["rare", "epic", "legendary"].includes(item.rarity) && !item.id.startsWith("named-weapon-") && !isStepItemId(item.id))
        .sort((a, b) => {
            const rank = { common: 0, uncommon: 0.5, rare: 1, epic: 2, legendary: 3, mythic: 4 } as Record<string, number>;
            return (rank[a.rarity] ?? 0) - (rank[b.rarity] ?? 0) || a.name.localeCompare(b.name);
        }), [allHubItems]);

    // Armor items: rare-rarity body/head/waist/legs/feet pieces with
    // armorQuality set. Restricted to rare for now per design — epic/
    // legendary armor crafting can be unlocked later by widening the
    // rarity allowlist.
    const craftableArmor = useMemo(() => {
        const ARMOR_SLOTS = new Set(["body", "head", "waist", "legs", "feet"]);
        return allHubItems
            .filter((item) => ARMOR_SLOTS.has(normalizeEquipmentSlot(item.slot)) && item.armorQuality && item.rarity === "rare" && !isStepItemId(item.id))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [allHubItems]);

    const awakenedElements = getCharacterElements(character);
    const dungeonKeyCount = totalDungeonKeys(character);
    const dailyMissionCount = dailyMissionsCompleted(character);
    const weeklyBossBadge = weeklyBoss.status === "active"
        ? "Live now"
        : weeklyBoss.status === "defeated"
            ? "Cleared this week"
            : weeklyBoss.status === "escaped"
                ? "Returns next week"
                : "Approaching";
    const centralDistricts = [
        {
            id: "city",
            eyebrow: "Navigate the capital",
            title: "City Districts",
            description: "Arenas, the war council, the market and hunting contracts.",
            tone: "azure",
            options: [
                {
                    name: "Arena District",
                    kicker: "Compete",
                    badge: "Ranked & clan",
                    art: arenaDistrictArt,
                    artPosition: "center 37%",
                    text: "Enter tournaments, ranked ladders, spectator boards, and challenge halls.",
                    action: () => setScreen("arenaDistrict"),
                },
                {
                    name: "Shinobi Council Hall",
                    kicker: "Govern",
                    badge: "War command",
                    art: councilHallArt,
                    text: "Review active village and clan wars, side strength, and leading contributors.",
                    action: () => setScreen("shinobiCouncil"),
                },
                {
                    name: "Grand Marketplace",
                    kicker: "Trade",
                    badge: "Elite stock",
                    art: grandMarketplaceArt,
                    text: "Browse legendary gear and companion equipment.",
                    action: () => setScreen("grandMarketplace"),
                },
                {
                    name: "Shinobi Outpost",
                    kicker: "Track",
                    badge: "Contracts",
                    art: hunterGuildArt,
                    text: "Take hunting contracts, train fishing and mining, and prepare your gathering tools.",
                    action: () => setScreen("hunting"),
                },
            ],
        },
        {
            id: "legacy",
            eyebrow: "Records and crafting",
            title: "Legacy & Craft",
            description: "Leaderboards, bloodline records, element awakening and crafting.",
            tone: "gold",
            options: [
                {
                    name: "Hall of Legends",
                    kicker: "Compare",
                    badge: "Leaderboards",
                    art: hallOfLegendsArt,
                    artPosition: "center 16%",
                    text: "See the top shinobi, clans, pets, streaks and villages.",
                    action: () => setScreen("hallOfLegends"),
                },
                {
                    name: "Ancient Archives",
                    kicker: "Study",
                    badge: "Bloodline codex",
                    art: ancientArchivesArt,
                    text: "Explore bloodline lore, techniques, ranks, elements, and player records.",
                    action: () => setShowArchives(true),
                },
                {
                    name: "Awakening Stone",
                    kicker: "Awaken",
                    badge: hasFreeRoll ? "Free awakening ready" : awakenedElements.length ? awakenedElements.join(" · ") : "Elemental path",
                    art: awakeningStoneArt,
                    artPosition: "center 35%",
                    text: awakenedElements.length
                                ? "Reroll your elemental nature or begin a Bloodline Awakening with ancient materials."
                                : "Reveal your elemental nature and open the path to Bloodline Awakening.",
                    action: () => {
                        primeCentralAwakeningArtwork();
                        primeGameAudio(["omen", "reveal", "mythic"]);
                        setShowAwakening(true);
                        setAwakeningMsg("");
                    },
                    featured: hasFreeRoll,
                },
                {
                    name: "Crafter",
                    kicker: "Forge",
                    badge: "Weapons & supplies",
                    art: crafterForgeArt,
                    text: "Convert hunting, boss, dungeon, and war materials into proven equipment.",
                    action: () => setShowCrafter(true),
                },
            ],
        },
        {
            id: "frontier",
            eyebrow: "Harder challenges",
            title: "Trials & Expeditions",
            description: "Pet battles, relic dungeons, world bosses and the Celestial Tower.",
            tone: "crimson",
            options: [
                {
                    name: "Pet Colosseum",
                    kicker: "Command",
                    badge: "Companion trials",
                    art: petColosseumArt,
                    text: "Choose a companion for cinematic Colosseum showdowns or command a four-pet squad in Beastbound Warfront.",
                    action: () => setScreen("petArena"),
                },
                {
                    name: "Relic Dungeons",
                    kicker: "Explore",
                    badge: `${dungeonKeyCount} ${dungeonKeyCount === 1 ? "key" : "keys"}`,
                    art: relicDungeonArt,
                    artPosition: "center 36%",
                    text: "Spend a Dungeon Key to breach one of five relic vaults with equal strength curves.",
                    action: () => { setRelayCode(''); setShowDungeonPanel(true); },
                },
                {
                    name: "World Bosses",
                    kicker: "Rally",
                    badge: weeklyBossBadge,
                    art: weeklyBossArtwork,
                    bossPortrait: true,
                    text: "Choose the weekly hunt or the roaming Hollow Beast, then follow each contribution board.",
                    action: () => setScreen("weeklyBoss"),
                    featured: weeklyBoss.status === "active",
                },
                {
                    name: "Celestial Tower",
                    kicker: "Ascend",
                    badge: "Tower climbs",
                    art: celestialTowerArt,
                    text: "The Battle Towers' solo waves, squad Spire and story floors, plus the tower's memories and its crossing into the past.",
                    action: () => setShowCelestialPanel(true),
                },
            ],
        },
    ] as const;
    return (
        <div className="central-hub">
            {bloodlineCinematic && (
                <BloodlineAwakeningCinematic rank={bloodlineCinematic.rank} resumed={bloodlineCinematic.resumed}
                    onFinished={() => {
                        const { rank, element } = bloodlineCinematic;
                        setBloodlineCinematic(null);
                        onOpenBloodlineMaker(rank, element);
                    }} />
            )}
            {awakeningCinematic && (
                <CentralAwakeningCinematic
                    elements={awakeningCinematic.elements}
                    mode={awakeningCinematic.mode}
                    playerName={character.name}
                    onFinished={() => setAwakeningCinematic(null)}
                />
            )}
            {/* Drifting golden motes + god-ray sweep + time-of-day wash + a few
                doves/fireflies over the citadel backdrop (all sit behind the cards
                via z-index in central-skin.css). */}
            <SceneAmbience biome="central" />
            <DayNightSky intensity={0.32} />
            <SceneCritters biome="central" density={0.7} />
            <header
                className="central-hero"
                style={{ "--central-hero-art": `url(${centralCommandHero})` } as CSSProperties}
            >
                <div className="central-hero-copy">
                    <div className="central-hero-eyebrow">
                        <GiTempleGate aria-hidden="true" />
                        <span>World capital · Neutral territory</span>
                    </div>
                    <h1>
                        <span className="central-hero-title">Central</span>
                        <span className="central-hero-subtitle">The Thousand Gates</span>
                    </h1>
                    <p>Find a rival at the arena, trade at the market or climb the Celestial Tower.</p>
                </div>
                <aside className="central-passport" aria-label="Central arrival status">
                    <div className="central-level-seal" aria-label={`Level ${character.level}`}>
                        <span>Level</span>
                        <strong>{character.level}</strong>
                    </div>
                    <div className="central-passport-copy">
                        <span>Arrival status</span>
                        <strong>{character.village ? `${character.village} envoy` : "Independent shinobi"}</strong>
                        <small>{character.rankTitle || "Academy shinobi"}</small>
                    </div>
                    <div className="central-passport-signals" aria-label="Central resources">
                        <span><small>Relic keys</small><strong>{dungeonKeyCount}</strong></span>
                        <span>
                            <small>Daily missions</small>
                            <strong>{dailyMissionCount}<em>/{DAILY_MISSION_LIMIT}</em></strong>
                        </span>
                    </div>
                </aside>
            </header>

            <NextGoalPin
                character={character}
                navigate={setScreen}
                onOpenAwakening={() => {
                    setShowAwakening(true);
                    setAwakeningMsg("");
                }}
            />

            <div className="central-log" role="status" aria-live="polite">
                <span className="central-log-icon" aria-hidden="true"><GiSparkles /></span>
                <span className="central-log-copy">
                    <strong>Central dispatch</strong>
                    <span>{centralLog}</span>
                </span>
            </div>

            {/* Active-war alert: only renders when the player's village
                is in an active war and the banner hasn't been dismissed
                this session. Click-through routes to the Town Hall, which
                hosts the Village War button. Subtle pulse so it draws
                the eye without being obnoxious. */}
            {activeWarBanner && !dismissedWarIds.has(activeWarBanner.id) && (() => {
                const myVillage = (character.village ?? "").trim();
                const enemy = activeWarBanner.villages.find(v => v !== myVillage) ?? "?";
                const myHp = activeWarBanner.hp?.[myVillage] ?? 0;
                const enemyHp = activeWarBanner.hp?.[enemy] ?? 0;
                const isPending = !!activeWarBanner.pendingUntil && activeWarBanner.pendingUntil > serverNow();
                const minsToWar = isPending ? Math.max(1, Math.ceil((activeWarBanner.pendingUntil! - serverNow()) / 60_000)) : 0;
                const ageDays = Math.floor((serverNow() - (activeWarBanner.pendingUntil ?? activeWarBanner.startedAt)) / (24 * 60 * 60 * 1000));
                return (
                    <section className={`central-war-alert ${isPending ? "is-pending" : "is-active"}`} aria-label="Active village war">
                        <div className="central-war-copy">
                            {isPending ? (
                                <>
                                    <strong><GameArtIcon kind="warning" size={17} /> {character.village} vs {enemy}: war starts in {minsToWar} min</strong>
                                    <div className="central-war-summary">
                                        Pre-war window. Rally your village, queue guards, gather pre-fight buffs. No HP can drop until the timer expires.
                                    </div>
                                </>
                            ) : (
                                <>
                                    <strong><GameArtIcon kind="attack" size={17} /> {character.village} is at War with {enemy}</strong>
                                    <div className="central-war-metrics">
                                        <span>Day {ageDays + 1}</span>
                                        <span>{myVillage}: <strong>{myHp.toLocaleString()}</strong> HP</span>
                                        <span>{enemy}: <strong>{enemyHp.toLocaleString()}</strong> HP</span>
                                        <span>War Ground HP: <strong>{activeWarBanner.warGroundHp}</strong></span>
                                    </div>
                                </>
                            )}
                        </div>
                        <div className="central-war-actions">
                            <button
                                className="central-war-primary"
                                onClick={() => setScreen("townHall")}
                            >
                                Open war room →
                            </button>
                            <button
                                className="central-war-dismiss"
                                onClick={() => dismissWarBanner(activeWarBanner.id)}
                                title="Hide this banner for this war (a new war will surface a fresh one)"
                            >
                                Dismiss
                            </button>
                        </div>
                    </section>
                );
            })()}

            <div className="central-directory" aria-label="Central destinations">
                {centralDistricts.map((district, districtIndex) => (
                    <section
                        className="central-district"
                        data-tone={district.tone}
                        key={district.id}
                        aria-labelledby={`central-district-${district.id}`}
                    >
                        <div className="central-district-heading">
                            <div className="central-district-index" aria-hidden="true">0{districtIndex + 1}</div>
                            <div className="central-district-title">
                                <span>{district.eyebrow}</span>
                                <h2 id={`central-district-${district.id}`}>{district.title}</h2>
                            </div>
                            <p>{district.description}</p>
                        </div>
                        <div className="central-grid">
                            {district.options.map((option) => (
                                <button
                                    className={`central-card ${"featured" in option && option.featured ? "is-featured" : ""}`}
                                    key={option.name}
                                    onClick={option.action}
                                >
                                    <span className={`central-card-art${"bossPortrait" in option ? " central-card-art--boss" : ""}`} aria-hidden="true">
                                        <img
                                            key={option.art}
                                            src={option.art}
                                            alt=""
                                            loading="lazy"
                                            decoding="async"
                                            style={"artPosition" in option ? { objectPosition: option.artPosition } : undefined}
                                            onError={"bossPortrait" in option && useCustomBossPortrait
                                                ? (event) => {
                                                    if (event.currentTarget.getAttribute(IMAGE_GUARD_ATTRIBUTE) !== "retrying") {
                                                        setFailedBossPortrait(customBossPortrait);
                                                    }
                                                }
                                                : undefined}
                                        />
                                    </span>
                                    <span className="central-card-content">
                                        <span className="central-card-meta">
                                            <span className="central-card-kicker">{option.kicker}</span>
                                            <span className="central-card-badge">{option.badge}</span>
                                        </span>
                                        <strong>{option.name}</strong>
                                        <small>{option.text}</small>
                                    </span>
                                    <span className="central-card-arrow" aria-hidden="true">→</span>
                                </button>
                            ))}
                        </div>
                    </section>
                ))}
            </div>

            {showDungeonPanel && (
                <Modal open={showDungeonPanel} onClose={() => setShowDungeonPanel(false)} bare ariaLabel="Relic Dungeons" size="lg" className="central-dialog-shell central-dialog-shell--relic">
                    <div className="expedition-ui relic-command-panel">
                        <header className="relic-command-header" style={{ "--relic-header-art": `url(${centralCommandHero})` } as CSSProperties}>
                            <button type="button" className="relic-command-close" onClick={() => setShowDungeonPanel(false)} aria-label="Return to Central">← <span>Central</span></button>
                            <div className="relic-command-title">
                                <span><GiDungeonGate /> Frontier district · five vaults</span>
                                <h2>Relic Dungeons</h2>
                                <p>Spend the matching key or a Dungeon Key to enter. Break all three seals to earn a Dungeon Legendary Relic.</p>
                            </div>
                            <div className="relic-key-balance" aria-label={`${dungeonKeyCount} Dungeon Keys available`}>
                                <GameArtIcon kind="key" size={31} />
                                <span>Dungeon keys<strong>{dungeonKeyCount}</strong></span>
                            </div>
                        </header>
                        {!character.activeDungeonRun?.token && <TrailInvite player={character.name} value={relayCode} change={setRelayCode} dungeon />}
                        <div className="relic-command-grid">
                            {craftDungeonEvents.map((event) => {
                                const element = dungeonElementForEvent(event.id);
                                if (!element) return null;
                                const keys = dungeonKeysFor(character, element);
                                const hasKey = keys.elemental + keys.wildcard > 0;
                                return (
                                    <button
                                        key={event.id}
                                        className="relic-command-card"
                                        style={{ "--vault-art": `url("/underground/trial-${element.toLowerCase()}-v1.webp")` } as CSSProperties}
                                        data-element={element.toLowerCase()}
                                        onClick={() => {
                                            setShowDungeonPanel(false);
                                            onStartDungeon(event, relayCode || undefined);
                                        }}
                                        disabled={!hasKey || character.level < event.levelReq}
                                    >
                                        <span className="relic-command-card-icon"><GameArtIcon kind={`element${element}`} size={42} /></span>
                                        <span className="relic-command-card-copy">
                                            <small>{ELEMENTAL_DUNGEONS[element].keyName} · {keys.elemental} held{keys.wildcard > 0 ? ` · ${keys.wildcard} Dungeon Key${keys.wildcard === 1 ? "" : "s"}` : ""}</small>
                                            <strong>{event.name}</strong>
                                            <span>{event.vnScene}</span>
                                        </span>
                                        <span className="relic-command-card-footer">
                                            <span>Required level {event.levelReq}</span>
                                            <b>{!hasKey ? "No key" : character.level < event.levelReq ? "Locked" : "Open the door →"}</b>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </Modal>
            )}

            {showCelestialPanel && (
                <Modal open={showCelestialPanel} onClose={() => setShowCelestialPanel(false)} bare ariaLabel="Celestial Tower" size="lg" className="central-dialog-shell">
                    <div className="celestial-panel">
                        <h2><GameLettering text="Celestial Tower" /></h2>
                        <p className="celestial-panel-sub">Choose a climb or explore the tower’s memories.</p>
                        <div className="celestial-panel-options">
                            <button
                                className="celestial-option-btn celestial-story-btn"
                                disabled={character.level < FIRST_PACT_MIN_LEVEL}
                                onClick={() => { setShowCelestialPanel(false); setScreen("firstPact"); }}
                            >
                                <img className="celestial-scene" src={firstPactArt} alt="" />
                                <strong><span className="celestial-option-icon" aria-hidden="true"><GiTempleGate /></span> The First Pact</strong>
                                <small>{character.level < FIRST_PACT_MIN_LEVEL ? `Opens at character level ${FIRST_PACT_MIN_LEVEL}.` : "Travel into the past with four companions or a smaller team of your own. Restore the six shrines and reach the tournament."}</small>
                            </button>
                            <button className="celestial-option-btn" onClick={() => { setShowCelestialPanel(false); setScreen("battleTowers"); }}>
                                <img className="celestial-scene" src={towerClimbArt} alt="" />
                                <strong><span className="celestial-option-icon" aria-hidden="true"><GiCrossedSwords /></span> Battle Towers</strong>
                                <small>Climb the Endless Tower alone, face the Spire’s bosses with a squad, or play the story floors.</small>
                            </button>
                            <button className="celestial-option-btn" onClick={() => { setShowCelestialPanel(false); setScreen("echoesOfWar"); }}>
                                <img className="celestial-scene" src={echoesArt} alt="" />
                                <strong><span className="celestial-option-icon" aria-hidden="true"><GiScrollUnfurled /></span> Echoes of War</strong>
                                <small>Play through the Sunken Court’s unfinished Showdowns. Victories earn Chronicle Points.</small>
                            </button>
                        </div>
                        <BannerRewards ids={["pact", "sunken-court"]} character={character}
                            navigate={screen => { setShowCelestialPanel(false); setScreen(screen); }} />
                        <button className="back-btn" onClick={() => setShowCelestialPanel(false)}>× Close</button>
                    </div>
                </Modal>
            )}

            {showArchives && (() => {
                const allBloodlines = [
                    ...starterSavedBloodlines.map(b => ({ ...b, image: b.image || sharedImages['bloodline:' + b.id] || "" })),
                    ...savedBloodlines.filter((b) => !starterSavedBloodlines.some((s) => s.id === b.id || s.name === b.name)),
                    ...publicPlayerBloodlines.filter((b) =>
                        !starterSavedBloodlines.some((s) => s.id === b.id || s.name === b.name) &&
                        !savedBloodlines.some((saved) => saved.id === b.id)
                    ),
                ];
                return (
                    <Modal open={showArchives} onClose={() => setShowArchives(false)} bare ariaLabel="Ancient Archives" size="lg" className="central-dialog-shell central-dialog-shell--wide">
                        <div className="archives-panel">
                            <div className="archives-header">
                                <h2><GiBookshelf style={HDR_ICON} />Ancient Archives: Bloodline Codex</h2>
                                <button className="danger-button" onClick={() => setShowArchives(false)}>× Close</button>
                            </div>
                            <p className="archives-subtitle">
                                {allBloodlines.length} bloodline{allBloodlines.length !== 1 ? "s" : ""} recorded: {starterSavedBloodlines.length} ancient, {allBloodlines.length - starterSavedBloodlines.length} custom
                            </p>
                            <div className="archives-grid">
                                {allBloodlines.map((bl) => (
                                    <div className="archives-card" key={`${(bl as ReviewBloodline).ownerKey ?? "local"}:${bl.id}`}>
                                        <div className="archives-card-img-wrap">
                                            {/* Eager on purpose: e2e/item-artwork-coverage reads the built-in
                                                portraits' naturalWidth without scrolling the codex. */}
                                            {bl.image
                                                ? <img src={bl.image} alt={bl.name} className="archives-card-img" decoding="async" />
                                                : <div className="archives-card-no-img"><GameArtIcon kind="cardHall" size={48} /></div>
                                            }
                                        </div>
                                        <div className="archives-card-body">
                                            <div className="archives-card-title-row">
                                                <h3>{bl.name}</h3>
                                                <span className="archives-rank-badge">{bl.rank}</span>
                                            </div>
                                            {(bl as ReviewBloodline).ownerName && (
                                                <span className="archives-element-tag">Created by {(bl as ReviewBloodline).ownerName}</span>
                                            )}
                                            {bl.specialElement && (
                                                <span className="archives-element-tag"><ElementSigil element={bl.specialElement} size={15} /> {bl.specialElement} Release</span>
                                            )}
                                            {bl.lore
                                                ? <p className="archives-lore">{bl.lore}</p>
                                                : <p className="archives-lore archives-lore-missing">No lore recorded for this bloodline yet.</p>
                                            }
                                            <div className="archives-jutsu-list">
                                                <strong>Techniques ({bl.jutsus.length})</strong>
                                                {bl.jutsus.map((j) => {
                                                    const art = jutsuArtSrc(j.id, j.image, j.name);
                                                    return (
                                                        <div key={j.id} className="archives-jutsu-row">
                                                            {art && <span className="archives-jutsu-art"><img src={art} alt={j.name} className="archives-jutsu-img" loading="lazy" decoding="async" /></span>}
                                                            <div>
                                                                <span className="archives-jutsu-name">{j.name}</span>
                                                                <span className="archives-jutsu-meta">{j.type} · {j.element} · {j.ap} AP</span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </Modal>
                );
            })()}

            {awakeningOpen && (
                <Modal open={awakeningOpen} onClose={closeAwakening} bare ariaLabel="Awakening Stone" size="lg" className="central-dialog-shell dlg-aw">
                    <div className="aw-panel aw-command-panel">
                        <header className="aw-command-header">
                            <button type="button" className="aw-command-close" onClick={closeAwakening} aria-label="Return to Central">← <span>Central</span></button>
                            <div className="aw-command-title">
                                <span><GiCrystalBall /> Legacy district · elemental sanctum</span>
                                <h2>Awakening Stone</h2>
                                <p>Reveal your chakra nature, inventory ancient materials, and awaken a bloodline worthy of the Thousand Gates.</p>
                            </div>
                            <div className="aw-command-seal" aria-hidden="true"><GiCrystalBall /></div>
                        </header>

                        {/* Current element status */}
                        <div className="aw-element-display">
                            {(() => {
                                const ownedElements = getCharacterElements(character);
                                return ownedElements.length ? (
                                    <>
                                        <div className="aw-element-badges">
                                            {ownedElements.map((element) => (
                                                <span key={element} className={`aw-element-badge element-${element.toLowerCase()}`}>
                                                    <ElementSigil element={element} size={28} />
                                                    <span>{element}</span>
                                                </span>
                                            ))}
                                        </div>
                                        <p className="aw-element-desc">Your chakra resonates with <strong>{ownedElements.join(" / ")}</strong> energy. You can train jutsu that match these elements.</p>
                                    </>
                                ) : (
                                    <p className="aw-element-desc aw-unawakened">Your element has not yet been awakened. Use the stone to reveal your nature.</p>
                                );
                            })()}
                        </div>

                        {awakeningMsg && (
                            <div className={`aw-msg ${awakeningMsg.startsWith("Error:") ? "aw-msg-error" : "aw-msg-success"}`}>
                                {/* The prefix only picks the colour; the player reads the sentence. */}
                                {awakeningMsg.replace(/^(Success|Error|Awakened):\s*/, "")}
                            </div>
                        )}

                        <div className="aw-command-grid">
                        {/* Element roll section */}
                        <div className="aw-section aw-section--element">
                            <h3><span className="aw-section-icon"><GiSparkles /></span><span>Elemental Awakening<small>Chakra attunement</small></span></h3>
                            <p className="aw-hint">The stone reveals one of five chakra natures.</p>
                            <div className="aw-element-key" role="group" aria-label="Possible chakra natures">
                                {AWAKENING_ELEMENTS.map((element) => (
                                    <span key={element}><ElementSigil element={element} size={20} /><span>{element}</span></span>
                                ))}
                            </div>
                            <div className="aw-roll-row">
                                {hasFreeRoll ? (
                                    <button className="aw-free-btn" onClick={awakeningFreeRoll} disabled={ritualBusy}>
                                        <span className="aw-action-seal"><GiSparkles /></span>
                                        <span className="aw-action-copy">
                                            <strong>{awakeningBusy ? "Awakening…" : "Awaken element"}</strong>
                                            <small>{freeAwakeningKind === AWAKENING_FREE_LV20_ID ? "Level 20 reward · No cost" : "Level 2 reward · No cost"}</small>
                                        </span>
                                        <span className="aw-action-arrow" aria-hidden="true">→</span>
                                    </button>
                                ) : (
                                    <>
                                        <button
                                            className="aw-paid-btn"
                                            onClick={() => void awakeningPaidRoll()}
                                            disabled={character.fateShards < ONE_COST || ritualBusy}
                                            aria-expanded={awakenedElements[1] ? rerollPickOpen : undefined}
                                            title={character.fateShards < ONE_COST ? "Not enough Fate Shards" : "Reroll one element"}
                                        >
                                            <span className="aw-action-seal"><GameIcon name="dice" size={20} /></span>
                                            <span className="aw-action-copy">
                                                <strong>{awakeningBusy ? "Attuning…" : "Reroll element"}</strong>
                                                <small>1 element · {ONE_COST} Fate Shards · {character.fateShards} available</small>
                                            </span>
                                            <span className="aw-action-arrow" aria-hidden="true">→</span>
                                        </button>
                                        <button
                                            className="aw-paid-btn aw-paid-btn--both"
                                            onClick={() => { setRerollPickOpen(false); void awakeningPaidBothRoll(); }}
                                            disabled={awakenedElements.length < 2 || character.fateShards < BOTH_COST || ritualBusy}
                                            title={awakenedElements.length < 2 ? "Awaken your second element first" : character.fateShards < BOTH_COST ? "Not enough Fate Shards" : "Reroll both elements"}
                                        >
                                            <span className="aw-action-seal"><GameIcon name="dice" size={20} /></span>
                                            <span className="aw-action-copy">
                                                <strong>{awakeningBusy ? "Attuning…" : "Reroll elements"}</strong>
                                                <small>Both elements · {BOTH_COST} Fate Shards · {character.fateShards} available</small>
                                            </span>
                                            <span className="aw-action-arrow" aria-hidden="true">→</span>
                                        </button>
                                    </>
                                )}
                            </div>
                            {rerollPickOpen && awakenedElements[1] && (
                                <div className="aw-roll-row" role="group" aria-label="Choose the element to reroll">
                                    {awakenedElements.map((element) => (
                                        <button key={element} className="aw-paid-btn" onClick={() => void awakeningPaidRoll(element)} disabled={ritualBusy}>
                                            <span className="aw-action-seal"><ElementSigil element={element} size={20} /></span>
                                            <span className="aw-action-copy"><strong>Reroll {element}</strong></span>
                                        </button>
                                    ))}
                                </div>
                            )}
                            {/* Why "Reroll Elements" is grey, in words a phone can show (no tooltip there). */}
                            {!hasFreeRoll && (awakenedElements.length < 2 || character.fateShards < BOTH_COST) && (
                                <p className="aw-hint">{awakenedElements.length < 2
                                    ? "Awaken your second element before you reroll both."
                                    : `Rerolling both elements costs ${BOTH_COST} Fate Shards. You have ${character.fateShards}.`}</p>
                            )}
                            {/* Roll odds, shown before any roll, free or paid (shared/awakening-roll.ts is the roll's own table). */}
                            {hasFreeRoll && (
                                <p className="aw-hint aw-free-odds">{awakeningFreeRollOddsText(awakenedElements)}</p>
                            )}
                            {!hasFreeRoll && (
                                <p className="aw-hint">{awakeningRerollOddsText(awakenedElements, "single")}{awakenedElements[1] && ` ${awakeningRerollOddsText(awakenedElements, "both")}`}</p>
                            )}
                        </div>

                        {/* Material balances */}
                        <div className="aw-section aw-section--materials">
                            <h3><span className="aw-section-icon"><GiStoneStack /></span><span>Ancient Materials<small>Inventory reserve</small></span></h3>
                            <div className="aw-materials">
                                <div className="aw-material-row">
                                    <span className="aw-material-icon"><ShinobiCurrencyIcon name="bone" size={27} /></span>
                                    <span className="aw-material-name">Bone Charms</span>
                                    <span className="aw-material-count">{character.boneCharms ?? 0}</span>
                                </div>
                                <div className="aw-material-row">
                                    <span className="aw-material-icon"><ShinobiCurrencyIcon name="crystal" size={27} /></span>
                                    <span className="aw-material-name">Aura Stones</span>
                                    <span className="aw-material-count">{character.auraStones ?? 0}</span>
                                </div>
                                <div className="aw-material-row">
                                    <span className="aw-material-icon"><ShinobiCurrencyIcon name="sigil" size={27} /></span>
                                    <span className="aw-material-name">Mythic Seals</span>
                                    <span className="aw-material-count">{character.mythicSeals ?? 0}</span>
                                </div>
                            </div>
                        </div>

                        {/* Bloodline Awakening section */}
                        <div className="aw-section aw-section--forge">
                            <div className="aw-forge-heading">
                                <h3><span className="aw-section-icon"><GiFlame /></span><span>Bloodline Awakening<small>Ancestral legacy ritual</small></span></h3>
                                <span className="aw-forge-protocol">Stone attuned · Archive linked</span>
                            </div>
                            <p className="aw-hint">Bind ancient materials to a ritual grade, then enter the Awakening workspace to shape its identity, element, and inherited techniques.</p>
                            <div className="aw-forge-journey" role="group" aria-label="Bloodline Awakening process">
                                <span className="is-active"><b>01</b><small>Choose</small><strong>Ritual grade</strong></span>
                                <i aria-hidden="true">→</i>
                                <span><b>02</b><small>Shape</small><strong>Legacy &amp; jutsu</strong></span>
                                <i aria-hidden="true">→</i>
                                <span><b>03</b><small>Seal</small><strong>Equip bloodline</strong></span>
                            </div>
                            <div className="aw-forge-grid">
                                {BLOODLINE_AWAKENING_TIERS.map((tier) => {
                                    const balance = character[tier.materialKey] ?? 0;
                                    // Read the server's shared price table, never a local copy.
                                    const cost = BLOODLINE_FORGE_COSTS[tier.rank].cost;
                                    const remaining = Math.max(0, cost - balance);
                                    const isReady = balance >= cost;
                                    const jutsuCount = jutsuCountForRank(tier.rank);
                                    const pointBudget = pointBudgetForRank(tier.rank);
                                    const percentChoices = bloodlineTagPercentChoices(tier.rank);
                                    return (
                                        <article className={`aw-forge-card ${tier.className}${isReady ? " is-ready" : " is-locked"}`} key={tier.rank}>
                                            <div className="aw-forge-artwork" aria-hidden="true">
                                                <img src={tier.artwork} alt="" width={768} height={512} decoding="async" />
                                            </div>
                                            <div className="aw-forge-card-header">
                                                <span className="aw-forge-tier">{tier.rankMark}</span>
                                                <div><small>Bloodline grade</small><div className="aw-forge-rank">{tier.rank}</div></div>
                                                <span className="aw-forge-readiness">{isReady ? "Ritual ready" : `${remaining} needed`}</span>
                                            </div>
                                            <div className="aw-forge-builder-spec" role="group" aria-label={`${tier.rank} builder limits`}>
                                                <span><b>{jutsuCount}</b><small>Techniques</small></span>
                                                <span><b>{pointBudget}</b><small>Point cap</small></span>
                                                <span><b>{percentChoices.map((choice) => `${choice}%`).join(" / ")}</b><small>Tag power</small></span>
                                            </div>
                                            <div className="aw-forge-material">
                                                <ShinobiCurrencyIcon name={tier.currencyIcon} size={29} />
                                                <div><strong>{cost} {tier.materialName}</strong><small>{balance} held in inventory</small></div>
                                            </div>
                                            <div className="aw-forge-meter" role="meter" aria-label={tier.materialName}
                                                aria-valuemin={0} aria-valuemax={cost} aria-valuenow={Math.min(balance, cost)}
                                                aria-valuetext={`${Math.min(balance, cost)} of ${cost} ${tier.materialName}`}>
                                                <i style={{ width: `${Math.min(100, Math.floor((balance / cost) * 100))}%` }} />
                                            </div>
                                            <button
                                                className="aw-forge-btn"
                                                onClick={() => awakeningCreateBloodline(tier.rank, tier.materialKey, cost, !isReady)}
                                                disabled={ritualBusy}
                                            >
                                                <span>{bloodlineForgeBusy ? "Attuning…" : isReady ? `Awaken ${tier.rank}` : "Resume paid ritual"}</span>
                                                <small>{isReady ? "Enter Bloodline Awakening" : `Collect ${remaining} more to begin a new ritual`}</small>
                                                <b aria-hidden="true">→</b>
                                            </button>
                                        </article>
                                    );
                                })}
                            </div>
                        </div>
                        </div>
                    </div>
                </Modal>
            )}

            {showCrafter && (() => {
                const recipes: Array<{ name: string; desc: string; itemId: string; per?: number; levelReq?: number }> = [
                    ...Object.entries(VILLAGE_SUPPLY_GOODS).map(([itemId, good]) => ({ name: good.name, itemId, per: 1, desc: `1× ${good.name} · donate for ${good.provisions} provisions · village only` })),
                    { name: "Pet Treats", desc: "1× Treats (+100 pet XP)", itemId: "pet-treat", per: 1 },
                    { name: "Elemental Treats", desc: "1× Elemental Treats (+250 pet XP)", itemId: "elemental-pet-treat", per: 1 },
                    { name: "Ancient Treats", desc: "1× Ancient Treats (+500 pet XP)", itemId: "ancient-pet-treat", per: 1 },
                    { name: "Master Beast Seal", desc: "1× Master Beast Seal · 2x binding odds on wild pets · level 30", itemId: "beast-seal-master", per: 1, levelReq: 30 },
                    { name: "Aura Dust", desc: "+50 Aura Dust", itemId: "currency:aura-dust" },
                    { name: "Bone Charm", desc: "+1 Bone Charm", itemId: "currency:bone-charm" },
                    // Thrown weapons
                    { name: "Shuriken ×3", desc: "3× Shuriken (18 EP immediate damage, range 4)", itemId: "thrown-shuriken", per: 3 },
                    { name: "Senbon ×1", desc: "1× Senbon (10 EP hit + Wound: 25% of damage dealt per round for 2 rounds, starting next round)", itemId: "thrown-senbon", per: 1 },
                    { name: "Serpent Dust ×1", desc: "1× Serpent Dust (6% poison for 2 rounds, starting next round; light hit + HP damage when the target spends resources on jutsu)", itemId: "thrown-serpent-dust", per: 1 },
                    // Combat items
                    { name: "Smoke Bomb ×1", desc: "1× Smoke Bomb (blocks direct damage for both players for 1 round; Pierce and Wound, Poison, and Drain damage still land)", itemId: "item-smoke-bomb", per: 1 },
                    { name: "Attack Pill ×1", desc: "1× Attack Pill (+15% damage dealt, 2 rounds)", itemId: "item-attack-pill", per: 1 },
                    { name: "Defense Pill ×1", desc: "1× Defense Pill (-15% damage received, 2 rounds)", itemId: "item-defense-pill", per: 1 },
                    // Potions stay stackable in the server-side forge settlement.
                    { name: "Rejuvenation Potion ×1", desc: "1× Rejuvenation Potion (restore 1000 chakra + 1000 stamina in battle, 20 AP, up to 2/fight)", itemId: "potion-rejuvenation", per: 1 },
                    // PVE companion gear — epic/legendary-tier crafts. Each piece
                    // boosts the summoned pet in PvE and wears out after 20 summons.
                    ...petPveGear.map((gear) => ({
                        name: gear.name,
                        desc: `Pet gear · 1× ${gear.name} (equip on a pet, PVE slot). ${gear.desc}. Breaks after ${PET_PVE_DURABILITY} summons.`,
                        itemId: gear.id,
                        per: 1,
                    })),
                    // Battle consumables — reactive single-use items (epic-tier craft).
                    ...petConsumables.map((cons) => ({
                        name: cons.name,
                        desc: `Pet item · 1× ${cons.name} (equip on a pet, Consumable slot). ${cons.desc} in pet battles. Single use.`,
                        itemId: cons.id,
                        per: 1,
                    })),
                ].map(recipe => ({ ...recipe,
                    per: SUPPLY_CRAFT_RECIPES[recipe.itemId]?.count ?? 1,
                    levelReq: SUPPLY_CRAFT_RECIPES[recipe.itemId]?.levelReq,
                }));

                // Themed fallback glyph for a supply recipe with no artwork, picked
                // from the recipe name so each card still reads at a glance.
                const supplyGlyph = (name: string): ReactElement => {
                    const n = name.toLowerCase();
                    if (n.includes("treat")) return <GiMeat />;
                    if (n.includes("dust")) return <GiSparkles />;
                    if (n.includes("charm") || n.includes("bone")) return <GameIcon name="bone" size={30} />;
                    if (n.includes("pill") || n.includes("potion") || n.includes("elixir")) return <GameIcon name="flask" size={30} />;
                    if (n.includes("smoke")) return <GiFlame />;
                    if (n.includes("shuriken") || n.includes("senbon") || n.includes("serpent")) return <GiCrossedSwords />;
                    return <GiSwapBag />;
                };

                // Exact stock, including mined grades, used by every workshop tab.
                const materialsPanel = (
                    <details className="cf-mats">
                        <summary className="cf-mats-head">
                            <span className="cf-mat-sum"><GiStoneStack aria-hidden="true" /> <strong>Your Materials</strong> <span className="cf-mat-total">{Object.keys(CRAFT_MATERIAL_NAMES).filter(id => ownedCount(id) > 0).length} types in stock</span></span>
                            <span className="cf-mat-toggle" />
                        </summary>
                        <div className="cf-mat-grid">
                            {Object.entries(CRAFT_MATERIAL_NAMES).map(([id, label]) => {
                                const count = ownedCount(id);
                                const rarity = hubItemsById.get(id)?.rarity ?? 'common';
                                const Icon = MATERIAL_ICON[id] ?? GiStoneStack;
                                return (
                                    <div key={id} className="cf-mat" data-tier={rarity} data-empty={count === 0 ? "1" : undefined}>
                                        <span className="cf-mat-icon"><Icon size={20} /></span>
                                        <span className="cf-mat-info">
                                            <span className="cf-mat-name">{label}</span>
                                            <span className="cf-mat-meta"><b>{count}×</b> in stock</span>
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </details>
                );

                return (
                    <Modal open={showCrafter} onClose={() => setShowCrafter(false)} bare ariaLabel="Crafter" size="lg" className="central-dialog-shell central-dialog-shell--crafter">
                        <div className="cf-panel">
                            <div className="archives-header">
                                <h2><GiBlacksmith style={HDR_ICON} />Crafter</h2>
                                <button className="danger-button" onClick={() => setShowCrafter(false)}>✕ Close</button>
                            </div>
                            <p className="cf-sub">Forge with mined metal, stitch hides and fiber, and prepare supplies from their listed ingredients. Choose your exact materials before completing a craft.</p>
                            <div className="cf-tabs">
                                <button disabled={namedForgeAnimation !== null} aria-pressed={crafterTab === "supplies"} className={crafterTab === "supplies" ? "active" : ""} onClick={() => setCrafterTab("supplies")}><GiSwapBag />Supplies</button>
                                <button disabled={namedForgeAnimation !== null} aria-pressed={crafterTab === "weapons"} className={crafterTab === "weapons" ? "active" : ""} onClick={() => setCrafterTab("weapons")}><GiCrossedSwords />Weapons</button>
                                <button disabled={namedForgeAnimation !== null} aria-pressed={crafterTab === "armor"} className={crafterTab === "armor" ? "active" : ""} onClick={() => setCrafterTab("armor")}><GiBreastplate />Armor</button>
                            </div>

                            <div className="cf-body">
                            {crafterTab === "supplies" && <>{materialsPanel}

                            {/* ── Special forges: Hollow Gate Key + Dungeon Legendary Relic ──
                                Rendered side-by-side in one compact 2-col grid (crafter-special-*)
                                to save vertical space. Each card keeps its own forge logic. */}
                            <div className="cf-grid cf-special-grid" style={{ marginBottom: 12 }}>
                            {(() => {
                                // Any mix of wildcard and elemental keys forges (api/hollow-gate/_forge-key.ts).
                                const dungeonKeyCount = totalDungeonKeys(character);
                                const fateShardCount = character.fateShards ?? 0;
                                const canCraftWithKeys = dungeonKeyCount >= HOLLOW_GATE_KEY_DUNGEON_KEY_COST;
                                const canCraftWithShards = fateShardCount >= HOLLOW_GATE_KEY_FATE_SHARD_COST;
                                async function craftHollowGateKeyWithDungeonKeys() {
                                    if (!requireServerSettlement("creatorItemCraft") || !beginCraft()) return;
                                    try {
                                        const result = await forgeHollowGateKeyServer(character.name, "dungeonKeys");
                                        if (!result.character) return alert(result.error || "The Hollow Gate Key forge failed.");
                                        // Forged even if refused as stale (see completeCraft).
                                        commitServerCharacter(result.character, result._saveVersion);
                                        gameToast(`You forged a Hollow Gate Key from ${HOLLOW_GATE_KEY_DUNGEON_KEY_COST} Dungeon Keys.`);
                                    } finally {
                                        endCraft();
                                    }
                                }

                                async function craftHollowGateKeyWithFateShards() {
                                    if (!requireServerSettlement("creatorItemCraft")) return;
                                    // Fate Shards are the premium currency, and this sits right under the
                                    // Dungeon Keys forge, so the shard path asks before it spends.
                                    if (!(await gameConfirm(
                                        `Forge 1 Hollow Gate Key for ${HOLLOW_GATE_KEY_FATE_SHARD_COST} Fate Shards? The shards are spent immediately.`,
                                        { title: "Forge Hollow Gate Key", confirmLabel: "Forge Key" },
                                    ))) return;
                                    if (!beginCraft()) return;
                                    try {
                                        const result = await forgeHollowGateKeyServer(character.name, "fateShards");
                                        if (!result.character) return alert(result.error || "The Hollow Gate Key forge failed.");
                                        // Forged even if refused as stale (see completeCraft).
                                        commitServerCharacter(result.character, result._saveVersion);
                                        gameToast(`You forged a Hollow Gate Key from ${HOLLOW_GATE_KEY_FATE_SHARD_COST} Fate Shards.`);
                                    } finally {
                                        endCraft();
                                    }
                                }

                                const ownedKeys = countItem(character, HOLLOW_GATE_KEY_ID);
                                return (
                                    <div className="cf-card cf-special" style={{ borderColor: "var(--purple-500)", boxShadow: "0 0 10px rgba(168,85,247,0.22)" }}>
                                        <strong><GiTempleGate style={COST_ICON} />Hollow Gate Key</strong>
                                        <small>Shrine pass. Bypasses village unlock + 2/day cap.</small>
                                        <small>You own: <strong>{ownedKeys}</strong></small>
                                        <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: "auto" }}>
                                            <button onClick={craftHollowGateKeyWithDungeonKeys} disabled={!canCraftWithKeys || craftBusy}>
                                                {craftBusy
                                                    ? "Forging…"
                                                    : canCraftWithKeys
                                                    ? `Forge (${HOLLOW_GATE_KEY_DUNGEON_KEY_COST} Dungeon Keys)`
                                                    : `Need ${HOLLOW_GATE_KEY_DUNGEON_KEY_COST} Keys (have ${dungeonKeyCount})`}
                                            </button>
                                            <button onClick={() => void craftHollowGateKeyWithFateShards()} disabled={!canCraftWithShards || craftBusy}>
                                                {craftBusy
                                                    ? "Forging…"
                                                    : canCraftWithShards
                                                    ? `Forge (${HOLLOW_GATE_KEY_FATE_SHARD_COST} Fate Shards)`
                                                    : `Need ${HOLLOW_GATE_KEY_FATE_SHARD_COST} Shards (have ${fateShardCount})`}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })()}
                            {(() => {
                                const FRAGMENTS_PER_RELIC = 5;
                                const fragmentCount = countItem(character, DUNGEON_LEGENDARY_FRAGMENT_ID);
                                const relicCount = countItem(character, DUNGEON_LEGENDARY_RELIC_ID);
                                const canForge = fragmentCount >= FRAGMENTS_PER_RELIC;
                                async function forgeRelicFromFragments() {
                                    if (!requireServerSettlement("creatorItemCraft") || !beginCraft()) return;
                                    try {
                                        const result = await forgeServer(character.name, "relic", DUNGEON_LEGENDARY_RELIC_ID, 1);
                                        if (!result.character) return alert(result.error || "The relic forge failed.");
                                        // Forged even if refused as stale (see completeCraft).
                                        commitServerCharacter(result.character, result._saveVersion);
                                        gameToast(`You forged a Dungeon Legendary Relic from ${FRAGMENTS_PER_RELIC} Fragments.`);
                                    } finally {
                                        endCraft();
                                    }
                                }

                                return (
                                    <div className="cf-card cf-special" style={{ borderColor: "var(--gold)", boxShadow: "0 0 10px rgba(230, 196, 119, 0.22)" }}>
                                        <strong><GameIcon name="shard" size={14} style={COST_ICON} />Dungeon Legendary Relic</strong>
                                        <small>Combine Hollow Gate boss fragments into a legendary relic.</small>
                                        <small>Fragments: <strong>{fragmentCount}</strong> · Relics: <strong>{relicCount}</strong></small>
                                        <button style={{ marginTop: "auto" }} onClick={forgeRelicFromFragments} disabled={!canForge || craftBusy}>
                                            {craftBusy
                                                ? "Forging…"
                                                : canForge
                                                ? `Forge (${FRAGMENTS_PER_RELIC} Fragments)`
                                                : `Need ${FRAGMENTS_PER_RELIC} Fragments (have ${fragmentCount})`}
                                        </button>
                                    </div>
                                );
                            })()}
                            {(() => {
                                const shardCount = countItem(character, ELEMENTAL_SHARD_ID);
                                const coreCount = countItem(character, ELEMENTAL_CORE_ID);
                                const canForge = shardCount >= ELEMENTAL_SHARDS_PER_CORE;
                                async function forgeCoreFromShards() {
                                    if (elementalCoreBusy) return;
                                    if (shardCount < ELEMENTAL_SHARDS_PER_CORE) {
                                        alert(`You need ${ELEMENTAL_SHARDS_PER_CORE} Elemental Shards. You have ${shardCount}.`);
                                        return;
                                    }
                                    setElementalCoreBusy(true);
                                    try {
                                        const response = await fetch('/api/weapon/forge-elemental-core', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ playerName: character.name }),
                                        });
                                        const data = await response.json().catch(() => ({})) as { character?: Character; error?: string; _saveVersion?: number };
                                        if (!response.ok || !data.character) {
                                            alert(data.error ?? 'Elemental Core could not be forged.');
                                            return;
                                        }
                                        // Forged even if refused as stale (see completeCraft).
                                        commitServerCharacter(data.character, data._saveVersion);
                                        gameToast(`You forged an Elemental Core from ${ELEMENTAL_SHARDS_PER_CORE} Elemental Shards.`);
                                    } catch {
                                        alert('The forge response was lost. Refresh before trying again.');
                                    } finally {
                                        setElementalCoreBusy(false);
                                    }
                                }
                                return (
                                    <div className="cf-card cf-special" style={{ borderColor: "var(--sj-gold)" }}>
                                        <strong><GameIcon name="shard" size={14} style={COST_ICON} />Elemental Core</strong>
                                        <small>Fuse Hollow Gate elemental shards into a core that attunes a legendary or mythic weapon to one of your awakened elements.</small>
                                        <small>Shards: <strong>{shardCount}</strong> · Cores: <strong>{coreCount}</strong></small>
                                        <button style={{ marginTop: "auto" }} onClick={() => void forgeCoreFromShards()} disabled={!canForge || elementalCoreBusy}>
                                            {elementalCoreBusy
                                                ? "Forging…"
                                                : canForge
                                                ? `Forge (${ELEMENTAL_SHARDS_PER_CORE} Shards)`
                                                : `Need ${ELEMENTAL_SHARDS_PER_CORE} Shards (have ${shardCount})`}
                                        </button>
                                    </div>
                                );
                            })()}
                            </div>

                            <div className="cf-batch" style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 10px", flexWrap: "wrap" }}>
                                <strong>Batch:</strong>
                                {[1, 5, 20].map((q) => (
                                    <button
                                        key={q}
                                        type="button"
                                        className={`cf-qty ${craftQty === q ? "active" : ""}`}
                                        onClick={() => setCraftQty(q)}
                                    >
                                        ×{q}
                                    </button>
                                ))}
                                <small style={{ color: "#9aa0aa" }}>Cost scales with quantity. Capped supplies stop at their carry limit.</small>
                            </div>

                            <div className="cf-grid">
                                {recipes.map((recipe) => {
                                    const fillPct = recipeProgress(recipe.itemId, craftQty);
                                    // Capped consumables (thrown / combat item / potion) can't be
                                    // crafted past the shared carry cap — show the count and gate.
                                    const capItem = recipe.itemId ? hubItemsById.get(recipe.itemId) : undefined;
                                    const cap = capItem ? consumableHoldCap(capItem) : null;
                                    const owned = recipe.itemId ? ownedCount(recipe.itemId) : 0;
                                    const atCap = cap != null && owned + (recipe.per ?? 1) * craftQty > cap;
                                    const canAffordOne = gatheredIngredientsReady(recipe.itemId, craftQty);
                                    const img = itemImage(recipe.itemId);
                                    const ingredientRows = gatheredIngredientRows(recipe.itemId, craftQty);
                                    const supplyGood = VILLAGE_SUPPLY_GOODS[recipe.itemId];
                                    const supplyFee = supplyFeeFor(recipe.itemId);
                                    return (
                                        <div key={recipe.name} className="cf-card">
                                            <div className="cf-card-top">
                                                <div className="cf-thumb">
                                                    {img
                                                        ? <img src={img} alt={recipe.name} loading="lazy" />
                                                        : <span className="cf-thumb-icon">{supplyGlyph(recipe.name)}</span>}
                                                </div>
                                                <div className="cf-card-head">
                                                    <strong>{recipe.name}</strong>
                                                    <small>{recipe.desc}</small>
                                                    {cap != null && (
                                                        <small>In bag: {owned} / {cap}</small>
                                                    )}
                                                </div>
                                            </div>
                                            <CraftIngredientChecklist rows={ingredientRows} />
                                            <div className="cf-meter">
                                                <div className="cf-meter-fill" style={{ width: `${fillPct}%` }} />
                                            </div>
                                            <small className="cf-points">Materials {fillPct}%{readyCountLine(ingredientRows)} · Output ×{(recipe.per ?? 1) * craftQty}</small>
                                            {supplyFee > 0 && <small className="cf-cost">Costs {(supplyFee * craftQty).toLocaleString()} ryo (you have {character.ryo.toLocaleString()}).{supplyGood ? " Supplies you donate count toward your shared limit of 40 provisions a day." : ""}</small>}
                                            <button onClick={event => selectCraftMaterials('supply', recipe.itemId, recipe.name, craftQty, event.currentTarget)} disabled={craftBusy || !canAffordOne || atCap || character.level < (recipe.levelReq ?? 1)}>
                                                {character.level < (recipe.levelReq ?? 1) ? `Level ${recipe.levelReq} required` : atCap ? "At carry limit" : `Craft ×${craftQty}`}
                                            </button>
                                        </div>
                                    );
                                })}
                            </div></>}

                            {crafterTab === "weapons" && <>{materialsPanel}

                            {weaponInfoItem && (
                                <Modal open={true} onClose={() => setWeaponInfoItem(null)} bare ariaLabel={`${weaponInfoItem.name} details`} size="sm">
                                    <div className="modal-box weapon-info-modal">
                                        <button className="modal-close-btn" aria-label="Close" onClick={() => setWeaponInfoItem(null)}>✕</button>
                                        {itemImage(weaponInfoItem.id) && (
                                            <img
                                                src={itemImage(weaponInfoItem.id)}
                                                alt={weaponInfoItem.name}
                                                className="weapon-info-img"
                                            />
                                        )}
                                        <h3 className="weapon-info-name">{weaponInfoItem.name}</h3>
                                        <div className="weapon-info-badge" data-rarity={weaponInfoItem.rarity}>{weaponInfoItem.rarity.toUpperCase()}</div>
                                        <div className="weapon-info-stats">
                                            <div><span>Level Req</span><span>{effectiveItemLevelReq(weaponInfoItem)}</span></div>
                                            <div><span>EP</span><span>{weaponInfoItem.weaponEp ?? 0}</span></div>
                                            <div><span>Effect</span><span>{weaponInfoItem.weaponEffect ?? "—"}</span></div>
                                            {weaponInfoItem.weaponEffect && weaponInfoItem.weaponEffectValue != null && (
                                                <div><span>Effect Value</span><span>{weaponEffectDisplayValue(weaponInfoItem.weaponEffect, weaponInfoItem.weaponEffectValue, weaponInfoItem)}</span></div>
                                            )}
                                            {weaponInfoItem.weaponRange != null && (
                                                <div><span>Range</span><span>{weaponInfoItem.weaponRange}</span></div>
                                            )}
                                        </div>
                                        {weaponInfoItem.description && (
                                            <p className="weapon-info-desc">{weaponInfoItem.description}</p>
                                        )}
                                    </div>
                                </Modal>
                            )}
                            <div className="cf-grid">
                                {craftableWeapons.map((item) => {
                                    const ryo = craftRyoForRarity(item.rarity);
                                    const ready = character.level >= effectiveItemLevelReq(item) && character.ryo >= ryo && gatheredIngredientsReady(item.id);
                                    const fillPct = recipeProgress(item.id);
                                    const img = itemImage(item.id);
                                    const ingredientRows = gatheredIngredientRows(item.id);
                                    // Same reason labels as the supply cards, so a grey Forge says which gate is closed.
                                    const forgeLabel = character.level < effectiveItemLevelReq(item) ? `Level ${effectiveItemLevelReq(item)} required`
                                        : character.ryo < ryo ? "Not enough ryo"
                                            : !gatheredIngredientsReady(item.id) ? "Missing materials" : "Forge";
                                    return (
                                        <div key={item.id} className="cf-card" data-rarity={item.rarity}>
                                            <div className="cf-card-top">
                                                <div className="cf-thumb" data-rarity={item.rarity}>
                                                    {img
                                                        ? <img src={img} alt={item.name} loading="lazy" />
                                                        : <span className="cf-thumb-icon"><GiCrossedSwords /></span>}
                                                </div>
                                                <div className="cf-card-head">
                                                    <div className="cf-card-title">
                                                        <strong>{item.name}</strong>
                                                        <button type="button" className="weapon-info-btn" onClick={() => setWeaponInfoItem(item)} title="View weapon info" aria-label={`View ${item.name} details`}><GiScrollUnfurled aria-hidden="true" /></button>
                                                    </div>
                                                    <small>{item.rarity.toUpperCase()} | Lv {effectiveItemLevelReq(item)} | {item.weaponEp ?? 0} EP | {item.weaponEffect ?? "Weapon"}</small>
                                                    <small className="cf-cost">{ryo.toLocaleString()} ryo</small>
                                                </div>
                                            </div>
                                            <CraftIngredientChecklist rows={ingredientRows} />
                                            <div className="cf-meter">
                                                <div className="cf-meter-fill" style={{ width: `${fillPct}%` }} />
                                            </div>
                                            <small className="cf-points">Materials {fillPct}%{readyCountLine(ingredientRows)}</small>
                                            <button onClick={event => selectCraftMaterials('weapon', item.id, item.name, 1, event.currentTarget)} disabled={!ready || craftBusy}>
                                                {forgeLabel}
                                            </button>
                                        </div>
                                    );
                                })}
                            </div></>}

                            {crafterTab === "armor" && <>{materialsPanel}
                            <div className="cf-grid">
                                {craftableArmor.length === 0 ? (
                                    <p className="hint">No armor recipes yet. An admin can add craftable armor in the item creator.</p>
                                ) : (
                                    craftableArmor.map((item) => {
                                        const ryo = craftRyoForRarity(item.rarity);
                                        const ready = character.level >= effectiveItemLevelReq(item) && character.ryo >= ryo && gatheredIngredientsReady(item.id);
                                        const fillPct = recipeProgress(item.id);
                                        const img = itemImage(item.id);
                                        const ingredientRows = gatheredIngredientRows(item.id);
                                        const forgeLabel = character.level < effectiveItemLevelReq(item) ? `Level ${effectiveItemLevelReq(item)} required`
                                            : character.ryo < ryo ? "Not enough ryo"
                                                : !gatheredIngredientsReady(item.id) ? "Missing materials" : "Forge";
                                        return (
                                            <div key={item.id} className="cf-card" data-rarity={item.rarity}>
                                                <div className="cf-card-top">
                                                    <div className="cf-thumb" data-rarity={item.rarity}>
                                                        {img
                                                            ? <img src={img} alt={item.name} loading="lazy" />
                                                            : <span className="cf-thumb-icon"><GiBreastplate /></span>}
                                                    </div>
                                                    <div className="cf-card-head">
                                                        <strong>{item.name}</strong>
                                                        <small>{item.rarity.toUpperCase()} | Lv {effectiveItemLevelReq(item)} | {equipmentSlotLabel(item.slot)} | {Math.round(armorReductionForItem(item) * 100)}% damage reduction{item.armorQuality && item.armorQuality.toLowerCase() !== item.rarity ? ` (${item.armorQuality})` : ""}</small>
                                                        <small className="cf-cost">{ryo.toLocaleString()} ryo</small>
                                                    </div>
                                                </div>
                                                <CraftIngredientChecklist rows={ingredientRows} />
                                                <div className="cf-meter">
                                                    <div className="cf-meter-fill" style={{ width: `${fillPct}%` }} />
                                                </div>
                                                <small className="cf-points">Materials {fillPct}%{readyCountLine(ingredientRows)}</small>
                                                <button onClick={event => selectCraftMaterials('armor', item.id, item.name, 1, event.currentTarget)} disabled={!ready || craftBusy}>
                                                    {forgeLabel}
                                                </button>
                                            </div>
                                        );
                                    })
                                )}
                            </div></>}

                            {/* -- Named Armor Forge -- */}
                            {crafterTab === "armor" && (() => {
                                const naPts = namedForgePts;
                                const naFill = Math.min(100, Math.floor((naPts / NW_COST) * 100));
                                return (
                                    <div className="nw-forge">
                                        <div className="nw-head">
                                            <span className="nw-title"><GiBreastplate style={HDR_ICON} />Named Armor</span>
                                            <small>Forge a one-of-a-kind armor piece, a tier above mythic. Each roll costs {NW_COST} Fate Shards plus apex materials, and every roll is yours to keep.</small>
                                        </div>

                                        {/* Currency display — same pool as named weapons */}
                                        <div className="nw-wallet">
                                            <div className="nw-currency">
                                                <span><GameIcon name="shard" size={14} style={COST_ICON} />Fate Shards</span>
                                                <strong>{naPts}</strong>
                                            </div>
                                            <div className="nw-total">
                                                Required: <strong>{NW_COST} Fate Shards</strong>
                                            </div>
                                            {namedForgeLocked && (
                                                <div className="nw-total" style={{ color: "var(--red-300)", fontWeight: "bold" }}>
                                                    <GameArtIcon kind="key" size={15} /> Unlocks at Level {NAMED_ITEM_LEVEL_REQ} (you are Level {character.level})
                                                </div>
                                            )}
                                        </div>

                                        <div className="cf-meter" style={{ margin: "4px 0 8px" }}>
                                            <div className="cf-meter-fill" style={{ width: `${naFill}%` }} />
                                        </div>

                                        {/* Slot selector */}
                                        <label className="nw-label" htmlFor="nw-armor-slot">Armor Slot</label>
                                        <select
                                            id="nw-armor-slot"
                                            className="nw-input"
                                            value={namedArmorSlot}
                                            onChange={(e) => setNamedArmorSlot(e.target.value as EquipmentSlot)}
                                        >
                                            {NAMED_ARMOR_SLOTS.map((s) => (
                                                <option key={s.value} value={s.value}>{s.label}</option>
                                            ))}
                                        </select>

                                        <div className="nw-odds">
                                            <div className="nw-odds-title"><GameIcon name="dice" size={14} style={COST_ICON} />Roll Odds</div>
                                            <div className="nw-odds-grid">
                                                {namedArmorSlot === "hand" ? (
                                                    <div className="no-section">
                                                        <div className="no-label">Gauntlet Guard Rule</div>
                                                        <div className="no-rows"><div className="no-row"><span>No damage reduction</span><span className="no-pct">Stats + special</span></div></div>
                                                    </div>
                                                ) : (
                                                    <div className="no-section">
                                                        <div className="no-label">Damage Reduction</div>
                                                        <div className="no-rows">
                                                            <div className="no-row"><span>{Math.round(armorReductionForQuality("Elite") * 100)}% (Elite)</span><span className="no-pct">{(100 / NAMED_ARMOR_QUALITIES.length).toFixed(1)}%</span></div>
                                                            <div className="no-row"><span>{Math.round(armorReductionForQuality("Legendary") * 100)}% (Legendary)</span><span className="no-pct">{(100 / NAMED_ARMOR_QUALITIES.length).toFixed(1)}%</span></div>
                                                            <div className="no-row"><span>{Math.round(armorReductionForQuality("Mythic") * 100)}% (Mythic)</span><span className="no-pct">{(100 / NAMED_ARMOR_QUALITIES.length).toFixed(1)}%</span></div>
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="no-section">
                                                    <div className="no-label">All Offense</div>
                                                    <div className="no-rows">
                                                        {(() => {
                                                            // Gauntlets roll their own, higher offense (shared/named-forge-roll.ts).
                                                            const offense = namedArmorSlot === "hand" ? NAMED_GAUNTLET_OFFENSE : NAMED_ARMOR_STATS;
                                                            return <div className="no-row"><span>+{offense.min} to +{offense.max}</span><span className="no-pct">~{namedForgeUniformPercent(offense.min, offense.max).toFixed(1)}% each</span></div>;
                                                        })()}
                                                    </div>
                                                </div>
                                                <div className="no-section">
                                                    <div className="no-label">All Defense</div>
                                                    <div className="no-rows">
                                                        <div className="no-row"><span>+{NAMED_ARMOR_STATS.min} to +{NAMED_ARMOR_STATS.max}</span><span className="no-pct">~{namedForgeUniformPercent(NAMED_ARMOR_STATS.min, NAMED_ARMOR_STATS.max).toFixed(1)}% each</span></div>
                                                    </div>
                                                </div>
                                                <div className="no-section no-wide">
                                                    <div className="no-label">Special Effect (each {(100 / NAMED_ARMOR_SPECIALS.length).toFixed(1)}% to roll)</div>
                                                    <div className="no-rows">
                                                        {NAMED_ARMOR_SPECIALS.map((special) => (
                                                            <div className="no-row" key={special.kind}>
                                                                <span>{special.kind}</span>
                                                                <span className="no-pct">{special.kind === "Shield"
                                                                    ? `+${special.min} to +${special.max} starting shield`
                                                                    : `${special.min.toFixed(special.decimals)}–${special.max.toFixed(special.decimals)}%`}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    <div className="no-row"><span>Shield rolls uniformly over whole numbers. Percent effects are uniform before rounding to 0.01%; endpoint values are about half as likely.</span></div>
                                                </div>
                                            </div>
                                        </div>

                                        <label className="nw-label" htmlFor="nw-armor-name">Armor Name</label>
                                        <input
                                            id="nw-armor-name"
                                            className="nw-input"
                                            value={namedArmorName}
                                            onChange={(e) => setNamedArmorName(e.target.value)}
                                            placeholder="e.g. Stormveil Plate"
                                        />

                                        <label className="nw-label" htmlFor="nw-armor-flavor">Flavor Text</label>
                                        <textarea
                                            id="nw-armor-flavor"
                                            className="nw-input"
                                            rows={3}
                                            value={namedArmorFlavorText}
                                            onChange={(e) => setNamedArmorFlavorText(e.target.value)}
                                            placeholder="Forged from the scales of the Ash Lizard king…"
                                        />

                                        <label className="nw-label" htmlFor="nw-armor-image">Armor Image</label>
                                        <input
                                            id="nw-armor-image"
                                            type="file"
                                            accept="image/*"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) readImageFile(file, setNamedArmorImage, 25);
                                            }}
                                        />
                                        {namedArmorImage && (
                                            <div>
                                                <img src={namedArmorImage} alt="armor preview" />
                                                <button className="danger-button" onClick={() => setNamedArmorImage("")}>Remove</button>
                                            </div>
                                        )}

                                        {renderNamedRollCost("armor")}

                                        <button
                                            className="nw-roll"
                                            ref={namedArmorRollButtonRef}
                                            onClick={rollNamedArmor}
                                            disabled={!!namedRollBlocker("armor") || namedForgeBusy || namedForgeAnimation !== null}
                                        >
                                            <GameIcon name="dice" size={16} style={HDR_ICON} />
                                            {namedForgeAnimation?.kind === "armor"
                                                ? namedForgeAnimation.phase === "rolling" ? "Rolling armor…" : "Sealing armor…"
                                                : "Roll named armor"}
                                        </button>

                                        {namedArmorRoll && !namedForgeAnimation && (
                                            <div className="nw-result nf-enter">
                                                <div className="nw-label">Your last roll (kept in your inventory)</div>
                                                <div className="nw-stats">
                                                    <div className="nw-stat"><span>Slot</span><strong>{NAMED_ARMOR_SLOTS.find(s => s.value === namedArmorRoll.slot)?.label}</strong></div>
                                                    {namedArmorRoll.slot !== "hand" && <div className="nw-stat"><span>Damage Reduction</span><strong>{Math.round(armorReductionForQuality(namedArmorRoll.armorQuality) * 100)}% ({namedArmorRoll.armorQuality})</strong></div>}
                                                    <div className="nw-stat"><span>All Offense</span><strong>+{namedArmorRoll.offenseVal}</strong></div>
                                                    <div className="nw-stat"><span>All Defense</span><strong>+{namedArmorRoll.defenseVal}</strong></div>
                                                    <div className="nw-stat nw-tag">
                                                        <span>Special</span>
                                                        <strong>
                                                            {namedArmorRoll.special.kind}
                                                            {namedArmorRoll.special.kind === "Shield"
                                                                ? ` +${namedArmorRoll.special.value} shield`
                                                                : ` ${namedArmorRoll.special.value}%`}
                                                        </strong>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* -- Named Weapon Forge -- */}
                            {crafterTab === "weapons" && (() => {
                                const nwPts = namedForgePts;
                                const nwFill = Math.min(100, Math.floor((nwPts / NW_COST) * 100));
                                return (
                                    <div className="nw-forge">
                                        <div className="nw-head">
                                            <span className="nw-title"><GiCrossedSwords style={HDR_ICON} />Named Weapon</span>
                                            <small>Forge a one-of-a-kind hand weapon, a tier above mythic. Each roll costs {NW_COST} Fate Shards plus apex materials, and every roll is yours to keep.</small>
                                        </div>

                                        {/* Currency display */}
                                        <div className="nw-wallet">
                                            <div className="nw-currency">
                                                <span><GameIcon name="shard" size={14} style={COST_ICON} />Fate Shards</span>
                                                <strong>{nwPts}</strong>
                                            </div>
                                            <div className="nw-total">
                                                Required: <strong>{NW_COST} Fate Shards</strong>
                                            </div>
                                            {namedForgeLocked && (
                                                <div className="nw-total" style={{ color: "var(--red-300)", fontWeight: "bold" }}>
                                                    <GameArtIcon kind="key" size={15} /> Unlocks at Level {NAMED_ITEM_LEVEL_REQ} (you are Level {character.level})
                                                </div>
                                            )}
                                        </div>

                                        <div className="cf-meter" style={{ margin: "4px 0 8px" }}>
                                            <div className="cf-meter-fill" style={{ width: `${nwFill}%` }} />
                                        </div>

                                        <div className="nw-odds">
                                            <div className="nw-odds-title"><GameIcon name="dice" size={14} style={COST_ICON} />Roll Odds</div>
                                            <div className="nw-odds-grid">
                                                <div className="no-section">
                                                    <div className="no-label">Damage EP</div>
                                                    <div className="no-rows">
                                                        {NAMED_WEAPON_EP_VALUES.map(v => (
                                                            <div key={v} className="no-row">
                                                                <span>{v}</span><span className="no-pct">{(100 / NAMED_WEAPON_EP_VALUES.length).toFixed(1)}%</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="no-section">
                                                    <div className="no-label">Range</div>
                                                    <div className="no-rows">
                                                        {NAMED_WEAPON_RANGES.map(v => (
                                                            <div key={v} className="no-row">
                                                                <span>{v}</span><span className="no-pct">{(100 / NAMED_WEAPON_RANGES.length).toFixed(1)}%</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="no-section">
                                                    <div className="no-label">All Offenses</div>
                                                    <div className="no-rows">
                                                        <div className="no-row"><span>{NAMED_WEAPON_OFFENSE.min}–{NAMED_WEAPON_OFFENSE.max}</span><span className="no-pct">~{namedForgeUniformPercent(NAMED_WEAPON_OFFENSE.min, NAMED_WEAPON_OFFENSE.max).toFixed(1)}% each</span></div>
                                                    </div>
                                                </div>
                                                <div className="no-section">
                                                    <div className="no-label">Tag Count</div>
                                                    <div className="no-rows">
                                                        <div className="no-row"><span>1 tag ({NAMED_WEAPON_TAG_STRENGTH.single.min}–{NAMED_WEAPON_TAG_STRENGTH.single.max}%; Wound {NAMED_WEAPON_WOUND_STRENGTH.single.min}–{NAMED_WEAPON_WOUND_STRENGTH.single.max}%)</span><span className="no-pct">{100 / NAMED_WEAPON_TAG_COUNTS.length}%</span></div>
                                                        <div className="no-row"><span>2 distinct tags ({NAMED_WEAPON_TAG_STRENGTH.dual.min}–{NAMED_WEAPON_TAG_STRENGTH.dual.max}% ea.; Wound {NAMED_WEAPON_WOUND_STRENGTH.dual.min}–{NAMED_WEAPON_WOUND_STRENGTH.dual.max}%)</span><span className="no-pct">{100 / NAMED_WEAPON_TAG_COUNTS.length}%</span></div>
                                                    </div>
                                                </div>
                                                <div className="no-section no-wide">
                                                    <div className="no-label">Possible Tags (each {NAMED_WEAPON_TAG_APPEARANCE_PERCENT}% to appear per roll)</div>
                                                    <div className="no-tags">
                                                        {NAMED_WEAPON_TAGS.map(t => (
                                                            <span key={t} className="no-chip">{t}</span>
                                                        ))}
                                                    </div>
                                                    {/* Poison has its own weapon ceiling, so its strength is fixed rather than rolled. */}
                                                    <div className="no-row"><span>Each whole percent in a tag&apos;s range is equally likely. Rolled percentages set effect strength; damage and stat bonuses have diminishing returns. Poison is always {WEAPON_POISON_TAG_CAP}%. Heal, Shield, and Drain ignore the rolled percentage: as the only tag a swing heals or shields {WEAPON_FLAT_TAG_SOLO} or drains {WEAPON_DRAIN_TICK_SOLO} HP and chakra per turn; with 2 tags, {WEAPON_FLAT_TAG_SPLIT} and {WEAPON_DRAIN_TICK_SPLIT}. Drain cannot be reduced.</span></div>
                                                </div>
                                                <div className="no-section no-wide">
                                                    <div className="no-label">Tag Formula Notes</div>
                                                    <div className="no-rows">
                                                        <div className="no-row"><span><GameArtIcon kind="roleDefender" size={15} /> Shield</span><span className="no-pct">Flat {WEAPON_FLAT_TAG_SOLO} shield per swing as the only tag, {WEAPON_FLAT_TAG_SPLIT} with 2 tags; limited by your shield cap</span></div>
                                                        <div className="no-row"><span><GameArtIcon kind="vitality" size={15} /> Heal</span><span className="no-pct">Flat {WEAPON_FLAT_TAG_SOLO} HP per swing as the only tag, {WEAPON_FLAT_TAG_SPLIT} with 2 tags</span></div>
                                                        <div className="no-row"><span><GameArtIcon kind="vitality" size={15} /> Siphon</span><span className="no-pct">Restores its rolled percent of damage dealt, after shield and mitigation</span></div>
                                                        <div className="no-row"><span><GameArtIcon kind="elementFire" size={15} /> Ignition</span><span className="no-pct">Makes the target take more damage for 2 rounds, starting next round. Has diminishing returns.</span></div>
                                                        <div className="no-row"><span><GameArtIcon kind="warning" size={15} /> Poison / Drain</span><span className="no-pct">{COMBAT_RESOURCES_V2 ? "Drain removes HP and chakra at turn end. Poison costs HP when jutsu spend chakra or stamina. Both start next round." : "Deals rolled% of enemy chakra as damage per round"}</span></div>
                                                        <div className="no-row"><span><GameArtIcon kind="attack" size={15} /> IDG / Generals / DDT / Reflect / Absorb</span><span className="no-pct">Effects start next round and last 2 rounds. Stat and damage bonuses have diminishing returns; Reflect and Absorb are capped.</span></div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <label className="nw-label" htmlFor="nw-weapon-name">Weapon Name</label>
                                        <input
                                            id="nw-weapon-name"
                                            className="nw-input"
                                            value={namedWeaponName}
                                            onChange={(e) => setNamedWeaponName(e.target.value)}
                                            placeholder="e.g. Void Fang"
                                        />

                                        <label className="nw-label" htmlFor="nw-weapon-flavor">Flavor Text</label>
                                        <textarea
                                            id="nw-weapon-flavor"
                                            className="nw-input"
                                            rows={3}
                                            value={namedWeaponFlavorText}
                                            onChange={(e) => setNamedWeaponFlavorText(e.target.value)}
                                            placeholder="A blade forged from the bones of ancient beasts…"
                                        />

                                        <label className="nw-label" htmlFor="nw-weapon-image">Weapon Image</label>
                                        <input
                                            id="nw-weapon-image"
                                            type="file"
                                            accept="image/*"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) readImageFile(file, setNamedWeaponImage, 25);
                                            }}
                                        />
                                        {namedWeaponImage && (
                                            <div>
                                                <img src={namedWeaponImage} alt="weapon preview" />
                                                <button className="danger-button" onClick={() => setNamedWeaponImage("")}>Remove</button>
                                            </div>
                                        )}

                                        {renderNamedRollCost("weapon")}

                                        {/* A coast Fate Cord (Iron Sovereigns broker): fix the tag count; the tags and percentages still roll. */}
                                        {(character.coastGoods?.["fate-cord"] ?? 0) > 0 && (
                                            <>
                                                <label className="nw-label" htmlFor="nw-fate-cord">Fate Cord ({character.coastGoods?.["fate-cord"]} kept)</label>
                                                <select id="nw-fate-cord" className="nw-input" value={namedWeaponFateCord}
                                                    onChange={(e) => setNamedWeaponFateCord(Number(e.target.value) as 0 | 1 | 2)}>
                                                    <option value={0}>Don't use a Fate Cord</option>
                                                    <option value={1}>Spend one cord for exactly 1 stronger tag</option>
                                                    <option value={2}>Spend one cord for exactly 2 tags</option>
                                                </select>
                                            </>
                                        )}

                                        <button
                                            className="nw-roll"
                                            ref={namedWeaponRollButtonRef}
                                            onClick={rollNamedWeapon}
                                            disabled={!!namedRollBlocker("weapon") || namedForgeBusy || namedForgeAnimation !== null}
                                        >
                                            <GameIcon name="dice" size={16} style={HDR_ICON} />
                                            {namedForgeAnimation?.kind === "weapon"
                                                ? namedForgeAnimation.phase === "rolling" ? "Rolling weapon…" : "Sealing weapon…"
                                                : "Roll named weapon"}
                                        </button>

                                        {namedWeaponRoll && !namedForgeAnimation && (
                                            <div className="nw-result nf-enter">
                                                <div className="nw-label">Your last roll (kept in your inventory)</div>
                                                <div className="nw-stats">
                                                    <div className="nw-stat"><span>Damage EP</span><strong>{namedWeaponRoll.ep}</strong></div>
                                                    <div className="nw-stat"><span>AP Cost</span><strong>40</strong></div>
                                                    <div className="nw-stat"><span>Range</span><strong>{namedWeaponRoll.range}</strong></div>
                                                    <div className="nw-stat"><span>All Offenses</span><strong>+{namedWeaponRoll.offenseVal}</strong></div>
                                                    {namedWeaponRoll.tags.map((t, i) => {
                                                        // Heal/Shield/Drain are flat by tag count; Siphon and Lifesteal ride the
                                                        // hit's damage (Wound's value already says so). The value is the roll,
                                                        // which is what combat applies.
                                                        const dmgScaled = t.name === "Siphon" || t.name === "Lifesteal";
                                                        return (
                                                            <div key={i} className="nw-stat nw-tag">
                                                                <span>Tag {i + 1}</span>
                                                                <strong>
                                                                    {t.name} {namedRollTagValue(t.name, t.percent, namedWeaponRoll.tags.length)}
                                                                    {dmgScaled && <span className="nw-formula"> of hit dmg</span>}
                                                                </strong>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                            </div>
                        </div>
                    </Modal>
                );
            })()}
            {pendingCraft && showCrafter && <CraftMaterialPicker recipe={pendingCraft} owned={id => countItem(character, id)} ryo={character.ryo}
                hasPendingRetry={materials => hasPendingForgeCraft(character.name, pendingCraft.kind, pendingCraft.recipeId, pendingCraft.quantity, materials)}
                opener={pendingCraft.opener} onCancel={() => { pendingCraftRef.current = null; setPendingCraft(null); }} onConfirm={completeCraft} />}
            {namedForgeAnimation && <NamedForgeRevealModal
                {...namedForgeAnimation}
                returnFocusRef={namedForgeAnimation.kind === "weapon" ? namedWeaponRollButtonRef : namedArmorRollButtonRef}
                onContinue={() => setNamedForgeAnimation(null)}
                stats={namedForgeAnimation.kind === "weapon"
                    ? namedWeaponRoll ? [
                        { label: "Damage EP", value: String(namedWeaponRoll.ep) },
                        { label: "AP cost", value: "40" },
                        { label: "Range", value: String(namedWeaponRoll.range) },
                        { label: "All offenses", value: `+${namedWeaponRoll.offenseVal}` },
                        ...namedWeaponRoll.tags.map((tag, index) => ({ label: `Tag ${index + 1}`, value: `${tag.name} · ${namedRollTagValue(tag.name, tag.percent, namedWeaponRoll.tags.length)}` })),
                    ] : []
                    : namedArmorRoll ? [
                        { label: "Slot", value: NAMED_ARMOR_SLOTS.find((slot) => slot.value === namedArmorRoll.slot)?.label ?? namedArmorRoll.slot },
                        ...(namedArmorRoll.slot === "hand" ? [] : [{ label: "Damage reduction", value: `${Math.round(armorReductionForQuality(namedArmorRoll.armorQuality) * 100)}% · ${namedArmorRoll.armorQuality}` }]),
                        { label: "All offense", value: `+${namedArmorRoll.offenseVal}` },
                        { label: "All defense", value: `+${namedArmorRoll.defenseVal}` },
                        { label: "Special", value: `${namedArmorRoll.special.kind} ${namedArmorRoll.special.kind === "Shield" ? `+${namedArmorRoll.special.value} shield` : `${namedArmorRoll.special.value}%`}` },
                    ] : []}
            />}
        </div>
    );
}

/** Deterministic tile index (0-143) for a player name so their map dot is stable across renders */
