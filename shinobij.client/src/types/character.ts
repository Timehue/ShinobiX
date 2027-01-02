import type { TowerRecords } from "../../../shared/tower-progression";
/*
 * Character — the player avatar. Aggregates everything else: stats,
 * equipment, jutsu mastery, pets, currencies, progression flags, daily/
 * weekly counters, story/exam progress, hollow-gate + endless-tower run
 * state.
 *
 * Co-located here:
 *   • HollowGateTileKind / HollowGateTerrain / HollowGateTile /
 *     HollowGateShrineRun — needed by Character.hollowGateRun.
 *   • EndlessTowerRun — needed by Character.endlessTowerRun.
 *   • RewardCurrencyKey / CurrencyRewards — referenced by mission/event
 *     reward payloads but small enough to live next to Character.
 *   • PlayerRecord / ServerPlayerSummary — they embed Character.
 *
 * Extracted from App.tsx.
 */

import type { PendingGatherFind } from '../../../shared/gathering';
import type { PetExpeditionMaterialReward } from '../../../shared/pet-expedition-materials';
import type { Profession, JutsuType, VillageUpgrades } from "./core";
import type { Stats, EquipmentSlots, JutsuMastery } from "./combat";
import type {
    Pet,
    PetBreedingSession,
    PetExpeditionProvision,
    PetExpeditionReturnChoice,
    PetExpeditionReturnOutcome,
    PetExpeditionRisk,
    PetExpeditionType,
} from "./pet";
import type { MasteryFocus } from "../../../shared/activity-spine";
import type { StoryFieldProgress, StoryFieldRecords } from "../../../shared/story-field-work";

// ── Hollow Gate Shrine run state ──────────────────────────────────────────

// Tile kinds (content) and terrain (geometry) live in shared/hollow-gate-board,
// beside the floor generator the server also runs.
import type { HollowGateTileKind, HollowGateTerrain } from "../../../shared/hollow-gate-board";
export type { HollowGateTileKind, HollowGateTerrain };

export type HollowGateTile = {
    solid?: boolean;
    kind: HollowGateTileKind;
    terrain?: HollowGateTerrain;
    // BSP room membership — every floor cell inside a room shares the same
    // roomId so the renderer can light up the entire room when the player
    // steps inside. Corridors and walls get roomId = null.
    roomId?: number | null;
    // Optional decoration sprite index (0-3). Purely visual — does not block
    // movement, no event fires. Sprinkled by the generator into ~12% of empty
    // room cells to break up the floor-texture monotony.
    decoration?: number;
    // Branching-wings membership: which wing this cell belongs to (index into
    // run.wingThemes). Hub/shared cells are undefined. Used by the runtime to
    // seal off the detour you didn't pick. Absent on pre-wings saved runs.
    wing?: number;
    revealed: boolean;
    resolved: boolean;
    // Map memory: true once the tile has EVER been in the visibility flood
    // (seen from inside its room / down a corridor). Seen-but-unstepped tiles
    // draw as a dim "explored" layer after you leave — like a dungeon automap —
    // and are walkable by click-to-move. `revealed` (stepped on) stays the
    // gate for surprise-tile disguise. Absent on old saves (falsy = unseen).
    seen?: boolean;
    // Secret passage (lib/hollow-gate-secrets): a doorway drawn as cracked rock
    // until the player walks into it. Presentation only; it stays walkable.
    secret?: boolean;
    flavor?: string;
};

// Display-only shape of a Hollow Gate run augment (server `augmentDisplay`).
// The reward MULTIPLIER is deliberately absent — it is sealed in the server run
// token and enforced only at settle, never trusted from the client.
export type HollowGateAugmentOffer = {
    id: string;
    label: string;
    description: string;
    rarity: "common" | "rare";
    riskLabel?: string;
    // Combat effect = client-side feel only (untrusted; never affects payout).
    combat?: { kind: string; value: number };
};

// Optional run-shape override — the standard shrine (5 floors, 25×17, the
// Hollow Hound Alpha) when absent. Event gates (e.g. a 1-3 floor festival
// gauntlet with a bespoke final boss) stamp one of these on the run at entry;
// every floor-count / boss / grid decision downstream reads it through
// lib/hollow-gate-variant so a mid-run save resumes with the same shape.
export type HollowGateVariant = {
    id: string;                 // stable id, e.g. "event-festival"
    label?: string;             // display name, e.g. "Festival Gate"
    maxFloor?: number;          // total floors (final floor holds the boss); default HOLLOW_GATE_MAX_FLOOR
    width?: number;             // generated floor dimensions; default HOLLOW_GATE_SHRINE_W/H
    height?: number;
    bossAiId?: string;          // creator/builtin AI id for an event final boss; standard gate uses the Hollow Hound Alpha
    bossName?: string;          // display name for logs/objectives; default "Hollow Hound Alpha"
};

// The shared event-gate announcement (admin-authored, distributed to every
// client through the admin-save content channel like creator content). When
// `active`, the World Map Hollow Gate menu offers the event entry.
export type HollowGateEventConfig = HollowGateVariant & {
    active?: boolean;
    keyCost?: number;           // 0 = free entry, 1 = consumes a Hollow Gate Key (default 1)
    requiresUnlock?: boolean;   // false = event bypasses the village Kage unlock (default false)
    rift?: boolean;             // a Hollow Gate rift: offers the day's breach condition at entry
    updatedAt?: number;         // recency for the admin-content merge
};

export type HollowGateShrineRun = {
    floorFeatures?: import('../../../shared/underground-floor-features').UndergroundFloorFeature[];
    floorFeaturesVersion?: 1;
    wanderers?: import('../../../shared/hollow-gate-wanderers').HollowGateWanderer[];
    width: number;
    height: number;
    playerX: number;
    playerY: number;
    tiles: HollowGateTile[]; // length = width * height, row-major
    /** Server-sealed optional chest detour on this floor; reward uses normal chest rules. */
    detourTileIndex?: number;
    detourExtraSteps?: number;
    riftDistortionId?: string;
    /** The breach condition the player took for this rift, and the steps the server has counted. */
    riftConditionId?: string;
    stepVersion?: number;
    riftSignalTileIndex?: number;
    /** The server's sealed depth once the run went below floor 5 (10, 15 or
     *  20; shared/hollow-gate-depth.ts). Absent on a standard five-floor dive. */
    depthCap?: number;
    /** This week's affix, sealed at the start (shared/hollow-gate-depth.ts). */
    weeklyAffixId?: string;
    floor: number;
    threat: number; // 0..100
    torch: number; // 0..10
    keys: number;
    completed: boolean;
    // Event-gate shape override (see HollowGateVariant above). Absent on
    // standard runs and all legacy saves.
    variant?: HollowGateVariant;
    // Theme assignment per roomId — the renderer uses this to pick which
    // shrine:icon-theme-<theme>-<role> tile to draw for room_floor / door /
    // corridor / wall cells. Old saved runs without this field fall back to
    // the base atlas tiles for terrain.
    roomThemes?: Record<number, string>;
    // Crypt-layout prefab by roomId (lib/hollow-gate-crypt-layout): "room",
    // "hall" or "stair". The renderer paints each room with its prefab's art.
    // Presentation only; absent on BSP floors.
    roomPrefabs?: Record<number, string>;
    // Boss-arena fissure cells (tile index -> stripe 0-2, lib/hollow-gate-arena),
    // stamped by the generator so the eager movement check stays tiny.
    arenaFissures?: Record<number, number>;
    // Random seed baked into the run on creation. Used so the theme picker
    // gives different rooms different themes per-run.
    seed?: number;
    // Clawback-eligible currency balances captured at run entry. On a run death
    // the player loses 50% of (current − entry) per currency; see
    // lib/hollow-gate-run. Absent on legacy in-progress runs → no claw-back.
    entryCurrencies?: Partial<Record<string, number>>;
    // Branching wings (see lib/hollow-gate-wings + docs/hollow-gate-loop.md §8).
    // wingThemes[k] is the theme of wing k ("treasure" | "beast" | "trial").
    // Only the trial wing holds the descend/boss; entering one detour seals the
    // other (sealedWings). committedDetour is the detour wing the player chose
    // (null = none yet). Absent on pre-wings / BSP-fallback runs → no gating.
    wingThemes?: Record<number, string>;
    sealedWings?: number[];
    committedDetour?: number | null;
    // Hollow Shard in-run consumables (Phase 3, see lib/hollow-gate-shards):
    //   wardSteps      — remaining steps where Threat does not build (Hollow Ward)
    //   diviner        — the floor map has been fully revealed (Diviner's Eye)
    //   secondWindArmed — a Second Wind revive charge is held; auto-spent on death
    wardSteps?: number;
    diviner?: boolean;
    secondWindArmed?: boolean;
    // ── Server-authoritative run layer (flag `hollowGateServer.v1`, default OFF;
    //    see lib/hollow-gate-server + api/hollow-gate/*). All optional: a legacy
    //    or no-token (fallback) run simply omits them and behaves as before.
    //   runToken      — single-use run token minted by /api/hollow-gate/start;
    //                   settle credits min(claimed, sealed ceiling) against it.
    //   serverSeed    — the run seed sealed in the token (Tier-2 regen, later).
    //   augmentOffers — the 3 display-only augments the SERVER rolled at start.
    //   chosenAugment — the picked augment (display only; its reward multiplier
    //                   stays SEALED server-side, never on the client/save).
    runToken?: string;
    serverSeed?: string;
    augmentOffers?: HollowGateAugmentOffer[];
    chosenAugment?: HollowGateAugmentOffer | null;
    // Resume pointer for the server-owned combat board. It contains no combat
    // result or reward data; the API revalidates it against the run token.
    activeCombat?: {
        runId: string;
        nodeId: string;
        floor: number;
        kind: "battle" | "elite" | "ambush" | "beast" | "boss";
        mode?: "pve" | "pet";
    };
    // Untrusted run tallies claimed at settlement. The server clamps each to
    // the sealed run depth before committing XP or high-value items.
    earnedXp?: number;
    earnedFragments?: number;
    earnedVeils?: number;
};

// ── Endless Tower run state ───────────────────────────────────────────────

export type EndlessTowerRun = {
    runToken?: string;
    wave: number;
    bankedRyo: number;
    bankedXp: number;
    startedAt: number;
    // Highest 5-kill milestone (5, 10, 15, 20, ...) already credited
    // during this run. Reset to 0 each new run. Lets the milestone
    // grant survive client reloads without double-paying when the same
    // wave is re-confirmed.
    highestMilestoneClaimed?: number;
};

// ── Reward currencies ─────────────────────────────────────────────────────

export type RewardCurrencyKey =
    | "fateShards"
    | "honorSeals"
    | "boneCharms"
    | "auraStones"
    | "auraDust"
    | "mythicSeals";

export type CurrencyRewards = Partial<Record<RewardCurrencyKey, number>>;

export type ClanPointHistoryEntry = {
    id: string;
    ts: number;
    source: string;
    amount: number;
    weekKey: string;
    metadata?: Record<string, unknown>;
};

export type ClanExchangePurchases = {
    weekly?: Record<string, Record<string, number>>;
    monthly?: Record<string, Record<string, number>>;
    oneTime?: Record<string, boolean>;
};

// ── Battle history (reflection log) ────────────────────────────────────────
// A capped, display-only record of your recent fights so you can re-read the
// combat log on the Profile "Battles" tab. Carries NO rewards/currency — purely
// the narrated log — so it needs no server-authoritative gating (the save
// handler just caps the array length). See lib/battle-log-history.

export type { BattleHistoryActorRole, BattleHistoryAction, BattleHistoryEntry } from "../../../shared/battle-history-types";
import type { BattleHistoryEntry } from "../../../shared/battle-history-types";

// Narrative receipts are presentation/history state only. They never prove a
// reward or combat outcome; those remain owned by the sealed story endpoints.
export type StoryChoiceReceipt = {
    version: 1;
    eventId: string;
    pageId: string;
    choiceId: string;
    pageIndex: number;
    choiceIndex: number;
    nextPage: number;
    trait?: string;
    battle?: boolean;
    /** Reusable callback hub: distinct choices on this page may each occur once. */
    revisitable?: boolean;
};

export type StoryCursor = { pageIndex: number; lineIndex: number };

export type StorySceneResume = StoryCursor & {
    version: 1;
    eventId: string;
    history: StoryCursor[];
};

export type PendingStoryReport = {
    version: 1;
    kind: "interlude" | "road";
    eventId: string;
    trait: string;
    status?: "conflict";
    recordedTrait?: string;
};

export type StoryEpilogueReceipt = {
    version: 1;
    chapterEventId: string;
    lane: string;
    status: "pending" | "seen";
    /** Snapshot taken at the verified first clear so later traits cannot rewrite the ending. */
    presentationTraits: string[];
};

// ── Character ─────────────────────────────────────────────────────────────

export type Character = {
    playerModel?: import('../../../shared/player-model-ref').PlayerModel;
    playerModelSlots?: import('../../../shared/player-model-ref').PlayerModelSlots;
    sectorBuildings?: import('../../../shared/sector-building-types').SectorBuildingProgress;
    residence?: import('../../../shared/residence').HomeProgress;
    resourceGathering?: import('../../../shared/resource-gathering').ResourceGatheringState;
    gatheringToolUses?: Record<string, number>;
    pendingGatherFinds?: PendingGatherFind[];
    gatherIntroSeen?: boolean;
    /** Server owned: highest weapon and armor tier bought or crafted. A client write is discarded. */
    gearTierUnlocks?: { weapon: number; armor: number };
    /** Named weapon and armor ids that have been equipped at least once. Server owned; those pieces cannot be listed at the Sunscar Exchange. */
    equippedNamedGear?: string[];
    name: string;
    /** Mutable public/login name. name remains the stable account ID. */
    accountName?: string;
    village: string;
    specialty: JutsuType;
    bloodline: string;
    avatarImage?: string;
    starterWorldModel?: import('../../../shared/player-model-ref').StarterWorldModel;
    level: number;
    xp: number;
    ryo: number;
    bankRyo: number;
    honorSeals: number;
    auraDust: number;
    auraSphereLevel: number;
    redeemedAuraFeeds?: string[];
    fateShards: number;
    // Hollow Gate-only currency (earned in the shrine, spent only on shrine
    // consumables + the Shrine Attunement tree). Optional: absent on legacy
    // saves → treated as 0. See lib/hollow-gate-run + docs/hollow-gate-loop.md.
    hollowShards?: number;
    // Coast of Exiles faction currency (docs/coast-of-exiles-plan.md). Server-owned;
    // absent on older saves, read as 0.
    tideCoins?: number;
    // Coast of Exiles standing per faction, and the faction pledged to. Server-owned.
    coastStanding?: Partial<Record<'banner' | 'sovereigns' | 'wild' | 'nameless' | 'veil', number>>;
    coastPledge?: { faction: 'banner' | 'sovereigns' | 'wild' | 'nameless' | 'veil'; at: number } | null;
    /** Coast specialty goods kept until used on an expedition; server-owned. */
    coastGoods?: { 'cartographers-seal'?: number; 'illuminated-page'?: number; 'fate-cord'?: number; 'trait-cord'?: number };
    // Shrine Attunement — permanent Hollow Gate upgrades bought with shards
    // (nodeId → rank). Server-clamped in api/save. See lib/hollow-gate-attunement.
    hollowGateAttunement?: Record<string, number>;
    hp: number;
    maxHp: number;
    chakra: number;
    maxChakra: number;
    stamina: number;
    maxStamina: number;
    rankTitle: string;
    customTitle?: string;
    /** Server-verified ornament. Old saves have no selection. */
    avatarBanner?: string;
    storyTitle?: string;
    /** Another player's equipped bloodline as the roster shows it: name and lore only. */
    publicBloodline?: { name: string; lore?: string };
    // Last ~10 fights you've had, newest first — the Profile "Battles" tab reads
    // this to let you re-read recent combat logs. Display-only (no rewards);
    // the save handler caps its length. See lib/battle-log-history.
    battleHistory?: BattleHistoryEntry[];
    // Player-authored "Nindo" — a customizable profile creed written in a safe
    // BBCode subset ([b]/[i]/[color]/[img]/[url]/…), rendered to React nodes by
    // lib/nindo-bbcode (never raw HTML). Shown on the player's own Profile and on
    // every viewer's UserView. Public by default (not in ROSTER_STRIP_CHAR_FIELDS);
    // moderated + length-capped server-side in api/save.
    nindo?: string;
    // Chosen Nindo banner preset id (see lib/nindo-backgrounds). Cosmetic + public;
    // server allowlists it in api/save. Absent/"" = plain card.
    nindoBg?: string;
    storyTraits?: string[];
    /** Immutable per-decision narrative history. Bounded/sanitized by the save API. */
    storyChoices?: StoryChoiceReceipt[];
    /** Last witnessed cursor for an unfinished auto-triggered story scene. */
    storyScene?: StorySceneResume | null;
    /** Choice-time reports waiting for matching server acknowledgement. */
    pendingStoryReports?: PendingStoryReport[];
    /** One pending/seen aftermath receipt per village finale chapter. */
    storyEpilogues?: StoryEpilogueReceipt[];
    storyProgress: number;
    /** Only the Compact handler can change this server-owned journal. */
    compactCase?: import("../../../shared/compact-case").CompactCampaign;
    storyVillage: string;
    /** Optional recommendation preference; it never changes rewards or access. */
    masteryFocus?: MasteryFocus;
    /** Warfront (Tactical Arena) pre-match loadout picks — opening stance, team
     *  doctrine and the silent War-Council auto-buy policy. Lives on the ACCOUNT
     *  (this save), not the device, so the same shinobi fights with the same plan
     *  from any browser. Loose strings: PetArena validates each on read and falls
     *  back to its default for anything unknown. Never changes rewards or access. */
    warfrontLoadout?: { stance?: string; doctrine?: string; autoBuy?: string };
    /** Account-level progress through Tamer Tomoe's pet-battle field guide.
     *  Presentation only: it changes tutorial availability, never rewards,
     *  combat rules, or mode access. Sanitized and bounded by api/save. */
    petTutorialProgress?: {
        version: number;
        completedLessonIds: Array<"bond" | "showdown" | "colosseum" | "party" | "ladder" | "warfront" | "gauntlet">;
    };
    equippedBloodlineId?: string;
    /** Server-stamped for public lists only. Combat reads `specialty`. */
    equippedDiscipline?: string;
    /** Ranked Format's player-chosen weapon (api/pvp/_ranked-format.ts) — one
     *  of RANKED_FORMAT_LEGENDARY_WEAPON_IDS. Applies to both ranked 1v1 and
     *  ranked 2v2, which otherwise equalize stats/gear for both fighters. */
    rankedFormatWeaponId?: string;
    stats: Stats;
    unspentStats: number;
    equippedJutsuIds: string[];
    inventory: string[];
    // Counted stacks for non-unique items (consumables, throwables, scrolls,
    // pet food/gear, dungeon shards — see `stackableItemIds`). One entry per
    // distinct item id with a quantity, so bulk consumables don't burn one
    // `inventory` array slot per copy (which used to silently overflow the
    // server-side inventory cap). MUST stay an array (not a Record) so the
    // save merge in api/_utils.ts `mergePreservingImages` takes it verbatim —
    // a keyed object would resurrect deleted stacks. See lib/inventory.ts.
    itemStacks?: { itemId: string; count: number }[];
    /** Pending Sunscar Exchange transfer receipts, owned by the server. */
    sunscarExchangeReceipts?: string[];
    sunscarRally?: import('../../../shared/sunscar/rally-championship').RallyProgress;
    sunscarCaravan?: import('../../../shared/sunscar/caravan-types').CaravanProgress;
    /** Server-issued certificates, each covering half of one Broker sealed crate's stake. */
    brokerCertificates?: number;
    brokerCrateLedger?: import('../../../shared/sunscar/broker-certificates').BrokerCrateLedger;
    equipment: EquipmentSlots;
    jutsuMastery: JutsuMastery[];
    pets: Pet[];
    activePetId?: string;
    // Second active pet — the default 2v2 arena partner (reserve). Unlike
    // activePetId (the PvE summon) this pet is never summoned in PvE; it only
    // pre-fills the 2v2 reserve slot, which stays overridable per battle.
    activePetId2v2?: string;
    // Server-owned, account-wide breeding/nursery state. Hidden offspring
    // identity is never stored here; it lives in a private server record.
    petBreeding?: PetBreedingSession | null;
    petBreedingMigrationVersion?: number;
    petBreedingReceipts?: string[];
    petBreedingHatchReceipts?: Array<{ sessionId: string; petId: string; destination?: "roster" | "sanctuary"; revealPending?: boolean; revealedAt?: number }>;
    petBreedingProgressReceipts?: string[];
    tileCards: string[];
    savedTileDeck?: string[];
    // ── Shinobi Chronicle Showdown (compatibility field names retained) ──────────
    // Compatibility identifiers remain stable so existing saves, missions and
    // achievements migrate to Chronicle Showdown in place.
    cardClashDeck?: string[];
    cardClashWins?: number;
    cardClashLosses?: number;
    cardClashDraws?: number;
    // UTC date (YYYY-MM-DD) of the most recent Chronicle Showdown win — gates the
    // once-per-day first-win ryo bonus.
    cardClashDailyWinDate?: string;
    // Legacy one-time tutorial flag retained for older saves.
    cardClashTutorialSeen?: boolean;
    // Current Chronicle rules tutorial acknowledged by the player.
    cardClashTutorialVersion?: number;
    // ── Echoes of War (Celestial Tower Chronicle Showdown campaign) ──────────
    // Chronicle Points: SERVER-OWNED card currency. Credited by the ai-move
    // echoes settle, card battles (free-play, clan-war and sector-war duels, the
    // Dungeon Card seal, Rift card ambushes, sector garrisons; see
    // api/card-clash/_card-cp.ts), the pack surplus conversion and the Ancient
    // Chest duplicate card; spent only through the server pack endpoints.
    chroniclePoints?: number;
    // SERVER-OWNED per-encounter campaign record (wins + first-clear stamp).
    // Written only by the ai-move echoes settle; a generic save mirrors it.
    echoesOfWar?: Record<string, { wins: number; firstClearAt?: number; firstClearBattleBeat?: import("../../../shared/echoes-witness").EchoesBattleBeat }>;
    // SERVER-OWNED Card Hall ladder record: bouts won, in ladder order.
    // Written only by the ai-move settle; a generic save mirrors it.
    hallLadder?: import("../../../shared/hall-ladder-contract").HallLadderRecord;
    /** Server-sealed first witness answer for each completed Echoes age. */
    echoesWitnessChoices?: import("../../../shared/echoes-witness").EchoesWitnessChoices;
    // Client-owned story-seen display flags (which scenes have been watched).
    echoesStorySeen?: Record<string, { pre?: boolean; post?: boolean }>;
    element?: string;
    elements?: string[];
    // Per-weapon elemental attunement (weaponId → element). SERVER-OWNED: written
    // only by api/weapon/apply-elemental-core.ts (which spends one Elemental Core),
    // and the save sanitizer re-injects the stored copy so a tampered save can't
    // attune a weapon it didn't earn. Overlaid onto the weapon's `weaponElement`
    // in combat (server: resolveEquippedPvpItems; client: getAllItems) so an
    // attuned legendary/mythic weapon rides the wielder's bloodline damage boost.
    weaponElements?: Record<string, string>;
    claimedAwakenings?: string[];
    redeemedAwakeningActions?: string[];
    activeDungeonRun?: {
        token: string;
        startedAt: number;
        entry?: "free" | "key";
        presentationEventId?: string;
        /** The run's Relic Dungeon element (shared/elemental-dungeons.ts). */
        element?: "Fire" | "Water" | "Wind" | "Earth" | "Lightning";
        /** Which key a keyed run spent: the element's own key or the wildcard. */
        spentKeyId?: string;
        sector?: number;
        exploreReceiptId?: string;
        combatAuthorityVersion?: number;
        wardenDefeated?: boolean;
        wardenProofId?: string;
        wardenProfileId?: string;
        wardenLastOutcome?: "win" | "loss" | "draw" | "forfeit";
        cardAuthorityVersion?: number;
        cardLastOutcome?: "player" | "opponent" | "draw";
        cardLastProofId?: string;
        cardSettledAt?: number;
        cardDefeated?: boolean;
        cardProofId?: string;
        cardDefeatedAt?: number;
        petAuthorityVersion?: number;
        petLastOutcome?: "win" | "loss" | "draw";
        petLastProofId?: string;
        /** Existing server bindings for the Rare Beast seal and the boss's Beast Hold. */
        petArenaSessionId?: string;
        petHoldArenaSessionId?: string;
        petHoldLastProofId?: string;
        petHoldLastOutcome?: "win" | "loss" | "draw";
        petSettledAt?: number;
        petLastPetIds?: string[];
        petDefeated?: boolean;
        petProofId?: string;
        petDefeatedAt?: number;
    } | null;
    /** Server-issued nonce for each accepted built-in field contract. */
    serverFieldMissionRuns?: Record<string, { missionId: string; runId: string; acceptedAt: number }>;
    /** Proof-bound AI/PvP raid settlement ledger; never synthesized by the client. */
    raidProgressionSettlements?: Array<{
        version: 1;
        proofId: string;
        proofAt: number;
        fetchMissionsCredited: string[];
        xpAwarded: number;
        missionsCompleted: Array<{ id: string; name: string; xpReward: number }>;
        bonusRyo: number;
        bonusSeals: number;
        territoryDamage: number;
        sector?: number;
        settledAt: number;
    }>;
    serverFreeDungeonProbeDate?: string;
    serverFreeDungeonProbesToday?: number;
    /** Durable server receipts make free-dungeon hit/miss probes replayable after lost ACKs. */
    serverFreeDungeonProbeReceipts?: Array<{
        requestId: string;
        day: string;
        sector: number;
        found: boolean;
        token: string;
        at: number;
        resolvedAt?: number;
    }>;
    redeemedDungeonRuns?: string[];
    redeemedHollowGateRuns?: string[];
    /** Server-authored activity receipts used for permanent achievement progress. */
    redeemedCrafts?: string[];
    redeemedNamedForges?: string[];
    /** Receipts of schematic builds (api/craft/schematic.ts). Server-owned. */
    redeemedSchematicBuilds?: string[];
    redeemedWandererQuests?: Array<string | Record<string, unknown>>;
    redeemedQuestbookRuns?: Array<string | Record<string, unknown>>;
    tournamentWinReceipts?: string[];
    boneCharms: number;
    auraStones: number;
    mythicSeals: number;
    clan?: string;
    clanFounder?: boolean;
    clanPoints?: number;
    weeklyClanPoints?: number;
    weeklyClanPointsWeek?: string;
    lifetimeClanPoints?: number;
    clanPointHistory?: ClanPointHistoryEntry[];
    clanExchangePurchases?: ClanExchangePurchases;
    profession?: Profession;
    professionRank?: number;
    professionXp?: number;
    professionChosenAt?: number;
    /** Legacy audit latch from the retired one-time-free-change system. */
    professionRespecUsed?: boolean;
    // Shinobi Supporter subscriber entitlement — SERVER-OWNED. Written ONLY by
    // api/_subscription.ts, never by a client save: api/save/[name].ts forces it
    // from the stored record via ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS. Drives
    // the subscription perks (see lib/entitlements.ts). Absent/inactive →
    // treated as non-subscriber.
    //
    // The KEY IS STILL `patreon` on purpose: it is live save data, and renaming
    // it would mean migrating every save plus the ownership ledger and golden
    // master, with silent perk loss as the failure mode. The Patreon rail was
    // removed 2026-08-28 when the storefront moved to Play Billing; the field is
    // provider-agnostic and stays.
    patreon?: {
        userId: string;
        tier: string;
        active: boolean;
        entitledCents: number;
        since?: number;
        updatedAt: number;
        // Admin-comped subscriptions auto-expire at this epoch-ms (the entitlement
        // check treats a lapsed comp as inactive — no cron needed). Absent for
        // provider-driven subs, which flip off when the provider says so.
        expiresAt?: number;
        source?: 'patreon' | 'admin';
    };
    // Account creation timestamp (ms). Used to gate Vanguard rewards from
    // killing brand-new alt accounts. Backfilled to Date.now() on first
    // save if missing (existing characters get a "now" stamp on rollout).
    createdAt?: number;
    // Vanguard daily tracking (separate reset date so Vanguard counters
    // don't interfere with other daily counter resets).
    dailyHonorSealsEarned?: number;
    dailyHonorSealsByTarget?: Record<string, number>;
    vanguardDailyResetDate?: string;
    // Daily expedition collection tracking (UTC), including historical first-run bonuses.
    lastExpeditionClaimDate?: string;
    expeditionsClaimedToday?: number;
    expeditionStartAllowance?: { date: string; count: number };
    petExpeditionLog?: Array<{
        id: string;
        settledAt: number;
        petId: string;
        petName: string;
        expType: PetExpeditionType;
        risk: PetExpeditionRisk;
        provision: PetExpeditionProvision;
        returnChoice: PetExpeditionReturnChoice;
        returnOutcome: PetExpeditionReturnOutcome;
        outcomeLabel: string;
        story: string;
        sector: number;
        place: string;
        region: string;
        biome: string;
        ryo: number;
        petXp: number;
        tamerXp: number;
        foundBone: number;
        foundAura: number;
        foundFate: number;
        materialRewards?: PetExpeditionMaterialReward[];
        happinessCost: number;
        firstExpedition: boolean;
        escortBonus: boolean;
    }>;
    // Clan Seal donation per-day cumulative cap tracking (UTC).
    dailyDonatedSeals?: number;
    dailyDonationDate?: string;
    // Pet escort one-shot bonus: when a Vanguard from this Pet Tamer's clan
    // wins a raid with an active pet and this Pet Tamer has an open escort
    // offer, server stamps this flag. Consumed (cleared) on next expedition
    // collect, applying +20% Tamer XP for that one expedition.
    petEscortBonusReady?: boolean;
    clanBattleContrib: number;
    clanEventContrib: number;
    clanMissionContrib: number;
    totalStatsTrained?: number;
    totalMissionsCompleted?: number;
    /** Every village war mission ever claimed (server-owned); villageWarMissionsCompleted is today's. */
    villageWarMissionsLifetime?: number;
    totalAiKills?: number;
    // Active sector-wanderer quest (display mirror; server seals the real baseline
    // + reward in KV). Additive/optional — old saves read it as "no quest".
    activeWandererQuest?: { id: string; target: number; baseline: number } | null;
    // Active courier favor picked up from a road wanderer. Display mirror only;
    // api/sector/wanderer-service.ts seals the destination/reward in KV.
    activeWandererFavor?: { id: string; originSector: number; targetSector: number; giver: string; expiresAt: number } | null;
    // Active tracker trail (shared/tracker-trail.ts). Display mirror only;
    // api/sector/_tracker-trail.ts owns the route and the final pet encounter.
    activeTrackerTrail?: { id: string; requestId: string; giver: string; originSector: number; sectors: [number, number]; step: 0 | 1; expiresAt: number } | null;
    // Consecutive sector-wanderer robbers fended off. At 5 the next bandit springs
    // an ambush (3 robbers + a boss); resets to 0 on a loss or after the ambush.
    robberStreak?: number;
    // A bandit who beat you becomes your rival — it returns (escalating with each
    // win over you) until you put it down. Additive/optional. tier = times it bested you.
    wandererNemesis?: { name: string; level: number; tier: number } | null;
    // War mercenaries hired this war (display mirror; the server's NX marker is the
    // real once-per-war-per-tier guard). When warId ≠ the active war, the contract
    // has reset and the client shows none hired. Additive/optional.
    warMercs?: { warId: string; tiers: string[] } | null;
    // Active multi-stage "epic" from the Quest Book (display mirror; api/sector/questbook.ts
    // seals the real stage + baseline + branch choices + timer deadline in KV). One epic
    // at a time. Additive/optional. `deadline` (ms epoch) is set on timed stages;
    // `choices` maps a branch stage key → the chosen option key.
    activeQuestbook?: { id: string; stage: number; baseline: number; target: number; deadline?: number | null; choices?: Record<string, string> } | null;
    // Active Hollow Gate Rift quest (wandering-AI quest into a scaled event gate;
    // api/sector/rift-quest.ts seals the real baseline + reward in KV). Display
    // mirror only. `stage`: "travel" until the player reaches the rift structure,
    // "descend" once they are there. Additive/optional. See lib/hollow-rifts.
    activeRiftQuest?: { id: string; targetSector: number; stage: "travel" | "descend"; baseline: number; bossName: string } | null;
    /** Server-owned proof that a rift's authored aftermath became eligible. */
    riftFirstClears?: Record<string, { at: number; runToken?: string; combatRunId?: string }>;
    /** Server-owned bridge from the exact rift boss settlement to rift completion. */
    riftQuestBossReceipt?: { riftId: string; runToken: string; combatRunId: string; acceptedAt: number; clearedAt: number } | null;
    // Active one-shot story reckoning from a named village character. Display
    // mirror only; api/sector/story-reckoning.ts seals the true baseline/reward.
    activeStoryReckoning?: { id: string; stage: "task" | "return"; metric: "totalAiKills" | "totalTilesExplored"; baseline: number; target: number; dropItemId: string; fieldWork?: StoryFieldProgress } | null;
    /** Exact field decisions, recorded by the reckoning endpoint. */
    storyFieldRecords?: StoryFieldRecords;
    // Epoch ms until which the roaming rift-giver stays quiet after a clear.
    riftCooldownUntil?: number;
    // One-time Chronicle Scribe "traveler's codex" latch — set server-side by
    // /api/card-clash/claim-starter; retires the roaming scribe NPC. Mirror of
    // the server flag (preserved against stale saves in api/save/[name].ts).
    starterCardsClaimed?: boolean;
    // Cosmetic titles earned from completing Quest Book epics. Additive/optional.
    questTitles?: string[];
    // Persistent world-standing flags from epic branch choices (e.g. "goro-spared").
    // Additive/optional — drives later flavor reactions.
    questStandings?: string[];
    // Per-NPC anti-spam cooldowns for sector wanderers (wanderer id → expiry ms).
    // Set when you take a repeatable reward from a wanderer (fight/gift/pet/card) so
    // that NPC vanishes for a few hours. Additive/optional; expired entries are pruned.
    wandererCooldowns?: Record<string, number>;
    // Per-NPC relocation for sector wanderers (wanderer id → destination sector).
    // Set alongside the cooldown when you interact with a wanderer, so it doesn't
    // reappear in the SAME sector when its cooldown lifts — it wanders off to the
    // recorded sector instead. Additive/optional; self-clears each 6h roster window.
    wandererMoves?: Record<string, number>;
    // Lightweight flavor memory for repeated road encounters by archetype/id.
    // Cosmetic only; no rewards or authority depend on this client mirror.
    wandererMemories?: Record<string, number>;
    elderWinDays?: Array<{ day: string; village: string; pvp: number; pve: number }>;
    totalPvpKills?: number;
    monthlyPvpKills?: number;
    pvpKillMonth?: string;
    totalVillageRaids?: number;
    villageWarMissionDate?: string;
    villageWarRaidProgress?: number;
    villageWarMissionsCompleted?: number;
    // Per-day bounty for raiding the war ground. Set on the first
    // war-ground raid of each UTC day; gates the inline +500 ryo +
    // 1 Fate Shard bounty so it can only be claimed once per day.
    warGroundBountyDate?: string;
    // Lifetime village war stats — incremented at war-end claim time
    // by the server war-reward claim. Drive the Hall of Legends leaderboards.
    warsWon?: number;             // wars where this player qualified for the winner crate
    warMvpCount?: number;         // wars where this player was MVP on either side
    lifetimeWarDamage?: number;   // sum of contribution damage across all wars touched
    // Personal Village Merit — the server-owned, sanitizer-pinned metric that
    // gates a Kage challenge (250 required). Written only by server-authoritative
    // village-support endpoints; the client displays it read-only. See
    // api/village/_village-merit.ts.
    villageMerit?: number;
    totalTilesExplored?: number;
    // Relic-survey quest (wq-relic-survey). SERVER-OWNED: api/world/_explore.ts
    // appends the biome of each tile walked, and accepting the quest resets both.
    // The client only READS these — a client write is discarded by the save
    // sanitizer (server-mirror-char in api/save/_state-ownership.ts).
    relicSurvey?: string[];
    relicSurveyCount?: number;
    totalTournamentsCompleted?: number;
    totalEndlessTowerWins?: number;
    totalPetWins?: number;
    defeatedAiIds?: string[];
    // Per-AI defeat counts (id → kills), powering the Bestiary kill-count tiers.
    aiKills?: Record<string, number>;
    rankedRating?: number;
    rankedWins?: number;
    rankedLosses?: number;
    // Ranked 2v2 duo ladder — its OWN rating, deliberately separate from the
    // solo one above: a duo result says nothing about solo skill, and merging
    // them would let a strong partner inflate a solo rank. Default 1000 Elo.
    ranked2v2Rating?: number;
    ranked2v2Wins?: number;
    ranked2v2Losses?: number;
    // Pet ranked 1v1 ladder — account-level (one rating per player, not
    // per-pet). Mirrors the player ranked fields above. Default 1000 Elo.
    petRankedRating?: number;
    petRankedWins?: number;
    petRankedLosses?: number;
    // Ranked seasons: count of ranked seasons finished #1 (player OR pet ladder),
    // stamped by the season-rollover job. Drives the "Season Champion" achievement.
    rankedSeasonsWon?: number;
    // Profession mastery: points spent per mastery-tree node (nodeId → ranks).
    // Mastery LEVEL (the point budget) is derived from profession XP earned past
    // rank 10; this only records how the player has allocated those points.
    // PvE/utility only — see lib/profession-mastery.ts. Validated server-side.
    masterySpec?: Record<string, number>;
    clanContribMonth?: string;
    guardQueued?: boolean;
    hospitalized?: boolean;
    // Server-authoritative hospital admission timestamps (epoch ms). Stamped by
    // api/save/[name].ts when hospitalized flips false→true and enforced by
    // api/player/heal.ts on discharge. The Hospital screen reads hospitalizedUntil
    // to drive the free-checkout countdown so it survives a refresh (the old
    // ephemeral client-only entry-time was lost on reload, trapping admitted
    // players). Kept in sync server-side; the client never re-stamps them.
    hospitalizedUntil?: number;
    hospitalizedAt?: number;
    lastDischargeAt?:number;
    firstPactHospitalReturn?:import('../../../shared/first-pact-recovery').FirstPactHospitalReturn|null;
    villageUpgrades: VillageUpgrades;
    // Snapshot of the player's clan's upgrade-building levels, refreshed when the
    // Clan Hall loads clan data. Lets the per-character bonus helpers apply clan
    // member-passive effects (training/pet XP, shop/hospital discounts) without a
    // live clan fetch at every reward site. Eventual-consistency by design.
    clanUpgradeLevels?: Record<string, number>;
    // Snapshot of the clan's chosen Doctrine, stamped at Clan Hall load so the
    // per-character bonus helpers can apply the doctrine perk (same pattern as
    // clanUpgradeLevels above).
    clanDoctrine?: import("../lib/clan-doctrines").ClanDoctrine;
    // A sealed tailed beast's building boost, mirrored from the clan record's
    // beastSeal (server-owned; shared/beast-seal.ts).
    clanBeastBoost?: { tails: number; until: number } | null;
    lastBankInterestAt?: number;
    dailyTilesExplored?: number;
    // The server tracks map visits separately from the shared daily reset.
    serverExploreDate?: string;
    serverExploresToday?: number;
    dailyMissionsCompleted?: number;
    // Hunter Guild contracts claimed today. Capped at DAILY_HUNT_LIMIT and
    // reset off its own key (lastHuntReset) so it never collides with the
    // mission counter's rollover.
    dailyHuntsCompleted?: number;
    lastHuntReset?: string;
    dailyFateSpins?: number;
    dailyAiKills?: number;
    dailyPetWins?: number;
    // Hollow Gate Shrine runs entered today. Hard-capped at 2 regardless of
    // how many Hollow Gate Keys the player has banked — the shrine itself
    // refuses to open more than twice between dawns. Tied to lastDailyReset.
    dailyHollowGateRuns?: number;
    // Raw (pre-decay) Endless-Tower character-XP banked today. Beyond a daily soft
    // cap (towerDailyXpSoftCap) further tower XP is sharply diminished so the tower
    // can't bypass the level curve. Tied to lastDailyReset.
    dailyTowerXp?: number;
    // Endless-Tower ENTRY-FEE counters (lib/entry-fee.ts): fresh runs started today
    // + the UTC date they count for. Kept as their OWN stamp (not lastDailyReset) so
    // charging the fee never resets the other daily counters above.
    dailyEndlessRuns?: number;
    dailyEndlessDate?: string;
    // Battle-Tower ENTRY-FEE counters (lib/entry-fee.ts): floor-entries today + the
    // UTC date they count for. Own stamp (not lastDailyReset).
    dailyBattleFloors?: number;
    dailyBattleDate?: string;
    petGauntletEntryCount?: number;
    petGauntletEntryDate?: string;
    petGauntletPremiumDate?: string;
    petGauntletFateClaimed?: boolean;
    petGauntletBoneClaimed?: boolean;
    lastDailyReset?: string;
    // Sunscar Broker sealed-crate pulls claimed today, with their own UTC day
    // stamp because this cap is tracked by the black-market endpoint.
    dailyBlackMarketCrates?: number;
    dailyBlackMarketCratesDay?: string;
    // Daily login-streak reward (server-authoritative, api/player/daily-login.ts).
    // loginStreak = UTC days claimed in total (never resets); lastLoginRewardDate = the UTC
    // date (YYYY-MM-DD) of the last grant, which gates the once-per-day payout.
    // Written by the server inside the save lock; the client mirrors them after a
    // claim so a follow-up autosave preserves them.
    loginStreak?: number;
    lastLoginRewardDate?: string;
    // Combat missions (Mission Hall → Combat tab) are fought in the Arena but
    // their reward is *claimed* back in the Mission Hall. Each won-but-unclaimed
    // mission's stable key (see data/combat-missions) sits here until the player
    // returns and clicks "Claim Reward". Additive/optional — legacy saves treat
    // a missing value as "no pending claims".
    pendingCombatMissionClaims?: string[];
    claimedVillageAgendaDate?: string;
    claimedMapControlDate?: string;
    hunterRank?: number;
    redeemedHunterRanks?: string[];
    // ISO week key ("2026-W30") of the last settled Apex Contract. SERVER-OWNED
    // (api/save/[name].ts entitlement guard) — it is the only thing gating the
    // weekly Apex purse, so a client-writable copy could be reset to re-claim.
    apexWeekClaimed?: string;
    weeklyBossKills?: Record<string, string>;
    claimedWarCrateIds?: string[];
    /** Personal focus; grants a bonus only while its village seat has a player elder. */
    elderFocus?: "war" | "trade" | "training";
    examsPassed?: string[];
    unlockedAchievements?: string[];
    achievementUnlockedAt?: Record<string, number>;
    // Wearable titles earned from title-granting achievements (see
    // TITLE_ACHIEVEMENT_IDS). Permanent once earned; selectable for free as the
    // displayed customTitle in Profile. Undefined = not yet backfilled.
    earnedTitles?: string[];
    // Legacy (SERVER-OWNED — api/legacy/*). The save sanitizer re-injects the
    // stored copy on every save, so client edits here never persist. One
    // legacy per character, forever (docs/legacy-system-plan.md §8).
    legacy?: {
        legacyId: string;
        stage: 1 | 2 | 3 | 4 | 5;
        acceptedAt: number;
        awakenedAt?: number;
        boundAt?: number;
        provenAt?: number;
        mythicAt?: number;
        /** World Era (1-5) this legacy was taken up in — server-stamped, permanent. */
        eraBorn?: number;
        titles: string[];
    };
    // Server-owned title vault (era "Herald of the Mythic Age" + future
    // server-credited titles). Sanitizer re-injects the stored copy — client
    // edits never persist. Wearable-title ownership is verified against it.
    serverTitles?: string[];
    // Achievement ids earned by finishing a tier of a coast region's Rounds.
    // Server-owned: written only at the quest-line claim.
    coastBadges?: string[];
    firstPactJourneyTraining?: import('../../../shared/first-pact-journey').JourneyTrainingGrant;
    eraJourneys?: import('../../../shared/era-chapters').EraJourneys;
    // Custom-title cosmetics (paid, cosmetic-only). Server allowlists both:
    // style ∈ TITLE_STYLES ids, icon ∈ TITLE_ICONS (lib/legacy.ts).
    customTitleStyle?: string;
    customTitleIcon?: string;
    // Hollow Gate Shrine — in-progress run saved per-character (so refresh keeps state)
    // and a lifetime final-boss counter. The serialized field retains its legacy
    // Warden name for save, mission, and telemetry compatibility.
    hollowGateRun?: HollowGateShrineRun | null;
    /** Server-owned recovery marker for a start response lost before floor 1
     * was attached locally. Generic saves cannot originate or clear it. */
    lastHollowGateStart?: { requestId: string; token: string; at: number };
    hollowGateWardenKills?: number;
    /** Deepest Hollow Gate floor ever reached (server-owned; leaderboard). */
    hollowGateDeepestFloor?: number;
    /** Floors (10, 15, 20) whose one-time depth reward was paid (server-owned). */
    hollowGateDepthMilestones?: number[];
    hollowGateIntroSeen?: boolean;
    // Early-game onboarding flags (additive; undefined = not started / legacy).
    // onboardingStep drives the forced first-session "Academy Path" coach; the
    // others are one-time "seen/claimed" gates matching the hollowGateIntroSeen
    // convention. Canonical order:
    //   "academyIntro" (the intro cinematic: spirit-fox summons + companion
    //   gift; completing it jumps straight to "training". "starter" is the
    //   pre-cinematic companion beat, kept for saves that stored it) →
    //   "training" → "jutsu" → "jutsuLoadout" → "inventory" →
    //   "academySpar" (guaranteed first-win spar) → "cafeteria" →
    //   "firstMission" (claim the Academy Trial) → "logbook" (open the goals) →
    //   "sectorReturn" (visit a sector, return home) → "done". Each beat
    //   advances on the real action.
    // Legacy values "spar"/"tour"/"storyUnlocked" still appear in older saves and are mapped via
    // normalizeOnboardingStep() (lib/onboarding-step.ts) — never compare against
    // them directly for routing; normalize first.
    onboardingStep?:
        | "academyIntro"
        | "starter"
        // post-gift beat: the companion introduces the village over the live
        // village screen, then hands off to "training"
        | "companionIntro"
        | "academySpar"
        | "training"
        | "jutsu"
        | "jutsuLoadout"
        | "inventory"
        | "cafeteria"
        | "firstMission"
        | "logbook"
        | "sectorReturn"
        // legacy final tutorial step, normalized to "sectorReturn"
        | "storyUnlocked"
        | "done"
        // legacy (older saves) — normalized away by normalizeOnboardingStep()
        | "spar"
        | "tour";
    academyChecklistClaimed?: boolean;
    /** Server-confirmed first independent activity; carries no additional rewards. */
    firstContract?: import("../../../shared/first-contract").FirstContract;
    // One-time claim gate for the onboarding "Academy Trial" mission (Workstream F).
    academyTrialClaimed?: boolean;
    /** Server latch (api/story/_settle.ts): the sealed Academy spar was won and paid. */
    academySparClaimed?: boolean;
    // Persisted milestone for the final "sectorReturn" onboarding beat: set true when
    // the player acknowledges the authored trace in a numbered sector, so the return
    // completion survives coach remounts (a sector-triggered battle unmounts the
    // coach), refreshes, and snapshot reverts. Lives on the character — not an
    // ephemeral ref — for the same reason every other beat keys off persisted state.
    academySectorVisited?: boolean;
    /** The answer given to Shiranui during the opening. Narrative-only: it
     * changes callbacks and the Academy keepsake, never stats or rewards. */
    academyVow?: "unbound" | "seeker" | "guardian";
    /** The spar's impossible Hollow Gate resonance has been acknowledged. */
    academyIncidentSeen?: boolean;
    /** Numbered sector where the first foxfire trace was inspected. */
    academyTraceSector?: number;
    /** Cosmetic, non-power keepsake presented at the first field-return rite. */
    academyFieldSeal?: boolean;
    /** Server-latched once the first-sector Crystal Bear ambush ends (story/academy-ambush). */
    academyAmbushCleared?: boolean;
    // Dismissed one-time contextual screen hints (Shop/Hospital/World Map/etc.).
    seenHints?: string[];
    geninCeremonySeen?: boolean;
    endlessTowerRun?: EndlessTowerRun | null;
    endlessTowerBestWave?: number;
    // ── Battle Towers (4-player curated squad tower) ──────────────────────────
    // All additive/optional: legacy saves treat missing values as "never played".
    // Live combat state lives in a dedicated KV session (tower:<runId>), NOT here;
    // only durable, leak-safe progress persists on the save (no banked currency).
    battleTowerRecords?: TowerRecords;
    battleTowerBestFloor?: number;              // lifetime deepest floor cleared (monotonic; leaderboard)
    battleTowerRating?: number;                 // all-time Floor Clear Score aggregate (server-authoritative)
    battleTowerClearedFloors?: number[];        // floor ids first-cleared (permanent; one-time-reward gate)
    battleTowerClaimedRewards?: string[];       // per-floor reward claim-gate keys
    battleTowerAssistRewardsClaimed?: string[]; // borrowed-ally assist claim gates
    battleTowerMilestones?: string[];           // server-recorded story milestone keys (not wearable titles)
    // ── Endless Spire (dedicated ascension boss-gauntlet) ─────────────────────
    battleTowerAscension?: number;              // highest spire tier cleared (unlock gate: entry <= this + 1)
    battleTowerSpireWeeklyBest?: number;        // best spire tier cleared this reset-week (weekly leaderboard)
    battleTowerSpireWeekKey?: string;           // which reset-week battleTowerSpireWeeklyBest belongs to
};

// ── Player records ────────────────────────────────────────────────────────

export type PlayerRecord = {
    worldPosition?: import('../../../shared/world-position').WorldPosition;
    movementSequence?: number;
    gaitPresentation?: import("../../../shared/player-model-ref").WorldGaitPresentation;
    name: string;
    level: number;
    village: string;
    specialty: JutsuType;
    character: Character;
    /** Server-projected 5/6 carried roster; ownership remains character.pets. */
    eligiblePets?: Pet[];
    /** World characters and unsaved presence updates do not enter the Hall rankings. */
    unrankedRoster?: boolean;
    currentSector?: number;
    lastSeenAt?: number;
    travelingUntil?: number;
    inBattle?: boolean;
    clan?: string; // surfaced from presence for the Scout Network war overlay
    stronghold?: { sector: number; tile: number };
    tile?: number; // within-sector tile (0..143) for live peer rendering; display-only
    sleeping?: boolean; // explicit server-managed offline camp entity
    activity?: 'mining' | 'fishing' | 'harvesting'; // server-owned, cosmetic: a shinobi seen gathering
};

export type ServerPlayerSummary = {
    name: string;
    level: number;
    village: string;
    specialty?: string;
    online: boolean;
    character?: Character;
    eligiblePets?: Pet[];
    /** World characters and unsaved presence updates do not enter the Hall rankings. */
    unrankedRoster?: boolean;
    currentSector?: number;
    lastSeenAt?: number;
    travelingUntil?: number;
    sleeping?: boolean;
};

/** Atomically accepts a server-issued character together with its save version. */
export type VersionedCharacterCommit = (character: Character, version: unknown) => boolean;
export type WalletReceipt = { ryo: number } | { honorSeals: number; dailyDonatedSeals: number; dailyDonationDate: string };
export type BeginWalletReceipt = (accountName: string) => (receipt: WalletReceipt, version: number) => boolean;
/** Capture account authority before background work; preserve pending local edits on adoption. */
export type BeginCharacterSync = (accountName: string) => Promise<{ isCurrent: () => boolean; commit: VersionedCharacterCommit }>;
