import { worldStandingFigureUrl } from '../../../shared/world-standing-figure';
import { sharedAvatarFor } from "../lib/shared-avatar";
import { useWorldMapScouts, scoutDotTitle } from "../lib/use-world-map-scouts";
import { useFullScaleViewport } from "../lib/mobile-ui-scale";
import { useAcademyBearOnMap } from "../lib/use-academy-bear-on-map";
import { AncientChestRewards } from "../components/AncientChestRewards";
import {ClanShrineGateway} from '../features/clanWar/ClanShrineGateway';
import type {CwChallenge} from '../lib/clan-war-api';
import { exploreActionsToday } from '../../../shared/resource-gathering';
import { interiorTileFromKey } from '../lib/world-interior-tile';
import { getPvpJutsuLoadout } from "../lib/jutsu-loadout";
import { useSectorOrder } from "../lib/use-sector-order";
import { normalizeNarrativeCharacter as normalizeCharacter } from "../lib/normalize-narrative-character";
import { WarStrongholdEntrance } from '../features/villageWar/WarStrongholdEntrance';
import { useVillageCampaign } from '../lib/use-village-campaign';
import { useWarShrine } from '../features/villageWar/use-war-shrine';
import { sectorVaultMarker } from '../features/villageWar/sector-vault-marker';
import { HollowGateEntryMenu } from './world-map/HollowGateEntryMenu';
import { sectorBackgroundImage, sectorMapUrl, ambienceBiomeForSector } from './world-map/sector-art';
import { askVillageGuardPost, fetchVillageGuards } from "../lib/village-guard-api";
import { useWorldTravelPresentation } from "../lib/use-world-travel-presentation";
import { confirmRoadPosition } from "../lib/road-position-confirmation";
import { useSectorRoadWalk } from "../lib/use-sector-road-walk";
import { useContinuousWorldAuthority } from "../lib/use-continuous-world-authority";
import { requestContinuousWorldWalk } from "../lib/continuous-world-control";
/* eslint-disable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */
import { useState, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, lazy, Suspense, type ReactNode, type CSSProperties } from "react";
import "../styles/index/15-world-map-territory.css";
import "../styles/index/29-clan-exchange-storefront.css";
import "../styles/atlas-skin.css";
import "../styles/world-map-mobile.css";
import "../components/WorldWandererDialog.css";
import { useWorldMapLayout } from "../lib/use-world-map-layout";
import { getWorldMapRegionForPoint, WORLD_MAP_REGIONS } from "../lib/world-map-regions";
import { visiblePoll } from "../lib/poll";
import { lazyWithRetry } from '../lib/lazyWithRetry';
import {
    GiCardPickup,
    GiPawPrint,
    GiTrail,
} from "../components/icons/LightweightGameIcons";
import { GameIcon } from "../components/icons/GameIcon";
import { GameArtIcon } from "../components/GameArtIcon";
import festivalMarkerArt from "../assets/festival/sunscar-festival-marker-v1.webp";
import { firstContractVisible, openFirstContract } from "../lib/first-contract";
import type { Biome, Screen, WeatherType } from "../types/core";
import type { Character, HollowGateEventConfig, PlayerRecord, VersionedCharacterCommit } from "../types/character";
import { gameConfirm } from "../components/GameAlert";
import { gameToast } from "../components/GameToast";
import type { CreatorAi } from "../types/creator-ai";
import type { CreatorMission, CreatorRaid } from "../types/missions";
import type { GameItem, Jutsu, SavedBloodline } from "../types/combat";
import type { Pet } from "../types/pet";
import { TERRITORY_HP_MAX, TERRITORY_REBUILD_COOLDOWN_MS } from "../constants/game";
import { getAllTileCards } from "../data/tile-cards";
import { GatheringFind } from "../components/GatheringFind";
import { MAX_PENDING_FINDS, pendingGatherFinds, type PendingGatherFind } from "../../../shared/gathering";
import { TriggeredVisualNovel } from "../components/TriggeredVisualNovel";
import { addStoryTrait } from "../lib/story-choice-mutations";
import { SceneAmbience } from "../components/SceneAmbience";
import { SectorHud } from "../components/SectorHud";
import { sectorPlayerRoster, projectSectorPlayers } from "../lib/sector-player-roster";
import { useSectorSleepers } from "../lib/use-sector-sleepers";
import { findSectorSpectatorBattle } from "../lib/sector-spectate";
import { useSectorPlayerAction } from "../lib/use-sector-player-action";
import { useSectorGarrisonAttack } from "../lib/use-sector-garrison-attack";
import { WorldSectorCanvas } from "../components/WorldSectorCanvas";
import { SectorVillageEntrance } from "../components/SectorVillageEntrance";
import { recoverBoardImage, sectorFloorImage, sectorFloorLayout } from "../lib/sector-floor-layout";
import { openBuildingCounter } from "../lib/sector-building-counter";
import { sectorWalkMask } from "../../../shared/sector-walk-mask";
import { stepSectorTile, useSectorTileGrounding } from "../lib/sector-obstacles";
import { warmSectorArrival } from "../lib/sector-arrival-warm";
import { paintedFloorSource } from "../lib/world-floor-warm";
import { getSprintStyle, isPlayerModel, starterModel } from "../lib/player-model";
import { WorldSectorOverlayLayer } from "../components/WorldSectorOverlayLayer";
import { npcMarkerResolver } from "../lib/npc-marker-resolver";
import { ModalDialogScrim } from "../components/ModalDialogScrim";
import { FindPeople, NearbyContacts } from "../components/FieldContacts";
import { contactBodies, localContacts, nearbyChallenges, worldContacts } from "../lib/world-contacts";
import { epicAtPost, epicCooldown } from "../lib/world-posts";
import { PET_MENTOR_WANDERER_ID } from "../lib/pet-tutorial-mentor";
import { WorldWandererDialog, type WorldWandererDialogState } from "../components/WorldWandererDialog";
import {
    type WorldSectorCommandHunt,
    type WorldSectorCommandTerritory,
} from "../components/WorldSectorCommandPanel";
import { resolveOwnAvatar } from "../lib/own-avatar";
import { useSectorWanderers, sectorWandererCast, isWanderersEnabled, currentWandererDayBucket, questForWanderer, isWandererOnCooldown, withWandererCooldown, WANDERER_FLEE_COOLDOWN_MS, WANDERER_DECLINE_COOLDOWN_MS, capSectorWanderers, lockedQuestMetrics, parseWandererId, wandererRelocationSector, pruneWandererMoves,WANDERER_ARCHETYPES, type Wanderer } from "../lib/wanderers";
import { QUEST_BOSSES, questbookEntry, questbookStage, bossStatBonusFromChoices, rivalryEscalation } from "../lib/questbook";
import { standingReaction } from "../lib/wanderer-standing";
import {
    WANDERER_FIGHT_SETTLED_EVENT,
    WANDERER_PENDING_KEY,
    wandererFightPresentationFromContext,
    worldFightNeedsDurableFollowUp,
    type WandererFightPresentation,
    type WandererFightSettlement,
} from "../lib/wanderer-fight";
import { requestAiFight } from "../lib/ai-fight-request";
import { creatorEventPracticeOpponent } from "../lib/creator-event-practice";
import { aiRaidLaunchFailureMessage, mintAiRaidToken } from "../lib/ai-raid-api";
import { raidStartActionScope } from "../lib/action-deadline-store";
import { useLiveActionDeadline } from "../lib/use-action-deadline";
import { sameJsonValue } from "../lib/pvp-session-runtime";
import { preloadScreen } from "../lib/screen-preload";
import { weeklyBossFigure } from "../lib/weekly-boss-art";
import { useWeeklyBossMap } from "../lib/use-weekly-boss-map";
import { useEventRides } from "../lib/use-event-rides";
import { useWorldEventMarks } from "../lib/use-world-event-marks";
import type { WorldAiFightContext, WorldAiFightRequest } from "../../../shared/world-ai-fight";
import type { OrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';
import { ordinaryWandererEncounter } from '../../../shared/wanderer-roster';
import { ordinaryPvePortrait } from '../lib/ordinary-pve-presentation';
import { aiFightBrokeAway } from '../lib/ai-fight-result';
import { WORLD_FIGHT_KIND_BY_MODE } from "../lib/world-ai-presentation-modes";
import { wandererAvatar, wandererRobberPortrait, questBossPortrait, WANDERER_BOSS_PORTRAIT, WANDERER_KAGERO_PORTRAIT, WANDERER_NEMESIS_PORTRAIT } from "../lib/wanderer-art";
import { anglerTip, roadFightAftermath, roadNemesisActorId, roadNemesisTier, roadNemesisTitle, useRoadCast, wandererForcesChoice, withOrdinaryPvePreview } from "../lib/road-cast";
import { makeBuiltinAi } from "../lib/combat-ai";
import { genericPetArenaOpponents, type PetArenaOpponent } from "../data/pet-arena-opponents";
import { ROAD_WANDERER_PREFIX, roadEventBySynthId, roadEventToCreatorEvent, applyRoadEventChoice } from "../lib/story-road-events";
import { readStoryRoadContent } from "../lib/story-road-content-loader";
import { STORY_RECKONING_ACCEPT_TRAIT, isStoryReckoningId, isStoryReckoningReturnEventId, storyReckoningForEventId, storyReckoningIntroEvent, storyReckoningPayoffEvent, acceptStoryReckoning, reportStoryReckoning, turnInStoryReckoning, abandonStoryReckoning } from "../lib/story-reckonings";
import type { StoryReckoning } from "../data/story-reckonings";
import { FIELD_STORY_PREFIX, storyFieldAftermathEvent, storyFieldObjective } from "../lib/story-field-work";
import { StoryFieldScene } from "../components/StoryFieldScene";
import { StoryFieldJournal } from "../components/StoryFieldJournal";
import { StoryFieldRouteBoundary } from "../components/StoryFieldRouteBoundary";
import { ScreenLoadingFallback } from "../components/ScreenLoadingFallback";
import { setLocalWorldPosition } from "../lib/world-seam-peers";
import type { WorldPosition } from "../../../shared/world-position";
import { RIFT_GIVER_PREFIX, RIFT_ACCEPT_MARKER, RIFT_DESCEND_MARKER, RIFT_ABANDON_MARKER, riftBySynthId, riftIntroEvent, riftDescentEvent, riftByDescentEventId, isRiftDescentEventId, riftTargetSector, sectorPhrase, acceptRift, abandonRift } from "../lib/hollow-rifts";
import { hollowRiftById, type HollowRift } from "../data/hollow-rifts";
import { SCRIBE_WANDERER_ID, SCRIBE_ACCEPT_MARKER, SCRIBE_MIN_LEVEL, scribeIntroEvent, claimTravelersCodex, codexRevealCards } from "../lib/chronicle-scribe";
import { usePetMentorGuide } from "../lib/use-pet-mentor-guide";
const CodexOpening = lazyWithRetry(() => import('./world-map/CodexOpening').then(m => ({ default: m.CodexOpening })));
// The Codex reveal counts cards with shared/chronicle-duel's countChronicleCards,
// loaded on demand: that module carries the whole card catalog, and the map only
// needs it when Ihara hands the Codex over.
import { cardGameLockStatus } from "../lib/chronicle-lock";
import { hushInfiltrationAdmissionEnabled } from "../lib/hush-infiltration-api";
import {
    useCapabilityMutationAvailability,
    useCapabilityViewAvailability,
    useLiveCapabilities,
} from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed, mutationAdmissionMessage } from "../lib/live-capability-admission";
import { createPortal } from "react-dom";
import { travelMaskMs } from "../lib/travel-mask";
import { serverNow } from "../lib/server-clock";
import { storyReckoningActionFailure } from "../lib/story-reckoning-feedback";
const HushVaultRaid = lazy(() => import("../features/hushInfiltration/HushVaultRaid").then(m => ({ default: m.HushVaultRaid }))); const WorldBossQueueHost = lazy(() => import("../components/WorldBossQueueHost").then(m => ({ default: m.WorldBossQueueHost })));
const CoastCrossing = lazy(() => import("./world-map/CoastCrossing"));
// Folded from shared/compact-entry.ts COMPACT_ENABLED by vite.config.ts.
const CompactFieldContact = import.meta.env.VITE_COMPACT_ENABLED === '1'
    ? lazy(() => import('../features/compact/CompactFieldContact')) : null;
const QuestLinesPanel = lazy(() => import("../components/QuestLinesPanel")); const CoastWorld = lazy(() => import("./world-map/CoastWorld")); // the Unmapped Coast (lazy)
import { useQuestLines, questStepHere, mooredBoatToast, BOAT_LANDMARK, coastSageWaiting } from "../lib/use-quest-lines"; import { isCoastSector, COAST_LANDING_SECTOR, COAST_MIN_LEVEL } from "../../../shared/world-maps";
import { SceneCritters } from "../components/SceneCritters";
import { DayNightSky } from "../components/DayNightSky";
import { HollowGateAttunement } from "../components/HollowGateAttunement";
import { BackToVillageButton } from "../components/BackToVillageButton";
import { WorldToast } from "../components/WorldToast";
import { TravelingOverlay } from "../components/TravelingOverlay";

import { ATLAS_SECTOR_POINTS } from "../data/sector-points";
import { arrivalStandTile, sectorExits as roadExitsForSector, travelArrivalTile, type SectorExit } from "../../../shared/sector-links";
import { startWildPetEncounter, wildPetEncounterFailureMessage } from "../lib/wild-pet-encounter-api";
import { WildPetBinding, useWarmWildPetBinding } from "../lib/wild-pet-binding-loader";
import {
    openAncientChest,
    recordSectorExplore,
    worldRewardFailureMessage,
    type ExploreCredit,
    type AncientChestLoot,
    type ExternalExploreProof,
    type FieldExploreProgress,
    type SectorExploreOutcome,
} from "../lib/world-reward-api";
import {
    beginExternalWorldExplore,
    beginResolvedWorldExplore,
    beginWorldDiscoveryOperation,
    beginWorldChestOperation,
    settleWorldRewardOperation as completeWorldRewardOperation,
    type PendingWorldRewardOperation,
} from "../lib/world-reward-operations";
import { DungeonProbeError, dungeonProbeFailureMessage, probeFreeDungeonServer } from "../lib/dungeon-api";
import { runSingleFlight } from "../lib/single-flight";
import { drainPendingWorldRewardOperations, type WorldRecoveryResult } from "../lib/world-reward-drain";
import { ambushRewardFailureMessage } from "../lib/ambush-reward-feedback";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { roadBeastReadyPets, withRoadBeastIdentity } from "../lib/road-beast";
import { buildPetEncounterVn, petEncounterAt } from "../lib/pet-encounter-vn";
import { canonicalNarrativeEvent } from "../lib/canonical-narrative";
import { defaultAncientChestVn, defaultPetEncounterVn } from "../data/default-vn-events";
import { biomeForWorldSector, sectorRegionName, villageOutskirtsSectorNumber, weatherForBiome } from "../data/sectors";
import { villageBiomeMap } from "../data/village-biomes";
import { biomeLabel, weatherEffects } from "../data/world";
import { builtinFetchMissions, builtinHuntMissions, missionRaidProgressKey, missionRaidRequirement, nextFieldMissionObjective } from "../data/missions";
import { takeFieldMissionNavigationIntent } from "../lib/field-mission-navigation";
import { makeId, playerSlug, sameSector } from "../lib/utils";
import { setSectorReopen, takeSectorReopen, hasSectorTravelIntent, takeSectorTravelIntent, consumeReloadIntoSector } from "../lib/sector-return";
import { getVillageView } from "../lib/village-view";
import { isRecentlyStruckDown } from "../lib/sleeper-kill";
import { useLiveSectorRoster, getLocalSectorTile, setLocalSectorTile, getLiveSectorRoster, useSectorRosterState, getSectorRosterState } from "../lib/presence-store";
import { isSectorLivePeersEnabled } from "../components/sector-peers-flag";
import type { SectorPeer } from "../components/SectorPeers";
import { isWeeklyBossRoamEnabled, weeklyBossBackoff, weeklyBossRoamState, weeklyBossRoamCooldownId, WEEKLY_BOSS_ROAM_REENGAGE_COOLDOWN_MS } from "../lib/weekly-boss-roam";
import { stageWeeklyBossFight } from "../lib/weekly-boss-launch";
import { useWorldBossMap } from "../components/WorldBossMapOverlay"; import { useClanBossMap } from "../components/ClanBossMapOverlay";
import { playerNameTile } from "../lib/sector-tile";
import { fetchPlayerCombatSave, pvpSessionEnvironment, stringifyPvpSessionPayload } from "../lib/pvp-session";
import { createPvpSessionWithRecovery, pvpStableBattleIdFromRequestBody } from "../lib/pvp-session-create";
import type { PendingPvpRecovery } from "../lib/pvp-pending-session";
import type { OwnSaveReadCommit } from "../lib/own-save-read";
const loadOwnSaveRead = () => import("../lib/own-save-read");
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { getAllItems, itemRevealSub } from "../lib/items";
import { getBloodlineMultiplier } from "../lib/combat-math";
import { getCharacterArmorFactor, getCharacterArmorRawDR, getEquippedItemBonus, getPvpItemLoadout } from "../lib/equipment-stats";
import { hiddenDungeonVnEvent } from "../data/vn-events";
import { starterItems } from "../data/starter-items";
import worldMapBg from "../assets/Maps/world_map-v2.webp";
import castleImg from "../assets/castle.webp";
import houseImg from "../assets/house1.webp";
import towerImg from "../assets/tower.webp";
import moonshadowImage from "../assets/moonshadow.webp";
import stormveilLandmarkArt from "../assets/map-landmarks/stormveil.webp";
import ashenLeafLandmarkArt from "../assets/map-landmarks/ashen-leaf.webp";
import frostfangLandmarkArt from "../assets/map-landmarks/frostfang.webp";
import moonshadowLandmarkArt from "../assets/map-landmarks/moonshadow.webp";
import centralLandmarkArt from "../assets/map-landmarks/central.webp";
import hollowGateLandmarkArt from "../assets/map-landmarks/hollow-gate.webp";
import cinderholdLandmarkArt from "../assets/map-landmarks/cinderhold.webp";
import { NPC_GATE_SECTOR, NPC_VILLAGE, isNpcHomeSector } from "../../../shared/npc-village";
import {
    type CreatorEvent,
    type DuelChallenge,
    type EventEncounterBattle,
    type PvpSessionState,
    type SharedPvpBattleContext
} from "../App";

import { Modal } from "../components/ui/Modal";
import { activeVillageWarsFor, loadSectorTerritory, territoryBreachMinsLeft, territoryIsBreached, territoryRewardsSuspended, villageWarHpMax, weatherForSector, VILLAGE_WAR_GROUND_HP_MAX, VILLAGE_WAR_HP_MAX } from "../lib/world-state";
import { SECTOR_DEPLETED_MESSAGE, sectorExploreRefusal, sectorPoolViewFor } from "../lib/sector-pool";
import { richerSectorsNear, sectorRichnessLabel, sectorRichnessOf, type SectorRichness } from "../lib/sector-richness";
import { bumpSectorContractRevision, claimSectorContract, localSectorContract, useSectorContract } from "../lib/sector-contract";
import { useSectorIntelPlate } from "../lib/village-intel";
import { confirmSectorBattleRegistration, engageOpenSectorBattle, isVillageWarMapEnabled, villageAccent } from "../lib/village-war-map";
import { useAcademyWorldMapFocus, useWorldMapZoom } from "../lib/use-world-map-zoom";
import { SectorOwnershipOverlay } from "../components/SectorOwnershipOverlay";
import { WorldMapPin } from "../components/WorldMapPin";
import { isMercAiId } from "../lib/merc-ai";
import { fetchSectorRoster, engageMerc, mercEngageMessage, synthMercWanderer, type RoamingMercView } from "../lib/merc-roam-client";
import { sectorEngagementFor, sectorContestEntryFor, sectorContestGarrisonReady, viewerSectorContest, beginSectorContest, beginOpenSectorBattle, type SectorWarContestView } from "../lib/sector-war-engagement";
import { fetchBountyBoard, startBountyHunter, type BountyEntry } from "../lib/pvp-bounty";
import { contractHunterLevel } from "../../../shared/contract-hunter";
import { contractHunterWanderers } from "../lib/contract-hunter-wanderers";
import { postWandererService, type WandererFavor } from "../lib/wanderer-service";
import { exploreAmbushDialogState, exploreAmbushFightRequest, fleeRoadAmbush, roadFleePriceLine, type RoadFleeResult } from "../lib/road-flee-api";
import { offersBanditToll } from '../../../shared/road-toll';
import { homeVillageForSector } from "../data/war-map-sectors";
import { isLegacyServerLive, useLegacyAvailability, useLegacyMutationAvailability, fetchSageState, fetchLegacyStatus, type SageOfferView } from "../lib/legacy";
import { LEGACY_SAGE_WANDERER_ID } from "../lib/wanderer-placement";
import { EMISSARY_BY_SLUG, type EmissarySlug, type EmissaryQuestDef } from "../lib/legacy-emissaries";
import { EmissaryTrialPanel } from "../components/EmissaryTrialPanel";
import { nextUnseenRumorMilestone, markLevelRumorSeen, recordRumorHeard, rememberedRumorCategory, rumorForCategory } from "../lib/legacy-rumors";
import { SageWhisper } from "../components/SageWhisper";
import { buildSageVnEvent } from "../lib/legacy-sage-vn";
import { SageOfferModal } from "../components/SageOfferModal";
import { huntReadyForFight, huntRequiredTracks, huntTrailSector } from "../lib/hunt-trail";
import { huntOpeningFor, huntPackMember, huntSignFor, type HuntChoice } from "../lib/hunt-encounter";
import { postWorldHunt, type WorldHuntTrailView } from "../lib/world-hunt-api";
import { HuntEncounterCard, type HuntEncounterView } from "../components/HuntEncounterCard";
import { useEncounterState } from "../lib/use-encounter-state";
import { beastPortrait } from "../data/hunter-art";

import { FESTIVAL_SECTOR, isWildSector, MAX_WILD_SECTOR, playableFieldObjectiveSector, sectorName } from "../../../shared/sector-geo";
import { COMPACT_CHECKPOINT_SECTOR } from "../../../shared/compact-entry";
import { shrineForSector } from "../../../shared/shrines";
import { trackerTrailBeastLine, trackerTrailNextSector, trackerTrailTracksLine } from "../../../shared/tracker-trail";
import { DesktopAtlasControls } from "../components/DesktopAtlasControls";
import { WorldRoadsOverlay, WorldPoiPlates } from "../components/WorldRoadsOverlay";
import "../components/world-map-charting.css";
import { RouteGlowOverlay, regionSplashLabelFor, regionTintForSector } from "../components/WorldWalkFeel";
import "../components/world-walk-feel.css";
import { SectorTracesModal } from "../components/SectorTraces";
import { isSectorTracesEnabled } from "../lib/sector-traces";
import { useSectorTraces } from "../lib/use-sector-traces";

// Middle of the 12x12 sector board (row 6, col 6). Where a player lands after a
// map jump that has no direction to preserve, and the initial standing tile.
const SECTOR_CENTRE_TILE = 78;
const WANDERER_GONE = "They have already moved on. Search another sector.";


// Contract Hunter derivation lives in shared/contract-hunter.ts (the server
// settles the fight from the SAME function). Thin alias kept for the existing
// fight-launch call site below.
function bountyHunterLevel(playerLevel: number, amount: number): number {
    return contractHunterLevel(playerLevel, amount);
}

type ActiveHuntTrail = { mission: CreatorMission; sector: number; progress: number; requiredTracks: number };
type HuntToast = { id: number; kicker: string; text: string };
/** The open hunt encounter card: which trail, which beast, and what it's showing. */
type HuntEncounterState = { trail: ActiveHuntTrail; ai: CreatorAi; sector: number; view: HuntEncounterView };

function WorldMapContent({
    setCurrentBiome,
    setScreen,
    character,
    updateCharacter,
    combatActive,
    isCombatActive,
    creatorEvents,
    creatorRaids,
    petEncounterVn,
    ancientChestVn,
    setRaidBattleKind,
    setPendingPetBattleOpponent,
    requestCardChallenge,
    recordMissionExplore,
    playableAis,
    setCurrentWeather,
    playerRoster,
    currentSector,
    setCurrentSector,
    isTraveling,
    travelingUntil,
    setTravelingUntil,
    setPendingTravel,
    sectorAttackPlayer,
    attackSleeper,
    acceptedMissionIds,
    setAcceptedMissionIds,
    missionProgress,
    setMissionProgress,
    sharedImages = {},
    onDungeonFound,
    onEnterHollowGate,
    hollowGateEventConfig,
    onEnterHollowGateEvent,
    onDescendRift,
    setPvpBattleId,
    setPvpRole,
    setPvpBattleContext,
    setPvpSeedSession,
    savedBloodlines,
    creatorJutsus: wmCreatorJutsus,
    creatorItems: wmCreatorItems,
    onServerVersion,
    onVersionedCharacter,
    onCompactSceneActive,
    onOwnSaveRead,
    onRecordBattle,
    capturePvpCreateScope,
    onLaunchWeeklyBoss,
    onExplorePresentationActiveChange,
    onEntryEncounterActiveChange,
    onLaunchClanWarBattle,
}: {
    setCurrentBiome: (biome: Biome) => void;
    setScreen: (screen: Screen) => void;
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    combatActive: boolean;
    onEntryEncounterActiveChange?: (active: boolean) => void;
    isCombatActive: () => boolean;
    creatorEvents: CreatorEvent[];
    creatorRaids: CreatorRaid[];
    petEncounterVn: CreatorEvent;
    ancientChestVn: CreatorEvent;
    setRaidBattleKind: (kind: "none" | "raidAi" | "raidPlayer" | "defense") => void;
    setPendingPetBattleOpponent: (o: PetArenaOpponent | null) => void;
    requestCardChallenge: () => void;
    recordMissionExplore: (sector: number, worldExploreRequestId: string, fieldProgress?: FieldExploreProgress[]) => Promise<boolean>;
    playableAis: CreatorAi[];
    setCurrentWeather: (weather: WeatherType) => void;
    playerRoster: PlayerRecord[];
    currentSector: number;
    setCurrentSector: (sector: number) => void;
    isTraveling: boolean;
    travelingUntil: number;
    setTravelingUntil: (until: number) => void;
    setPendingTravel: (travel: { destinationSector: number; arrivalAt: number } | null) => void;
    sectorAttackPlayer: (opponent: PlayerRecord) => void | Promise<void>;
    attackSleeper: (opponent: PlayerRecord) => void | Promise<void>;
    acceptedMissionIds: string[];
    setAcceptedMissionIds: React.Dispatch<React.SetStateAction<string[]>>;
    missionProgress: Record<string, number>;
    setMissionProgress: React.Dispatch<React.SetStateAction<Record<string, number>>>;
    sharedImages?: Record<string, string>;
    onDungeonFound: (token: string) => void;
    onEnterHollowGate?: (relayCode?: string) => void;
    // Active event gate (admin-authored) — shows the event entry in the
    // Hollow Gate menu and hands the config back on entry.
    hollowGateEventConfig?: HollowGateEventConfig | null;
    onEnterHollowGateEvent?: (cfg: HollowGateEventConfig) => void;
    // Descend into a wandering-quest rift (a scaled event Hollow Gate). Enters via
    // the same event-gate path and SHARES the daily Hollow Gate run cap (a rift
    // counts against the 2/day). If capped, the rift persists (7-day TTL) or can be
    // abandoned at the rift; the shared cap is the backstop on the shrine-clear haul.
    onDescendRift?: (rift: HollowRift) => void;
    setPvpBattleId: (id: string) => void;
    setPvpRole: (role: "p1" | "p2") => void;
    setPvpBattleContext: (context: SharedPvpBattleContext | null) => void;
    setPvpSeedSession: (session: PvpSessionState | null) => void;
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    creatorItems: GameItem[];
    // Adopt the save version returned by a server-settled action (wild-pet
    // befriending), so the next autosave isn't rejected as stale.
    onServerVersion?: (version?: number) => boolean;
    onVersionedCharacter: VersionedCharacterCommit;
    onCompactSceneActive?: (active: boolean) => void;
    onOwnSaveRead: OwnSaveReadCommit;
    onRecordBattle?: (entry: import("../types/character").BattleHistoryEntry) => void;
    capturePvpCreateScope: (ownerName: string) => { signal: AbortSignal; isCurrent: () => boolean };
    // Launch the REAL weekly-boss fight: the roaming encounter stages it
    // (lib/weekly-boss-launch.ts) and the Weekly Boss screen starts the sealed
    // fight (shared leaderboard, 3-attempt cap), then returns the player here.
    onLaunchWeeklyBoss?: (bossAiId: string, bossDisplayName?: string, returnScreen?: Screen) => void;
    onExplorePresentationActiveChange?: (active: boolean) => void;
    onLaunchClanWarBattle?:(challenge:CwChallenge,warId:string)=>void;
}) {
    const legacyAvailable = useLegacyAvailability();
    const legacyActionsAvailable = useLegacyMutationAvailability();
    const { mutationAvailability } = useLiveCapabilities();
    const villageWarViewAvailability = useCapabilityViewAvailability("villageWar");
    const villageWarMutationAvailability = useCapabilityMutationAvailability("villageWar");
    const hushViewAvailability = useCapabilityViewAvailability("hushInfiltration");
    const hushMutationAvailability = useCapabilityMutationAvailability("hushInfiltration");
    const globalViewAvailability = useCapabilityViewAvailability();
    const globalMutationAvailability = useCapabilityMutationAvailability();
    const villageWarViewOpen = capabilityAdmissionAllowed(villageWarViewAvailability);
    const villageWarAdmissionOpen = capabilityAdmissionAllowed(villageWarMutationAvailability);
    const hushViewOpen = hushInfiltrationAdmissionEnabled(hushViewAvailability);
    const hushAdmissionOpen = hushInfiltrationAdmissionEnabled(hushMutationAvailability);
    const villageCampaign = useVillageCampaign(character.name, character.village);
    const globalViewOpen = capabilityAdmissionAllowed(globalViewAvailability);
    const globalMutationsOpen = capabilityAdmissionAllowed(globalMutationAvailability);
    // Live players in the current sector come from the presence store. WorldMap reads
    // the MEMBERSHIP-only snapshot (useLiveSectorRoster) — it re-renders on join/leave
    // but NOT when a peer merely walks to a new tile; the walking overlay
    // (<SectorPeersLive>) subscribes to the full tile-sensitive snapshot itself, so a
    // crowd in motion doesn't re-render this whole screen.
    const liveSectorPlayers = useLiveSectorRoster();
    const [selectedSector, setSelectedSector] = useState<number | null>(null);
    const [fieldScene, setFieldScene] = useState<{ questId: string; pointId: string; review?: boolean } | null>(null);
    const [storyReckoningAbandonBusy, setStoryReckoningAbandonBusy] = useState(false);
    const fieldObjective = storyFieldObjective(character);
    const sectorIntelPlate = useSectorIntelPlate(selectedSector, character.village); // pure projection; the refresh is its effect, never a render
    const [questList, setQuestList] = useQuestLines(character.name, character.level >= COAST_MIN_LEVEL); // the boat's state, and quest steps in this sector
    const questLines = (mode: "sage" | "sector") => character.level >= COAST_MIN_LEVEL ? <Suspense fallback={null}><QuestLinesPanel playerName={character.name} mode={mode} sector={currentSector} onVersionedCharacter={onVersionedCharacter} onLoaded={setQuestList} character={character} sharedImages={sharedImages} /></Suspense> : null;
    const sectorOrder = useSectorOrder(character.village, selectedSector); // orders are members-only: read from the village's own record
    // Only the ~6 posted sectors ever reach the network (the board itself is a
    // pure local computation over the same shared module the server uses).
    const sectorContract = useSectorContract(selectedSector, character.name);
    const [contractBusy, setContractBusy] = useState(false);
    // Direction the player walked in from on an edge crossing — drives the brief
    // slide-in on the sector board (cleared right after the animation plays).
    const [sectorEnterDir, setSectorEnterDir] = useState<"north" | "east" | "south" | "west" | null>(null);
    // Once-per-session region-name splash + the hovered walking-route target.
    const [regionSplash, setRegionSplash] = useState<{ label: string; tint: string; stamp: number } | null>(null);
    const [routeHoverSector, setRouteHoverSector] = useState<number | null>(null);
    // Opened to make one trip (walking out of a gate): the atlas would only flash by before the reply.
    const [openingTrip, setOpeningTrip] = useState(() => hasSectorTravelIntent(character.name));
    const [selectedVillageTerritory, setSelectedVillageTerritory] = useState<typeof locations[number] | null>(null);
    // Restore the walked tile across battles and expose the latest position to
    // delayed quest, travel and combat responses.
    const { sectorPlayerPos, setSectorPlayerPos, travelRequestInFlight, travelPresentation, getWorldPosition, captureSectorAction } = useWorldTravelPresentation(character.name,
        () => getLocalSectorTile(),
        (sector) => {
            setSelectedSector(isWildSector(sector) && sector !== FESTIVAL_SECTOR ? sector : null);
            setSelectedVillageTerritory(null);
            setRouteHoverSector(null);
        }, { sector: currentSector, traveling: isTraveling });
    const [territoryGuards, setTerritoryGuards] = useState<{ name: string; level: number; village: string; defenseBonusPercent?: number }[]>([]);
    const [sectorEnemyGuards, setSectorEnemyGuards] = useState<{ name: string; level: number; defenseBonusPercent?: number }[]>([]);
    const [huntToast, setHuntToast] = useState<HuntToast | null>(null);
    const [travelToast, setTravelToast] = useState<HuntToast | null>(null);
    const [huntEncounter, setHuntEncounter, huntEncounterRef] = useEncounterState<HuntEncounterState>();
    const aiRaidLaunchInFlight = useRef(false);
    const guardRaidInFlight = useRef(false);
    // Ticks only while the raid cooldown runs; the map's other render-time clocks (weather, travel badges,
    // breach minutes, contest end, trails) refresh on this 5s visible-only tick, not a 1s full re-render.
    const raidStartCooldownMs = useLiveActionDeadline(raidStartActionScope(character.name));
    const [, setMapClockTick] = useState(0);
    const pendingBountyHunterRef = useRef<{ hunterId: string; sector: number } | null>(null);
    const bountyHunterStartInFlightRef = useRef(false);
    const [authoritativeHuntStates, setAuthoritativeHuntStates] = useState<Record<string, WorldHuntTrailView>>({});
    const activeHuntTrails = useMemo<ActiveHuntTrail[]>(() => (
        builtinHuntMissions
            .filter((mission) => acceptedMissionIds.includes(mission.id) && Boolean(mission.aiProfileId))
            .map((mission) => {
                const authoritative = authoritativeHuntStates[mission.id];
                const progress = authoritative?.progress ?? missionProgress[mission.id] ?? 0;
                const requiredTracks = authoritative?.requiredTracks ?? huntRequiredTracks(mission);
                if (authoritative?.claimable || authoritative?.targetDefeated || progress >= requiredTracks) return null;
                return {
                    mission,
                    sector: authoritative?.sector ?? huntTrailSector(mission, progress, playerSlug(character.name)),
                    progress,
                    requiredTracks,
                };
            })
            .filter((trail): trail is ActiveHuntTrail => Boolean(trail))
    ), [acceptedMissionIds, authoritativeHuntStates, missionProgress, character.name]);
    const huntTrailForSector = (sector: number) => activeHuntTrails.find((trail) => trail.sector === sector);
    const acceptedHuntKey = builtinHuntMissions
        .filter((mission) => acceptedMissionIds.includes(mission.id))
        .map((mission) => mission.id)
        .sort()
        .join("|");

    function adoptHuntProgressMirror(
        missionId: string,
        state?: WorldHuntTrailView | null,
        serverProgress?: Record<string, number>,
    ) {
        setMissionProgress((current) => {
            const next = serverProgress ? { ...serverProgress } : { ...current };
            const mission = builtinHuntMissions.find((entry) => entry.id === missionId);
            // Presentation-only completion mirror. Claim authority remains the
            // server's sealed hunt-target receipt; this merely keeps the normal
            // Hunter Guild turn-in button reachable after refresh/lost response.
            if (mission && (state?.claimable || state?.targetDefeated)) {
                next[missionId] = mission.exploreCount;
            }
            return next;
        });
    }

    // Hydrate markers from the authoritative trail ledger on every WorldMap
    // mount/account/accepted-contract change. A pending pack marker deliberately
    // remains at its decision sector; after settlement the server moves it to the
    // next lead. This also migrates accepted pre-ledger hunts without an abandon.
    useEffect(() => {
        let cancelled = false;
        const missionIds = acceptedHuntKey ? acceptedHuntKey.split("|") : [];
        if (missionIds.length === 0) {
            setAuthoritativeHuntStates({});
            return () => { cancelled = true; };
        }
        void (async () => {
            const next: Record<string, WorldHuntTrailView> = {};
            for (const missionId of missionIds) {
                const result = await postWorldHunt({ playerName: character.name, action: "state", missionId });
                if (cancelled) return;
                if (!result.ok) continue;
                if (result.character) {
                    if (!onVersionedCharacter(result.character, result._saveVersion)) continue;
                } else if (onServerVersion?.(result._saveVersion) === false) {
                    continue;
                }
                if (result.acceptedMissionIds) setAcceptedMissionIds(result.acceptedMissionIds);
                adoptHuntProgressMirror(missionId, result.state, result.missionProgress);
                if (result.state) next[missionId] = result.state;
                if (result.migrated && result.state) {
                    setHuntToast({
                        id: Date.now(),
                        kicker: "Trail recalibrated",
                        text: `The Guild moved an older contract onto its verified ledger. Your fresh lead is in Sector ${result.state.sector}.`,
                    });
                }
            }
            if (!cancelled) setAuthoritativeHuntStates(next);
        })();
        return () => { cancelled = true; };
    }, [acceptedHuntKey, character.name]);

    const { scoutInfo, scoutedSectors } = useWorldMapScouts(character.clan, playerRoster);

    useEffect(() => {
        if (!selectedVillageTerritory) { setTerritoryGuards([]); return; }
        const controller = new AbortController();
        fetchVillageGuards(selectedVillageTerritory.name, controller.signal)
            .then(guards => { if (!controller.signal.aborted) setTerritoryGuards(guards); })
            .catch(() => { if (!controller.signal.aborted) setTerritoryGuards([]); });
        return () => controller.abort();
    }, [selectedVillageTerritory]);
    useEffect(() => {
        if (!villageWarAdmissionOpen || !selectedSector) { setSectorEnemyGuards([]); return; }
        const war = activeVillageWarsFor(character.village).find(w => w.warGroundSector === selectedSector);
        const enemyVillage = war?.villages.find(v => v !== character.village);
        if (!enemyVillage) { setSectorEnemyGuards([]); return; }
        const controller = new AbortController();
        fetchVillageGuards(enemyVillage, controller.signal)
            .then(guards => { if (!controller.signal.aborted) setSectorEnemyGuards(guards); })
            .catch(() => { if (!controller.signal.aborted) setSectorEnemyGuards([]); });
        return () => controller.abort();
    }, [selectedSector, character.village, villageWarAdmissionOpen]);

    async function fetchSavedPlayerCharacter(name: string): Promise<Character | null> {
        // Always prefer the authoritative combat save for PvP. Roster entries can be
        // avatar-only (heartbeat broadcasts { avatarImage }, which normalizes to a
        // level-1, no-jutsu default), so trusting them would load a broken opponent.
        // Fall back to a roster character only if the save fetch fails.
        const fromSave = (await fetchPlayerCombatSave(name))?.character;
        if (fromSave) return fromSave;
        const rosterMatch = playerRoster.find((player) => player.name.toLowerCase() === name.toLowerCase());
        return rosterMatch?.character ? normalizeCharacter(rosterMatch.character) : null;
    }

    function installPendingPvp(pending: PendingPvpRecovery): void {
        setPvpSeedSession(pending.session);
        setPvpBattleId(pending.battleId);
        setPvpRole(pending.role);
        setPvpBattleContext(pending.context);
        setScreen("pvpBattle");
    }

    async function startPvpRaid(
        opponent: Character,
        sector: number,
        biome: Biome,
        weather: WeatherType,
        inheritedScope?: { signal: AbortSignal; isCurrent: () => boolean },
    ) {
        if (getWorldPosition().traveling || travelRequestInFlight.current
            || !sameSector(getWorldPosition().sector, sector)) return;
        const createScope = inheritedScope ?? capturePvpCreateScope(character.name);
        if (!createScope.isCurrent()) return;
        if (!capabilityAdmissionAllowed(mutationAvailability())) return;
        if (!requireServerSettlement("pvpSession")) return;
        setCurrentSector(sector);
        setCurrentBiome(biome);
        setCurrentWeather(weather);

        // Use local character data — the server hydrates both fighters from
        // their KV save records directly (see api/pvp/session.ts ~line 502),
        // so the redundant fetchPlayerCombatSave round trips that used to
        // gate this flow are unnecessary. The payload below is only
        // consulted as a fallback for fighters without a save (NPCs).
        const selfCharacter = character;
        const selfBloodlines = savedBloodlines;
        const selfCreatorJutsus = wmCreatorJutsus;
        const selfAllItems = getAllItems(wmCreatorItems);
        const p1Jutsus = getPvpJutsuLoadout(selfBloodlines, selfCreatorJutsus, selfCharacter);
        const opponentCharacter = opponent;
        const opponentBloodlines = savedBloodlines;
        const opponentCreatorJutsus = wmCreatorJutsus;
        const opponentAllItems = getAllItems(wmCreatorItems);
        const p2Jutsus = getPvpJutsuLoadout(opponentBloodlines, opponentCreatorJutsus, opponentCharacter);

        // Optimistic navigation — flip to the pvpBattle screen immediately
        // so the player sees the proper battle backdrop + a "Connecting to
        // battle session..." card instead of staring at the sector view
        // while the session POST resolves. The PvpBattleScreen session-fetch
        // effect is keyed on battleId, so the empty id just renders the
        // loading card; once we set the real id below the effect re-runs
        // and loads the grid.
        //
        // Note: this used to generate a client-side battleId and pass it
        // through both POSTs in parallel, but the server intentionally
        // ignores client-supplied ids (api/pvp/session.ts:544–550 — the
        // comment explains the scrape-via-stream vector that motivated the
        // change). The result was that the attacker's pvpBattle screen
        // fetched a non-existent session and was stuck on "Connecting..."
        // until the server-managed defender heartbeat happened to re-route
        // them — i.e. broken in production for the attacker. The challenge
        // now ships the *real* server-issued battleId so the defender
        // routes to the right session too.
        const createBody = stringifyPvpSessionPayload({
                    // Sector raid — fighters bring current vitals.
                    useCurrentVitals: true,
                    requireWorldCoLocation: true,
                    // Phase 3: server credits base ryo + XP on the win. `sector`
                    // is this raid's target (= handlePvpWin's reward sector).
                    baseRewards: true,
                    rewardSector: sector,
                    // Sector raids ride the sector's biome/weather (not ranked).
                    ...pvpSessionEnvironment(false, biome, weatherEffects[weather]?.positiveElement, weatherEffects[weather]?.negativeElement),
                    p1Character: { ...selfCharacter, jutsu: p1Jutsus, pvpItems: getPvpItemLoadout(selfCharacter, selfAllItems), bloodlineMult: getBloodlineMultiplier(selfCharacter, selfBloodlines), armorFactor: getCharacterArmorFactor(selfCharacter, selfAllItems), armorRawDR: getCharacterArmorRawDR(selfCharacter, selfAllItems), itemDamagePct: getEquippedItemBonus(selfCharacter, selfAllItems, "damagePercent"), itemAbsorbPct: getEquippedItemBonus(selfCharacter, selfAllItems, "absorbPercent"), itemReflectPct: getEquippedItemBonus(selfCharacter, selfAllItems, "reflectPercent"), itemLifeStealPct: getEquippedItemBonus(selfCharacter, selfAllItems, "lifeStealPercent"), itemShield: getEquippedItemBonus(selfCharacter, selfAllItems, "shield") },
                    p2Character: { ...opponentCharacter, jutsu: p2Jutsus, pvpItems: getPvpItemLoadout(opponentCharacter, opponentAllItems), bloodlineMult: getBloodlineMultiplier(opponentCharacter, opponentBloodlines), armorFactor: getCharacterArmorFactor(opponentCharacter, opponentAllItems), armorRawDR: getCharacterArmorRawDR(opponentCharacter, opponentAllItems), itemDamagePct: getEquippedItemBonus(opponentCharacter, opponentAllItems, "damagePercent"), itemAbsorbPct: getEquippedItemBonus(opponentCharacter, opponentAllItems, "absorbPercent"), itemReflectPct: getEquippedItemBonus(opponentCharacter, opponentAllItems, "reflectPercent"), itemLifeStealPct: getEquippedItemBonus(opponentCharacter, opponentAllItems, "lifeStealPercent"), itemShield: getEquippedItemBonus(opponentCharacter, opponentAllItems, "shield") },
                });
        setPvpBattleId(pvpStableBattleIdFromRequestBody(createBody));
        setPvpRole("p1");
        setPvpBattleContext({ mode: "standard", sectorAttack: true, raidKind: "raidPlayer", sector });
        const createResult = await createPvpSessionWithRecovery(fetch, selfCharacter.name, createBody, createScope);
        if (!createScope.isCurrent()) return;
        if (createResult.kind === "recovered") return void installPendingPvp(createResult.pending);
        if (createResult.kind === "rejected") {
            setPvpBattleId('');
            setPvpSeedSession(null);
            setRaidBattleKind("none");
            setScreen("worldMap");
            alert(createResult.error);
            return;
        }
        const battleId = createResult.battleId;
        if (createResult.kind === "ambiguous") {
            setPvpBattleId(battleId);
            setScreen("pvpBattle");
            alert("The battle response was interrupted. Reconnecting to your battle…");
            return;
        }
        try {
            await confirmSectorBattleRegistration(selfCharacter.name, sector, battleId, createScope);
        } catch (error) {
            if (!createScope.isCurrent()) return;
            alert(error instanceof Error ? error.message : "The sector battle is still registering. Retry the same raid.");
            return;
        }
        if (!createScope.isCurrent()) return;
        setPvpSeedSession(createResult.session);
        setPvpBattleId(battleId);
        setScreen("pvpBattle");

        // Notify defender via DuelChallenge with the real battleId. Fire-
        // and-forget: the session is already live on the server; if the
        // defender's challenge POST fails (e.g. they just started
        // traveling) we alert and bounce the attacker back to the world
        // map so they aren't stuck waiting on an empty session.
        const challenge: DuelChallenge = {
            id: makeId(),
            fromName: character.name,
            toName: opponentCharacter.name,
            challenger: character,
            challengerJutsus: p1Jutsus,
            challengerBloodlineMult: getBloodlineMultiplier(selfCharacter, selfBloodlines),
            createdAt: Date.now(),
            mode: "standard",
            sectorAttack: true,
            battleId,
        };
        fetch('/api/player/challenge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetName: opponentCharacter.name, challenge }),
        }).then((res) => {
            if (!res.ok && createScope.isCurrent()) {
                alert(`The battle is live, but ${opponentCharacter.name} could not be notified yet.`);
            }
        }).catch(() => { /* defender notification is best-effort; session is live regardless */ });
    }

    function pickGuardAi(level: number, defenseBonusPercent = 0): string {
        const effectiveLevel = level + Math.floor(defenseBonusPercent * 2);
        if (effectiveLevel < 20) return "builtin-ai-mist-sentinel";
        if (effectiveLevel < 40) return "builtin-ai-ember-duelist";
        if (effectiveLevel < 60) return "builtin-ai-frost-sealer";
        if (effectiveLevel < 80) return "builtin-ai-shadow-weaver";
        return "builtin-ai-central-champion";
    }

    // Sector Wanderers. The cast is deterministic per 6h window from (sector,
    // bucket) ONLY — shared/wanderer-roster.ts, the roll the server runs too — so
    // everyone in the sector sees the same NPCs; rendering + movement live in
    // <SectorWanderer>. When an "attack" wanderer reaches the player it calls
    // startWandererAttack (the canonical server-sealed Solo-PvE host). Used and
    // moved-away NPCs are hidden, and night ninjas join after dark (lib/wanderers).
    const naturalWanderers = useSectorWanderers(selectedSector, character.wandererCooldowns, character.wandererMoves);
    // A beast is per player: it locks onto one of your ready pets and is a wild
    // pet of that rarity, the same rule the server fields (lib/road-beast.ts).
    // Dressing it here gives the billboard, the dialog and the duel one name.
    // A completed hatchery timer releases its parents without a save update.
    // Refresh at that boundary on the map's existing visible clock.
    const hatcheryDeadline = character.petBreeding?.readyAt ?? 0;
    const releasedAt = serverNow() >= hatcheryDeadline ? hatcheryDeadline : undefined;
    const roadBeastPets = useMemo(() => roadBeastReadyPets(character, releasedAt), [character, releasedAt]);
    const roadCast = useRoadCast(selectedSector, naturalWanderers, character); // + angler/miner, rift creature, Kagero; patrols answer to the road's village
    const sectorWanderers = useMemo(
        () => roadCast.map((wanderer) => withRoadBeastIdentity(withOrdinaryPvePreview(wanderer, character.level, selectedSector), roadBeastPets, sharedImages)),
        [roadCast, roadBeastPets, sharedImages, character.level, selectedSector],
    );
    const [bountyBoard, setBountyBoard] = useState<BountyEntry[]>([]);
    useEffect(() => {
        // The board feeds the global view AND the Contract Hunters on the sector
        // floor (everyone in a sector sees the hunter stalking a bountied peer),
        // so it is polled whenever either is showing.
        if (!globalViewOpen && selectedSector == null) return;
        let alive = true;
        const load = () => {
            void fetchBountyBoard().then((board) => { if (alive) setBountyBoard((prev) => sameJsonValue(prev, board) ? prev : board); }).catch(() => { /* best-effort */ });
        };
        load();
        const stop = visiblePoll(load, 45000);
        return () => { alive = false; stop(); };
    }, [character.name, globalViewOpen, selectedSector != null]);
    const selfBounty = useMemo(
        () => bountyBoard.find((b) => b.target.trim().toLowerCase() === character.name.trim().toLowerCase()) ?? null,
        [bountyBoard, character.name],
    );
    // Contract Hunters on this sector floor — shared derivation in
    // lib/contract-hunter-wanderers.ts (same function the server settles from).
    const bountyHunterWanderers = useMemo<Wanderer[]>(() => {
        if (!isWanderersEnabled() || selectedSector == null) return [];
        return contractHunterWanderers({ sector: selectedSector, bountyBoard, roster: playerRoster, now: serverNow(), interiorTileFromKey, self: { name: character.name, level: character.level, wandererCooldowns: character.wandererCooldowns } });
    }, [selectedSector, bountyBoard, playerRoster, character.name, character.level, character.wandererCooldowns]);
    const courierWanderers = useMemo<Wanderer[]>(() => {
        const favor = character.activeWandererFavor;
        if (!isWanderersEnabled() || selectedSector == null || !favor || playableFieldObjectiveSector(favor.targetSector) !== selectedSector || serverNow() > favor.expiresAt) return [];
        const home = interiorTileFromKey(`${favor.id}:${selectedSector}`);
        return [{
            id: `courier-${favor.id}`,
            name: "Road Courier",
            archetype: "courier",
            verb: "courier",
            level: Math.max(1, Math.min(100, character.level)),
            homeTile: home,
            waypoints: [home],
            movement: "stationary",
            greeting: `${favor.giver} said you might come through. Hand it over.`,
            tellTint: "var(--gold-300)",
            avatarKey: "courier",
            originSector: favor.originSector,
            targetSector: playableFieldObjectiveSector(favor.targetSector),
            expiresAt: favor.expiresAt,
        }];
    }, [selectedSector, character.activeWandererFavor, character.level]);
    // The tracker who gave you a trail waits at its next stop: fresh tracks in
    // the first sector, the wild pet in the second (shared/tracker-trail.ts).
    const activeTrackerTrail = character.activeTrackerTrail ?? null;
    const trackerTrailTarget = activeTrackerTrail && serverNow() <= activeTrackerTrail.expiresAt
        ? trackerTrailNextSector(activeTrackerTrail) : null;
    const trackerTrailWanderers = useMemo<Wanderer[]>(() => {
        const trail = activeTrackerTrail;
        if (!isWanderersEnabled() || selectedSector == null || !trail || trackerTrailTarget !== selectedSector) return [];
        const home = interiorTileFromKey(`${trail.id}:${trail.step}`);
        return [{
            id: `trackertrail-${trail.id}-${trail.step}`,
            name: trail.giver,
            archetype: "tracker",
            verb: "trackerTrail",
            level: Math.max(1, Math.min(100, character.level)),
            homeTile: home,
            waypoints: [home],
            movement: "stationary",
            greeting: trail.step === 0 ? trackerTrailTracksLine(trail.id) : trackerTrailBeastLine(trail.id),
            tellTint: WANDERER_ARCHETYPES.tracker.tellTint,
            avatarKey: "tracker",
            originSector: trail.originSector,
            targetSector: trail.sectors[1],
            expiresAt: trail.expiresAt,
        }];
    }, [selectedSector, activeTrackerTrail, trackerTrailTarget, character.level]);
    // Roaming mercenaries (Phase 5) — a hired enemy band patrols this sector as
    // hostile, wanderer-shaped NPCs. The roster is SERVER-sourced (which bands roam
    // here keys off live wars + leases); the fight is server-resolved. villageWarMap.v1 only.
    const MERC_CLIENT_HIDE_MS = 15 * 60 * 1000;
    const [mercRoster, setMercRoster] = useState<{ sector: number; mercs: RoamingMercView[]; contest: SectorWarContestView | null }>({ sector: -1, mercs: [], contest: null });
    const presentHere = selectedSector != null && sameSector(currentSector, selectedSector); // arrival re-polls: the roster answers only a player who is there
    useEffect(() => {
        const village = (character.village ?? "").trim();
        const sec = selectedSector;
        if (!villageWarViewOpen || !isVillageWarMapEnabled() || sec == null || !village) return;
        let alive = true;
        const load = () => { void fetchSectorRoster(character.name, village, sec).then(r => { const next = { sector: sec, mercs: r.mercs, contest: r.contest }; if (alive) setMercRoster(prev => sameJsonValue(prev, next) ? prev : next); }).catch(() => { /* roster is best-effort */ }); };
        load();
        const stop = visiblePoll(load, 20000);
        return () => { alive = false; stop(); };
    }, [selectedSector, character.name, character.village, villageWarViewOpen, presentHere]);
    // Trust only this sector's contest and wars the viewer participates in; bystanders keep ordinary PvP.
    const sectorWarContest = viewerSectorContest(mercRoster.sector === selectedSector ? mercRoster.contest : null, selectedSector ?? -1, character.village, serverNow());
    const garrisonAttack = useSectorGarrisonAttack(character.name, character.village, "worldMap", setScreen);
    const rosterState = useSectorRosterState();
    const sectorSleepers = useSectorSleepers(presentHere && globalViewOpen ? selectedSector : null, playerRoster);
    function selectedSectorRoster(live = liveSectorPlayers) {
        return sectorPlayerRoster({ sector: selectedSector, currentSector, viewer: character.name,
            live, registered: sectorSleepers, recentlyStruckDown: isRecentlyStruckDown });
    }
    function selectedSectorPlayerRows(live = liveSectorPlayers) {
        const admission = mutationAvailability();
        const warAdmission = mutationAvailability("villageWar");
        const presenceReason = getSectorRosterState() !== "current" ? "Waiting for a current sector roster." : undefined;
        return projectSectorPlayers(selectedSectorRoster(live), { sector: selectedSector ?? -1,
            village: character.village, images: sharedImages, contest: sectorWarContest, spectateBlockedReason: presenceReason,
            blockedReason: presenceReason || (capabilityAdmissionAllowed(admission) ? undefined : mutationAdmissionMessage(admission)),
            contestBlockedReason: capabilityAdmissionAllowed(warAdmission) ? undefined : mutationAdmissionMessage(warAdmission) });
    }
    const playerAction = useSectorPlayerAction({ sector: selectedSector,
        present: selectedSector != null && sameSector(currentSector, selectedSector),
        rows: () => selectedSectorPlayerRows(getLiveSectorRoster()),
        attack: handleSelectedSectorPlayerAttack, strike: handleSelectedSectorSleeperAttack,
        spectate: async (target, isCurrent) => {
            preloadScreen("pvpBattle");
            const battleId = await findSectorSpectatorBattle(target.name, character.name);
            if (!isCurrent()) throw new Error("This player is no longer available to spectate.");
            if (!setPvpBattleId || !setPvpRole) throw new Error("Spectating is currently unavailable.");
            setPvpBattleContext({ spectatingFromSector: selectedSector! });
            setPvpBattleId(battleId); setPvpRole("p1"); setScreen("pvpBattle");
        } });


    const { roamingBoss, roamBossTick } = useWeeklyBossMap(globalViewOpen);
    const weeklyAi = roamingBoss && playableAis.find(ai => ai.id === roamingBoss.aiId);
    const weeklyName = roamingBoss?.bossName || weeklyAi?.name || "Weekly Boss";
    const weeklyPortrait = roamingBoss && (sharedImages["ai:" + roamingBoss.aiId] || weeklyAi?.image);
    const weeklyFigure = roamingBoss
        ? sharedImages[`ai:${roamingBoss.aiId}:body`] || weeklyBossFigure(roamingBoss.aiId)
        : undefined;
    const weeklyImage = weeklyPortrait || weeklyFigure || "/portraits/hollow-warden.webp";
    // Only flag a destination where this player can actually meet the boss.
    const weeklyBossSector = useMemo(() => {
        if (!globalViewOpen || !isWeeklyBossRoamEnabled() || !roamingBoss) return null;
        if (weeklyBossBackoff(roamingBoss, character.name, character.wandererCooldowns, serverNow())) return null;
        const r = weeklyBossRoamState(roamingBoss, serverNow());
        return r?.active ? r.currentSector : null;
    }, [roamingBoss, roamBossTick, globalViewOpen, character.name, character.wandererCooldowns]);
    // The Stand/Flee prompt shown when the boss reaches the player in its sector.
    const [bossDialog, setBossDialog] = useState<{ spawnId?: string; name: string; portrait: string; attemptsUsed: number; fleeId?: string; busy?: boolean; error?: string } | null>(null);

    // A hop or same-week replacement retires the old encounter. Keep any
    // priced flee mounted until the server answers.
    if (bossDialog && !bossDialog.busy && (weeklyBossSector !== currentSector || bossDialog.spawnId !== roamingBoss?.spawnId)) {
        setBossDialog(null);
    }
    function stillHere() {
        const position = weeklyBossRoamState(roamingBoss, serverNow());
        return position?.active && position.currentSector === currentSector && !isTraveling;
    }
    function coolWeeklyBoss(ms: number) {
        if (roamingBoss?.weekKey) coolWanderer(weeklyBossRoamCooldownId(roamingBoss.weekKey, roamingBoss.spawnId), ms);
    }
    const bossChoiceRef = useRef(false);
    useLayoutEffect(() => { bossChoiceRef.current = !!bossDialog; }, [bossDialog]);
    function handleBossEngage() {
        if (!roamingBoss?.aiId || requiresWandererChoice(wandererDialog) || worldBossQueueOpen) return false;
        if (bossChoiceRef.current || requiresWandererChoice(wandererChoiceRef.current) || !stillHere()) return false;
        bossChoiceRef.current = true;
        onEntryEncounterActiveChange?.(true);
        setBossDialog({
            spawnId: roamingBoss.spawnId, name: weeklyName,
            portrait: weeklyImage,
            attemptsUsed: roamingBoss.attemptsByPlayer?.[character.name.toLowerCase()] ?? 0,
        });
    }
    function standBossFight() {
        if (!globalMutationsOpen || !capabilityAdmissionAllowed(mutationAvailability())) return;
        setBossDialog(null);
        if (!roamingBoss?.aiId || !stillHere() || bossDialog?.spawnId !== roamingBoss.spawnId) return;
        if ((character.stamina ?? 0) < 20) {
            alert("You need at least 20 stamina to challenge the boss. It backs off. Come back once you've rested.");
            coolWeeklyBoss(WEEKLY_BOSS_ROAM_REENGAGE_COOLDOWN_MS);
            return;
        }
        coolWeeklyBoss(WEEKLY_BOSS_ROAM_REENGAGE_COOLDOWN_MS);
        setSectorReopen(selectedSector != null && isWildSector(selectedSector) ? selectedSector : null);
        stageWeeklyBossFight("worldMap", Date.now(), roamingBoss.spawnId);
        onLaunchWeeklyBoss?.(roamingBoss.aiId, roamingBoss.bossName, "worldMap");
    }
    async function fleeBoss() { // Preserve the priced road flee without consuming a weekly attempt.
        const d = bossDialog;
        if (!d || d.busy) return;
        if (!stillHere()) { setBossDialog(null); return; }
        const asked = { ...d, fleeId: d.fleeId ?? crypto.randomUUID(), error: undefined };
        setBossDialog({ ...asked, busy: true });
        const fled = await fleeRoadAmbush(character.name, asked.fleeId, { kind: "road" });
        if (!fled.ok) { setBossDialog((current) => current && { ...asked, error: fled.error }); return; }
        setBossDialog(null);
        coolWeeklyBoss(WANDERER_FLEE_COOLDOWN_MS);
        adoptFleeTotals(fled);
    }

    const { view: worldBossView, event: worldBossEvent, sector: worldBossSector, queueOpen: worldBossQueueOpen, closeQueue: closeWorldBossQueue, standeeIn: worldBossStandeeIn } = useWorldBossMap(globalViewOpen, currentSector, isTraveling);
    const { merchantRun, eventMarks } = useWorldEventMarks(character.name);
    const rideHeld = isTraveling || combatActive || Boolean(character.hospitalized);
    useEventRides(character.name, merchantRun, currentSector, rideHeld, isCombatActive, travelToSector);
    const { sector: clanBossSector, name: clanBossName, standeeIn: clanBossStandeeIn } = useClanBossMap(globalViewOpen && Boolean(character.clan), character.name, setScreen);
    const mercWanderers = useMemo(() => {
        if (!villageWarViewOpen || !isVillageWarMapEnabled() || mercRoster.sector !== selectedSector) return [];
        const cd = character.wandererCooldowns; const now = Date.now();
        return mercRoster.mercs.filter(m => !isWandererOnCooldown(cd, m.id, now)).map(synthMercWanderer);
    }, [mercRoster, selectedSector, character.wandererCooldowns, villageWarViewOpen]);
    // Wandering Sage (Legacy system, legacy.v1 + server ENABLE_LEGACY). Verified
    // progress writes perform the server-owned roll; the map only reads and
    // presents an offer that already exists. While waiting, the Sage stands in
    // his sector until answered.
    const [sageOffer, setSageOffer] = useState<SageOfferView | null>(null);
    const [sageVnEvent, setSageVnEvent] = useState<CreatorEvent | null>(null);
    const [sageVnPage, setSageVnPage] = useState(0);
    const [sageVnLine, setSageVnLine] = useState(0);
    const [sageChoiceOpen, setSageChoiceOpen] = useState(false);
    // Themed delivery for the system's atmospheric beats (rumors, Sage arrival,
    // Sage departure) — these used to be native alert() dialogs.
    const [whisper, setWhisper] = useState<{ text: string; kicker?: string } | null>(null);
    const characterLegacyId = character.legacy?.legacyId ?? null;
    useEffect(() => {
        if (!legacyActionsAvailable || character.level < 50 || characterLegacyId) return;
        let alive = true;
        const refreshOffer = () => fetchSageState(character.name).then(r => {
            if (!alive) return;
            if (r?.offer) {
                // Keep the same object when nothing changed, so a quiet poll
                // does not re-render the whole map every 30s.
                const offer = r.offer;
                setSageOffer(prev => prev && JSON.stringify(prev) === JSON.stringify(offer) ? prev : offer);
                try { window.localStorage?.setItem("legacy.sage.lastOffer", String(r.offer.expiresAt ?? 0)); } catch { /* best-effort */ }
                let lastAnnounced = 0;
                try { lastAnnounced = Number(window.localStorage?.getItem("legacy.sage.lastAnnounced") ?? 0); } catch { /* best-effort */ }
                if (lastAnnounced !== r.offer.spawnedAt) {
                    try { window.localStorage?.setItem("legacy.sage.lastAnnounced", String(r.offer.spawnedAt)); } catch { /* best-effort */ }
                    setWhisper({ kicker: "The Sage has appeared", text: `The Wandering Sage is waiting in ${sectorRegionName(r.offer.sector)}, sector ${r.offer.sector} on your map. He's been asking after you by name.` });
                }
            } else {
                setSageOffer(null);
                // One-time "moved on" beat: we knew of an offer, and it is gone.
                try {
                    const last = Number(window.localStorage?.getItem("legacy.sage.lastOffer") ?? 0);
                    if (last > 0 && Date.now() > last) {
                        window.localStorage?.removeItem("legacy.sage.lastOffer");
                        setWhisper({ kicker: "The road is empty", text: "The Sage has moved on. Keep traveling and completing assignments. He may return with another offer." });
                    }
                } catch { /* best-effort */ }
            }
        });
        // Each read costs the server a rate-limit write and a full save read, so
        // a hidden tab stops asking and catches up when it is shown again.
        const stop = visiblePoll(refreshOffer, 30_000, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, [legacyActionsAvailable, character.name, character.level, characterLegacyId]);
    // Pre-50 Legacy rumors: at level milestones, one vague hint about the
    // strongest path the player is carving (never formulas — the mystery rule).
    // Fires for the highest unseen milestone at level >= it, so leveling past
    // one offline doesn't eat the beat; heard rumors accumulate in the panel log.
    useEffect(() => {
        if (!legacyAvailable) return;
        const milestone = nextUnseenRumorMilestone(character.level, character.name);
        if (milestone == null) return;
        let alive = true;
        void fetchLegacyStatus(character.name).then(s => {
            if (!alive) return;
            // Null = the endpoint 404'd (server ENABLE_LEGACY off) or errored —
            // don't whisper about a system that isn't live, and don't burn the
            // one-time seen marker so the rumor still fires once it's on.
            if (!s) return;
            if (s.legacy) {
                markLevelRumorSeen(character.name, milestone);
                return;
            }
            // Pass the player name + this path's server-bucketed tier so the
            // deterministic variant pick is per-player (two players / a replay
            // never hear the identical sequence) and tier-aware.
            const category = rememberedRumorCategory(character.name, s.strongest?.[0]?.category);
            const text = rumorForCategory(category, milestone, {
                playerName: character.name,
                tier: s.strongest?.[0]?.tier,
            });
            markLevelRumorSeen(character.name, milestone);
            recordRumorHeard(character.name, milestone, text);
            setWhisper({ text });
        });
        return () => { alive = false; };
    }, [legacyAvailable, character.name, character.level]);
    // The Legacy appointment also hosts the boat conversation while both are open.
    const sageLegacyHere = !!(legacyAvailable && sageOffer && sageOffer.status === "spawned" && selectedSector === sageOffer.sector);
    const openSageVn = () => { if (sageOffer) { setWandererDialog(null); setSageVnPage(0); setSageVnLine(0); setSageVnEvent(buildSageVnEvent(sageOffer, character.name)); } };
    const [legacyCategory, setLegacyCategory] = useState<string | null>(null);
    // Emissaries are a Legacy-wave feature: they spawn only once the SERVER's
    // ENABLE_LEGACY is confirmed live (session-cached probe) — the client
    // localStorage flag alone must not surface them, or their quests would be
    // acceptable while the system is officially off (verification finding).
    const [legacyServerLive, setLegacyServerLive] = useState(false);
    useEffect(() => {
        if (!legacyAvailable) { setLegacyServerLive(false); return; }
        let alive = true;
        void isLegacyServerLive().then(live => { if (alive) setLegacyServerLive(live); });
        return () => { alive = false; };
    }, [legacyAvailable]);
    useEffect(() => {
        if (!legacyAvailable || !legacyServerLive || !characterLegacyId) { setLegacyCategory(null); return; }
        let alive = true;
        void fetchLegacyStatus(character.name).then(s => { if (alive) setLegacyCategory(s?.legacyCategory ?? null); });
        return () => { alive = false; };
    }, [legacyAvailable, legacyServerLive, character.name, characterLegacyId]);
    const [speakingTo, setSpeakingTo] = useState<{ name: string; sector: number } | null>(null);
    const petMentor = usePetMentorGuide({ character, selectedSector: isWanderersEnabled() ? selectedSector : null, updateCharacter, setScreen });
    const appointment = legacyAvailable && sageOffer?.status === "spawned" ? sageOffer.sector : null;
    const emissaryCategory = legacyAvailable && legacyServerLive && (!characterLegacyId || legacyCategory) ? legacyCategory : undefined;
    const atWar = activeVillageWarsFor(character.village).length > 0;
    const contactTime = Math.floor(serverNow() / 5000) * 5000;
    const boatWaiting = coastSageWaiting(questList);
    const contacts = useMemo(() => isWanderersEnabled() ? worldContacts(character, {
        now: contactTime, bucket: currentWandererDayBucket(), atWar, tomoePortrait: petMentor.tomoePortrait,
        boatWaiting, appointment, emissaryCategory, roadEvents: character.level >= 22 ? readStoryRoadContent() : [],
    }) : [], [character, contactTime, atWar, petMentor.tomoePortrait, boatWaiting, appointment, emissaryCategory]);
    // On the atlas the player's own sector isn't mounted. Open only the
    // requested local topic once the field has its normal encounter guards.
    const atlasTopic = useRef<string | null>(null);
    const greetAtPost = useEffectEvent((id: string) => {
        const post = contacts.find(c => c.sector === selectedSector && c.w.id === id);
        if (post) handleWandererEngage(post.w);
    });
    useEffect(() => {
        const id = atlasTopic.current;
        atlasTopic.current = null;
        if (id) greetAtPost(id);
    }, [selectedSector]);

    const npcMarkerFor = npcMarkerResolver(character, atWar, contactTime);
    // The codex hand-off ends on the pack-opening cinematic, so the scene closes
    // on the player actually seeing the cards instead of on an alert.
    //
    // Two things have to land before it can play: the server grant has to come
    // back (it is what says WHICH cards were added) and Ihara's send-off has to
    // finish. Neither order is guaranteed — a fast click-through beats the fetch,
    // a slow reader loses that race — so whichever lands second fires the
    // cinematic. Mounting it any earlier would paint over her last line.
    const [codexReveal, setCodexReveal] = useState<{ nonce: string; cards: string[]; ownedBefore: Map<string, number>; grantedCount: number } | null>(null);
    const pendingCodexRevealRef = useRef<typeof codexReveal>(null);
    const codexSceneClosedRef = useRef(false);
    /** Called when Ihara's scene closes, by either exit path. */
    function closeCodexScene() {
        codexSceneClosedRef.current = true;
        const pending = pendingCodexRevealRef.current;
        if (!pending) return;
        pendingCodexRevealRef.current = null;
        setCodexReveal(pending);
    }
    // Portaled to <body>, so it only has to be reachable in the branch the player
    // is standing in — Ihara is tapped inside a sector, and the sector view is
    // what re-renders once her scene closes. Rendered in the world view too so a
    // reveal can never be stranded by a mid-cinematic exit.
    const codexRevealOverlay = codexReveal ? (
        <Suspense fallback={null}>
            <CodexOpening key={codexReveal.nonce} cards={codexReveal.cards} ownedBefore={codexReveal.ownedBefore}
                grantedCount={codexReveal.grantedCount} onClose={() => setCodexReveal(null)} />
        </Suspense>
    ) : null;
    // Turning a roaming giver down. Their VN closes through onCancel (backed out)
    // OR onComplete (played a decline choice's goodbye), and neither told us
    // whether the offer was TAKEN — so accepts stamp this ref and the close path
    // cools the NPC only when it wasn't stamped.
    //
    // Two deliberate exemptions. Story reckonings stand at their own village
    // outskirts with unfinished business, and a fixture is what they're meant to be.
    // The Chronicle Scribe must keep finding you until you take the codex — cooling
    // her for two hours because you closed her scene is exactly the wall this pass
    // exists to remove, since the card game stays sealed until she hands it over.
    const giverAcceptedRef = useRef<string | null>(null);
    function isRoamingGiverEventId(id: string): boolean {
        return id.startsWith(RIFT_GIVER_PREFIX) || id.startsWith(ROAD_WANDERER_PREFIX);
    }
    /** Called on every roaming-giver VN close. A giver whose offer wasn't taken
     *  backs off everywhere for WANDERER_DECLINE_COOLDOWN_MS. The giver's VN event
     *  id IS its wanderer id for all three, so the cooldown map keys directly off
     *  it — and these ids don't parse as natural wanderers, so coolWanderer skips
     *  the relocation branch and only writes the cooldown. */
    function noteGiverVnClosed(eventId: string) {
        if (!isRoamingGiverEventId(eventId)) return;
        const accepted = giverAcceptedRef.current === eventId;
        giverAcceptedRef.current = null;
        if (accepted) return;
        coolWanderer(eventId, WANDERER_DECLINE_COOLDOWN_MS);
        // Communicated, not silent — the same rule the Sage's decline follows: the
        // player should know the NPC backs off AND that it circles back.
        setWhisper({ kicker: "Another time", text: "They go back to work. Check Find people on the atlas when you’re ready to talk again." });
    }
    // Put a wanderer on its anti-spam cooldown (functional update — composes with any
    // reward update in the same handler without clobbering it). `ms` defaults to the
    // full anti-farm window; flee/decline passes the short WANDERER_FLEE_COOLDOWN_MS.
    // Also records where the wanderer wanders off to, so it doesn't resurface in this
    // same sector when its cooldown lifts. Only real wanderers relocate — merc/
    // synthetic ids don't parse, so their entry is left untouched.
    function coolWanderer(id: string, ms?: number) {
        updateCharacter(prev => {
            if (!prev) return prev;
            const now = serverNow();
            const cooldowns = withWandererCooldown(prev.wandererCooldowns, id, now, ms);
            const parsed = parseWandererId(id);
            let moves = prev.wandererMoves;
            if (parsed) {
                const bucket = currentWandererDayBucket();
                const from = selectedSector != null && selectedSector >= 1 ? selectedSector : parsed.sector;
                const dest = wandererRelocationSector(id, from);
                moves = { ...pruneWandererMoves(prev.wandererMoves, bucket), [id]: dest };
            }
            return { ...prev, wandererCooldowns: cooldowns, wandererMoves: moves };
        });
    }
    function coolNaturalWanderer(w: Wanderer, ms?: number) {
        if (w.id === LEGACY_SAGE_WANDERER_ID || w.verb === "legacyQuest") return;
        if (!parseWandererId(w.id)) return;
        coolWanderer(w.id, ms);
    }
    // ── Bandit fights, level-scaling, streak & ambush ────────────────────────
    // Ordinary road opponents use their sealed level and difficulty. Five robber
    // wins trigger the authored gang gauntlet; the server owns its waves, streak,
    // surviving HP and one-third recovery. Local state only recovers presentation.

    function buildRobberAi(level: number, tag: string, stage = 0): CreatorAi {
        const lvl = Math.max(1, Math.min(100, Math.round(level)));
        const ai = makeBuiltinAi(`wanderer-rob-${tag}-${lvl}`, "Road Bandit", "🥷", lvl, "Wandering Road", [], 0, undefined, "bruiser");
        ai.image = wandererRobberPortrait(stage); // a different face per gang member
        return ai;
    }
    function buildBossAi(level: number): CreatorAi {
        const lvl = Math.max(1, Math.min(100, Math.round(level)));
        const ai = makeBuiltinAi(`wanderer-boss-${lvl}`, "Bandit Warlord", "💀", lvl, "Wandering Road", [], 8, undefined, "boss");
        ai.image = WANDERER_BOSS_PORTRAIT;
        return ai;
    }
    function launchWorldMapFight(
        ai: CreatorAi,
        sector: number,
        worldEncounter: WorldAiFightRequest,
    ) {
        if (!captureSectorAction(sector)()) return gameToast(`Travel to Sector ${sector} before starting this encounter.`, { kind: "info" });
        if (!capabilityAdmissionAllowed(mutationAvailability())) return;
        const b = biomeForSector(sector);
        setCurrentBiome(b);
        setCurrentWeather(weatherForSector(sector, b));
        const launched = requestAiFight({
            opponentId: worldEncounter.sourceId,
            opponentLevel: ai.level ?? character.level,
            battleKind: "world",
            opponentName: ai.name,
            enemyAvatar: ai.image,
            sector,
            returnScreen: "worldMap",
            worldEncounter,
        });
        if (launched) { setWandererDialog(null); setHuntToast(null); setTravelToast(null); }
        else {
            alert("The combat host is unavailable. Return to the encounter and try again.");
        }
    }
    /**
     * Raid a published AI village guard / sector target through the same sealed
     * Solo-PvE host. Runtime World encounters use launchWorldMapFight above.
     */
    async function launchAiGuardRaid(aiId: string, level: number, sector: number, setup?: () => void, missionId?: string) {
        const isCurrent = captureSectorAction(sector);
        if (!isCurrent()) return;
        if (!capabilityAdmissionAllowed(mutationAvailability())) return;
        if (aiRaidLaunchInFlight.current || raidStartCooldownMs > 0) return;
        aiRaidLaunchInFlight.current = true;
        setup?.();
        try {
            const raidProof = await mintAiRaidToken({ playerName: character.name, opponentId: aiId, sector, ...(missionId ? { missionId } : {}) });
            if (!isCurrent()) return;
            if (raidProof.ok === false) {
                alert(aiRaidLaunchFailureMessage(raidProof));
                return;
            }
            if (raidProof.sector !== sector) {
                alert(`The raid was sealed for Sector ${raidProof.sector}. Travel there and try again.`);
                return;
            }
            if (!requestAiFight({
                opponentId: raidProof.opponentId,
                opponentLevel: level,
                battleKind: "raidAi",
                returnScreen: "worldMap",
                sector: raidProof.sector,
                raidToken: raidProof.token,
            })) {
                alert("The combat host is unavailable. Return to the sector and try again.");
            } else {
                // The fight opens above this screen; retire the modal and its input lock.
                setSelectedVillageTerritory(null);
            }
        } finally {
            aiRaidLaunchInFlight.current = false;
        }
    }
    function startWandererAttack(w: Wanderer, nemesis = false) {
        // One Fight button for every hostile that stops you: a contract hunter, a
        // war mercenary and an exploration's ambush each start their own fight.
        if (w.verb === "bountyHunter") { void startBountyHunterFight(w); return; }
        if (isMercAiId(w.id)) { void engageRoamingMerc(w); return; }
        const d = wandererDialog?.w.id === w.id ? wandererDialog : null;
        if (d?.ambush) {
            setWandererDialog(startExploreAmbushFight(d.ambush.sector, d.ambush.requestId, d.encounter) ? null : { ...d, choiceError: "The combat host is unavailable. Try Fight again in a moment." });
            return;
        }
        if (selectedSector == null) return;
        // launchWorldMapFight REFUSES SILENTLY when admission is closed. On a
        // dialog the player is already looking at, that read as a dead Fight
        // button, so say what happened instead of swallowing the click.
        const admission = mutationAvailability();
        if (!capabilityAdmissionAllowed(admission)) {
            setWandererDialog({ w, msg: mutationAdmissionMessage(admission) });
            return;
        }
        // The sealed World start owns the encounter cooldown. Do not hide or
        // relocate this NPC before the start ACK: a rejected/offline start must
        // leave the exact encounter available to retry.
        // Streak ≥ 5 → the gang ambushes: 3 robbers, then the boss. Only a bandit
        // springs it; Kagero, night ninjas, rift creatures and miners fight alone.
        if (!nemesis && w.archetype === "bandit" && (character.robberStreak ?? 0) >= 5) {
            launchWorldMapFight(
                buildRobberAi(character.level, "amb0", 0),
                selectedSector,
                { kind: "wanderer-ambush", sourceId: "wanderer-ambush", sector: selectedSector, stage: 0 },
            );
            return;
        }
        // Ordinary levels are sealed; Kagero follows explicit rivalry escalation.
        const nem = nemesis ? (character.wandererNemesis ?? null) : null;
        const encounter = d?.encounter ?? (!nem && selectedSector != null ? ordinaryWandererEncounter(w, character.level, selectedSector) : null);
        const lvl = encounter?.level ?? Math.max(1, Math.min(100, character.level + (nem ? Math.max(1, nem.tier) : 1)));
        const name = nem ? roadNemesisTitle(roadNemesisTier(nem)) : w.name;
        const statBonus = nem ? Math.min(12, Math.max(1, nem.tier) * 2) : 0;
        const ai = makeBuiltinAi(`wanderer-${nem ? "nemesis" : w.id}`, name, nem ? "😡" : "🥷", lvl, "Wandering Road", [], statBonus, undefined, "bruiser");
        ai.image = nem ? WANDERER_KAGERO_PORTRAIT : wandererAvatar(w.avatarKey);
        launchWorldMapFight(
            ai,
            selectedSector,
            { kind: "wanderer", sourceId: nem ? "nemesis" : w.id, sector: selectedSector, stage: 0, ...(encounter ? { encounterId: encounter.id } : {}) },
        );
    }
    function roadRumorFor(w: Wanderer): string {
        const favor = character.activeWandererFavor;
        if (selfBounty) return `${w.name} lowers their voice: "Your face is on the bounty board for ${selfBounty.amount.toLocaleString()} ryo. Check who's following you."`;
        if (favor) {
            const target = playableFieldObjectiveSector(favor.targetSector);
            return `${w.name} taps the map: "Your courier is waiting in ${sectorRegionName(target)}, sector ${target}. Take the package there while the delivery offer is still open."`;
        }
        if (trackerTrailTarget != null && activeTrackerTrail) return `${w.name} nods at your muddy boots: "${activeTrackerTrail.giver} is waiting for you in ${sectorRegionName(trackerTrailTarget)}, sector ${trackerTrailTarget}. Hurry before those tracks go cold."`;
        if (weeklyBossSector) return `${w.name} points toward ${sectorRegionName(weeklyBossSector)}: "Something huge is moving through sector ${weeklyBossSector}."`;
        const wars = activeVillageWarsFor(character.village);
        if (wars.length > 0) return `${w.name} says, "Patrols are tight while your village is at war. Watch border roads and mercenary colors."`;
        if (legacyAvailable && sageOffer) return `${w.name} says, "The Wandering Sage is in sector ${sageOffer.sector}. He's been asking for you."`;
        return `${w.name} studies the road dust: "I haven't heard of trouble in ${sectorRegionName(selectedSector ?? 1)} today. Ask the next patrol if anything has changed."`;
    }
    function askRoadRumor(w: Wanderer) {
        rememberWanderer(w);
        setWandererDialog({ w, msg: roadRumorFor(w) });
    }
    const askAngler = (w: Wanderer) => setWandererDialog({ w, msg: anglerTip(selectedSector ?? 0, character.resourceGathering, currentWandererDayBucket()) });
    function rememberWanderer(w: Wanderer) {
        const key = w.archetype;
        updateCharacter(prev => {
            if (!prev) return prev;
            const memories = prev.wandererMemories ?? {};
            return { ...prev, wandererMemories: { ...memories, [key]: Math.min(999, (memories[key] ?? 0) + 1) } };
        });
    }
    async function tradeWithWanderer(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        const data = await postWandererService({ action: "merchant", playerName: character.name, sector: selectedSector ?? 0, wandererId: w.id });
        if (data.ok && data.offer && data.totals) {
            coolWanderer(w.id);
            if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, ryo: data.totals!.ryo ?? prev.ryo, boneCharms: data.totals!.boneCharms ?? prev.boneCharms }) : prev);
            const offer = data.offer as { cost?: number; boneCharms?: number };
            setWandererDialog({ w, msg: `${w.name} trades ${offer.boneCharms ?? 0} bone charm${offer.boneCharms === 1 ? "" : "s"} for ${offer.cost ?? 0} ryo, then packs up for another road.` });
        } else if (data.reason === "no-ryo") {
            const offer = data.offer as { cost?: number } | undefined;
            setWandererDialog({ w, msg: `"Come back with ${offer?.cost ?? "more"} ryo, and we can talk."` });
        } else if (data.reason === "cooldown") {
            coolWanderer(w.id);
            setWandererDialog({ w, msg: WANDERER_GONE });
        } else {
            setWandererDialog({ w, msg: data.error ?? "The trade falls through." });
        }
    }
    async function visitWandererMedic(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        const data = await postWandererService({ action: "medic", playerName: character.name, sector: selectedSector ?? 0, wandererId: w.id });
        if (data.ok && data.offer && data.totals) {
            coolWanderer(w.id);
            if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({
                ...prev,
                ryo: data.totals!.ryo ?? prev.ryo,
                hp: data.totals!.hp ?? prev.hp,
                chakra: data.totals!.chakra ?? prev.chakra,
                stamina: data.totals!.stamina ?? prev.stamina,
            }) : prev);
            const offer = data.offer as { cost?: number };
            setWandererDialog({ w, msg: `${w.name} patches you up for ${offer.cost ?? 0} ryo. Your HP, chakra, and stamina are fully restored.` });
        } else if (data.reason === "already-well") {
            setWandererDialog({ w, msg: `"You are already steady. Save your ryo for worse days."` });
        } else if (data.reason === "no-ryo") {
            const offer = data.offer as { cost?: number } | undefined;
            setWandererDialog({ w, msg: `"Treatment costs ${offer?.cost ?? "more"} ryo. I cannot spend medicine on promises."` });
        } else if (data.reason === "cooldown") {
            coolWanderer(w.id);
            setWandererDialog({ w, msg: WANDERER_GONE });
        } else {
            setWandererDialog({ w, msg: data.error ?? "The medic cannot treat you right now." });
        }
    }
    async function startWandererFavor(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        const data = await postWandererService({ action: "favor-start", playerName: character.name, sector: selectedSector ?? 0, wandererId: w.id, wandererName: w.name });
        if (data.ok && data.favor) {
            coolWanderer(w.id);
            if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, activeWandererFavor: data.favor as WandererFavor }) : prev);
            setWandererDialog({ w, msg: `${w.name} gives you a sealed package. Take it to the courier in ${sectorRegionName(data.favor.targetSector)}, sector ${data.favor.targetSector}.` });
        } else if (data.reason === "busy" && data.favor) {
            setWandererDialog({ w, msg: `You already have a package for the courier in sector ${data.favor.targetSector}. Deliver that package first.` });
        } else if (data.reason === "cooldown") {
            coolWanderer(w.id);
            setWandererDialog({ w, msg: WANDERER_GONE });
        } else {
            setWandererDialog({ w, msg: data.error ?? "The delivery could not be started. Check your active delivery before trying again." });
        }
    }
    async function claimWandererFavor(w: Wanderer) {
        const favor = character.activeWandererFavor;
        if (!favor) return;
        setWandererDialog({ w, busy: true });
        const data = await postWandererService({ action: "favor-claim", playerName: character.name, sector: selectedSector ?? 0, favorId: favor.id });
        if (data.ok && data.reward && data.totals) {
            if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, activeWandererFavor: null, ryo: data.totals!.ryo ?? prev.ryo, boneCharms: data.totals!.boneCharms ?? prev.boneCharms }) : prev);
            setWandererDialog({ w, msg: `The courier breaks the seal and pays you ${data.reward.ryo} ryo and ${data.reward.boneCharms} bone charm${data.reward.boneCharms === 1 ? "" : "s"}.` });
        } else if (data.reason === "wrong-sector" && data.favor) {
            setWandererDialog({ w, msg: `The courier is in sector ${data.favor.targetSector}. Take the package there.` });
        } else {
            // "none"/"expired" cleared the favor server-side and bumped the save;
            // adopt that version so the next autosave is not a stale 409.
            if (data._saveVersion == null || onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, activeWandererFavor: null }) : prev);
            setWandererDialog({ w, msg: "The courier checks the seal and shakes their head. This favor is gone." });
        }
    }
    function startPatrolFight(w: Wanderer) {
        if (selectedSector == null) return;
        const hostile = w.patrolStance === "rivalWar" || (!w.patrolStance && activeVillageWarsFor(character.village).length > 0);
        const lvl = Math.max(1, Math.min(100, character.level + (hostile ? 3 : 1)));
        const ai = makeBuiltinAi(`wanderer-patrol-${w.id}`, hostile ? `${w.name} Captain` : w.name, "PT", lvl, "Road Patrol", [], hostile ? 7 : 3, undefined, hostile ? "defender" : "balanced");
        ai.image = w.avatarImage || wandererAvatar(w.avatarKey);
        setWandererDialog(null);
        launchWorldMapFight(ai, selectedSector, { kind: "patrol", sourceId: w.id, sector: selectedSector, stage: 0 });
    }
    // Follow tracks: the tracker gives a two-sector trail (shared/tracker-trail.ts).
    // The first sector holds more tracks; the second holds a wild pet that goes
    // straight into the wild-binding capture battle. The server owns the route.
    async function followTracker(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        const data = await postWandererService({ action: "tracker-trail-start", playerName: character.name, sector: selectedSector ?? 0, wandererId: w.id, wandererName: w.name });
        if (data.ok && data.trail) {
            const trail = data.trail;
            coolWanderer(w.id);
            // The server wrote the save: adopt its version before patching the
            // local copy, or the next autosave is stale and hits a 409.
            if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, activeTrackerTrail: trail }) : prev);
            setWandererDialog({ w, msg: `${w.name} kneels over the prints. "It went toward ${sectorRegionName(trail.sectors[0])}. Meet me in sector ${trail.sectors[0]}, and move quickly. Tracks don't stay fresh for long."` });
        } else if (data.reason === "busy" && data.trail) {
            setWandererDialog({ w, msg: `"You're already following a trail. Finish it in sector ${trackerTrailNextSector(data.trail)}, or give it up, before I find you another."` });
        } else if (data.reason === "cooldown") {
            coolWanderer(w.id);
            setWandererDialog({ w, msg: WANDERER_GONE });
        } else {
            setWandererDialog({ w, msg: data.error ?? "They study the dirt a while, then shake their head. The tracks are too old to follow." });
        }
    }
    // The pet at the end of a trail, while its capture battle is open.
    const petEncounterTrailId = useRef("");
    async function abandonTrackerTrail(w?: Wanderer, quiet = false) {
        const trail = character.activeTrackerTrail;
        if (!trail) return;
        const data = await postWandererService({ action: "tracker-trail-abandon", playerName: character.name, trailId: trail.id });
        if (data.reason === "in-battle") {
            if (w && !quiet) setWandererDialog({ w, msg: "The beast is still out there waiting for you. Finish that encounter first." });
            return;
        }
        if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev && prev.activeTrackerTrail?.id === trail.id ? ({ ...prev, activeTrackerTrail: null }) : prev);
        if (w && !quiet) setWandererDialog({ w, msg: `${trail.giver} shrugs. "Another day, then. The road always has more tracks."` });
    }
    async function followTrackerTrail(w: Wanderer) {
        const trail = character.activeTrackerTrail;
        if (!trail || selectedSector == null) return;
        setWandererDialog({ w, busy: true });
        if (trail.step === 0) {
            const data = await postWandererService({ action: "tracker-trail-step", playerName: character.name, sector: selectedSector, trailId: trail.id });
            if (data.ok && data.trail) {
                const next = data.trail;
                if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, activeTrackerTrail: next }) : prev);
                setWandererDialog({ w, msg: `${w.name} points down the road. "It's headed for ${sectorRegionName(next.sectors[1])}. Sector ${next.sectors[1]}. That's where it's resting."` });
            } else if (data.reason === "expired" || data.reason === "none") {
                if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, activeTrackerTrail: null }) : prev);
                setWandererDialog({ w, msg: "Rain and wind have wiped the prints away. This trail has gone cold." });
            } else {
                setWandererDialog({ w, msg: data.error ?? "You lose the tracks in the brush. Try again in a moment." });
            }
            return;
        }
        const found = await startWildPetEncounter(character.name, selectedSector, trail.requestId, undefined, trail.id);
        if (found.kind === "hit") {
            setWandererDialog(null);
            petEncounterTrailId.current = trail.id;
            petEncounterToken.current = found.token;
            petEncounterExploreOperationId.current = "";
            setActivePetEncounter(found.pet);
            setPetVnDone(false);
            setPetVnPage(0);
            setPetVnLine(0);
            return;
        }
        if (found.kind === "resolved" || found.kind === "miss" || found.reason === "trail-cold") {
            await abandonTrackerTrail(undefined, true);
            setWandererDialog({ w, msg: found.kind === "blocked" ? "The beast is gone. This trail has gone cold." : "The beast has already slipped away. This trail is finished." });
            return;
        }
        setWandererDialog({ w, msg: wildPetEncounterFailureMessage(found) });
    }
    /** A beast stalked in the migration is met like any wild pet (components/SectorBeastMigration.tsx). */
    function openStalkedBeast(token: string, pet: Pet) {
        petEncounterTrailId.current = "";
        petEncounterToken.current = token;
        petEncounterExploreOperationId.current = "";
        setActivePetEncounter(pet);
        setPetVnDone(false); setPetVnPage(0); setPetVnLine(0);
    }
    async function startBountyHunterFight(w: Wanderer) {
        if (selectedSector == null) return;
        const isCurrent = captureSectorAction(selectedSector);
        if (combatActive || isCombatActive()) {
            pendingBountyHunterRef.current = { hunterId: w.id, sector: selectedSector };
            return;
        }
        if (bountyHunterStartInFlightRef.current) return;
        bountyHunterStartInFlightRef.current = true;
        setWandererDialog({ w, busy: true });
        const gate = await startBountyHunter(character.name, w.id);
        bountyHunterStartInFlightRef.current = false;
        if (!isCurrent()) return;
        if (combatActive || isCombatActive()) {
            pendingBountyHunterRef.current = { hunterId: w.id, sector: selectedSector };
            setWandererDialog(null);
            return;
        }
        if (!gate.ok) {
            if (gate.reason === "no-bounty") {
                setBountyBoard(prev => prev.filter(b => b.target.trim().toLowerCase() !== character.name.trim().toLowerCase()));
                setWandererDialog({ w, msg: "The hunter checks the board slip, curses, and walks away. The bounty is gone." });
            } else if (gate.reason === "stale-hunter" && gate.bounty) {
                const currentBounty = gate.bounty;
                setBountyBoard(prev => [...prev.filter(b => b.target.trim().toLowerCase() !== character.name.trim().toLowerCase()), currentBounty]);
                setWandererDialog({ w, msg: "The bounty changed. This hunter's contract is out of date." });
            } else if (gate.reason === "cooldown") {
                const until = gate.cooldownUntil;
                if (until && until > serverNow()) {
                    updateCharacter(prev => prev ? { ...prev, wandererCooldowns: { ...prev.wandererCooldowns, [w.id]: Math.max(prev.wandererCooldowns?.[w.id] ?? 0, until) } } : prev);
                }
                setWandererDialog({ w, msg: "The hunter has withdrawn for now." });
            } else {
                setWandererDialog({ w, msg: gate.error ?? "The hunter loses the trail." });
            }
            return;
        }
        const amount = w.bountyAmount ?? gate.bounty?.amount ?? selfBounty?.amount ?? 0;
        const lvl = bountyHunterLevel(character.level, amount);
        const ai = makeBuiltinAi(`bounty-ai-${w.id}`, w.name, "BH", lvl, "Bounty Board", [], Math.min(18, 8 + Math.floor(amount / 100_000)), undefined, "boss");
        ai.image = wandererAvatar("bountyHunter");
        const admission = mutationAvailability();
        if (!capabilityAdmissionAllowed(admission)) {
            setWandererDialog({ w, msg: mutationAdmissionMessage(admission) });
            return;
        }
        setWandererDialog(null);
        launchWorldMapFight(ai, selectedSector, { kind: "bounty-hunter", sourceId: w.id, sector: selectedSector, stage: 0 });
    }
    const pendingWorldHandoff = character as Character & { worldAiPendingChain?: unknown; worldAiPendingOutcome?: unknown };
    useEffect(() => {
        // A sealed ambush or hunt chain already owns the next fight. Let its
        // server-proved wave (or pending reward claim) finish before the hunter.
        if (combatActive || isCombatActive() || pendingWorldHandoff.worldAiPendingChain || pendingWorldHandoff.worldAiPendingOutcome) return;
        const pending = pendingBountyHunterRef.current;
        if (!pending) return;
        pendingBountyHunterRef.current = null;
        if (isTraveling || character.hospitalized || Number(character.hp) <= 0
            || selectedSector !== pending.sector || !sameSector(currentSector, pending.sector)) return;
        const hunter = bountyHunterWanderers.find((candidate) => candidate.id === pending.hunterId && candidate.verb === "bountyHunter");
        if (hunter) setWandererDialog((current) => current ?? { w: hunter });
    }, [combatActive, bountyHunterWanderers, selectedSector, currentSector, isTraveling, character.hospitalized, character.hp, pendingWorldHandoff.worldAiPendingChain, pendingWorldHandoff.worldAiPendingOutcome]);
    function launchAmbushStage(stage: number, sector: number, chainId: string) {
        // Robbers at the player's level (+0/+1/+2); the boss a few levels above —
        // scaled to the player so the gauntlet is hard, not impossible.
        const ai = stage >= 3 ? buildBossAi(character.level + 3) : buildRobberAi(character.level + stage, `amb${stage}`, stage);
        launchWorldMapFight(ai, sector, { kind: "wanderer-ambush", sourceId: "wanderer-ambush", sector, stage, chainId });
    }
    async function claimAmbushReward(recovering = false): Promise<boolean> {
        let failure = ambushRewardFailureMessage();
        try {
            const res = await fetch("/api/sector/wanderer-ambush", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "claim", playerName: character.name }) });
            const d = await res.json().catch(() => null) as { ok?: boolean; reason?: string; error?: string; reward?: { ryo: number; fateShards: number; boneCharms: number }; character?: Character; _saveVersion?: number } | null;
            failure = ambushRewardFailureMessage(d, res.status);
            if (res.ok && d?.ok && d.reward && d.character) {
                onVersionedCharacter(d.character, d._saveVersion); // Paid even if refused as stale: report it claimed so the marker clears.
                const parts = [`${d.reward.ryo} ryo`];
                if (d.reward.fateShards > 0) parts.push(`${d.reward.fateShards} fate shard${d.reward.fateShards === 1 ? "" : "s"}`);
                if (d.reward.boneCharms > 0) parts.push(`${d.reward.boneCharms} bone charm${d.reward.boneCharms === 1 ? "" : "s"}`);
                setTimeout(() => alert(`${recovering ? "Recovered battle result: " :"You overwhelmed the bandits and felled their warlord! Loot: "}${parts.join(", ")}.`), 40);
                return true;
            }
        } catch { /* fall through to the no-loot message */ }
        if (!recovering) setTimeout(() => alert(failure), 40);
        return false;
    }

    function clearPendingWorldFollowUp(context: WandererFightSettlement["worldContext"]): void {
        try {
            const raw = localStorage.getItem(WANDERER_PENDING_KEY);
            if (!raw) return;
            const current = JSON.parse(raw) as WandererFightPresentation;
            if (current.sourceId === context.sourceId
                && Number(current.stage) === context.stage
                && Number(current.sector) === context.sector) {
                localStorage.removeItem(WANDERER_PENDING_KEY);
            }
        } catch { /* private mode has no local recovery marker */ }
    }

    async function syncHuntTrailAfterPack(missionId: string) {
        const state = await postWorldHunt({ playerName: character.name, action: "state", missionId });
        if (!state.ok) return null;
        if (state.character) {
            if (!onVersionedCharacter(state.character, state._saveVersion)) return null;
        } else if (onServerVersion?.(state._saveVersion) === false) {
            return null;
        }
        if (state.acceptedMissionIds) setAcceptedMissionIds(state.acceptedMissionIds);
        adoptHuntProgressMirror(missionId, state.state, state.missionProgress);
        setAuthoritativeHuntStates((current) => {
            if (!state.state) {
                const next = { ...current };
                delete next[missionId];
                return next;
            }
            return { ...current, [missionId]: state.state };
        });
        return state.state ?? null;
    }

    function resolveWandererFight(p: WandererFightPresentation, settlement: WandererFightSettlement) {
        const won = settlement.outcome === "win", brokeAway = aiFightBrokeAway(settlement);
        const context = settlement.worldContext;
        if (p.mode === "patrol") {
            const hostile = p.hostile ?? / Captain$/i.test(context.displayName);
            setTimeout(() => alert(won ? hostile ? "You broke the patrol's line and sent them running." : "The patrol yields after a clean spar." : brokeAway ? "You broke away from the patrol and kept moving." : hostile ? "The patrol overwhelms you and leaves you for the healers." : "The patrol drops you, then drags you clear of the road."), 40);
            return;
        }
        if (p.mode === "bountyHunter") {
            // Win or lose, the bounty stays on the board. An AI hunter is a threat
            // and a warning, never a payout — a contract this size only settles
            // when a real shinobi beats you in a verified duel. (Letting an AI
            // kill clear the bounty was the self-clear exploit.)
            setTimeout(() => alert(won
                ? `You survived ${p.hunterName ?? "the bounty hunter"}. The bounty on your head still stands.`
                : brokeAway ? `You broke away from ${p.hunterName ?? "the bounty hunter"}. The bounty on your head still stands.` : `${p.hunterName ?? "The bounty hunter"} put you down, but they can't cash a contract this size. The bounty on your head still stands. Only a real shinobi can collect it.`), 40);
            return;
        }
        if (p.mode === "single") { // Kagero steps back after any fight, so he never jumps you on your return.
            if (p.nemesis) coolWanderer(roadNemesisActorId(context.sector, currentWandererDayBucket()), WANDERER_FLEE_COOLDOWN_MS);
            const line = roadFightAftermath({ sourceId: context.sourceId, name: p.name, won, brokeAway, nemesisTier: roadNemesisTier(settlement.character?.wandererNemesis ?? character.wandererNemesis) });
            if (line) setTimeout(() => alert(line), 40);
            return;
        }
        if (p.mode === "ambush") {
            if (!won) {
                setTimeout(() => alert(brokeAway ? "You broke out of the ambush. The bandits melt back into the wilds." : "The ambush overwhelmed you. The bandits melt back into the wilds."), 40);
                return;
            }
            if (typeof context.nextStage === "number" && context.chainId && !context.finalStage) {
                launchAmbushStage(context.nextStage, context.sector, context.chainId);
            } else {
                void claimAmbushReward().then((claimed) => {
                    if (claimed) clearPendingWorldFollowUp(context);
                });
            }
            return;
        }
        if (p.mode === "huntPack") {
            // The beast's pack, sprung by a risky tracking decision. Waves carry HP
            // like the bandit gauntlet. Surviving the whole pack corners the target;
            // being routed alerts it. Either way the CONTRACT is untouched — the
            // trail is not advanced here, so the player still has to track and kill
            // the real beast, and the server's evidence accounting stays intact.
            const missionId = context.missionId ?? p.missionId ?? context.sourceId;
            if (!won) {
                void syncHuntTrailAfterPack(missionId).then((trail) => {
                    const lead = trail?.sector;
                    setTimeout(() => alert(lead
                        ? `The pack drives you off, but the Guild still has the trail. Regroup, then continue in Sector ${lead}.`
                        : "The pack drives you off the trail. Return to the Shinobi Outpost if the lead does not reappear."), 40);
                });
                return;
            }
            const mission = builtinHuntMissions.find((m) => m.id === missionId);
            const beast = mission ? playableAis.find((a) => a.id === mission.aiProfileId) : undefined;
            if (typeof context.nextStage === "number" && context.chainId && !context.finalStage && mission && beast) {
                launchHuntPackStage(mission, beast, context.nextStage, context.sector, context.chainId, context.decisionId);
                return;
            }
            void syncHuntTrailAfterPack(missionId).then((trail) => {
                const lead = trail?.sector;
                setTimeout(() => alert(lead
                    ? `The last of the pack goes down. The trail reopens in Sector ${lead}; you have the advantage.`
                    : "The last of the pack goes down. You have the advantage on the trail."), 40);
            });
            return;
        }
        if (p.mode === "huntTarget") {
            const missionId = context.missionId ?? context.sourceId;
            const mission = builtinHuntMissions.find((entry) => entry.id === missionId);
            if (won && mission) {
                // Presentation mirror only. The claim remains gated by the sealed
                // hunt-target WIN receipt written by report-ai-fight.
                setMissionProgress((current) => ({ ...current, [mission.id]: mission.exploreCount }));
                setAuthoritativeHuntStates((current) => {
                    const next = { ...current };
                    delete next[mission.id];
                    return next;
                });
                setTimeout(() => alert(`${context.displayName} is down. Return to the Shinobi Outpost and turn in the contract for your reward.`), 40);
            } else if (!won) {
                setTimeout(() => alert(brokeAway ? `You broke off the hunt. The trail to ${context.displayName} stays hot for a rematch.` : `${context.displayName} escaped. The final trail stays hot for a rematch.`), 40);
            }
            return;
        }
        if (p.mode === "questboss") {
            // A Quest Book boss stage. On a win the foe-kill counter ticked, so ask
            // the server to advance the epic (it re-checks the sealed baseline). On a
            // loss the epic is NOT lost — the player can retry from the journal.
            if (won) {
                const authoritativeEpic = settlement.character?.activeQuestbook ?? character.activeQuestbook;
                const stage = questbookStage(context.sourceId, context.stage);
                const proofRows = ((settlement.character as Character & {
                    worldAiContextWins?: Array<{ kind?: string; sourceId?: string; stage?: number; sealVersion?: string; proofId?: string }>;
                } | null | undefined)?.worldAiContextWins ?? []);
                const waveWins = Math.max(1, proofRows.filter((entry) => entry.kind === "questbook-boss"
                    && entry.sourceId === context.sourceId
                    && Number(entry.stage) === context.stage
                    && entry.sealVersion === context.sealVersion
                    && !!entry.proofId).length);
                if (authoritativeEpic?.id === context.sourceId && authoritativeEpic.stage > context.stage) {
                    setTimeout(() => alert("Stage cleared. The next chapter of your epic opens."), 40);
                    clearPendingWorldFollowUp(context);
                    return;
                }
                if (authoritativeEpic?.id === context.sourceId
                    && authoritativeEpic.stage === context.stage
                    && stage && waveWins < Math.max(1, stage.count)) {
                    setTimeout(() => alert(`Boss wave recorded: ${waveWins}/${stage.count}. The next wave is ready.`), 40);
                    clearPendingWorldFollowUp(context);
                    return;
                }
                void advanceEpic(true).then((advanced) => {
                    if (advanced) clearPendingWorldFollowUp(context);
                });
            }
            else { setTimeout(() => alert(brokeAway ? "You left the fight. Your quest is still active. Try again when you are ready." : "You lost the fight. Your quest is still active. Rest, then try again."), 40); }
        }
        if (p.mode === "storyReckoning") {
            const arc = p.storyReckoningId ? storyReckoningForEventId(p.storyReckoningId) : null;
            if (!arc) return;
            if (won) {
                const authoritativeReckoning = settlement.character?.activeStoryReckoning ?? character.activeStoryReckoning;
                if (authoritativeReckoning?.id === context.sourceId && authoritativeReckoning.stage === "return") {
                    setTimeout(() => alert(`You recovered ${arc.task.targetName}. Return to ${arc.npcName} at the outskirts.`), 40);
                    clearPendingWorldFollowUp(context);
                    return;
                }
                void handleStoryReckoningReport(arc, false).then((reported) => {
                    if (reported) clearPendingWorldFollowUp(context);
                });
            }
            else { setTimeout(() => alert(`${arc.task.targetName} still holds the road. Rest, then try the reckoning again.`), 40); }
        }
    }

    function pendingFollowUpContext(pending: WandererFightPresentation): WorldAiFightContext | null {
        const kind = WORLD_FIGHT_KIND_BY_MODE[pending.mode];
        if (!kind) return null;
        return {
            kind,
            sourceId: pending.sourceId,
            sector: pending.sector,
            stage: pending.stage,
            displayName: pending.name ?? pending.hunterName ?? "World encounter",
            ...(kind === "wanderer-ambush" && pending.stage >= 3 ? { finalStage: true } : {}),
            ...(pending.missionId ? { missionId: pending.missionId } : {}),
        };
    }

    async function recoverUnstampedWorldFollowUp(pending: WandererFightPresentation): Promise<void> {
        if (pending.playerName.trim().toLowerCase() !== character.name.trim().toLowerCase()) return;
        if (Date.now() - (pending.at || 0) > 30 * 60 * 1000) return;
        const context = pendingFollowUpContext(pending);
        if (!context) return;

        if (pending.mode === "ambush" && pending.stage >= 3) {
            if (await claimAmbushReward(true)) clearPendingWorldFollowUp(context);
            return;
        }
        if (pending.mode === "questboss") {
            const epic = character.activeQuestbook;
            if (!epic || epic.id !== pending.sourceId || epic.stage > pending.stage) {
                clearPendingWorldFollowUp(context);
                return;
            }
            const proofs = ((character as Character & {
                worldAiContextWins?: Array<{ kind?: string; sourceId?: string; stage?: number; at?: number; proofId?: string }>;
            }).worldAiContextWins ?? []).filter((entry) => entry.kind === "questbook-boss"
                && entry.sourceId === pending.sourceId
                && Number(entry.stage) === pending.stage
                && Number(entry.at) >= pending.at
                && !!entry.proofId);
            if (proofs.length === 0) return;
            const stage = questbookStage(pending.sourceId, pending.stage);
            if (stage && proofs.length < Math.max(1, stage.count)) {
                clearPendingWorldFollowUp(context);
                return;
            }
            if (await advanceEpic(true)) clearPendingWorldFollowUp(context);
            return;
        }
        if (pending.mode === "storyReckoning") {
            const arc = storyReckoningForEventId(pending.storyReckoningId ?? pending.sourceId);
            if (!arc) return;
            const active = character.activeStoryReckoning;
            if (!active || active.id !== pending.sourceId || active.stage === "return") {
                clearPendingWorldFollowUp(context);
                return;
            }
            const proved = ((character as Character & {
                worldAiContextWins?: Array<{ kind?: string; sourceId?: string; stage?: number; at?: number; proofId?: string }>;
            }).worldAiContextWins ?? []).some((entry) => entry.kind === "story-reckoning"
                && entry.sourceId === pending.sourceId
                && Number(entry.stage) === pending.stage
                && Number(entry.at) >= pending.at
                && !!entry.proofId);
            if (!proved) return;
            if (await handleStoryReckoningReport(arc, false, true)) clearPendingWorldFollowUp(context);
        }
    }

    const worldFightResolverRef = useRef(resolveWandererFight);
    useLayoutEffect(() => { worldFightResolverRef.current = resolveWandererFight; });
    // The token-sealed report publishes the result live. localStorage is only the
    // presentation/chain recovery record; it never supplies an outcome.
    useEffect(() => {
        function consume(settlement: WandererFightSettlement) {
            if (!settlement?.worldContext) return;
            const context = settlement.worldContext;
            let stored: WandererFightPresentation | null = null;
            try {
                const raw = localStorage.getItem(WANDERER_PENDING_KEY);
                if (raw) stored = JSON.parse(raw) as WandererFightPresentation;
            } catch { /* private mode: derive presentation from the server seal */ }
            const settledName = settlement.character?.name ?? stored?.playerName ?? "";
            if (!settledName || settledName.trim().toLowerCase() !== character.name.trim().toLowerCase()) return;
            if (!settlement.character && stored && Date.now() - (stored.at || 0) > 30 * 60 * 1000) return;
            const storedMatchesSeal = stored
                && WORLD_FIGHT_KIND_BY_MODE[stored.mode] === context.kind
                && stored.sourceId === context.sourceId
                && Number(stored.stage) === context.stage
                && Number(stored.sector) === context.sector
                && Date.now() - (stored.at || 0) <= 30 * 60 * 1000;
            const p = storedMatchesSeal
                ? stored!
                : wandererFightPresentationFromContext(settledName, context);
            if (!worldFightNeedsDurableFollowUp(settlement)) {
                try { localStorage.removeItem(WANDERER_PENDING_KEY); } catch { /* private mode */ }
            }
            // AiFightHost commits the returned character just before publishing.
            // Defer the presentation callback one task so this ref points at the
            // render carrying that authoritative quest/hunt/account state.
            window.setTimeout(() => worldFightResolverRef.current(p, settlement), 0);
        }
        const onSettled = (event: Event) => consume((event as CustomEvent<WandererFightSettlement>).detail);
        window.addEventListener(WANDERER_FIGHT_SETTLED_EVENT, onSettled);
        try {
            const raw = localStorage.getItem(WANDERER_PENDING_KEY);
            if (raw) {
                const pending = JSON.parse(raw) as WandererFightPresentation & { settlement?: WandererFightSettlement };
                if (pending.settlement) consume(pending.settlement);
                else void recoverUnstampedWorldFollowUp(pending);
            }
        } catch { /* private mode */ }
        return () => window.removeEventListener(WANDERER_FIGHT_SETTLED_EVENT, onSettled);
    }, [character.name]);
    // Wanderer interaction dialog. `nemesis` flags a bandit encounter that's
    // actually your returning rival. The dialog is the only UI; rewards are
    // server-authoritative.
    const [wandererDialog, setWandererDialog] = useState<WorldWandererDialogState | null>(null);
    const academyBear = useAcademyBearOnMap(sectorPlayerPos);
    const wandererChoiceRef = useRef<WorldWandererDialogState | null>(null);
    useLayoutEffect(() => { wandererChoiceRef.current = wandererDialog; }, [wandererDialog]);
    useLayoutEffect(() => {
        onEntryEncounterActiveChange?.(requiresWandererChoice(wandererDialog) || !!bossDialog || worldBossQueueOpen);
        return () => onEntryEncounterActiveChange?.(false);
    }, [wandererDialog, bossDialog, worldBossQueueOpen, onEntryEncounterActiveChange]);
    useEffect(() => {
        if (legacyAvailable) return;
        setSageOffer(null);
        setSageVnEvent(null);
        setSageChoiceOpen(false);
        setWandererDialog((current) => current?.w.id === LEGACY_SAGE_WANDERER_ID ? null : current);
    }, [legacyAvailable]);
    function requiresWandererChoice(d: WorldWandererDialogState | null) {
        return !!d && !d.msg && wandererForcesChoice(d.w);
    }
    function handleWandererEngage(w: Wanderer) {
        if (selectedSector == null || !sameSector(currentSector, selectedSector)) return;
        if (huntEncounterRef.current) return;
        if (bossChoiceRef.current) return false; // a boss may have arrived in this same frame
        if (requiresWandererChoice(wandererChoiceRef.current) || bossDialog || worldBossQueueOpen) return false;
        if (combatActive || isCombatActive()) {
            if (w.verb === "bountyHunter") pendingBountyHunterRef.current = { hunterId: w.id, sector: selectedSector };
            return;
        }
        if (wandererForcesChoice(w)) {
            onEntryEncounterActiveChange?.(true);
            wandererChoiceRef.current = { w };
        }
        rememberWanderer(w);
        // A directly closed rift VN can leave a giver verdict; retire it for this scene.
        if (isRoamingGiverEventId(w.id)) giverAcceptedRef.current = null;
        // The Wandering Sage opens his Legacy-offer VN, or, while he carries the coast's first quest, his dialog with both.
        if (w.id === LEGACY_SAGE_WANDERER_ID) {
            if (coastSageWaiting(questList)) setWandererDialog({ w });
            else if (legacyAvailable) openSageVn();
            return;
        }
        // Story road events open their VN directly and remain available until a choice.
        if (w.id.startsWith(ROAD_WANDERER_PREFIX)) {
            const roadEvent = roadEventBySynthId(w.id, readStoryRoadContent());
            if (roadEvent && selectedSector != null) {
                setCreatorEventPage(0);
                setCreatorEventLine(0);
                setSelectedCreatorEvent(roadEventToCreatorEvent(roadEvent, biomeForWorldSector(selectedSector), character));
            }
            return;
        }
        // Rift reports open the intro VN; accepting seals and reveals the rift.
        if (isStoryReckoningId(w.id)) {
            const arc = storyReckoningForEventId(w.id);
            if (!arc || selectedSector == null) return;
            const active = character.activeStoryReckoning;
            const biome = biomeForWorldSector(selectedSector);
            setCreatorEventPage(0);
            setCreatorEventLine(0);
            const aftermath = storyFieldAftermathEvent(arc.id, character, biome);
            if (aftermath) { setSelectedCreatorEvent(aftermath); return; }
            if (active?.id === arc.id && active.stage === "return") {
                setSelectedCreatorEvent(storyReckoningPayoffEvent(arc, biome, character));
                return;
            }
            if (active?.id === arc.id && active.stage === "task") {
                if (active.fieldWork) {
                    const objective = storyFieldObjective(character);
                    if (objective?.pointId && objective.sector === currentSector) {
                        setFieldScene({ questId: arc.id, pointId: objective.pointId });
                    } else if (objective?.pointId) {
                        setWandererDialog({ w, msg: `${objective.objective} ${objective.name} · Sector ${objective.sector}.` });
                    } else void handleStoryReckoningReport(arc, true);
                    return;
                }
                if (arc.task.kind === "collect") {
                    const got = Math.max(0, ((character[arc.task.metric] as number | undefined) ?? 0) - active.baseline);
                    if (got >= active.target) {
                        void handleStoryReckoningReport(arc, true);
                        return;
                    }
                    setWandererDialog({ w, msg: `${arc.npcName} waits while you search. Progress: ${Math.min(got, active.target)} / ${active.target}.` });
                    return;
                }
                setWandererDialog({ w, msg: `${arc.npcName} waits for proof that ${arc.task.targetName} has been dealt with.` });
                return;
            }
            if (active && active.id !== arc.id) {
                setWandererDialog({ w, msg: "Finish the reckoning you already carry before taking another." });
                return;
            }
            setSelectedCreatorEvent(storyReckoningIntroEvent(arc, biome, character));
            return;
        }
        if (w.id.startsWith(RIFT_GIVER_PREFIX)) {
            const rift = riftBySynthId(w.id);
            if (rift && selectedSector != null) {
                const targetSector = riftTargetSector(character.name, rift.id);
                setCreatorEventPage(0);
                setCreatorEventLine(0);
                setSelectedCreatorEvent(riftIntroEvent(
                    rift,
                    targetSector,
                    biomeForWorldSector(selectedSector),
                    character.riftFirstClears ?? {},
                    character.level,
                ));
            }
            return;
        }
        if (w.id === SCRIBE_WANDERER_ID) {
            if (selectedSector != null) {
                setCreatorEventPage(0);
                setCreatorEventLine(0);
                setSelectedCreatorEvent(scribeIntroEvent(biomeForWorldSector(selectedSector)));
            }
            return;
        }
        if (epicAtPost(w.id)) { setWandererDialog({ w }); return; }
        // Mercenaries and contract hunters require Fight or a paid Flee.
        if (isMercAiId(w.id) || w.verb === "bountyHunter") { setWandererDialog({ w }); return; }
        if (w.archetype === "nemesis") { setWandererDialog({ w, nemesis: true }); return; } // Kagero walks his own sectors (lib/road-cast)
        // The world remembers your Quest Book choices (character.questStandings): a
        // spared Goro's old gang may wave you through; colder choices earn cold words.
        const react = standingReaction(w.archetype, character.questStandings, Math.random());
        if (w.verb === "attack" && react?.peace) {
            setWandererDialog({ w, standingLine: react.line, peace: true });
            return;
        }
        // Every wanderer opens a dialog first, with Fight/Flee for hostile encounters.
        const encounter = ordinaryWandererEncounter(w, character.level, selectedSector);
        setWandererDialog({ w: encounter ? { ...w, level: encounter.level, avatarImage: ordinaryPvePortrait(encounter) } : w, standingLine: react?.line, ...(encounter ? { encounter } : {}) });
    }
    // Merc Fight resolves server-side; road Flee is priced and the server owns cooldowns.
    async function engageRoamingMerc(w: Wanderer) {
        if (!villageWarAdmissionOpen || !capabilityAdmissionAllowed(mutationAvailability("villageWar"))) {
            setWandererDialog({ w, msg: "Village War battles are temporarily paused. Try this patrol again when battles reopen." });
            return;
        }
        const sec = selectedSector;
        if (sec == null) return;
        const village = (character.village ?? "").trim();
        coolWanderer(w.id, MERC_CLIENT_HIDE_MS);
        setWandererDialog({ w, busy: true, msg: "⚔ A mercenary closes in…" });
        try {
            const msg = mercEngageMessage(await engageMerc(character.name, village, sec, w.id));
            setWandererDialog({ w, msg });
            if (village) void fetchSectorRoster(character.name, village, sec).then(r => setMercRoster({ sector: sec, mercs: r.mercs, contest: r.contest })).catch(() => { /* best-effort refresh */ });
        } catch {
            setWandererDialog({ w, msg: "You couldn't reach the contract board." });
        }
    }
    // Closing the dialog. A hostile that has caught you is never waved off here:
    // it is fought, paid off (bandits), or fled (other hostiles), so Escape does
    // nothing. Passing a bandit in peace is free and puts it on the short flee
    // cooldown. Other dialogs cool only when you take their interaction, and
    // resolved (`msg`) dialogs just close.
    function dismissWandererDialog() {
        const d = wandererDialog;
        if (requiresWandererChoice(d) && !d?.peace) return;
        setWandererDialog(null);
        if (d && !d.msg && d.w.verb === "attack") coolWanderer(d.w.id, WANDERER_FLEE_COOLDOWN_MS);
    }
    function handleWandererBackdropClick() {
        if (requiresWandererChoice(wandererDialog)) return;
        dismissWandererDialog();
    }
    // The server charges a bandit's fixed toll or another hostile's flee price.
    // Only a confirmed payment ends the encounter; failure keeps the choice
    // open, and the same fleeId makes retrying a committed payment free.
    async function fleeWanderer(w: Wanderer) {
        const d = wandererDialog;
        if (!d || d.w.id !== w.id || d.busy) return;
        const asked = { ...d, fleeId: d.fleeId ?? crypto.randomUUID(), choiceError: undefined };
        setWandererDialog({ ...asked, busy: true });
        const toll = offersBanditToll(asked);
        const fled = await fleeRoadAmbush(character.name, asked.fleeId, toll ? { kind: 'toll', sector: selectedSector ?? 0, wandererId: w.id } : asked.ambush ? { kind: "explore", ...asked.ambush } : { kind: "road" });
        const settledAmbush = !!asked.ambush && (fled.ok || fled.reason === "already-resolved" || fled.reason === "invalid-encounter");
        if (!fled.ok) {
            setWandererDialog((current) => current?.w.id !== w.id ? current : settledAmbush ? { w, msg: fled.error } : { ...asked, choiceError: fled.error });
            if (settledAmbush) completeWorldRewardOperation(character.name, asked.ambush!.requestId);
            return;
        }
        setWandererDialog((current) => current?.w.id === w.id ? null : current);
        if (settledAmbush) completeWorldRewardOperation(character.name, asked.ambush!.requestId);
        else coolWanderer(w.id, toll ? undefined : WANDERER_FLEE_COOLDOWN_MS);
        adoptFleeTotals(fled);
    }
    function adoptFleeTotals(fled: Extract<RoadFleeResult, { ok: true }>) {
        if (onServerVersion?.(fled._saveVersion) !== false) updateCharacter(prev => prev ? ({ ...prev, hp: fled.totals.hp, ryo: fled.totals.ryo }) : prev);
    }
    const { traces: sectorTraces, setTraces: setSectorTraces, modal: tracesModal, setModal: setTracesModal, open: openSectorTraces, lifeProps: lifeTracesProps } = useSectorTraces(selectedSector, character.name,followTracker);
    async function claimWandererGift(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/wanderer-gift", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName: character.name, sector: selectedSector ?? 0, wandererId: w.id }),
            });
            const data = await res.json() as {
                ok?: boolean; reason?: string;
                gift?: { ryo: number; fateShards: number; boneCharms: number };
                totals?: { ryo: number; fateShards: number; boneCharms: number };
            };
            // Only a REAL answer retires the road keeper. This used to run
            // unconditionally, so any rejected request — a 5xx, a dropped
            // connection, or the wild-field presence gate refusing a request
            // sent before presence settled — burned the encounter for hours
            // even though nothing was given. A refusal must cost the player
            // nothing; the server's own "nothing left" / "cooldown" answers
            // still arrive as 200 and retire it as before.
            if (res.ok) coolWanderer(w.id);
            if (data.ok && data.gift && data.totals) {
                updateCharacter(prev => prev ? ({ ...prev, ryo: data.totals!.ryo, fateShards: data.totals!.fateShards, boneCharms: data.totals!.boneCharms }) : prev);
                const parts = [`${data.gift.ryo} ryo`];
                if (data.gift.fateShards > 0) parts.push(`${data.gift.fateShards} fate shard${data.gift.fateShards === 1 ? "" : "s"}`);
                if (data.gift.boneCharms > 0) parts.push(`${data.gift.boneCharms} bone charm${data.gift.boneCharms === 1 ? "" : "s"}`);
                setWandererDialog({ w, msg: `${w.name} presses a small bundle into your hand: ${parts.join(", ")}.` });
            } else if (data.reason === "daily-cap") {
                setWandererDialog({ w, msg: "“I've nothing left to give today, friend.”" });
            } else if (data.reason === "cooldown") {
                setWandererDialog({ w, msg: WANDERER_GONE });
            } else if (data.reason === "invalid-wanderer") {
                setWandererDialog({ w, msg: "The road shifts; this wanderer is no longer here." });
            } else {
                setWandererDialog({ w, msg: "They turn away, empty-handed." });
            }
        } catch {
            setWandererDialog({ w, msg: "You couldn't reach them." });
        }
    }
    function startWandererPetDuel(w: Wanderer) {
        // Keep the challenge on the road when there is no team to field.
        if (!roadBeastReadyPets(character).length) {
            setWandererDialog({ w, msg: character.pets.length
                ? "None of your carried pets can answer yet. Return when a companion is ready."
                : "The beast waits for a challenger that never comes. You have no pet to send out. Tame one first, and it will still be prowling this road." });
            return;
        }
        if (selectedSector == null || !isWildSector(selectedSector)) return;
        // This is only a navigation marker. The Showdown endpoint validates the
        // exact wanderer and chooses the format, both teams and seed itself.
        setPendingPetBattleOpponent({
            // The beast as this player met it (lib/road-beast.ts). The Colosseum
            // shows the server's own name for it, which is the same one.
            owner: w.name,
            // PetArenaOpponent is the existing navigation envelope. This pet
            // is never shown or sent to Showdown; the server draws the real team.
            pet: genericPetArenaOpponents[0].pet,
            // The server checks this exact road position against the save.
            wanderer: { id: w.id, sector: selectedSector },
            returnScreen: "worldMap",
        });
        // Remember the sector so returning from the duel reopens it (the pet battle
        // returns to the World Map, which consumes this latch on remount).
        setSectorReopen(selectedSector != null && isWildSector(selectedSector) ? selectedSector : null);
        setWandererDialog(null);
        setScreen("petColiseum");
    }
    function startWandererCardDuel(w: Wanderer) {
        // The interaction gate (the roster is shared by everyone, so a sealed
        // player DOES meet gamblers): never hand a sealed player to the Card Hall,
        // which would just show its "the Chronicle is sealed" wall. Say it
        // in-fiction instead — and point at Ihara, since finding her IS the way through.
        if (cardGameLockStatus(character).locked) {
            setWandererDialog({ w, msg: `${w.name} squints at your empty hands, then pockets the deck. "Come back when a scribe's put a codex in your pack. There's no sport in fleecing someone with nothing to play."` });
            return;
        }
        // The gambler deals you straight into Chronicle Showdown in the Card Hall.
        coolWanderer(w.id); // gambler dealt you in — gone for a few hours
        // Remember the sector so finishing the match returns the player here: the
        // Card Hall's Back goes through history to the World Map, which reopens this
        // sector on remount instead of dropping the player on the overview.
        setSectorReopen(selectedSector != null && isWildSector(selectedSector) ? selectedSector : null);
        requestCardChallenge();
        setWandererDialog(null);
        setScreen("shinobiTiles");
    }
    async function acceptWandererQuest(w: Wanderer, defOverride?: EmissaryQuestDef) {
        // Same locked-objective filter the offer text uses, so the accepted id can
        // never be the card/pet quest a sealed player was never shown.
        const def = defOverride ?? questForWanderer(w, lockedQuestMetrics(character));
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/wanderer-quest", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "accept", playerName: character.name, questId: def.id, sector: selectedSector ?? 0, wandererId: w.id }),
            });
            const data = await res.json() as { ok?: boolean; reason?: string; baseline?: number; target?: number };
            if (data.ok && typeof data.baseline === "number") {
                coolNaturalWanderer(w);
                updateCharacter(prev => prev ? ({ ...prev, activeWandererQuest: { id: def.id, target: def.target, baseline: data.baseline! } }) : prev);
                setWandererDialog({ w, msg: `Quest accepted: ${def.label.toLowerCase()}. Report to a road sage or the Errand Clerk at 50. Use Find people on the map.` });
            } else if (data.reason === "busy") {
                setWandererDialog({ w, msg: "“Finish the task you already carry first.”" });
            } else if (data.reason === "cooldown") {
                coolNaturalWanderer(w);
                setWandererDialog({ w, msg: WANDERER_GONE });
            } else {
                setWandererDialog({ w, msg: "They reconsider, and say nothing." });
            }
        } catch {
            setWandererDialog({ w, msg: "You couldn't reach them." });
        }
    }
    async function claimWandererQuest(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/wanderer-quest", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "claim", playerName: character.name, sector: selectedSector ?? 0, wandererId: w.id }),
            });
            const data = await res.json() as { ok?: boolean; reason?: string; ryo?: number; totalRyo?: number; character?: Character; _saveVersion?: number };
            if (data.character) onVersionedCharacter(data.character, data._saveVersion); // A stale refusal must not leave the dialog busy.
            if (data.ok && typeof data.totalRyo === "number") {
                coolNaturalWanderer(w);
                if (!data.character && onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev && prev.name === character.name ? ({ ...prev, ryo: data.totalRyo!, activeWandererQuest: null }) : prev);
                setWandererDialog({ w, msg: `“Well done.” You receive ${data.ryo} ryo.` });
            } else if (data.reason === "incomplete") {
                setWandererDialog({ w, msg: "“Not yet. The roads are still dangerous.”" });
            } else if (data.reason === "cooldown") {
                coolNaturalWanderer(w);
                setWandererDialog({ w, msg: WANDERER_GONE });
            } else {
                setWandererDialog({ w, msg: "“You carry no task of mine.”" });
            }
        } catch {
            setWandererDialog({ w, msg: "You couldn't reach them." });
        }
    }
    // ── Quest Book (multi-stage epics) ───────────────────────────────────────
    // Reuses the wanderer art for the bestiary foes (bespoke boss art is a follow-up).
    async function abandonWandererQuest(w: Wanderer) {
        if (!(await gameConfirm("Abandon this task? Your progress on it will be lost.", { danger: true, confirmLabel: "Abandon" }))) return;
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/wanderer-quest", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "abandon", playerName: character.name, sector: selectedSector }),
            });
            const data = await res.json() as { ok?: boolean; character?: Character; _saveVersion?: number };
            if (!data.ok) throw new Error();
            if (data.character) onVersionedCharacter(data.character, data._saveVersion); // Done even if refused as stale.
            else if (onServerVersion?.(data._saveVersion) !== false) updateCharacter(prev => prev && prev.name === character.name ? ({ ...prev, activeWandererQuest: null }) : prev);
            setWandererDialog({ w, msg: "You set the task down." });
        } catch {
            setWandererDialog({ w, msg: "The task could not be abandoned. Try again." });
        }
    }
    function epicBossPortrait(key: "bandit2" | "bandit3" | "boss" | "nemesis" | "beast"): string {
        if (key === "bandit2") return wandererRobberPortrait(1);
        if (key === "bandit3") return wandererRobberPortrait(2);
        if (key === "nemesis") return WANDERER_NEMESIS_PORTRAIT;
        if (key === "beast") return wandererAvatar("beast");
        return WANDERER_BOSS_PORTRAIT;
    }
    async function acceptEpic(w: Wanderer, questId: string) {
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/questbook", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "accept", playerName: character.name, questId }),
            });
            const data = await res.json() as { ok?: boolean; reason?: string; target?: number; cooldownUntil?: number; deadline?: number | null };
            const entry = questbookEntry(questId);
            if (data.ok && entry) {
                coolNaturalWanderer(w);
                const s0 = entry.stages[0];
                updateCharacter(prev => prev ? ({ ...prev, activeQuestbook: { id: questId, stage: 0, baseline: (prev[s0.metric] as number | undefined) ?? 0, target: s0.count, deadline: data.deadline ?? null, choices: {} } }) : prev);
                setWandererDialog({ w, msg: `Epic begun: “${entry.title}.” Your journal is open.` });
            } else if (data.reason === "busy") {
                setWandererDialog({ w, msg: "“Finish your current quest before taking another.”" });
            } else if (data.reason === "cooldown") {
                if (data.cooldownUntil) coolWanderer(epicCooldown(questId), Math.max(1, data.cooldownUntil - serverNow()));
                setWandererDialog({ w, msg: data.cooldownUntil ? "You can take this quest again on " + new Date(data.cooldownUntil).toLocaleString() + "." : "This quest is still resting after your last run." });
            } else if (data.reason === "band") {
                setWandererDialog({ w, msg: "“You need more field experience before I can give you this job.”" });
            } else {
                setWandererDialog({ w, msg: "They reconsider, and say nothing." });
            }
        } catch { setWandererDialog({ w, msg: "You couldn't reach them." }); }
    }
    async function advanceEpic(auto = false): Promise<boolean> {
        try {
            const res = await fetch("/api/sector/questbook", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "advance", playerName: character.name }),
            });
            const data = await res.json() as { ok?: boolean; reason?: string; stage?: number; target?: number; advanced?: boolean; readyToClaim?: boolean; progress?: number; resetToStage?: number; deadline?: number | null; _saveVersion?: number };
            const cur = character.activeQuestbook;
            if (data.ok && data.advanced && typeof data.stage === "number" && cur) {
                if (data._saveVersion != null && onServerVersion?.(data._saveVersion) === false) return false;
                const entry = questbookEntry(cur.id);
                const st = entry?.stages[data.stage] ?? null;
                updateCharacter(prev => {
                    if (!prev) return prev;
                    const baseline = st ? ((prev[st.metric] as number | undefined) ?? 0) : cur.baseline;
                    return { ...prev, activeQuestbook: { ...cur, stage: data.stage!, baseline, target: data.target ?? cur.target, deadline: data.deadline ?? null } };
                });
                setTimeout(() => alert("Stage cleared. The next chapter of your epic opens."), 40);
                return true;
            } else if (data.ok && data.readyToClaim) {
                if (!auto) setTimeout(() => alert("The final deed is done. Claim your reward from the journal."), 40);
                return true;
            } else if (data.reason === "expired" && typeof data.resetToStage === "number" && cur) {
                if (data._saveVersion != null && onServerVersion?.(data._saveVersion) === false) return false;
                const entry = questbookEntry(cur.id);
                const st = entry?.stages[data.resetToStage] ?? null;
                updateCharacter(prev => {
                    if (!prev) return prev;
                    const baseline = st ? ((prev[st.metric] as number | undefined) ?? 0) : cur.baseline;
                    return { ...prev, activeQuestbook: { ...cur, stage: data.resetToStage!, baseline, target: data.target ?? cur.target, deadline: data.deadline ?? null } };
                });
                setTimeout(() => alert("The bell finished ringing before you arrived. This stage has reset. You can try again."), 40);
            } else if (!auto && data.reason === "incomplete") {
                alert(`Not yet. ${data.progress ?? 0} / ${data.target ?? "?"} done for this stage.`);
            }
        } catch { if (!auto) alert("You couldn't reach the quest-giver."); }
        return false;
    }
    async function chooseEpicOption(w: Wanderer, optionKey: string) {
        const cur = character.activeQuestbook;
        if (!cur) return;
        const curKey = questbookStage(cur.id, cur.stage)?.key ?? "";
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/questbook", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "choose", playerName: character.name, optionKey }),
            });
            const data = await res.json() as { ok?: boolean; reason?: string; chose?: string; advanced?: boolean; readyToClaim?: boolean; stage?: number; target?: number; deadline?: number | null };
            if (data.ok) {
                coolNaturalWanderer(w);
                const nextChoices = { ...(cur.choices ?? {}), [curKey]: optionKey };
                if (data.advanced && typeof data.stage === "number") {
                    const entry = questbookEntry(cur.id);
                    const st = entry?.stages[data.stage] ?? null;
                    updateCharacter(prev => {
                        if (!prev) return prev;
                        const baseline = st ? ((prev[st.metric] as number | undefined) ?? 0) : cur.baseline;
                        return { ...prev, activeQuestbook: { ...cur, stage: data.stage!, baseline, target: data.target ?? cur.target, deadline: data.deadline ?? null, choices: nextChoices } };
                    });
                } else {
                    updateCharacter(prev => prev ? ({ ...prev, activeQuestbook: { ...cur, choices: nextChoices } }) : prev);
                }
                setWandererDialog({ w, msg: "Your choice is made. The path shifts." });
            } else {
                setWandererDialog({ w, msg: "The moment passes." });
            }
        } catch { setWandererDialog({ w, msg: "You couldn't reach them." }); }
    }
    async function claimEpic(w: Wanderer) {
        setWandererDialog({ w, busy: true });
        try {
            const res = await fetch("/api/sector/questbook", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "claim", playerName: character.name }),
            });
            const data = await res.json() as { ok?: boolean; reason?: string; ryo?: number; totalRyo?: number; fateShards?: number; title?: string; clearedRivalry?: boolean; cooldownUntil?: number };
            if (data.ok && typeof data.totalRyo === "number") {
                coolNaturalWanderer(w);
                if (data.cooldownUntil && character.activeQuestbook) coolWanderer(epicCooldown(character.activeQuestbook.id), Math.max(1, data.cooldownUntil - serverNow()));
                updateCharacter(prev => {
                    if (!prev) return prev;
                    const titles = prev.questTitles ?? [];
                    const nextTitles = data.title && !titles.includes(data.title) ? [...titles, data.title] : titles;
                    return { ...prev, ryo: data.totalRyo!, fateShards: (prev.fateShards ?? 0) + (data.fateShards ?? 0), questTitles: nextTitles, activeQuestbook: null, ...(data.clearedRivalry ? { wandererNemesis: null } : {}) };
                });
                const bits = [`${data.ryo} ryo`];
                if (data.fateShards) bits.push(`${data.fateShards} fate shard${data.fateShards === 1 ? "" : "s"}`);
                if (data.title) bits.push(`the title “${data.title}”`);
                if (data.clearedRivalry) bits.push("and your rivalry ends at last");
                setWandererDialog({ w, msg: `Epic complete! You earn ${bits.join(", ")}.` });
            } else if (data.reason === "incomplete") {
                setWandererDialog({ w, msg: "“Finish the remaining quest stages, then collect your reward.”" });
            } else {
                setWandererDialog({ w, msg: "“You haven't accepted this quest.”" });
            }
        } catch { setWandererDialog({ w, msg: "You couldn't reach them." }); }
    }
    async function abandonEpic(w: Wanderer) {
        if (!(await gameConfirm("Abandon this epic? Your progress on it will be lost.", { danger: true, confirmLabel: "Abandon" }))) return;
        setWandererDialog({ w, busy: true });
        try {
            await fetch("/api/sector/questbook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "abandon", playerName: character.name }) });
        } catch { /* ignore — clear locally anyway */ }
        updateCharacter(prev => prev ? ({ ...prev, activeQuestbook: null }) : prev);
        setWandererDialog({ w, msg: "You set the burden down." });
    }
    function fightEpicBoss(w: Wanderer) {
        if (selectedSector == null) return;
        const active = character.activeQuestbook;
        if (!active) return;
        const stage = questbookStage(active.id, active.stage);
        if (!stage?.bossId) return;
        const spec = QUEST_BOSSES[stage.bossId];
        if (!spec) return;
        // Foe-kill boss stages launch the sealed boss in Solo-PvE; pet-win stages
        // are fulfilled in the Pet Coliseum, then advanced from the journal.
        if (stage.metric !== "totalAiKills") { setWandererDialog({ w, msg: "Face this one in the Pet Colosseum, then return to your journal." }); return; }
        let lvl = Math.max(1, Math.min(100, character.level + spec.levelOffset));
        // A branch choice (e.g. carrying the cursed bell raw) can wake the boss harder.
        let bonus = spec.statBonus + bossStatBonusFromChoices(active.id, active.choices);
        let bossName = spec.name;
        // The capstone's Kazan reflects YOUR rivalry — harder the more he's bested you,
        // and his title rises with a long-running grudge.
        const tier = character.wandererNemesis?.tier ?? 0;
        if (spec.scalesWithRivalry && tier > 0) {
            const esc = rivalryEscalation(tier);
            lvl = Math.max(1, Math.min(100, lvl + esc.level));
            bonus += esc.stat;
            if (tier >= 4) bossName = `${spec.name}, Risen`;
        }
        const ai = makeBuiltinAi(`questboss-${stage.bossId}`, bossName, spec.icon, lvl, "Wandering Road", [], bonus, undefined, spec.loadoutId, !!spec.boss);
        ai.image = questBossPortrait(stage.bossId) ?? epicBossPortrait(spec.portraitKey);
        setWandererDialog(null);
        launchWorldMapFight(
            ai,
            selectedSector,
            // The server derives the active quest stage from its durable seal.
            { kind: "questbook-boss", sourceId: active.id, sector: selectedSector },
        );
    }
    function launchStoryReckoningFight(arc: StoryReckoning) {
        if (selectedSector == null || !arc.task.boss) return;
        const boss = arc.task.boss;
        const lvl = Math.max(1, Math.min(100, character.level + boss.levelOffset));
        const ai = makeBuiltinAi(`story-reckoning-${boss.bossId}`, boss.name, boss.icon, lvl, "Story Reckoning", [], boss.statBonus, undefined, boss.loadoutId, true);
        ai.image = boss.portrait || questBossPortrait(boss.bossId) || WANDERER_BOSS_PORTRAIT;
        launchWorldMapFight(
            ai,
            selectedSector,
            { kind: "story-reckoning", sourceId: arc.id, sector: selectedSector, stage: 0 },
        );
    }
    async function handleStoryReckoningAccept(arc: StoryReckoning) {
        const isCurrent = captureSectorAction(getWorldPosition().sector);
        setSelectedCreatorEvent(null);
        const resp = await acceptStoryReckoning(character.name, arc.id);
        if (!isCurrent()) return;
        if (!resp.ok) {
            if (resp.character && !onVersionedCharacter(resp.character, resp._saveVersion)) return;
            setTimeout(() => alert(storyReckoningActionFailure(resp.reason, arc, "accept")), 40);
            return;
        }
        if (resp.character) { if (!onVersionedCharacter(resp.character, resp._saveVersion)) return; }
        else if (onServerVersion?.(resp._saveVersion) !== false) updateCharacter(prev => prev && prev.name === character.name ? ({ ...prev, activeStoryReckoning: resp.activeStoryReckoning ?? prev.activeStoryReckoning }) : prev);
        if (arc.task.kind === "hunt") {
            launchStoryReckoningFight(arc);
        } else if (resp.character?.activeStoryReckoning?.fieldWork) {
            const objective = storyFieldObjective(resp.character);
            if (objective?.pointId && objective.sector === currentSector) setFieldScene({ questId: arc.id, pointId: objective.pointId });
        } else {
            setTimeout(() => alert(`Reckoning accepted: search the outskirts until you find ${arc.task.targetName}.`), 40);
        }
    }
    async function handleStoryReckoningReport(arc: StoryReckoning, openPayoff = false, recovering = false): Promise<boolean> {
        const resp = await reportStoryReckoning(character.name, arc.id);
        if (!resp.ok) {
            if (resp.character && !onVersionedCharacter(resp.character, resp._saveVersion)) return false;
            if (resp.reason === "incomplete") {
                if (!recovering) setTimeout(() => alert(`Not yet: ${resp.progress ?? 0} / ${resp.target ?? arc.task.target} complete.`), 40);
            } else if (!recovering) {
                setTimeout(() => alert("Your quest report could not be confirmed. Return to the outskirts and try again."), 40);
            }
            return false;
        }
        if (resp.character) { if (!onVersionedCharacter(resp.character, resp._saveVersion)) return false; }
        else if (onServerVersion?.(resp._saveVersion) !== false) updateCharacter(prev => prev && prev.name === character.name ? ({ ...prev, activeStoryReckoning: resp.activeStoryReckoning ?? prev.activeStoryReckoning }) : prev);
        else return false;
        if (openPayoff && selectedSector != null) {
            setCreatorEventPage(0);
            setCreatorEventLine(0);
            setSelectedCreatorEvent(storyReckoningPayoffEvent(arc, biomeForWorldSector(selectedSector), resp.character ?? character));
        } else {
            setTimeout(() => alert(`${recovering ? "Recovered quest progress: " : ""}You recovered ${arc.task.targetName}. Return to ${arc.npcName} at the outskirts.`), 40);
        }
        return true;
    }
    async function handleStoryReckoningTurnIn(arc: StoryReckoning) {
        const resp = await turnInStoryReckoning(character.name, arc.id);
        if (!resp.ok) {
            if (resp.character && !onVersionedCharacter(resp.character, resp._saveVersion)) return;
            setTimeout(() => alert(storyReckoningActionFailure(resp.reason, arc, "turn-in")), 40);
            return;
        }
        if (resp.character) { if (!onVersionedCharacter(resp.character, resp._saveVersion)) return; }
        else if (onServerVersion?.(resp._saveVersion) !== false) updateCharacter(prev => {
            if (!prev || prev.name !== character.name) return prev;
            const titles = prev.questTitles ?? [];
            const nextTitles = resp.title && !titles.includes(resp.title) ? [...titles, resp.title] : titles;
            const traits = prev.storyTraits ?? [];
            const nextTraits = resp.completionTrait && !traits.includes(resp.completionTrait) ? [...traits, resp.completionTrait] : traits;
            return {
                ...prev,
                ryo: resp.totalRyo ?? prev.ryo,
                fateShards: resp.totalFateShards ?? prev.fateShards,
                questTitles: nextTitles,
                storyTraits: nextTraits,
                activeStoryReckoning: null,
            };
        });
        const bits = [`${resp.ryo ?? 0} ryo`];
        if (resp.fateShards) bits.push(`${resp.fateShards} fate shard${resp.fateShards === 1 ? "" : "s"}`);
        if (resp.title) bits.push(`the title "${resp.title}"`);
        setTimeout(() => alert(`Reckoning complete: ${bits.join(", ")}.`), 40);
    }
    async function handleStoryReckoningAbandon(w?: Wanderer) {
        if (storyReckoningAbandonBusy) return;
        if (!(await gameConfirm("Abandon this reckoning? Your progress and recovered keepsake will remain, but the active task will be cleared.", { danger: true, confirmLabel: "Abandon" }))) return;
        setStoryReckoningAbandonBusy(true);
        if (w) setWandererDialog({ w, busy: true });
        try {
            const resp = await abandonStoryReckoning(character.name);
            if (!resp.ok) {
                if (w) setWandererDialog({ w, msg: "The reckoning could not be abandoned. Try again." });
                else setTimeout(() => alert("The reckoning could not be abandoned. Try again."), 40);
                return;
            }
            if (resp.character) { if (!onVersionedCharacter(resp.character, resp._saveVersion)) return; }
            else if (onServerVersion?.(resp._saveVersion) !== false) updateCharacter(prev => prev && prev.name === character.name ? ({ ...prev, activeStoryReckoning: null }) : prev);
            setFieldScene(null);
            if (w) setWandererDialog({ w, msg: "The reckoning is released." });
        } finally {
            setStoryReckoningAbandonBusy(false);
        }
    }
    // A TIMED epic's countdown ticks inside its own leaf (EpicBellCountdown), so
    // the whole map no longer re-renders once a second while the journal is open.
    const [activePetEncounter, setActivePetEncounter] = useState<Pet | null>(null);
    useWarmWildPetBinding(activePetEncounter);
    // The single-use token /api/pet/encounter-start minted for the pet on screen.
    // The battle binds to this token; the server owns the roll and capture.
    const petEncounterToken = useRef("");
    // Keep the external-explore receipt until the battle or departure resolves.
    const petEncounterExploreOperationId = useRef("");
    const [petVnDone, setPetVnDone] = useState(false);
    const [petVnPage, setPetVnPage] = useState(0);
    const [petVnLine, setPetVnLine] = useState(0);
    const sectorObstacles = useSectorTileGrounding(selectedSector, sectorPlayerPos, setSectorPlayerPos);
    const [selectedCreatorEvent, setSelectedCreatorEvent] = useState<CreatorEvent | null>(null);
    // Anbu Vault Infiltration (hushInfiltration.v1): the walk-up prompt on the
    // sector's vault structure, and the live raid screen (portaled full-screen).
    const [vaultPrompt, setVaultPrompt] = useState<{ sector: number; village: string; warEntry?: boolean } | null>(null);
    const [vaultRaid, setVaultRaid] = useState<{ sector: number; village: string } | null>(null);
    const [clanShrineOpen, setClanShrineOpen] = useState(false);
    const warShrine = useWarShrine({ character, state: villageCampaign.state, sharedImages, onVersionedCharacter,
        sector: selectedSector, currentSector, blocked: clanShrineOpen || isTraveling || !villageWarAdmissionOpen, onEnterStronghold: target => { setSelectedSector(target.sector); setVaultRaid(target); } });
    useEffect(() => {
        if (!hushViewOpen) setVaultPrompt(null);
    }, [hushViewOpen]);
    const [creatorEventPage, setCreatorEventPage] = useState(0);
    const [creatorEventLine, setCreatorEventLine] = useState(0);
    type ChestLoot = AncientChestLoot & { replayed?: boolean };
    const [activeGather, setActiveGather] = useState<PendingGatherFind | null>(null);
    const savedFinds = pendingGatherFinds(character);
    const savedFindsBanner = savedFinds.length > 0 ? <aside className="gather-resume" aria-label="Saved Finds">
        <span><strong>Saved Finds · {savedFinds.length}/{MAX_PENDING_FINDS}</strong><br />A harvest is waiting in sector {savedFinds[0].sector}.</span>
        <button onClick={() => setActiveGather(savedFinds[0])}>Resume find</button>
    </aside> : null;
    const [activeChest, setActiveChest] = useState<ChestLoot | null>(null);
    const [chestVnPage, setChestVnPage] = useState(0);
    const [chestVnLine, setChestVnLine] = useState(0);
    const [chestVnDone, setChestVnDone] = useState(false);
    const [explorePresentationInFlight, setExplorePresentationInFlight] = useState(false);
    // Explore completion is server-confirmed before its result panel is shown.
    // Hold the first-contract prompt across that handoff and until the panel closes.
    useEffect(() => {
        const presentationOpen = Boolean(explorePresentationInFlight || activePetEncounter || activeChest || activeGather || selectedCreatorEvent || fieldScene);
        onExplorePresentationActiveChange?.(presentationOpen);
    }, [explorePresentationInFlight, activePetEncounter, activeChest, activeGather, selectedCreatorEvent, fieldScene, onExplorePresentationActiveChange]);
    useEffect(() => () => onExplorePresentationActiveChange?.(false), [onExplorePresentationActiveChange]);
    const locations = [
        // Crest positions sit ON each settlement in the 2026-07 keyart: the
        // pagoda cluster NW, the ice palace NE, the stilt harbour SW, the violet
        // palace SE, the great keep at the centre and the obelisk shrine east of
        // it. The painting carries no lettering — WorldPoiPlates draws the names
        // just below each crest (see components/WorldRoadsOverlay.tsx).
        { name: "Stormveil Village", type: "village", biome: villageBiomeMap["Stormveil Village"], x: 16, y: 74, art: stormveilLandmarkArt },
        { name: "Ashen Leaf Village", type: "village", biome: villageBiomeMap["Ashen Leaf Village"], x: 16, y: 20, art: ashenLeafLandmarkArt },
        { name: "Frostfang Village", type: "village", biome: villageBiomeMap["Frostfang Village"], x: 76, y: 20, art: frostfangLandmarkArt },
        { name: "Moonshadow Village", type: "village", biome: villageBiomeMap["Moonshadow Village"], x: 84, y: 71, art: moonshadowLandmarkArt },
        { name: "Central", type: "central", biome: "central" as Biome, x: 48, y: 40, art: centralLandmarkArt, staminaReward: 20, xpReward: 20 },
        // Hollow Gate — the violet obelisk shrine east of the keep. Sector 57
        // (Hollow Temple) sits just beside it and is map-travel-only, so this
        // crest is the way in.
        { name: "Hollow Gate", type: "hollowGate", biome: "shadow" as Biome, x: 63, y: 65, art: hollowGateLandmarkArt },
        // Cinderhold — the NPC village on the volcano cone (2026-11-08). Nobody
        // can join it; the crest walks you to its gate sector instead.
        { name: NPC_VILLAGE, type: "npcVillage", biome: "volcano" as Biome, x: 47, y: 8, art: cinderholdLandmarkArt },
        ...(character.level >= COAST_MIN_LEVEL ? [BOAT_LANDMARK] : []), // the boat to the Unmapped Coast: moored from level 75, sails after the first quest line
    ];
    const [selectedLandmark, setSelectedLandmark] = useState<(typeof locations)[number] | null>(null);
    const [hollowGateMenu, setHollowGateMenu] = useState(false);   // Enter / Attune choice
    const [showAttunement, setShowAttunement] = useState(false);   // Shrine Attunement panel
    // Mobile world-map pinch/drag zoom (worldMapZoom.v1). Inert on desktop / when
    // the flag is off — the map then renders via the legacy path unchanged.
    const mapOpeningPoint = ATLAS_SECTOR_POINTS.find((point) => point.id === currentSector)
        ?? locations.find((location) => location.name === character.village)
        ?? { x: 20, y: 20 };
    const wmZoom = useWorldMapZoom(getWorldMapRegionForPoint(mapOpeningPoint.x, mapOpeningPoint.y));
    useEffect(() => visiblePoll(() => {
        if (!wmZoom.isGestureActive()) setMapClockTick((tick) => tick + 1);
    }, 5_000, 0), [wmZoom.isGestureActive]);
    const wmFrameRef = useWorldMapLayout(wmZoom.active);
    // Marker layout (0–100 grid), hand-curated. Each village's nearby sectors
    // cluster around its banner; neutral sectors spread across the mid-map. A
    // sector's biome / encounters are fixed by its NUMBER (biomeForSector) — the
    // marker position is purely where the dot sits. Fixed POIs: central ring 56–60,
    // Hollow-Gate shrines 1/52, Death's Gate / PvP 99; the village / Central /
    // Hollow Gate landmarks live in `locations`, untouched. Coords were relaxed
    // (scripts/decollide capped ≤~5%) to de-overlap the mobile zoom overview; the
    // Fixed POIs above stayed pinned.
    // Atlas coordinates include presentation-only clearance nudges. Road lines,
    // route glows and ownership overlays consume the same projection, while
    // gameplay geography remains authoritative in shared/sector-links.ts.
    const sectorPoints = ATLAS_SECTOR_POINTS;
    const academySectorTargetId = useAcademyWorldMapFocus({ character, sectorPoints, zoomActive: wmZoom.active, focusPoint: wmZoom.focusPoint });
    // When the War Map is on, a sector owned by a village glows in that village's
    // accent colour (live owner from the territory cache, else its home village).
    const warMapOn = villageWarViewOpen && isVillageWarMapEnabled();
    // War-Map legibility: tint each owned sector's marker in its holder village's
    // accent (your own village ringed white) so the front line reads at a glance
    // instead of a field of identical yellow dots. Neutral / central (>=56) /
    // Death's Gate keep the default marker. Purely cosmetic — no gameplay state.
    // The shared daily pool is the one honest reason to prefer one sector over
    // another, and it was invisible on the overview: SECTOR_DEPLETED_MESSAGE told
    // players "other sectors are still rich" with no way to see which. The counts
    // for the WHOLE board already ride the world-state poll, so this is projection,
    // not a new request.
    // Territory owner ONLY — no home-village fallback. The owner village's pool
    // cap carries a +50% bonus, and the selected-sector plate and the explore
    // refusal both size their view from `loadSectorTerritory().ownerVillage`
    // alone. Falling back to the geographic home village here (which is what the
    // war-map TINT does) would give the overview a 50% larger cap than the panel
    // for every unclaimed home-block sector — so the marker would read "worked"
    // while the panel underneath it said "Picked clean".
    function sectorOwnerVillage(id: number): string | undefined {
        return loadSectorTerritory(id).ownerVillage;
    }
    function sectorRichnessTier(id: number): SectorRichness {
        if (!isWildSector(id)) return "unknown";
        return sectorRichnessOf(sectorPoolViewFor(id, sectorOwnerVillage(id), character.village));
    }

    function sectorMarkerStyle(id: number): CSSProperties {
        if (!warMapOn || (id >= 56 && !isNpcHomeSector(id)) || id === 99) return {};
        const owner = loadSectorTerritory(id).ownerVillage || homeVillageForSector(id) || (isNpcHomeSector(id) ? NPC_VILLAGE : undefined);
        if (!owner) return {};
        const accent = villageAccent(owner);
        // Keep the number on ink even when the territory colour is pale snow.
        return {
            borderColor: accent,
            ...(character.village === owner && {
                boxShadow: "0 0 0 2px var(--sj-text-primary), 0 0 0 3px var(--sj-surface-low)",
            }),
        };
    }

    function biomeForSector(sector: number): Biome {
        // Table-driven from the shared geography registry (one source of truth
        // with the server's biomeForSettledSector).
        return biomeForWorldSector(sector);
    }

    function villageOutskirtsSector(villageName: string): number {
        return villageOutskirtsSectorNumber(villageName);
    }

    const docks = questList?.coast.docks ?? (questList?.coast.boat ? [{ sector: COAST_LANDING_SECTOR, name: "Saltstair Slip" }] : []);
    function sail(destination: number) { setSelectedLandmark(null); beginSectorTravel(destination, tile => { if (tile !== undefined) setLocalSectorTile(tile); setCurrentBiome("central"); setCurrentSector(destination); }); }
    function enterLandmark(location: typeof locations[number], atGate = false) { // atGate: a tap on the village's own gate, the only way raid options open
        if (location.type === "boat") return docks.length > 1 ? setSelectedLandmark(location) : docks.length ? sail(docks[0].sector) : setTravelToast(mooredBoatToast());
        if (location.type === "village") {
            const home = location.name === character.village;
            // The player already chose Enter at their own gate. Let the normal
            // Village shortcut handle travel and admission without a second prompt.
            if (home && atGate && getVillageView() === "walk") return setScreen("village");
            const outskirts = villageOutskirtsSector(location.name);
            if (!home && sameSector(getWorldPosition().sector, outskirts)) {
                setSelectedSector(outskirts);
                setSelectedVillageTerritory(atGate ? location : null);
                return;
            }
            const destination = home ? 0 : outskirts; const origin = getWorldPosition().sector ?? 0;
            beginSectorTravel(destination, (arrivalTile) => {
                setCurrentBiome(location.biome);
                setCurrentWeather(weatherForBiome(location.biome));
                setCurrentSector(destination);
                setSelectedSector(home ? null : destination);
                setSectorPlayerPos(arrivalTile ?? travelArrivalTile(origin, destination, true, villageOutskirtsSector(character.village)) ?? SECTOR_CENTRE_TILE);
                setSelectedVillageTerritory(null); setSelectedLandmark(home ? location : null); // raid options wait for the gate
            });
            return;
        }
        setCurrentBiome(location.biome);
        setCurrentWeather(weatherForBiome(location.biome));
        // Hollow Gate is a forbidden shrine. Entry is gated by either the Kage's
        // village-wide unlock OR a Hollow Gate Key (handled inside the entry
        // function — it shows its own prompts for missing unlock / daily cap).
        if (location.type === "hollowGate") {
            setHollowGateMenu(true);   // choose: enter the shrine, or attune (spend shards)
            return;
        }
        if (location.type === "central") {
            setScreen("centralHub");
            return;
        }
        if (location.type === "npcVillage") {
            triggerTravelPoint(NPC_GATE_SECTOR);
            return;
        }
        setSelectedLandmark(location);
    }
    // Warm the destination's assets DURING the 3s travel window so arrival paints
    // instantly instead of flashing an unloaded scene. Purely best-effort browser
    // cache / lazy-chunk warming — no server writes, no state changes, no side
    // effects — so it can never alter the arrival: if any of it fails or is slow,
    // the normal on-arrival load path runs exactly as before. Reuses the same image
    // resolvers the arrival render uses, so the warmed URL can never drift from the
    // one actually painted. The destination is locked for the whole window (the
    // isTraveling guard blocks re-entry), so this warms exactly one target.
    function preloadImg(src: string | undefined) {
        if (!src) return;
        try {
            const img = new Image();
            img.src = src;
        } catch {
            /* best-effort: a failed preload just means arrival loads it normally */
        }
    }
    function prefetchTravelDestination(sector: number) { if (isCoastSector(sector)) return; // the coast's screen loads its own art
        const origin = getWorldPosition();
        const arrivalTile = origin.sector === sector ? origin.tile : origin.sector == null ? SECTOR_CENTRE_TILE
            : travelArrivalTile(origin.sector, sector, true, villageOutskirtsSector(character.village)) ?? SECTOR_CENTRE_TILE;
        const playerModel = isPlayerModel(character.playerModel) ? character.playerModel : undefined;
        const self = {
            kind: starterModel(resolveOwnAvatar(character, sharedImages), character.starterWorldModel),
            equipped: playerModel, style: getSprintStyle(),
        };
        void warmSectorArrival({ sector, player: character.name, self, arrivalTile: arrivalTile ?? SECTOR_CENTRE_TILE,
            cast: sectorWandererCast(sector, character.wandererCooldowns, character.wandererMoves) }).catch(() => {});
    }
    function beginSectorTravel(
        sector: number,
        arrive: (arrivalTile?: number) => void,
        request?: { mode: "edge"; originSector: number; originTile: number; exitId: string },
    ) {
        if (!travelPresentation.current.isCurrent() || getWorldPosition().traveling || travelRequestInFlight.current) return;
        if (getWorldPosition().sector === sector) {
            arrive();
            return;
        }
        if (sector !== 0) prefetchTravelDestination(sector); // warm the destination during the 3s window
        travelRequestInFlight.current = true;
        const presentation = travelPresentation.current;
        void (async () => {
            let arrivalScheduled = false;
            try {
                if (request && !await confirmRoadPosition(character.name, request.originSector, request.originTile)) throw new Error('Road position not confirmed');
                if (!presentation.isCurrent()) return;
                const response = await fetch('/api/player/travel', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ destinationSector: sector, ...request }),
                    signal: AbortSignal.timeout(12_000),
                });
                const data = await response.json().catch(() => null) as { arrivalAt?: number; travelMs?: number; arrivalTile?: number; worldPosition?: WorldPosition; error?: string } | null;
                if (!presentation.isCurrent()) return;
                if (!response.ok || !data?.arrivalAt) {
                    setTravelToast({
                        id: Date.now(),
                        kicker: 'Road blocked',
                        text: data?.error || 'Could not start travel. Please try again.',
                    });
                    return;
                }
                // Mask on the server's DURATION, rebased onto our clock — never on
                // `data.arrivalAt - Date.now()`, which spans both machines' clocks and
                // turns their drift into the timer (see lib/travel-mask). The server
                // keeps its own absolute arrivalAt for the lease and attackability.
                const travelMs = travelMaskMs(data.travelMs);
                if (travelMs <= 0) {
                    // Instant edge crossing: no mask at all — the board's
                    // directional slide-in is the whole transition.
                    setSelectedVillageTerritory(null);
                    setLocalWorldPosition(data.worldPosition);
                    arrive(data.arrivalTile);
                    return;
                }
                const arrivalAt = Date.now() + travelMs;
                setPendingTravel({ destinationSector: sector, arrivalAt });
                setTravelingUntil(arrivalAt);
                // Keep the walking route glowing toward the destination for the
                // whole transit (mobile has no hover — this is its route view).
                setRouteHoverSector(sector);
                setSelectedSector(null);
                setSelectedVillageTerritory(null);
                arrivalScheduled = true;
                presentation.scheduleArrival(() => {
                    arrive(data.arrivalTile);
                    setPendingTravel(null);
                    setTravelingUntil(0);
                    setRouteHoverSector(null);
                    travelRequestInFlight.current = false;
                }, travelMs);
            } catch {
                if (!presentation.isCurrent()) return;
                setTravelToast({
                    id: Date.now(),
                    kicker: 'Travel unavailable',
                    text: 'Could not reach the travel server. Please try again.',
                });
            } finally {
                if (presentation.isCurrent() && !arrivalScheduled) travelRequestInFlight.current = false;
                setOpeningTrip(false);
            }
        })();
    }

    /** Run a location-sensitive action after the server has accepted travel and arrival is visible locally. */
    function runWhenSectorConfirmed(sector: number, action: () => void) {
        const isCurrent = captureSectorAction(sector);
        if (getWorldPosition().traveling || travelRequestInFlight.current) return;
        if (sameSector(getWorldPosition().sector, sector)) {
            if (isCurrent()) action();
            return;
        }
        travelToSector(sector, () => {
            // Wait for the arrival commit, then recheck the map lifetime and location.
            window.setTimeout(() => { if (isCurrent()) action(); }, 0);
        });
    }

    function travelToSector(sector: number, onArrival?: () => void) {
        // Where you stood in the sector you LEFT, captured before any state moves.
        const originSector = getWorldPosition().sector;
        beginSectorTravel(sector, (arrivalTile) => {
            const biome = biomeForSector(sector);
            setCurrentBiome(biome);
            setCurrentWeather(weatherForSector(sector, biome));
            setCurrentSector(sector);
            setSelectedSector(sector);
            // Legacy fast travel uses the server's sealed arrival; older replies
            // fall back to the same shared edge definition.
            const arrival = (Number.isInteger(arrivalTile) ? arrivalTile : undefined)
                ?? (sameSector(originSector, sector) ? getWorldPosition().tile : originSector == null ? null : travelArrivalTile(originSector, sector, true, villageOutskirtsSector(character.village)));
            setSectorPlayerPos(arrival ?? SECTOR_CENTRE_TILE);
            const splashLabel = regionSplashLabelFor(sector);
            if (splashLabel) setRegionSplash({ label: splashLabel, tint: regionTintForSector(sector), stamp: Date.now() });
            onArrival?.();
        });
    }

    function triggerTravelPoint(sector: number) {
        const originSector = getWorldPosition().sector;
        const road = originSector == null ? undefined : roadExitsForSector(originSector).find(exit => exit.destinationSector === sector);
        if (road && requestContinuousWorldWalk(sector, arrivalStandTile(sector, road.destinationTile))) return;
        if (sector === FESTIVAL_SECTOR) {
            setSelectedSector(null);
            setScreen("sunscarFestival");
            return;
        }
        travelToSector(sector);
    }

    // Consume navigation after the travel presentation's mount effect has
    // installed its scope. Explicit destinations take priority over returning
    // to the current field; a remote return must also request real travel.
    useEffect(() => {
        const presentation = travelPresentation.current;
        queueMicrotask(() => {
            // StrictMode replays mount effects. The retired first pass must
            // not consume a one-shot destination or start a durable trip.
            if (!presentation.isCurrent()) return;
            const reopen = takeSectorReopen();
            const reload = consumeReloadIntoSector();
            const destination = takeSectorTravelIntent(character.name);
            if (destination !== null) {
                travelToSector(destination);
                if (!travelRequestInFlight.current) setOpeningTrip(false);
                return;
            }
            const intent = takeFieldMissionNavigationIntent(character.name);
            if (intent && acceptedMissionIds.includes(intent.missionId)) {
                const mission = builtinFetchMissions.find((entry) => entry.id === intent.missionId);
                if (mission && mission.targetSector === intent.targetSector
                    && nextFieldMissionObjective(mission, missionProgress[mission.id] ?? 0,
                        missionProgress[missionRaidProgressKey(mission.id)] ?? 0) === intent.objective) {
                    if (intent.objective === "explore") travelToSector(playableFieldObjectiveSector(mission.targetSector));
                    else setSelectedSector(null);
                    return;
                }
            }
            if (reopen !== null && isWildSector(reopen) && reopen !== FESTIVAL_SECTOR) { travelToSector(reopen); return; }
            if (reload && isWildSector(currentSector) && currentSector !== FESTIVAL_SECTOR) {
                // A reload has no travel wait to hide behind: start the same warm-up alongside the mount.
                prefetchTravelDestination(currentSector);
                setSelectedSector(currentSector);
            }
        });
    }, []);

    function crossSectorExit(exit: SectorExit) {
        if (!sameSector(currentSector, exit.sector) || sectorPlayerPos !== exit.tile) return;
        beginSectorTravel(exit.destinationSector, (arrivalTile) => {
            const destinationTile = Number.isInteger(arrivalTile) ? Number(arrivalTile) : arrivalStandTile(exit.destinationSector, exit.destinationTile);
            const destinationBiome = biomeForSector(exit.destinationSector);
            // Match the incoming road edge and stop; further movement is input.
            setSectorPlayerPos(destinationTile);
            setCurrentBiome(destinationBiome);
            setCurrentWeather(weatherForSector(exit.destinationSector, destinationBiome));
            setCurrentSector(exit.destinationSector);
            setSelectedSector(exit.destinationSector);
            setSectorEnterDir(exit.direction);
            const splashLabel = regionSplashLabelFor(exit.destinationSector);
            if (splashLabel) setRegionSplash({ label: splashLabel, tint: regionTintForSector(exit.destinationSector), stamp: Date.now() });
        }, {
            mode: "edge",
            originSector: exit.sector,
            originTile: exit.tile,
            exitId: exit.id,
        });
    }

    const roadWalk = useSectorRoadWalk(sameSector(currentSector, selectedSector ?? undefined) ? selectedSector : null,
        sectorPlayerPos, setSectorPlayerPos, crossSectorExit, () => isTraveling || travelRequestInFlight.current);
    const worldAuthority = useContinuousWorldAuthority({ currentSector, busy: () => isTraveling || travelRequestInFlight.current,
        setSectorPlayerPos, setCurrentSector, setSelectedSector, setCurrentBiome, setCurrentWeather, setRegionSplash });

    // ── WASD / E keyboard controls inside a sector tile view ─────────────────────
    // W/A/S/D moves one tile in that direction on the 12-wide sector grid.
    // E explores the open sector.
    // Only active while a sector panel is open and focus is not in a text field.
    // A stronghold covers the sector and owns WASD: a key here re-rendered this map and walked the hidden avatar.
    useEffect(() => {
        if (!selectedSector || vaultRaid || selectedSector === FESTIVAL_SECTOR || !sameSector(currentSector, selectedSector)) return;
        const activeSector = selectedSector;
        function handleKey(e: KeyboardEvent) {
            const target = e.target as HTMLElement;
            const tag = target?.tagName?.toLowerCase();
            if (e.defaultPrevented || target?.closest?.('[data-sector-hud], [contenteditable], [role=dialog]')
                || document.querySelector('[aria-modal=true], dialog[open]')) return;
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

            const key = e.key.toLowerCase();
            if (key === 'e') {
                e.preventDefault();
                void exploreSector(activeSector);
                return;
            }
            // Android may re-emit a gamepad's unhandled D-pad input as arrow
            // keys. Keep arrows as a no-touch fallback for the map, but leave
            // them to ordinary control navigation whenever a UI control owns
            // focus. The Web Gamepad API path continues to map analog movement
            // to WASD through gamepad-navigation.ts.
            const arrowMovement: Record<string, string> = {
                arrowup: 'w', arrowleft: 'a', arrowdown: 's', arrowright: 'd',
            };
            const movementKey = arrowMovement[key] ?? key;
            if (arrowMovement[key] && target?.closest?.('button, a, [role=button], [role=menuitem], [tabindex]:not([tabindex="-1"])')) return;
            if (!['w', 'a', 's', 'd'].includes(movementKey)) return;
            e.preventDefault();
            const outwardDirection = movementKey === 'w' ? 'north' : movementKey === 'd' ? 'east' : movementKey === 's' ? 'south' : 'west';
            const roadExit = roadExitsForSector(activeSector).find((exit) =>
                exit.tile === sectorPlayerPos && exit.direction === outwardDirection,
            );
            if (roadExit && sameSector(currentSector, activeSector)) {
                roadWalk.requestExit(roadExit);
                return;
            }
            roadWalk.selectTile(prev => {
                return stepSectorTile(activeSector, prev, movementKey);
            });
        }
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [selectedSector, sectorPlayerPos, currentSector, isTraveling, vaultRaid]);

    // Clear the edge-crossing slide class right after its animation plays.
    useEffect(() => {
        if (!sectorEnterDir) return;
        const timer = window.setTimeout(() => setSectorEnterDir(null), 460);
        return () => window.clearTimeout(timer);
    }, [sectorEnterDir]);

    // Warm every adjacent sector's art while the player stands here, so an
    // INSTANT edge crossing lands on already-loaded floors (there is no travel
    // mask left to hide a fetch behind).
    useEffect(() => {
        // Per-piece districts warm the visible camera on arrival and the next floor while walking.
        if (!selectedSector || selectedSector === FESTIVAL_SECTOR || paintedFloorSource(selectedSector)) return;
        for (const exit of roadExitsForSector(selectedSector)) {
            // The floor is the only art an instant crossing lands on now that the
            // vista stack is retired for normal sectors, so warming it is enough —
            // and it keeps the per-step cost small on low-end mobile too.
            preloadImg(paintedFloorSource(exit.destinationSector) ?? sectorMapUrl(biomeForSector(exit.destinationSector), exit.destinationSector));
        }
        // preload helpers are stable component-scope declarations; re-running on
        // their identities would just repeat cached no-op preloads.
    }, [selectedSector]);

    // rollAncientChest lived here. The Ancient Chest table is now rolled by
    // api/world/_chest.ts (rollAncientChestLoot) under the same probabilities
    // and the same card/gear pools — the client copy could only produce loot
    // the save sanitizer refused to keep.

    // The chest was rolled and banked by /api/world/open-chest the moment it was
    // found (see the explore branch), so this only dismisses the reveal. It used
    // to credit the loot locally, which the save sanitizer then threw away.
    function claimChest() {
        setActiveChest(null);
        setChestVnDone(false);
        setChestVnPage(0);
        setChestVnLine(0);
    }

    // Bank the explored tile server-side. `totalTilesExplored` has a per-save
    // delta of zero in the sanitizer and /api/world/explore is its only writer,
    // so counting the tile locally never actually counted it — which is what
    // held the genin/chunin exam gates (50 / 100 tiles) permanently shut.
    //
    // 'full' also pays the explore ryo, and only the no-outcome branch passes
    // it: a tile that turned up a chest, a pet, the dungeon, or an ambush has
    // always counted toward the total without paying the ryo line on top.
    // Returns false when the server refused, so the caller shows nothing rather
    // than an outcome the save is about to discard.
    type SettledExplore = {
        operation: PendingWorldRewardOperation;
        outcome?: SectorExploreOutcome;
        reward?: { sector: number; xp: number; ryo: number };
    };

    async function settleExplore(
        sector: number,
        options: {
            credit?: ExploreCredit;
            resolveOutcome?: boolean;
            externalOutcomeProof?: ExternalExploreProof;
            petEncounter?: Pet;
            operationId?: string;
        },
        reportFailure?: (message: string) => void,
    ): Promise<SettledExplore | null> {
        const notifyFailure = reportFailure ?? alert;
        const operation = options.externalOutcomeProof
            ? beginExternalWorldExplore(character.name, sector, options.externalOutcomeProof, options.petEncounter, undefined, options.operationId)
            : beginResolvedWorldExplore(character.name, sector, undefined, options.operationId);
        const settled = await recordSectorExplore(
            character.name,
            sector,
            options.credit ?? "tile",
            operation.id,
            {
                resolveOutcome: options.resolveOutcome === true,
                ...(options.externalOutcomeProof ? { externalOutcomeProof: options.externalOutcomeProof } : {}),
            },
        );
        if (!settled.character) {
            if (settled.retryable === false) {
                completeWorldRewardOperation(character.name, operation.id);
            }
            if (settled.pendingBattle) { // an ambush rolled earlier is still owed: resume that exact sealed encounter
                if (!presentExploreAmbush(settled.pendingBattle.sector, settled.pendingBattle.requestId, settled.pendingBattle.encounter)) notifyFailure("The combat host is unavailable. Reopen the map to resume your pending encounter.");
                return null;
            }
            if (settled.error === "sector-depleted" && !reportFailure) { gameToast(SECTOR_DEPLETED_MESSAGE, { kind: "info" }); return null; }
            notifyFailure(worldRewardFailureMessage(settled));
            return null;
        }
        // Replay responses contain the already-paid balance. Adopt the full
        // versioned snapshot; adding the reward again would double it in the UI.
        if (!onVersionedCharacter(settled.character, settled.saveVersion)) return null;
        // The same stable receipt proves field-mission progress. Keep the
        // operation parked until every matching mission explicitly ACKs
        // `recorded:true`; a dropped 200 response then replays one evidence id.
        if (!(await recordMissionExplore(sector, operation.id, settled.fieldProgress))) {
            notifyFailure("The tile is safely recorded, but its mission progress is still syncing. Reopen the map to recover it before exploring again.");
            return null;
        }
        return { operation, outcome: settled.outcome?.kind === "gather" && !pendingGatherFinds(settled.character).map(f => f.id).includes(settled.outcome.find.id) ? undefined : settled.outcome, reward: settled.reward };
    }

    function stageRecoveredPet(operation: PendingWorldRewardOperation): boolean {
        const proof = operation.externalOutcomeProof;
        if (proof?.kind !== "pet" || !operation.petEncounter) return false;
        petEncounterToken.current = proof.token;
        petEncounterExploreOperationId.current = operation.id;
        setActivePetEncounter(operation.petEncounter);
        setPetVnDone(false);
        setPetVnPage(0);
        setPetVnLine(0);
        return true;
    }

    async function settleDiscoveredChest(operation: PendingWorldRewardOperation, reportFailure?: (message: string) => void): Promise<"settled" | "retryable" | "terminal"> {
        const worldExploreRequestId = operation.kind === "chest"
            ? operation.worldExploreRequestId
            : operation.id;
        if (!worldExploreRequestId) return "terminal";
        const chestOperation = operation.kind === "chest"
            ? operation
            : beginWorldChestOperation(character.name, operation.sector, worldExploreRequestId);
        const chest = await openAncientChest(
            character.name,
            operation.sector,
            chestOperation.id,
            worldExploreRequestId,
        );
        if (!chest.loot || !chest.character) {
            reportFailure?.(worldRewardFailureMessage(chest, "chest"));
            if (chest.error === "sector-depleted" && !reportFailure) gameToast(SECTOR_DEPLETED_MESSAGE, { kind: "info" });
            if (chest.retryable === false) {
                completeWorldRewardOperation(character.name, chestOperation.id);
                completeWorldRewardOperation(character.name, worldExploreRequestId);
                return "terminal";
            }
            return "retryable";
        }
        onVersionedCharacter(chest.character, chest.saveVersion); // The loot is paid even if refused as stale, so open the chest.
        completeWorldRewardOperation(character.name, chestOperation.id);
        completeWorldRewardOperation(character.name, worldExploreRequestId);
        setActiveChest({ ...chest.loot, replayed: chest.replayed === true });
        setChestVnPage(0);
        setChestVnLine(0);
        setChestVnDone(false);
        return "settled";
    }

    // An exploration that rolls a battle is an ambush, so it stops the player in
    // the same Fight/Flee encounter as any road hostile. The receipt stays owed
    // (api/world/_pending-battle.ts) until Fight starts it or Flee settles it, so
    // a refresh or the next exploration brings the same choice back.
    function presentExploreAmbush(sector: number, worldExploreRequestId: string, encounter?: OrdinaryPveEncounter): boolean {
        if (huntEncounterRef.current) return false;
        if (combatActive || isCombatActive() || (requiresWandererChoice(wandererChoiceRef.current) && wandererChoiceRef.current?.ambush?.requestId !== worldExploreRequestId)) return false;
        if (!isWildSector(sector)) return startExploreAmbushFight(sector, worldExploreRequestId, encounter);
        travelToSector(sector, () => {
            if (huntEncounterRef.current) return;
            // Travel may finish after another hostile reached the player. The
            // durable receipt remains owed; it must never replace that choice.
            if (isCombatActive() || (requiresWandererChoice(wandererChoiceRef.current) && wandererChoiceRef.current?.ambush?.requestId !== worldExploreRequestId)) return;
            const preview = exploreAmbushDialogState(sector, worldExploreRequestId, character.level, encounter);
            wandererChoiceRef.current = preview;
            if (requiresWandererChoice(preview)) onEntryEncounterActiveChange?.(true);
            setWandererDialog((current) => current?.ambush?.requestId === worldExploreRequestId ? current : preview);
        });
        return true;
    }
    function startExploreAmbushFight(sector: number, worldExploreRequestId: string, encounter?: OrdinaryPveEncounter): boolean {
        if (!captureSectorAction(sector)()) return false;
        const preview = encounter ?? (wandererDialog?.ambush?.requestId === worldExploreRequestId ? wandererDialog.encounter : undefined);
        setSectorReopen(isWildSector(sector) ? sector : null);
        return requestAiFight(exploreAmbushFightRequest(sector, worldExploreRequestId, character.level, preview));
    }

    async function recoverResolvedPetOperation(
        operation: PendingWorldRewardOperation,
        encounter: Extract<Awaited<ReturnType<typeof startWildPetEncounter>>, { kind: "resolved" }>,
        reportFailure?: (message: string) => void,
    ): Promise<boolean> {
        if (encounter.requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
        focusDiscoverySector(encounter.sector);
        if (encounter.resolution !== "explored-miss") {
            completeWorldRewardOperation(character.name, encounter.requestId);
            return true;
        }
        const rebound = beginResolvedWorldExplore(character.name, encounter.sector, undefined, encounter.requestId);
        const explored = await settleExplore(rebound.sector, { resolveOutcome: true, operationId: rebound.id }, reportFailure);
        if (!explored) return false;
        return (await finishResolvedExplore(explored, false, reportFailure)) !== "blocked";
    }

    async function recoverPetBlockedByDungeon(
        operation: PendingWorldRewardOperation,
        pendingDungeon: { requestId: string; sector: number },
        reportFailure?: (message: string) => void,
    ): Promise<boolean> {
        // Adopt the server's unfinished probe before retiring the refused id.
        // A different device may have started it in a different sector.
        const rebound = beginWorldDiscoveryOperation(
            character.name, pendingDungeon.sector, "dungeon", undefined, pendingDungeon.requestId,
        );
        if (rebound.id !== operation.id) completeWorldRewardOperation(character.name, operation.id);
        return recoverPendingExternalDiscovery(rebound, "dungeon", reportFailure);
    }

    async function recoverPendingExternalDiscovery(
        operation: PendingWorldRewardOperation,
        source: "pet" | "dungeon",
        reportFailure?: (message: string) => void,
    ): Promise<boolean> {
        let rebound: PendingWorldRewardOperation;
        if (source === "pet") {
            const encounter = await startWildPetEncounter(character.name, operation.sector, operation.id);
            if (encounter.kind === "blocked" && encounter.pendingDungeon) {
                return recoverPetBlockedByDungeon(operation, encounter.pendingDungeon, reportFailure);
            }
            if (encounter.kind === "resolved") return recoverResolvedPetOperation(operation, encounter, reportFailure);
            if (encounter.kind === "miss") {
                if (encounter.requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
                focusDiscoverySector(encounter.sector);
                const miss = beginResolvedWorldExplore(character.name, encounter.sector, undefined, encounter.requestId);
                const explored = await settleExplore(miss.sector, { resolveOutcome: true, operationId: miss.id }, reportFailure);
                return !!explored && (await finishResolvedExplore(explored, false, reportFailure)) !== "blocked";
            }
            if (encounter.kind !== "hit") {
                reportFailure?.(wildPetEncounterFailureMessage(encounter));
                return false;
            }
            const requestId = encounter.worldExploreRequestId ?? encounter.requestId;
            if (requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
            rebound = beginExternalWorldExplore(
                character.name,
                encounter.sector,
                { kind: "pet", token: encounter.token },
                encounter.pet,
                undefined,
                requestId,
            );
        } else {
            let probe;
            try {
                probe = await probeFreeDungeonServer(character.name, operation.sector, operation.id);
            } catch (error) {
                reportFailure?.(dungeonProbeFailureMessage(error));
                if (error instanceof DungeonProbeError && !error.retryable) {
                    completeWorldRewardOperation(character.name, operation.id);
                    return true;
                }
                return false;
            }
            if (!onVersionedCharacter(probe.character, probe._saveVersion)) return false;
            if (probe.resolved) {
                completeWorldRewardOperation(character.name, operation.id);
                completeWorldRewardOperation(character.name, probe.requestId);
                return true;
            }
            if (!probe.found) {
                if (probe.requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
                const next = beginWorldDiscoveryOperation(character.name, probe.sector, "pet", undefined, probe.requestId);
                return (await continueWorldDiscovery(next, false, reportFailure)) !== "blocked";
            }
            if (!probe.token) return false;
            const requestId = probe.worldExploreRequestId ?? probe.requestId;
            if (requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
            rebound = beginExternalWorldExplore(
                character.name,
                probe.sector,
                { kind: "dungeon", token: probe.token },
                undefined,
                undefined,
                requestId,
            );
        }
        const result = await recordSectorExplore(
            character.name,
            rebound.sector,
            "tile",
            rebound.id,
            { externalOutcomeProof: rebound.externalOutcomeProof },
        );
        if (!result.character || !onVersionedCharacter(result.character, result.saveVersion)) {
            reportFailure?.(worldRewardFailureMessage(result));
            if (result.retryable === false) completeWorldRewardOperation(character.name, rebound.id);
            return false;
        }
        if (!(await recordMissionExplore(rebound.sector, rebound.id, result.fieldProgress))) return false;
        if (source === "pet") return stageRecoveredPet(rebound);
        if (rebound.externalOutcomeProof?.kind !== "dungeon") return false;
        onDungeonFound(rebound.externalOutcomeProof.token);
        completeWorldRewardOperation(character.name, rebound.id);
        return true;
    }

    const worldRecoveryInFlight = useRef(new Map<string, Promise<WorldRecoveryResult>>());

    async function recoverPendingWorldRewards(interactive = false): Promise<WorldRecoveryResult["state"]> {
        // Coalesce the whole drain, including presentation and mission credit.
        // Sharing fetches alone still allows two callers to process each ACK.
        const result = await runSingleFlight(worldRecoveryInFlight.current, character.name, drainPendingWorldRewards);
        if (interactive && result.message) alert(result.message);
        return result.state;
    }

    async function drainPendingWorldRewards(): Promise<WorldRecoveryResult> {
        return drainPendingWorldRewardOperations(character.name, {
            continueWorldDiscovery,
            recoverPendingExternalDiscovery,
            presentExploreAmbush,
            recordMissionExplore,
            settleDiscoveredChest,
            onDungeonFound,
            onVersionedCharacter,
        });
    }

    useEffect(() => {
        const activeDungeon = character.activeDungeonRun && typeof character.activeDungeonRun === "object"
            ? character.activeDungeonRun as Record<string, unknown>
            : null;
        const dungeonToken = typeof activeDungeon?.token === "string" ? activeDungeon.token : "";
        const dungeonSector = Math.floor(Number(activeDungeon?.sector));
        const boundExploreId = typeof activeDungeon?.exploreReceiptId === "string"
            ? activeDungeon.exploreReceiptId
            : undefined;
        if (activeDungeon?.entry === "free" && dungeonToken && isWildSector(dungeonSector)) {
            beginExternalWorldExplore(
                character.name,
                dungeonSector,
                { kind: "dungeon", token: dungeonToken },
                undefined,
                undefined,
                boundExploreId,
            );
        }
        void recoverPendingWorldRewards(false);
    }, [character.name]);

    // Async because the tile, the wild-pet roll, and the chest are all settled
    // server-side. The in-flight guard stops a double-click from burning two
    // tiles against the daily cap while those calls are out.
    const exploreInFlight = useRef(false);
    async function exploreSector(sector: number) {
        if (exploreInFlight.current || travelRequestInFlight.current || getWorldPosition().traveling
            || !sameSector(getWorldPosition().sector, sector)) return;
        exploreInFlight.current = true;
        onExplorePresentationActiveChange?.(true);
        setExplorePresentationInFlight(true);
        try {
            const recovered = await recoverPendingWorldRewards(true);
            if (recovered !== "none") return;
            if (!travelPresentation.current.isCurrent() || travelRequestInFlight.current || getWorldPosition().traveling
                || !sameSector(getWorldPosition().sector, sector)) return;
            if (savedFinds.length >= MAX_PENDING_FINDS) {
                setActiveGather(savedFinds[0]);
                gameToast("Collect a saved find to make room for more exploration.", { kind: "info" });
                return;
            }
            const dailyTiles = exploreActionsToday(character, serverNow());
            if (dailyTiles >= 100) {
                alert("Daily exploration limit reached (100/100). Resets at midnight UTC.");
                return;
            }
            const depleted = sectorExploreRefusal(sector, loadSectorTerritory(sector).ownerVillage, character.village);
            if (depleted) {
                gameToast(depleted, { kind: "info" });
                return;
            }
            const biome = biomeForSector(sector);
            setSelectedVillageTerritory(null);
            setSelectedSector(sector);
            setCurrentBiome(biome);
            setCurrentWeather(weatherForSector(sector, biome));
            await resolveExplore(sector);
        } finally {
            exploreInFlight.current = false;
            setExplorePresentationInFlight(false);
        }
    }

    function focusDiscoverySector(sector: number) {
        // An older exploration receipt proves a reward, not a relocation.
        // Recover it without moving the player back to its recorded sector.
        if (getWorldPosition().traveling || travelRequestInFlight.current
            || !sameSector(getWorldPosition().sector, sector)) return;
        const discoveryBiome = biomeForSector(sector);
        setSelectedSector(sector);
        setCurrentBiome(discoveryBiome);
        setCurrentWeather(weatherForSector(sector, discoveryBiome));
    }

    async function finishResolvedExplore(
        explored: SettledExplore,
        interactive: boolean,
        reportFailure?: (message: string) => void,
    ): Promise<"recovered" | "blocked" | "retired"> {
        const notifyFailure = reportFailure ?? ((message: string) => { if (interactive) alert(message); });
        if (explored.outcome?.kind === "gather") {
            completeWorldRewardOperation(character.name, explored.operation.id);
            if (interactive) setActiveGather(explored.outcome.find);
            return "recovered";
        }
        if (explored.outcome?.kind === "chest") {
            let failure: string | undefined;
            const chestState = await settleDiscoveredChest(explored.operation, (message) => { failure = message; });
            if (chestState === "retryable") {
                notifyFailure(failure ?? "Your discovered chest could not be opened yet. Explore again or reopen the map to retry.");
            } else if (chestState === "terminal") {
                notifyFailure("That chest discovery expired without a payout and was safely cleared. Explore again to make a new attempt.");
            }
            return chestState === "settled" ? "recovered" : chestState === "terminal" ? "retired" : "blocked";
        }
        if (explored.outcome?.kind === "battle") {
            if (presentExploreAmbush(explored.operation.sector, explored.operation.id, explored.outcome.encounter)) return "recovered";
            notifyFailure("The combat host is unavailable. Reopen the map to resume this sealed encounter.");
            return "blocked";
        }
        completeWorldRewardOperation(character.name, explored.operation.id);
        if (interactive) {
            gameToast(`Sector ${explored.operation.sector} explored. +${Number(explored.reward?.ryo ?? 0)} ryo.`);
        }
        return "recovered";
    }

    async function continueWorldDiscovery(
        initial: PendingWorldRewardOperation,
        interactive = false,
        reportFailure?: (message: string) => void,
    ): Promise<"recovered" | "blocked" | "retired"> {
        const notifyFailure = reportFailure ?? ((message: string) => { if (interactive) alert(message); });
        let operation = initial;
        if (operation.discoveryStage === "dungeon") {
            try {
                const probe = await probeFreeDungeonServer(character.name, operation.sector, operation.id);
                if (!onVersionedCharacter(probe.character, probe._saveVersion)) return "blocked";
                if (probe.resolved) {
                    completeWorldRewardOperation(character.name, operation.id);
                    completeWorldRewardOperation(character.name, probe.requestId);
                    return "recovered";
                }
                if (probe.found && probe.token) {
                    const authoritativeId = probe.worldExploreRequestId ?? probe.requestId;
                    if (authoritativeId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
                    focusDiscoverySector(probe.sector);
                    const explored = await settleExplore(probe.sector, {
                        credit: "tile",
                        externalOutcomeProof: { kind: "dungeon", token: probe.token },
                        operationId: authoritativeId,
                    }, notifyFailure);
                    if (!explored) return "blocked";
                    onDungeonFound(probe.token);
                    completeWorldRewardOperation(character.name, explored.operation.id);
                    return "recovered";
                }
                if (probe.requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
                operation = beginWorldDiscoveryOperation(
                    character.name,
                    probe.sector,
                    "pet",
                    undefined,
                    probe.requestId,
                );
            } catch (error) {
                if (error instanceof DungeonProbeError && !error.retryable) {
                    completeWorldRewardOperation(character.name, operation.id);
                    notifyFailure(dungeonProbeFailureMessage(error));
                    return "retired";
                }
                notifyFailure(dungeonProbeFailureMessage(error));
                return "blocked";
            }
        }

        if (operation.discoveryStage === "pet") {
            const petEncounter = await startWildPetEncounter(character.name, operation.sector, operation.id);
            if (petEncounter.kind === "blocked") {
                if (petEncounter.pendingDungeon) {
                    let failure: string | undefined;
                    const recovered = await recoverPetBlockedByDungeon(operation, petEncounter.pendingDungeon, (message) => { failure = message; });
                    if (failure) notifyFailure(failure);
                    if (recovered) return "recovered";
                    if (!failure) notifyFailure("Your previous exploration could not be recovered yet. Try exploring again to resume it.");
                    return "blocked";
                }
                if (!petEncounter.retryable) completeWorldRewardOperation(character.name, operation.id);
                notifyFailure(wildPetEncounterFailureMessage(petEncounter));
                return petEncounter.retryable ? "blocked" : "retired";
            }
            if (petEncounter.kind === "resolved") {
                return (await recoverResolvedPetOperation(operation, petEncounter, notifyFailure)) ? "recovered" : "blocked";
            }
            if (petEncounter.kind === "hit") {
                const authoritativeId = petEncounter.worldExploreRequestId ?? petEncounter.requestId;
                if (authoritativeId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
                focusDiscoverySector(petEncounter.sector);
                const explored = await settleExplore(petEncounter.sector, {
                    credit: "tile",
                    externalOutcomeProof: { kind: "pet", token: petEncounter.token },
                    petEncounter: petEncounter.pet,
                    operationId: authoritativeId,
                }, notifyFailure);
                if (!explored) return "blocked";
                petEncounterToken.current = petEncounter.token;
                petEncounterExploreOperationId.current = explored.operation.id;
                setActivePetEncounter(petEncounter.pet);
                setPetVnDone(false);
                setPetVnPage(0);
                setPetVnLine(0);
                return "recovered";
            }
            if (petEncounter.requestId !== operation.id) completeWorldRewardOperation(character.name, operation.id);
            operation = beginResolvedWorldExplore(character.name, petEncounter.sector, undefined, petEncounter.requestId);
        }

        const explored = await settleExplore(operation.sector, {
            resolveOutcome: true,
            operationId: operation.id,
        }, notifyFailure);
        if (!explored) return "blocked";
        return finishResolvedExplore(explored, interactive, notifyFailure);
    }

    async function resolveExplore(sector: number) {
        // Park before the first discovery probe. The same id advances through
        // dungeon → pet → server-rolled tile outcome, so a lost miss or hit ACK
        // resumes the exact stage instead of spending another daily attempt.
        const operation = beginWorldDiscoveryOperation(
            character.name,
            sector,
            character.level >= hiddenDungeonVnEvent.levelReq ? "dungeon" : "pet",
        );
        await continueWorldDiscovery(operation, true);
    }
    async function huntSector(sector: number) {
        if (combatActive || isCombatActive() || requiresWandererChoice(wandererChoiceRef.current)) return;
        const isCurrent = captureSectorAction(sector);
        if (!isWildSector(sector)) {
            alert(`Hunting is only available in Sectors 1-${MAX_WILD_SECTOR}.`);
            return;
        }
        if (getWorldPosition().traveling || travelRequestInFlight.current
            || !sameSector(getWorldPosition().sector, sector)) return;

        const biome = biomeForSector(sector);
        setSelectedVillageTerritory(null);
        setSelectedSector(sector);
        setCurrentBiome(biome);
        setCurrentWeather(weatherForSector(sector, biome));
        const activeTrail = huntTrailForSector(sector);
        if (!activeTrail) {
            setHuntToast({
                id: Date.now(),
                kicker: "No active trail",
                text: `No accepted hunt trail is active in Sector ${sector}. Check the paw marker on the world map for your current lead.`,
            });
            return;
        }
        const activeHuntMission = activeTrail.mission;

        const huntAi = playableAis.find((ai) => ai.id === activeHuntMission.aiProfileId);
        if (!huntAi) {
            alert("Beast AI not found.");
            return;
        }

        // Reconcile the durable trail before showing a sign or launching combat.
        // This also recovers a pack decision after refresh/loss without trusting a
        // client quality roll or an old missionProgress render.
        const authoritative = await postWorldHunt({
            playerName: character.name,
            action: "state",
            missionId: activeHuntMission.id,
        });
        // An ambient encounter winning this read keeps the screen; the hunt lead remains retryable.
        if (combatActive || isCombatActive() || requiresWandererChoice(wandererChoiceRef.current)) return;
        if (!isCurrent()) return;
        if (!authoritative.ok || !authoritative.state) {
            // A successful state read can reconcile a stale accepted card by
            // clearing a same-day claimed contract. Apply that versioned save
            // just like the live-trail path so the cleared contract does not
            // linger in the character cache.
            if (authoritative.ok) {
                if (authoritative.character) {
                    if (!onVersionedCharacter(authoritative.character, authoritative._saveVersion)) return;
                } else if (onServerVersion?.(authoritative._saveVersion) === false) {
                    return;
                }
            }
            if (authoritative.acceptedMissionIds) setAcceptedMissionIds(authoritative.acceptedMissionIds);
            adoptHuntProgressMirror(activeHuntMission.id, authoritative.state, authoritative.missionProgress);
            if (authoritative.ok) {
                setAuthoritativeHuntStates((current) => {
                    const next = { ...current };
                    delete next[activeHuntMission.id];
                    return next;
                });
            }
            setHuntToast({
                id: Date.now(),
                kicker: authoritative.reason === "already-claimed-today" ? "Hunt already claimed" : "Trail unavailable",
                text: authoritative.reason === "already-claimed-today"
                    ? "This contract was already claimed today. The Guild refreshed your board; choose another hunt."
                    : authoritative.error ?? "The Guild no longer has an active trail for this contract.",
            });
            return;
        }
        if (authoritative.character) {
            if (!onVersionedCharacter(authoritative.character, authoritative._saveVersion)) return;
        } else if (onServerVersion?.(authoritative._saveVersion) === false) {
            return;
        }
        if (authoritative.acceptedMissionIds) setAcceptedMissionIds(authoritative.acceptedMissionIds);
        adoptHuntProgressMirror(activeHuntMission.id, authoritative.state, authoritative.missionProgress);
        const trailState = authoritative.state;
        setAuthoritativeHuntStates((current) => ({ ...current, [activeHuntMission.id]: trailState }));
        if (authoritative.migrated) {
            setHuntToast({
                id: Date.now(),
                kicker: "Trail recalibrated",
                text: `The Guild moved this older contract onto its verified ledger. Your fresh lead is in Sector ${trailState.sector}.`,
            });
        }
        if (trailState.claimable || trailState.targetDefeated) {
            setHuntToast({
                id: Date.now(),
                kicker: "Contract complete",
                text: `${huntAi.name} is already logged as defeated. Return to the Shinobi Outpost and turn in the contract.`,
            });
            return;
        }
        if (trailState.sector !== sector) {
            setHuntToast({
                id: Date.now(),
                kicker: "The lead moved",
                text: `The Guild's current trail is in Sector ${trailState.sector}. Follow the paw marker there.`,
            });
            return;
        }
        const reconciledTrail: ActiveHuntTrail = {
            mission: activeHuntMission,
            sector: trailState.sector,
            progress: trailState.progress,
            requiredTracks: trailState.requiredTracks,
        };
        if (trailState.packPending && !trailState.packSettled && trailState.decisionId) {
            launchHuntPackStage(activeHuntMission, huntAi, 0, sector, undefined, trailState.decisionId);
            return;
        }

        // Read the sign or confront the beast through its encounter card first.
        if (!huntReadyForFight(activeHuntMission, reconciledTrail.progress)) {
            setHuntEncounter({
                trail: reconciledTrail,
                ai: huntAi,
                sector,
                view: { kind: "track", sign: trailState.sign ?? huntSignFor(activeHuntMission, reconciledTrail.progress, playerSlug(character.name)) },
            });
            return;
        }
        setHuntEncounter({
            trail: reconciledTrail,
            ai: huntAi,
            sector,
            // The server owns the real opening and rebuilds it at combat start.
            // This neutral preview discloses no client-authoritative difficulty.
            view: { kind: "confront", opening: huntOpeningFor(0, huntAi.name) },
        });
    }

    /**
     * Commit one tracking decision. Quality moves first (it is what the choice
     * BOUGHT, and it must stick even when the pack then springs), then the ambush
     * roll, then the trail advance.
     */
    async function resolveHuntChoice(encounter: HuntEncounterState, choice: HuntChoice) {
        if (combatActive || isCombatActive() || requiresWandererChoice(wandererChoiceRef.current)) return;
        const { trail, ai, sector } = encounter;
        const isCurrent = captureSectorAction(sector);
        if (!isCurrent()) return;
        const mission = trail.mission;
        setHuntEncounter(null);

        const decision = await postWorldHunt({
            playerName: character.name,
            action: "choose",
            missionId: mission.id,
            sector,
            choiceId: choice.id,
        });
        if (combatActive || isCombatActive() || requiresWandererChoice(wandererChoiceRef.current)) return;
        if (!isCurrent()) return;
        if (!decision.ok) {
            alert(decision.error ?? "The trail could not be recorded. Try that sign again.");
            return;
        }
        if (decision.character && !onVersionedCharacter(decision.character, decision._saveVersion)) return;
        else if (!decision.character && onServerVersion?.(decision._saveVersion) === false) return;
        const nextProgress = decision.progress ?? trail.progress;
        setMissionProgress((current) => ({ ...current, [mission.id]: Math.max(current[mission.id] ?? 0, nextProgress) }));
        if (decision.state) setAuthoritativeHuntStates((current) => ({ ...current, [mission.id]: decision.state! }));

        // An idempotent choose retry may echo the original ambush after that pack
        // already settled. Only the authoritative live pending flag may relaunch it.
        if (decision.ambush && decision.decisionId && decision.state?.packPending && !decision.state.packSettled) {
            setHuntToast({
                id: Date.now(),
                kicker: "The pack breaks first",
                text: "Movement breaks through the scrub. The creatures on this trail have turned on you.",
            });
            launchHuntPackStage(mission, ai, 0, sector, undefined, decision.decisionId);
            return;
        }

        if (nextProgress <= trail.progress) {
            setHuntToast({
                id: Date.now(),
                kicker: "Trail lost",
                text: `You back out clean. ${ai.name} is still out there, and the sign has gone cold here.`,
            });
            return;
        }

        advanceHuntTrail({ ...trail, progress: nextProgress - 1 }, ai, sector, decision.nextSector);
    }

    /** Advance one track: server ping, local counter, toast, and the travel leg. */
    function advanceHuntTrail(trail: ActiveHuntTrail, ai: CreatorAi, sector: number, authoritativeNextSector?: number) {
        const mission = trail.mission;
        const requiredTracks = trail.requiredTracks;
        const nextProgress = Math.min(requiredTracks, trail.progress + 1);

        // Mirror the server-owned trail counter for immediate UI response.
        setMissionProgress((current) => ({
            ...current,
            [mission.id]: Math.max(nextProgress, current[mission.id] ?? 0),
        }));
        const nextSector = authoritativeNextSector ?? huntTrailSector(mission, nextProgress, playerSlug(character.name));
        const finalTrackFound = huntReadyForFight(mission, nextProgress);
        setHuntToast({
            id: Date.now(),
            kicker: finalTrackFound ? "The trail closes" : "Fresh tracks",
            text: finalTrackFound
                ? `${ai.name} circles back toward ${sectorRegionName(nextSector)}, Sector ${nextSector}. Follow the trail there to force the fight.`
                : `The sign cuts toward ${sectorRegionName(nextSector)}, Sector ${nextSector}. Trail ${nextProgress}/${Math.max(1, requiredTracks - 1)}.`,
        });
        if (nextSector !== sector) {
            travelToSector(nextSector);
        }
    }

    /** The contract target itself, opened according to the Hunt Quality earned. */
    function launchHuntBeastFight(encounter: HuntEncounterState) {
        if (combatActive || isCombatActive() || requiresWandererChoice(wandererChoiceRef.current)
            || !captureSectorAction(encounter.sector)()) return;
        const { trail, ai } = encounter;
        const mission = trail.mission;
        setHuntEncounter(null);
        // Only a sealed hunt-target win completes the contract; keep losses retryable.
        setMissionProgress((current) => ({
            ...current,
            [mission.id]: Math.max(trail.requiredTracks - 1, current[mission.id] ?? 0),
        }));

        launchWorldMapFight(
            { ...ai, image: ai.image || beastPortrait(ai.id) },
            encounter.sector,
            { kind: "hunt-target", sourceId: mission.id, sector: encounter.sector, stage: 0 },
        );
    }

    /**
     * Start a server-selected hunt formation, or resume a pre-upgrade chain.
     * The descriptor selects identity only; the server seals actors and waves.
     */
    function launchHuntPackStage(mission: CreatorMission, beast: CreatorAi, stage: number, sector: number, chainId?: string, decisionId?: string) {
        const member = stage === 0 ? { id: `hunt-pack-${mission.id}`, name: beast.name } : huntPackMember(mission, beast.name, stage);
        // Scaled to the player like the bandit gauntlet, and softer than the
        // contract target — these are outriders, not the beast on the poster.
        const pack = makeBuiltinAi(member.id, member.name, beast.icon, Math.max(1, character.level + stage), beast.village, [], 0, undefined, "bruiser");
        pack.image = beast.image || beastPortrait(beast.id);
        launchWorldMapFight(
            pack,
            sector,
            { kind: "hunt-pack", sourceId: mission.id, sector, stage, ...(chainId ? { chainId } : {}), ...(decisionId ? { decisionId } : {}) },
        );
    }
    function selectedSectorCombatEnvironment() {
        const sector = selectedSector;
        if (sector == null || !sameSector(currentSector, sector)) return null;
        const biome = biomeForSector(sector);
        return { sector, biome, weather: weatherForSector(sector, biome) };
    }

    function focusSectorCombat(sector: number, biome: Biome, weather: WeatherType) {
        if (getWorldPosition().traveling || travelRequestInFlight.current
            || !sameSector(getWorldPosition().sector, sector)) return;
        setCurrentSector(sector);
        setCurrentBiome(biome);
        setCurrentWeather(weather);
    }

    async function handleSelectedSectorVillageWarRaid() {
        const environment = selectedSectorCombatEnvironment();
        if (!environment || !capabilityAdmissionAllowed(mutationAvailability("villageWar"))) return;
        const createScope = capturePvpCreateScope(character.name);
        if (!createScope.isCurrent()) return;
        const { sector, biome, weather } = environment;
        const guard = sectorEnemyGuards[0];
        if (guard) {
            const guardCharacter = await fetchSavedPlayerCharacter(guard.name);
            if (!createScope.isCurrent()) return;
            if (!capabilityAdmissionAllowed(mutationAvailability("villageWar"))) return;
            if (guardCharacter) {
                await startPvpRaid(guardCharacter, sector, biome, weather, createScope);
                return;
            }
            await launchAiGuardRaid(pickGuardAi(guard.level, guard.defenseBonusPercent ?? 0), guard.level, sector, () => {
                focusSectorCombat(sector, biome, weather);
            });
            return;
        }
        await launchAiGuardRaid(pickGuardAi(character.level), character.level, sector, () => {
            focusSectorCombat(sector, biome, weather);
        });
    }

    function handleSelectedSectorControlledRaid() {
        const environment = selectedSectorCombatEnvironment();
        if (!environment || !capabilityAdmissionAllowed(mutationAvailability("villageWar"))) return;
        const { sector, biome, weather } = environment;
        void launchAiGuardRaid(pickGuardAi(character.level), character.level, sector, () => {
            focusSectorCombat(sector, biome, weather);
        });
    }

    function handleSelectedSectorPlayerAttack(player: PlayerRecord) {
        const environment = selectedSectorCombatEnvironment();
        if (!environment) return;
        const stillHere = captureSectorAction(environment.sector);
        if (!stillHere()) throw new Error("Return to the sector before attacking.");
        const engagement = sectorEngagementFor({
            contest: sectorWarContest, sector: environment.sector,
            myVillage: character.village, targetVillage: player.village, now: serverNow(),
        });
        if (engagement.kind === "contest") {
            if (!capabilityAdmissionAllowed(mutationAvailability("villageWar"))) throw new Error("War battles are temporarily paused.");
            return engageOpenSectorBattle(engagement.winCondition, character.name, engagement.contestId, player.name)
                .then(battle => { if (stillHere()) setScreen(beginOpenSectorBattle(battle, "worldMap")); });
        }
        focusSectorCombat(environment.sector, environment.biome, environment.weather);
        // sectorAttackPlayer owns routing and only navigates after its sealed PvP
        // session request succeeds.
        preloadScreen("pvpBattle");
        return sectorAttackPlayer(player);
    }

    // Opening the public table and attacking a ready garrison are separate actions.
    function handleOpenSectorContest(garrison = false) {
        if (!selectedSectorCombatEnvironment() || !capabilityAdmissionAllowed(mutationAvailability("villageWar"))) return;
        if (selectedSector == null || !sectorWarContest || garrisonAttack.busy) return;
        if (garrison) return void garrisonAttack.attack(sectorWarContest, captureSectorAction(selectedSector));
        const screen = beginSectorContest(sectorContestEntryFor(sectorWarContest, selectedSector, character.village, serverNow()), "worldMap");
        if (screen) setScreen(screen);
    }

    function handleSelectedSectorSleeperAttack(player: PlayerRecord) {
        if (selectedSector != null && sameSector(currentSector, selectedSector)) return attackSleeper(player);
    }

    function handleOpenSectorSigns() {
        openSectorTraces({ view: "signs" });
    }

    function handleOpenSectorShrine() {
        openSectorTraces({ view: "shrine" });
    }

    function handleExploreSelectedSector() {
        if (selectedSector != null && sameSector(currentSector, selectedSector)) void exploreSector(selectedSector);
    }

    // Picked clean is a signpost, not a wall. The pool is shared and per-sector,
    // so a drained one always means a fuller one nearby; this walks the road graph
    // for the closest and hands the player back to the overview, where the pool
    // tiers it just named are drawn on the markers.
    async function handleClaimContract() {
        if (selectedSector == null || !sameSector(currentSector, selectedSector) || contractBusy) return;
        setContractBusy(true);
        // The server recomputes the bounty from the sealed sector and day and
        // pays from that, so the only thing to do with the answer is adopt the
        // total it reports back — never add the amount locally.
        const result = await claimSectorContract(character.name, selectedSector);
        setContractBusy(false);
        bumpSectorContractRevision();
        if (result.ok === false) {
            setTravelToast({ id: Date.now(), kicker: "Contract", text: result.message });
            return;
        }
        if (onServerVersion?.(result.saveVersion) !== false) {
            updateCharacter((prev) => (prev && prev.name === character.name ? { ...prev, ryo: result.totalRyo } : prev));
        }
        setTravelToast({ id: Date.now(), kicker: "Contract settled", text: `The posting pays ${result.ryo.toLocaleString()} ryo.` });
    }

    function handleFindRicherGround() {
        if (selectedSector == null) return;
        const richer = richerSectorsNear(selectedSector, character.village, sectorOwnerVillage);
        setSelectedSector(null);
        setTravelToast({
            id: Date.now(),
            kicker: richer.length ? "Richer ground" : "Picked clean",
            text: richer.length
                ? `Still rich nearby: ${richer.map((entry) => `${sectorName(entry.sector) ?? `Sector ${entry.sector}`} (${entry.hops} ${entry.hops === 1 ? "road" : "roads"} out)`).join(", ")}.`
                : "Every road out of here has been worked over today. The pools refill at midnight UTC.",
        });
    }

    function handleHuntSelectedSector() {
        if (selectedSector != null && sameSector(currentSector, selectedSector)) void huntSector(selectedSector);
    }

    function triggerCreatorEvent(event: CreatorEvent) {
        if (character.level < event.levelReq) return alert("Requires level " + event.levelReq + ".");
        const sector = playableFieldObjectiveSector(event.targetSector ?? currentSector);
        runWhenSectorConfirmed(sector, () => {
            if (event.eventKind === "visualNovel") {
                setCreatorEventPage(0);
                setCreatorEventLine(0);
                setSelectedCreatorEvent(event);
                return;
            }
            // Creator events pay nothing: ryo, stamina and currencies are
            // server-owned and api/events/_claim.ts pays only the Aura Sphere,
            // so a local credit here was dropped on the next save.
            alert(event.name + "\n\n" + event.dialogue.join("\n"));
        });
    }
    function completeCreatorEvent(event: CreatorEvent) {
        if (event.id.startsWith(FIELD_STORY_PREFIX)) { setSelectedCreatorEvent(null); return; }
        // A roaming giver's scene can end here as well as through onCancel (a
        // decline choice plays its goodbye and then completes), so both close paths
        // run the accept check. No-op for every other event id.
        noteGiverVnClosed(event.id);
        // Story road events pay nothing here — the choice was the payoff and it
        // was reported at choice time. Just close the scene.
        if (event.id.startsWith(ROAD_WANDERER_PREFIX)) { setSelectedCreatorEvent(null); return; }
        if (isStoryReckoningId(event.id)) {
            setSelectedCreatorEvent(null);
            if (isStoryReckoningReturnEventId(event.id)) {
                const arc = storyReckoningForEventId(event.id);
                if (arc) void handleStoryReckoningTurnIn(arc);
            }
            return;
        }
        // Rift VNs (giver report / at-the-rift): accept + descend are handled in
        // onChoice; completing the scene just closes it.
        if (event.id.startsWith(RIFT_GIVER_PREFIX) || isRiftDescentEventId(event.id)) { setSelectedCreatorEvent(null); return; }
        // The codex pays no ryo/stamina (all three rewards are 0), so the generic
        // tail below would end this scene on an alert saying nothing was gained.
        // The cards ARE the payoff — close the scene and let them open.
        if (event.id === SCRIBE_WANDERER_ID) { setSelectedCreatorEvent(null); closeCodexScene(); return; }
        // No local credit: the server pays creator events nothing (see above).
        setSelectedCreatorEvent(null);
    }
    function launchCreatorEventFight(event: CreatorEvent, battle?: EventEncounterBattle) {
        const sector = playableFieldObjectiveSector(event.targetSector ?? getWorldPosition().sector);
        if (!captureSectorAction(sector)()) return;
        const opponent = creatorEventPracticeOpponent(event.aiProfileId, battle?.aiProfileId, character.level);
        setCurrentBiome(event.biome);
        setCurrentWeather(weatherForBiome(event.biome));
        const launched = requestAiFight({
            opponentId: opponent.id,
            opponentLevel: Math.max(1, event.levelReq || character.level),
            // Published creator-event battles do not yet have a sealed event
            // receipt tying combat to the separate VN completion reward. Keep
            // the canonical Solo-PvE combat preview non-paying until they do.
            battleKind: "practice",
            sector,
            returnScreen: "worldMap",
        });
        if (launched) setSelectedCreatorEvent(null);
        else alert("The practice battle could not open. Your event remains open.");
    }
    if (activePetEncounter && !petVnDone) {
        const petActorImage = petCardImage(activePetEncounter, sharedImages);
        const cinematicPetEvent = petEncounterAt(buildPetEncounterVn(canonicalNarrativeEvent(defaultPetEncounterVn, petEncounterVn, ['pet-encounter']), activePetEncounter, petActorImage), petVnPage, petVnLine);
        return (
            <TriggeredVisualNovel
                event={cinematicPetEvent}
                character={character}
                pageIndex={petVnPage}
                lineIndex={petVnLine}
                setPageIndex={setPetVnPage}
                setLineIndex={setPetVnLine}
                onCancel={() => setPetVnDone(true)}
                onComplete={() => setPetVnDone(true)}
                onBattle={() => setPetVnDone(true)}
                sharedImages={sharedImages}
            />
        );
    }

    if (activePetEncounter && petVnDone) {
        return <Suspense fallback={<p role="status">Preparing encounter…</p>}><WildPetBinding
            character={character}
            token={petEncounterToken.current}
            pet={activePetEncounter} land={biomeForWorldSector(selectedSector ?? currentSector)}
            sharedImages={sharedImages}
            onVersionedCharacter={onVersionedCharacter}
            onResolved={() => {
                const operationId = petEncounterExploreOperationId.current;
                if (operationId) completeWorldRewardOperation(character.name, operationId);
                petEncounterExploreOperationId.current = "";
                petEncounterToken.current = "";
                // A tracker trail ends with its pet, caught or not.
                if (petEncounterTrailId.current) void abandonTrackerTrail(undefined, true);
                petEncounterTrailId.current = "";
                setActivePetEncounter(null);
            }}
        /></Suspense>;
    }
    if (legacyAvailable && sageVnEvent) {
        // The Wandering Sage's introduction. Completing it opens the offer
        // sheet (SageOfferModal) where the permanent choice actually happens.
        return <TriggeredVisualNovel event={sageVnEvent} character={character} pageIndex={sageVnPage} lineIndex={sageVnLine} setPageIndex={setSageVnPage} setLineIndex={setSageVnLine} onCancel={() => setSageVnEvent(null)} onComplete={() => { setSageVnEvent(null); setSageChoiceOpen(true); }} onBattle={() => { /* the Sage never fights */ }} sharedImages={sharedImages} />;
    }
    if (fieldScene) {
        return <StoryFieldScene key={`${fieldScene.questId}:${fieldScene.pointId}:${fieldScene.review ? 'review' : 'play'}`}
            {...fieldScene} character={character} biome={biomeForWorldSector(selectedSector ?? currentSector)}
            sharedImages={sharedImages} onCharacter={onVersionedCharacter} onClose={() => setFieldScene(null)} />;
    }
    if (selectedCreatorEvent) {
        return (
            <TriggeredVisualNovel
                event={selectedCreatorEvent}
                character={character}
                pageIndex={creatorEventPage}
                lineIndex={creatorEventLine}
                setPageIndex={setCreatorEventPage}
                setLineIndex={setCreatorEventLine}
                onCancel={() => { noteGiverVnClosed(selectedCreatorEvent.id); if (selectedCreatorEvent.id === SCRIBE_WANDERER_ID) closeCodexScene(); setSelectedCreatorEvent(null); }}
                onComplete={() => completeCreatorEvent(selectedCreatorEvent)}
                onBattle={launchCreatorEventFight}
                onChoice={(c, receipt) => {
                    const ev = selectedCreatorEvent;
                    if (!ev) return;
                    if (c.trait === STORY_RECKONING_ACCEPT_TRAIT) {
                        const arc = storyReckoningForEventId(ev.id);
                        if (arc) void handleStoryReckoningAccept(arc);
                        return;
                    }
                    if (c.trait === RIFT_ACCEPT_MARKER) {
                        const rift = riftBySynthId(ev.id);
                        const presentation = travelPresentation.current;
                        giverAcceptedRef.current = ev.id; // taken, not turned down
                        setSelectedCreatorEvent(null);
                        if (rift) void acceptRift(character.name, rift.id).then((resp) => {
                            if (!presentation.isCurrent()) return;
                            if (resp.ok && resp.activeRiftQuest) {
                                if (onServerVersion?.(resp._saveVersion) === false) return;
                                updateCharacter(prev => prev ? ({ ...prev, activeRiftQuest: resp.activeRiftQuest }) : prev);
                                const sealedSector = resp.activeRiftQuest.targetSector;
                                if (Number.isInteger(sealedSector)) {
                                    // Open the destination through confirmed travel so presence,
                                    // the arrival tile and the visible board agree on where we are.
                                    triggerTravelPoint(playableFieldObjectiveSector(sealedSector));
                                    const previewSector = riftTargetSector(character.name, rift.id);
                                    if (sealedSector !== previewSector) {
                                        setTravelToast({
                                            id: Date.now(),
                                            kicker: "Rift location corrected",
                                            text: `The rift is in ${sectorPhrase(sealedSector)}. The map and quest journal now point there.`,
                                        });
                                    }
                                }
                            } else {
                                setTimeout(() => alert(resp.reason === "busy" ? "Finish the rift you already carry first." : resp.reason === "cooldown" ? "The energy has not gathered again yet. Come back later." : resp.reason === "daily-cap" ? "You've claimed today's rift rewards. New rifts open at midnight UTC." : "The rift could not be marked. Try again in a moment."), 40);
                            }
                        });
                        return;
                    }
                    if (c.trait === SCRIBE_ACCEPT_MARKER) {
                        // Inert today — the scribe is exempt from the decline cooldown, so
                        // noteGiverVnClosed ignores her either way. Kept so the stamp is
                        // already right if she is ever brought back under that rule.
                        giverAcceptedRef.current = ev.id;
                        // Arm the pack cinematic for when this scene closes, and
                        // read the collection BEFORE the grant lands so the NEW
                        // badges are honest.
                        codexSceneClosedRef.current = false;
                        pendingCodexRevealRef.current = null;
                        // The RAW count, not lib/chronicle-duel's ownedChronicleCounts: that one
                        // applies the permanent starter floor, so it would report the whole
                        // teaching set as already owned and every card in Ihara's hand-off
                        // would lose its NEW badge. The ids are captured now, before the grant.
                        const tileCardsBeforeCodex = character.tileCards ?? [];
                        const ownedBeforeCodexLoad = import("../../../shared/chronicle-duel")
                            .then(m => m.countChronicleCards(tileCardsBeforeCodex))
                            // A failed chunk load only costs the NEW badges, never the grant.
                            .catch(() => new Map<string, number>());
                        // Leave the scene up so Ihara's send-off conclusion plays
                        // (closing here would eat the beat — see the rift-abandon
                        // note below). The server grant is idempotent: it tops the
                        // collection up to the same starter floor the first duel
                        // would grant anyway, then latches starterCardsClaimed.
                        void claimTravelersCodex(character.name).then(async (resp) => {
                            if (resp.ok) {
                                // Adopt the mutation version before the local
                                // mirror changes so an autosave cannot echo the
                                // pre-claim base and self-conflict with Ihara's
                                // authoritative codex write.
                                onServerVersion?.(resp._saveVersion);
                                updateCharacter(prev => prev ? ({
                                    ...prev,
                                    ...(resp.tileCards ? { tileCards: resp.tileCards } : {}),
                                    starterCardsClaimed: true,
                                }) : prev);
                                const granted = resp.granted ?? [];
                                const faces = codexRevealCards(granted);
                                if (faces.length > 0) {
                                    const ownedBeforeCodex = await ownedBeforeCodexLoad;
                                    const reveal = { nonce: makeId(), cards: faces, ownedBefore: ownedBeforeCodex, grantedCount: granted.length };
                                    if (codexSceneClosedRef.current) setCodexReveal(reveal);
                                    else pendingCodexRevealRef.current = reveal;
                                }
                                const recordedDeeds = resp.progressionGranted?.length ?? 0;
                                if (recordedDeeds > 0) {
                                    setTravelToast({
                                        id: Date.now(),
                                        kicker: "LIVING CHRONICLE",
                                        text: `Ihara found ${recordedDeeds === 1 ? "one earlier deed" : `${recordedDeeds} earlier deeds`} in the road's surviving accounts and pressed ${recordedDeeds === 1 ? "its record" : "their records"} into your new codex.`,
                                    });
                                }
                            } else if (resp.reason === "already-claimed") {
                                // Self-heal a stale local mirror; the scribe retires.
                                updateCharacter(prev => prev ? ({ ...prev, starterCardsClaimed: true }) : prev);
                            } else {
                                setTimeout(() => alert(resp.reason === "level"
                                    ? "Ihara squints at you. \"A little more road experience first. Come back to the Record House at level " + SCRIBE_MIN_LEVEL + ".\""
                                    : "The codex couldn't be claimed. Find Ihara again in a moment."), 40);
                            }
                        });
                        return;
                    }
                    if (c.trait === RIFT_DESCEND_MARKER) {
                        const rift = riftByDescentEventId(ev.id);
                        setSelectedCreatorEvent(null);
                        if (rift) onDescendRift?.(rift);
                        return;
                    }
                    if (c.trait === RIFT_ABANDON_MARKER) {
                        // Closing the scene here would unmount the VN in this same
                        // batch and throw away the choice's conclusion beat. Drop the
                        // quest now and leave the scene up: the VN plays the goodbye
                        // and ends itself through onComplete, like the sibling
                        // "step back" choice that carries no marker.
                        void abandonRift(character.name);
                        updateCharacter(prev => prev ? ({ ...prev, activeRiftQuest: null }) : prev);
                        return;
                    }
                    const t = c.trait;
                    if (t) {
                        // A road beat with a trait IS resolved — nextRoadEvent moves
                        // on — so it must not also read as "turned down" when the
                        // conclusion finishes and the scene completes.
                        giverAcceptedRef.current = ev.id;
                        updateCharacter(prev => {
                            if (!prev) return prev;
                            if (!ev.id.startsWith(ROAD_WANDERER_PREFIX)) return addStoryTrait(prev, t);
                            // Queues the server report; lib/use-story-delivery
                            // sends it (with retries), so no direct post here.
                            return applyRoadEventChoice(prev, ev.id, t, receipt);
                        });
                    }
                }}
                sharedImages={sharedImages}
            />
        );
    }
    if (activeChest && !chestVnDone) {
        const biome = biomeForSector(selectedSector ?? 40);
        const cinematicChestEvent: CreatorEvent = { ...canonicalNarrativeEvent(defaultAncientChestVn, ancientChestVn, ['ancient-chest']), biome };
        return (
            <TriggeredVisualNovel
                event={cinematicChestEvent}
                character={character}
                pageIndex={chestVnPage}
                lineIndex={chestVnLine}
                setPageIndex={setChestVnPage}
                setLineIndex={setChestVnLine}
                onCancel={() => setChestVnDone(true)}
                onComplete={() => setChestVnDone(true)}
                onBattle={() => setChestVnDone(true)}
                sharedImages={sharedImages}
            />
        );
    }

    if (activeChest && chestVnDone) {
        const allCards = getAllTileCards([]);
        const lootItem = activeChest.itemId ? starterItems.find((i) => i.id === activeChest.itemId) : null;
        const lootCard = activeChest.cardId ? allCards.find((c) => c.id === activeChest.cardId) : null;
        const rewardPrefix = activeChest.replayed ? "" : "+";
        const rewards: { icon: ReactNode; label: string; sub: string }[] = [];
        if (activeChest.ryo) rewards.push({ icon: <GameIcon name="ryo" size={22} />, label: `${rewardPrefix}${activeChest.ryo} Ryo`, sub: "Ancient gold" });
        if (lootItem) rewards.push({ icon: <GameIcon name="bag" size={22} />, label: lootItem.name, sub: activeChest.duplicateSaleRyo ? `Already owned: sold for ${activeChest.duplicateSaleRyo} Ryo, counted above` : itemRevealSub(lootItem) });
        if (lootCard) rewards.push({ icon: <GiCardPickup size={22} />, label: `${lootCard.name}${activeChest.chroniclePoints ? ` (duplicate: ${rewardPrefix}${activeChest.chroniclePoints} Chronicle Points)` : ""}`, sub: `${lootCard.rarity.charAt(0).toUpperCase() + lootCard.rarity.slice(1)} · ${lootCard.element}` });
        if (activeChest.fateShards) rewards.push({ icon: <GameIcon name="shard" size={22} />, label: `${rewardPrefix}${activeChest.fateShards} Fate Shard${activeChest.fateShards === 1 ? "" : "s"}`, sub: "Premium currency" });
        if (activeChest.boneCharms) rewards.push({ icon: <GameIcon name="bone" size={22} />, label: `${rewardPrefix}1 Bone Charm`, sub: "Awakening Stone material" });
        if (activeChest.auraStones) rewards.push({ icon: <GameIcon name="crystal" size={22} />, label: `${rewardPrefix}1 Aura Stone`, sub: "Awakening Stone material" });
        if (activeChest.auraDust) rewards.push({ icon: <GameIcon name="sparkle" size={22} />, label: `${rewardPrefix}${activeChest.auraDust} Aura Dust`, sub: "Feeds the Aura Sphere" });

        return <AncientChestRewards replayed={Boolean(activeChest.replayed)} rewards={rewards} onContinue={() => claimChest()} />;
    }

    if (isTraveling) {
        // The countdown owns its own ticker (see TravelingOverlay) — App wakes
        // once at arrival, so a clock read during this render would never tick.
        return <TravelingOverlay arrivalAt={travelingUntil} />;
    }

    // Both mutually exclusive map branches use the same portaled hunt card.
    const huntEncounterCard = huntEncounter && !combatActive && !isCombatActive() && (
        <HuntEncounterCard
            view={huntEncounter.view}
            beastName={huntEncounter.ai.name}
            beastRank={huntEncounter.trail.mission.rank}
            portrait={huntEncounter.ai.image || beastPortrait(huntEncounter.ai.id)}
            sector={huntEncounter.sector}
            regionName={sectorRegionName(huntEncounter.sector)}
            trailStep={Math.min(huntEncounter.trail.progress + 1, Math.max(1, huntEncounter.trail.requiredTracks - 1))}
            trailTotal={Math.max(1, huntEncounter.trail.requiredTracks - 1)}
            description={huntEncounter.trail.mission.description}
            onChoose={(choice) => resolveHuntChoice(huntEncounter, choice)}
            onEngage={() => launchHuntBeastFight(huntEncounter)}
            onClose={() => setHuntEncounter(null)}
        />
    );

    if (activeGather) return <GatheringFind key={activeGather.id} find={activeGather} character={character}
        sharedImages={sharedImages} onCharacter={onVersionedCharacter} onClose={() => setActiveGather(null)} />;

    const villageRaidDialog = (() => {
        const loc = selectedVillageTerritory;
        if (!loc || !sameSector(currentSector, villageOutskirtsSector(loc.name)) || selectedSector !== currentSector) return null;
        const raidSector = villageOutskirtsSector(loc.name);
        const biome = biomeForSector(raidSector);
        const weather = weatherForSector(raidSector, biome);
        const villageRaidMissionActive = builtinFetchMissions.some((mission) =>
            acceptedMissionIds.includes(mission.id) && missionRaidRequirement(mission) > 0,
        );
        const close = () => setSelectedVillageTerritory(null);
        return (
            <Modal open onClose={close} title={`${loc.name} defenses`} size="md" className="village-gate-card" village={loc.name}>
                <div className="village-gate-dialog">
                    <div className="village-gate-view">
                        <img src={sectorFloorImage(raidSector)} alt={`The walled settlement of ${loc.name}`} onError={e => recoverBoardImage(e.currentTarget)} />
                        <p className="territory-hostile-tag"><GameArtIcon kind="warning" size={17} /> Hostile Territory</p>
                    </div>
                        <div className="territory-guard-section">
                            <h4>Village Raid</h4>
                            <p className="territory-raid-guidance">Only members may pass the gate. Challenge the defenses from here or trade at the public counter.</p>
                            <p>Available player guards defend in PvP. Otherwise, you fight the village’s AI garrison.</p>
                            <p>{villageRaidMissionActive ? "Wins here count toward raid objectives on your accepted field missions." : "Accept a field mission with raid objectives to have victories here count toward it."}</p>
                            {territoryGuards.length > 0 ? (
                                <>
                                    <p className="territory-guard-label"><GameArtIcon kind="roleDefender" size={17} /> Village Guard</p>
                                    {territoryGuards.map(g => (
                                        <p key={g.name} className="territory-guard-name">
                                            {g.name} <span className="territory-guard-lvl">Lv.{g.level}</span>{g.defenseBonusPercent ? <span className="territory-guard-lvl"> DEF +{g.defenseBonusPercent.toFixed(1)}%</span> : null}
                                        </p>
                                    ))}
                                    <button
                                        className="territory-raid-btn"
                                        onClick={() => {
                                            if (!requireServerSettlement("pvpSession")) return;
                                            runWhenSectorConfirmed(raidSector, () => { if (guardRaidInFlight.current) return; guardRaidInFlight.current = true; void (async () => {
                                            const guard = territoryGuards[0];
                                            const createScope = capturePvpCreateScope(character.name);
                                            setCurrentSector(raidSector);
                                            setCurrentBiome(biome);
                                            setCurrentWeather(weather);

                                            // The server names a guard only when this raider can really
                                            // fight them. A roster name alone is not enough to start a duel.
                                            const post = await askVillageGuardPost({ attackerCharacter: character, village: loc.name, guardName: guard.name });
                                            if (!createScope.isCurrent()) return;
                                            if (post.kind === "refused") return void alert(post.message);
                                            const guardChar = post.kind === "duel" ? post.guard as Character : null;

                                            if (guardChar) {
                                                // Embed jutsu so server can resolve moves
                                                const { captureOwnSaveRead } = await loadOwnSaveRead();
                                                if (!createScope.isCurrent()) return;
                                                const selfReadAnchor = captureOwnSaveRead(character);
                                                const [selfSave, guardSave] = await Promise.all([
                                                    fetchPlayerCombatSave(character.name),
                                                    fetchPlayerCombatSave(guardChar.name),
                                                ]);
                                                if (!createScope.isCurrent()) return;
                                                if (selfSave && await onOwnSaveRead(selfReadAnchor, selfSave.character, selfSave._saveVersion) === "foreign") return;
                                                if (!createScope.isCurrent()) return;
                                                const selfChar = selfSave?.character ?? character;
                                                const selfBloodlines = selfSave?.savedBloodlines?.length ? selfSave.savedBloodlines : savedBloodlines;
                                                const selfCreatorJutsus = selfSave?.creatorJutsus?.length ? [...wmCreatorJutsus, ...selfSave.creatorJutsus] : wmCreatorJutsus;
                                                const p1j = getPvpJutsuLoadout(selfBloodlines, selfCreatorJutsus, selfChar);
                                                const guardSessionChar = guardSave?.character ?? guardChar;
                                                const guardBloodlines = guardSave?.savedBloodlines?.length ? guardSave.savedBloodlines : savedBloodlines;
                                                const guardCreatorJutsus = guardSave?.creatorJutsus?.length ? [...wmCreatorJutsus, ...guardSave.creatorJutsus] : wmCreatorJutsus;
                                                const p2j = getPvpJutsuLoadout(guardBloodlines, guardCreatorJutsus, guardSessionChar);
                                                const createBody = stringifyPvpSessionPayload({ useCurrentVitals: true, requireWorldCoLocation: true, baseRewards: true, rewardSector: raidSector, ...pvpSessionEnvironment(false, biome, weatherEffects[weather]?.positiveElement, weatherEffects[weather]?.negativeElement), p1Character: { ...selfChar, jutsu: p1j, pvpItems: getPvpItemLoadout(selfChar, getAllItems(wmCreatorItems)), bloodlineMult: getBloodlineMultiplier(selfChar, selfBloodlines), armorFactor: getCharacterArmorFactor(selfChar, getAllItems(wmCreatorItems)), armorRawDR: getCharacterArmorRawDR(selfChar, getAllItems(wmCreatorItems)), itemDamagePct: getEquippedItemBonus(selfChar, getAllItems(wmCreatorItems), "damagePercent") }, p2Character: { ...guardSessionChar, jutsu: p2j, pvpItems: getPvpItemLoadout(guardSessionChar, getAllItems(wmCreatorItems)), bloodlineMult: getBloodlineMultiplier(guardSessionChar, guardBloodlines), armorFactor: getCharacterArmorFactor(guardSessionChar, getAllItems(wmCreatorItems)), armorRawDR: getCharacterArmorRawDR(guardSessionChar, getAllItems(wmCreatorItems)), itemDamagePct: getEquippedItemBonus(guardSessionChar, getAllItems(wmCreatorItems), "damagePercent") } });
                                                setPvpBattleId(pvpStableBattleIdFromRequestBody(createBody));
                                                setPvpRole("p1");
                                                setPvpBattleContext({ mode: "standard", sectorAttack: true, raidKind: "raidPlayer", sector: raidSector });
                                                const createResult = await createPvpSessionWithRecovery(fetch, character.name, createBody, createScope);
                                                if (!createScope.isCurrent()) return;
                                                if (createResult.kind === "recovered") return void installPendingPvp(createResult.pending);
                                                if (createResult.kind === "rejected") {
                                                    setPvpBattleId("");
                                                    setRaidBattleKind("none");
                                                    alert(createResult.error);
                                                    return;
                                                }
                                                const battleId = createResult.battleId;
                                                setPvpBattleId(battleId);
                                                if (createResult.kind === "ambiguous") {
                                                    setScreen("pvpBattle");
                                                    alert("The guard battle response was interrupted. Reconnecting to your battle…");
                                                    return;
                                                }
                                                try {
                                                    await confirmSectorBattleRegistration(character.name, raidSector, battleId, createScope);
                                                } catch (error) {
                                                    if (!createScope.isCurrent()) return;
                                                    alert(error instanceof Error ? error.message : "The guard battle is still registering. Retry the same challenge.");
                                                    return;
                                                }
                                                if (!createScope.isCurrent()) return;
                                                setPvpSeedSession(createResult.session);
                                                setScreen("pvpBattle");
                                                fetch('/api/village-guard/challenge', {
                                                    method: 'POST',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({ attackerCharacter: character, village: loc.name, battleId, guardName: guardSessionChar.name }),
                                                    signal: createScope.signal,
                                                }).then((response) => {
                                                    if (!response.ok && createScope.isCurrent()) alert(`The battle is live, but ${guardSessionChar.name} could not be notified yet.`);
                                                }).catch(() => {});
                                                return;
                                            }

                                            // No guard can reach this sector, so the garrison answers.
                                            await launchAiGuardRaid(pickGuardAi(guard.level, guard.defenseBonusPercent ?? 0), guard.level, raidSector);
                                            })().finally(() => { guardRaidInFlight.current = false; }); });
                                        }}
                                    >
                                        <GameArtIcon kind="roleDefender" size={17} /> Raid Village Guard
                                    </button>
                                </>
                            ) : (
                                <>
                                    <p className="territory-guard-label">No Active Player Guard</p>
                                    <button onClick={() => runWhenSectorConfirmed(raidSector, () => {
                                        launchAiGuardRaid(pickGuardAi(character.level), character.level, raidSector, () => {
                                            setCurrentSector(raidSector);
                                            setCurrentBiome(biome);
                                            setCurrentWeather(weather);
                                        });
                                    })}>
                                        Raid village garrison
                                    </button>
                                </>
                            )}
                        </div>

                    <button onClick={() => {
                        const entrance = sectorFloorLayout(raidSector)?.village;
                        if (!entrance) return;
                        close();
                        openBuildingCounter({ buildingId: `village-${raidSector}`, entrance: { sector: raidSector, tile: entrance.approach }, restriction: "The public gate counter receives travelers from every village. Entry beyond the gate is for village members." });
                    }}>Visit the public gate counter</button>
                    <button onClick={close}>Return to outskirts</button>
                </div>
            </Modal>
        );
    })();

    function directions(close?: () => void) {
        return <FindPeople contacts={contacts} current={currentSector}
            travel={sector => {
                // The walker ignores input while the contact sheet owns focus.
                const stillHere = captureSectorAction(getWorldPosition().sector);
                close?.();
                requestAnimationFrame(() => { if (stillHere()) triggerTravelPoint(sector); });
            }}
            engage={w => {
                if (close) { close(); handleWandererEngage(w); }
                else travelToSector(currentSector, () => { atlasTopic.current = w.id; });
            }}
            errand={character.activeWandererQuest ? { character, origin: currentSector && roadExitsForSector(currentSector).length ? currentSector : villageOutskirtsSector(character.village) } : undefined}
            errands={[
                ...(character.activeWandererFavor && character.activeWandererFavor.expiresAt >= contactTime ? [{ name: "Road Courier", sector: playableFieldObjectiveSector(character.activeWandererFavor.targetSector), topic: "Deliver the package" }] : []),
                ...(activeTrackerTrail && trackerTrailTarget != null ? [{ name: activeTrackerTrail.giver, sector: trackerTrailTarget, topic: "Follow the trail" }] : []),
            ]} />;
    }

    if (selectedSector && selectedSector !== FESTIVAL_SECTOR) {
        const biome = biomeForSector(selectedSector);
        const sectorWeather = weatherForSector(selectedSector, biome);
        const territory = loadSectorTerritory(selectedSector);
        const villageWar = villageWarViewOpen
            ? activeVillageWarsFor(character.village).find(war => war.warGroundSector === selectedSector)
            : undefined;
        const villageWarEnemy = villageWar?.villages.find(village => village !== character.village);
        const sectorPlayers = selectedSectorRoster();
        const sleepingHere = sectorPlayers.filter(player => player.__sleeping);
        // 2D live peers: when enabled (default), peers render as a walking overlay
        // at their real transmitted tile and the in-tile dots are suppressed to avoid
        // drawing each peer twice. Live peers (with real tiles) are read from the
        // presence store inside <SectorPeersLive>; only the sleepers (offline targets
        // with no live position) are derived here, on their per-name fallback tile.
        const livePeersOn = isSectorLivePeersEnabled();
        const sleeperPeers: SectorPeer[] = livePeersOn
            ? sleepingHere.map((p) => ({
                name: p.name,
                tile: playerNameTile(p.name),
                level: p.level,
                sleeping: true,
                avatar: sharedAvatarFor(sharedImages, p.name) || (p.character.avatarImage as string) || '',
                starterWorldModel: p.character.starterWorldModel,
            }))
            : [];
        const activeHuntTrailForSector = isWildSector(selectedSector)
            ? huntTrailForSector(selectedSector)
            : undefined;
        const activeHuntMissionForSector = activeHuntTrailForSector?.mission;
        const activeHuntAiForSector = activeHuntMissionForSector?.aiProfileId
            ? playableAis.find((ai) => ai.id === activeHuntMissionForSector.aiProfileId)
            : undefined;
        const activeHuntReadyForFight = activeHuntMissionForSector
            ? huntReadyForFight(activeHuntMissionForSector, activeHuntTrailForSector?.progress ?? 0)
            : false;

        // New sector look: a painted top-down adventure MAP behind the grid (flag-gated,
        // off by default). Replaces the 2D vista stack when active. Custom-territory
        // backdrops keep their own art.
        // The painted floor is now unconditional: every sector has one, and the
        // vista fallback (with its per-sector art) was retired. A territory with
        // its own custom backdrop still gets the <SectorScene> stack below.
        const sectorMapSrc = territory.backgroundImage && !sectorWalkMask(selectedSector) ? undefined : sectorMapUrl(ambienceBiomeForSector(selectedSector), selectedSector);
        const sectorOwnerLabel = territory.ownerClan ? `${territory.ownerClan} (${territory.ownerVillage})` : "Unclaimed";
        // Clan territory is inert until a clan claims the sector. Collapse its five-row
        // card until it is owned, mid-capture, guarded, cooling down, or a live war
        // ground; untouched sectors would otherwise show rows of zeroes.
        const territoryRebuildMinsLeft = territory.rebuiltAt
            ? Math.ceil((TERRITORY_REBUILD_COOLDOWN_MS - (Date.now() - territory.rebuiltAt)) / 60000)
            : 0;
        const territoryIsLive = Boolean(
            territory.ownerClan
            || villageWar
            || territory.controlScore > 0
            || territory.guards.length > 0
            || territory.hp < TERRITORY_HP_MAX
            || territoryRebuildMinsLeft > 0,
        );
        // Claiming is a Clan Hall action, so a clanless player can never move an idle
        // sector off zero — the collapsed card would be a permanently inert row telling
        // them about a system they cannot touch. Hide it outright for them. A LIVE
        // sector still shows: someone else's hold is world state that affects them
        // (the owner's terrain buff applies against them, and they can raid it), and a
        // war ground is village-level, not clan-level.
        const showTerritoryCard = territoryIsLive || Boolean(character.clan);
        const sectorIsCurrent = sameSector(currentSector, selectedSector);
        const sectorRoadExits = roadExitsForSector(selectedSector);
        const commandTerritory: WorldSectorCommandTerritory | null = showTerritoryCard ? {
            isLive: territoryIsLive,
            isOwned: Boolean(territory.ownerClan),
            ownerLabel: sectorOwnerLabel,
            rebuildMinsLeft: territoryRebuildMinsLeft,
            controlScore: territory.controlScore,
            hp: territory.hp,
            breached: territoryIsBreached(territory),
            breachMinsLeft: territoryBreachMinsLeft(territory),
            rewardsSuspended: territoryRewardsSuspended(territory),
            guards: territory.guards,
            enemyControlled: Boolean(territory.ownerClan && territory.ownerClan !== character.clan && territory.hp > 0),
            ...(villageWar ? {
                war: {
                    playerVillage: character.village,
                    enemyVillage: villageWarEnemy,
                    warGroundHp: villageWar.warGroundHp,
                    warGroundHpMax: VILLAGE_WAR_GROUND_HP_MAX,
                    enemyVillageHp: villageWarEnemy ? villageWar.hp[villageWarEnemy] : 0,
                    enemyVillageHpMax: villageWarEnemy ? villageWarHpMax(villageWar, villageWarEnemy) : VILLAGE_WAR_HP_MAX,
                    ended: Boolean(villageWar.endedAt),
                    ...((villageWar.campaignVersion === 2 || villageWar.campaignVersion === 3) ? { campaign: { ourPoints: villageWar.warPoints?.[character.village] ?? 0, enemyPoints: villageWar.warPoints?.[villageWarEnemy ?? ''] ?? 0 } } : {}),
                },
            } : {}),
        } : null;
        const commandPlayers = selectedSectorPlayerRows();
        const commandHunt: WorldSectorCommandHunt | null = activeHuntMissionForSector && activeHuntTrailForSector ? {
            targetName: activeHuntAiForSector?.name ?? "Target",
            progress: activeHuntTrailForSector.progress,
            requiredTracks: activeHuntTrailForSector.requiredTracks,
            ready: activeHuntReadyForFight,
        } : null;
        const sectorOverlayBoss = (() => {
            if (!globalViewOpen || isTraveling || !isWeeklyBossRoamEnabled() || !roamingBoss?.aiId || !sectorIsCurrent) return null;
            const roam = weeklyBossRoamState(roamingBoss, serverNow());
            if (!roam?.active || roam.currentSector !== selectedSector) return null;
            if (weeklyBossBackoff(roamingBoss, character.name, character.wandererCooldowns, serverNow())) return null;
            return {
                spawnId: roamingBoss.spawnId, name: weeklyName,
                portrait: weeklyPortrait || "",
                figure: weeklyFigure,
                onEngage: handleBossEngage,
            };
        })();
        const targetedHunters = bountyHunterWanderers.filter((wanderer) => wanderer.verb === "bountyHunter");
        const bystanderHunters = bountyHunterWanderers.filter((wanderer) => wanderer.verb === "watch");
        const hostileNaturals = sectorWanderers.filter(wandererForcesChoice); // bandits, night ninjas, Kagero, rift creatures, warring patrols
        const ambientNaturals = sectorWanderers.filter(w => !wandererForcesChoice(w)
            && !(trackerTrailTarget != null && w.verb === "tracker" && w.name === activeTrackerTrail?.giver));
        // A crowded road can suppress a figure, never its local interaction.
        const here = localContacts(contacts, selectedSector, courierWanderers, trackerTrailWanderers, character.activeWandererQuest ? ambientNaturals : []);
        const heldEpic = contacts.find(c => epicAtPost(c.w.id)?.id === character.activeQuestbook?.id && !!character.activeQuestbook);
        const topics = speakingTo?.sector === selectedSector ? here.filter(c => c.w.name === speakingTo.name) : [];
        const speak = (w: Wanderer) => {
            if (here.filter(c => c.w.name === w.name).length > 1) setSpeakingTo({ name: w.name, sector: selectedSector });
            else handleWandererEngage(w);
        };
        const cappedSectorWanderers = capSectorWanderers([
            targetedHunters,
            hostileNaturals,
            contactBodies(here),
            bystanderHunters,
            ambientNaturals,
        ], sectorOverlayBoss ? 1 : 0);
        const sectorOverlayWanderers = [...cappedSectorWanderers, ...mercWanderers].concat(academyBear.wanderers);
        const sectorOverlayRift = (() => {
            const activeRiftQuest = character.activeRiftQuest;
            if (!activeRiftQuest || selectedSector !== playableFieldObjectiveSector(activeRiftQuest.targetSector)) return null;
            const rift = hollowRiftById(activeRiftQuest.id);
            if (!rift) return null;
            return {
                landmark: rift.landmark,
                title: `Rift: ${rift.bossName}. Descend into the Hollow Gate`,
                onOpen: () => {
                    setCreatorEventPage(0);
                    setCreatorEventLine(0);
                    setSelectedCreatorEvent(riftDescentEvent(rift, ambienceBiomeForSector(selectedSector)));
                },
            };
        })();
        const sectorOverlayVault = sectorVaultMarker({ campaign: villageCampaign.state?.campaign, mission: villageCampaign.state?.mission, sector: selectedSector,
            village: character.village, level: character.level ?? 0, hushViewOpen, ownerVillage: territory.ownerVillage, onOpen: setVaultPrompt });
        const sectorOverlayShrine = (() => {
            if (!isSectorTracesEnabled()) return null;
            const definition = shrineForSector(selectedSector);
            return definition ? { definition, tier: sectorTraces?.shrine?.tier ?? 0 } : null;
        })();
        const currentBeast = wandererDialog?.w.verb === "petDuel" && !wandererDialog.msg
            ? sectorWanderers.find(w => w.id === wandererDialog.w.id)
            : undefined;
        const encounterDialog = academyBear.active ? null : currentBeast && wandererDialog ? { ...wandererDialog, w: currentBeast } : wandererDialog;
        const wandererDialogEmissary = !wandererDialog?.msg && wandererDialog?.w.verb === "legacyQuest"
            ? EMISSARY_BY_SLUG.get(wandererDialog.w.archetype as EmissarySlug)
            : undefined;
        const wandererLegacyTrial = legacyAvailable && character.legacy && wandererDialogEmissary ? (
            <EmissaryTrialPanel
                playerName={character.name}
                emissary={wandererDialogEmissary}
                onVersionedCharacter={onVersionedCharacter}
            />
        ) : null;
        const wandererDialogNow = !wandererDialog?.msg && wandererDialog?.w.verb === "quest" ? Date.now() : 0;
        const wandererDialogDayBucket = !wandererDialog?.msg && wandererDialog?.w.verb === "legacyQuest"
            ? currentWandererDayBucket()
            : 0;
        const wandererDialogAtWar = !wandererDialog?.msg && wandererDialog?.w.verb === "quest"
            ? activeVillageWarsFor(character.village).length > 0
            : false;

        return (
            <div className="map-instance" data-gamepad-mode={sectorIsCurrent ? "sector" : undefined}>
                {savedFindsBanner}
                {petMentor.guide}
                {villageRaidDialog}
                <div className="instance-frame sector-instance-frame">
                    <WorldSectorCanvas {...lifeTracesProps}
                        obstacles={sectorObstacles}
                        suspended={!!vaultRaid} paused={warShrine.open || clanShrineOpen || !!villageRaidDialog}
                        sector={selectedSector}
                        biome={biome}
                        weather={sectorWeather}
                        ambienceBiome={ambienceBiomeForSector(selectedSector)}
                        playerTile={sectorPlayerPos}
                        playerName={character.name}
                        gatheringCharacter={character}
                        onGatheringCommit={onVersionedCharacter} onContestResource={handleSelectedSectorPlayerAttack} onWildEncounter={openStalkedBeast}
                        worldBossCrystals={{ active: worldBossView?.event?.active ?? false, eventId: worldBossView?.event?.eventId, minedNodeIds: worldBossView?.event?.minedCrystalNodeIds ?? [], bossSector: worldBossSector ?? undefined }}
                        playerAvatarImage={resolveOwnAvatar(character, sharedImages)}
                        starterWorldModel={character.starterWorldModel}
                        playerModel={character.playerModel}
                        isCurrent={sectorIsCurrent}
                        enterDirection={sectorEnterDir}
                        regionSplash={regionSplash}
                        onRegionSplashDone={() => setRegionSplash(null)}
                        mapImage={sectorMapSrc}
                        sceneImage={territory.backgroundImage || sectorBackgroundImage(selectedSector)}
                        roadExits={sectorRoadExits}
                        showLivePeers={livePeersOn}
                        players={sectorPlayers.map((player) => ({
                            name: player.name,
                            level: player.level,
                            sleeping: Boolean(player.__sleeping),
                            avatarImage: sharedAvatarFor(sharedImages, player.name) || (player.character.avatarImage as string) || '',
                            starterWorldModel: player.character.starterWorldModel,
                        }))}
                        sharedImages={sharedImages}
                        sleeperPeers={sleeperPeers}
                        onSelectTile={roadWalk.selectTile}
                        onCrossExit={roadWalk.requestExit}
                        onWalkArrive={roadWalk.arriveAtTile}
                        onWorldAuthority={worldAuthority}
                        onOpenAtlas={()=>setSelectedSector(null)}
                        worldMovementBlocked={() => isTraveling || travelRequestInFlight.current || warShrine.open || clanShrineOpen || !!villageRaidDialog || !!bossDialog || worldBossQueueOpen}
                        hudLayer={
                    <>{!vaultRaid && warShrine.tracker}<SectorHud
                        sector={selectedSector}
                        present={sectorIsCurrent}
                        biome={biome}
                        weather={sectorWeather}
                        territory={commandTerritory}
                        gathering={isWildSector(selectedSector) ? sectorPoolViewFor(selectedSector, territory.ownerVillage, character.village) : null} intel={sectorIntelPlate}
                        order={sectorOrder}
                        villageWarAdmissionOpen={villageWarAdmissionOpen}
                        traces={sectorTraces}
                        sectorContest={sectorWarContest} onOpenSectorContest={() => handleOpenSectorContest(false)}
                        sectorGarrisonReady={!garrisonAttack.busy && sectorContestGarrisonReady(sectorWarContest, serverNow())} onFightSectorGarrison={() => handleOpenSectorContest(true)}
                        rosterState={rosterState} playerAction={playerAction} onPlayerAction={playerAction.run} chatName={character.name} quest={questLines("sector")}
                        contacts={close => <>
                            {directions(close)}
                            {heldEpic && <button type="button" onClick={() => {
                                close();
                                if (!requiresWandererChoice(wandererChoiceRef.current) && !bossDialog && !worldBossQueueOpen && !combatActive && !isCombatActive()) {
                                    setWandererDialog({ w: { ...heldEpic.w, id: "epic-journal", name: "Field journal", greeting: "From " + heldEpic.w.name + " · " + sectorName(heldEpic.sector) + " (" + heldEpic.sector + ")" } });
                                }
                            }}>Open epic journal</button>}
                            <NearbyContacts contacts={[...here, ...nearbyChallenges(selectedSector, ambientNaturals, cappedSectorWanderers)]}
                                engage={w => { close(); handleWandererEngage(w); }} />
                        </>}
                        questHere={questStepHere(questList, selectedSector) || here.some(c => npcMarkerFor(c.w) || c.w.verb === "courier" || c.w.verb === "trackerTrail")}
                        players={commandPlayers}
                        hunt={commandHunt}
                        onRaidEnemyVillage={handleSelectedSectorVillageWarRaid}
                        onRaidControlledSector={handleSelectedSectorControlledRaid}
                        onOpenSigns={handleOpenSectorSigns}
                        onOpenShrine={handleOpenSectorShrine}
                        contract={sectorContract} contractBusy={contractBusy} onClaimContract={() => { void handleClaimContract(); }}
                        onExplore={handleExploreSelectedSector} dailyExplores={exploreActionsToday(character, serverNow())} exploreBusy={explorePresentationInFlight}
                        onFindRicherGround={handleFindRicherGround}
                        onHunt={handleHuntSelectedSector}
                    /></>
                        }
                        overlayLayer={
                            <>
                            {CompactFieldContact && !vaultRaid && sectorIsCurrent && !combatActive && !isTraveling &&
                                (character.compactCase?.started || selectedSector === COMPACT_CHECKPOINT_SECTOR) &&
                                <Suspense fallback={null}><CompactFieldContact key={character.name + selectedSector}
                                    character={character} sector={selectedSector} tile={sectorPlayerPos} commit={onVersionedCharacter}
                                    onSceneActive={onCompactSceneActive}
                                    openLogbook={() => setScreen("logbook")} /></Suspense>}
                            {!vaultRaid && <SectorVillageEntrance sector={selectedSector} village={character.village} present={sectorIsCurrent}
                                onEnter={name => { const village = locations.find(l => l.type === "village" && l.name === name); if (village) enterLandmark(village, true); }} />}
                            {!vaultRaid&&<ClanShrineGateway character={character} sector={selectedSector} present={sectorIsCurrent} blocked={combatActive||isTraveling||warShrine.open} sharedImages={sharedImages} onLaunchBattle={onLaunchClanWarBattle} onRoomOpen={setClanShrineOpen}/>}
                            {!vaultRaid && <WorldSectorOverlayLayer
                                sector={selectedSector}
                                biome={ambienceBiomeForSector(selectedSector)}
                                playerTile={sectorPlayerPos}
                                wanderers={sectorIsCurrent ? sectorOverlayWanderers : []}
                                rift={sectorIsCurrent ? sectorOverlayRift : null}
                                vault={sectorIsCurrent ? sectorOverlayVault : null}
                                traceSigns={sectorTraces?.signs ?? []}
                                shrine={sectorOverlayShrine}
                                boss={sectorOverlayBoss} worldBoss={sectorIsCurrent ? worldBossStandeeIn(selectedSector) : null} clanBoss={sectorIsCurrent ? clanBossStandeeIn(selectedSector) : null}
                                fieldStory={sectorIsCurrent && fieldObjective?.pointId && fieldObjective.sector === selectedSector ? {
                                    pointId: fieldObjective.pointId, title: fieldObjective.name, tile: fieldObjective.tile,
                                    onOpen: () => setFieldScene({ questId: fieldObjective.questId, pointId: fieldObjective.pointId! }),
                                } : null}
                                onEngageWanderer={(w) => academyBear.engage(w, speak)}
                                markerFor={npcMarkerFor}
                                onOpenTrace={(signId) => openSectorTraces({ view: "signs", focusSignId: signId })}
                                onOpenShrine={handleOpenSectorShrine}
                            />}
                            {!vaultRaid && warShrine.entrance}
                            </>
                        }
                        mapHudLayer={
                            <>
                            {!vaultRaid && <StoryFieldJournal character={character} currentSector={currentSector} onLocate={setSelectedSector}
                                onOpen={(questId, pointId) => setFieldScene({ questId, pointId })}
                                onReview={(questId, pointId) => setFieldScene({ questId, pointId, review: true })}
                                abandonBusy={storyReckoningAbandonBusy} onAbandon={() => void handleStoryReckoningAbandon()} />}
                            {sectorIsCurrent && cappedSectorWanderers.some(w => w.id === PET_MENTOR_WANDERER_ID) ? petMentor.roadPrompt : null}
                            {tracesModal && sectorTraces && (
                                <SectorTracesModal
                                    state={tracesModal}
                                    traces={sectorTraces}
                                    playerName={character.name}
                                    playerRyo={character.ryo ?? 0}
                                    sectorIsCurrent={sectorIsCurrent}
                                    playerTile={sectorPlayerPos}
                                    onClose={() => setTracesModal(null)}
                                    onTraces={setSectorTraces}
                                    onRyo={(ryo) => updateCharacter(prev => prev ? { ...prev, ryo } : prev)}
                                />
                            )}

                            {/* Anbu Vault — Infiltrate / Retreat prompt (portaled above nav). */}
                            {warShrine.overlay}
                            {vaultPrompt && hushViewOpen && createPortal(
                                <WarStrongholdEntrance character={character} target={vaultPrompt} campaign={villageCampaign.state?.campaign}
                                    mission={villageCampaign.state?.mission} admissionOpen={hushAdmissionOpen}
                                    onClose={() => setVaultPrompt(null)} onEnter={() => {
                                        if (!hushInfiltrationAdmissionEnabled(mutationAvailability("hushInfiltration"))) return;
                                        setVaultRaid(vaultPrompt); setVaultPrompt(null);
                                    }} />,
                                document.body,
                            )}

                            {/* Anbu Vault — the live raid (traverse → Anbu fight → spoils),
                                portaled full-screen so the bottom nav can't paint over it. */}
                            {vaultRaid && createPortal(
                                <div className="stronghold-overlay">
                                    {hushAdmissionOpen ? (
                                        <Suspense fallback={<div style={{ display: "grid", placeItems: "center", minHeight: "100dvh", color: "var(--slate-300)" }}>Slipping past the perimeter…</div>}>
                                            <HushVaultRaid
                                                key={`${character.name}:${vaultRaid.sector}`}
                                                character={character}
                                                sharedImages={sharedImages} initialCampaign={villageCampaign}
                                                sector={vaultRaid.sector}
                                                onAttackPlayer={handleSelectedSectorPlayerAttack}
                                                sectorContest={sectorWarContest}
                                                onOpenSectorContest={() => handleOpenSectorContest(false)}
                                                onFightSectorGarrison={garrisonAttack.busy ? undefined : () => handleOpenSectorContest(true)}
                                                targetVillage={vaultRaid.village}
                                                onVersionedCharacter={onVersionedCharacter}
                                                onExit={() => setVaultRaid(null)}
                                            />
                                        </Suspense>
                                    ) : (
                                        <div style={{ display: "grid", placeItems: "center", minHeight: "100dvh", padding: 24 }}>
                                            <div className="card" role="status" style={{ maxWidth: 460, textAlign: "center", padding: 20 }}>
                                                <h3>Anbu operation paused</h3>
                                                <p>The vault run remains recoverable, but moving, fighting, and saving results are paused until live actions return.</p>
                                                <button type="button" onClick={() => setVaultRaid(null)}>Leave operation view</button>
                                            </div>
                                        </div>
                                    )}
                                </div>,
                                document.body,
                            )}

                            {worldBossQueueOpen && !vaultRaid && createPortal(<Suspense fallback={null}><WorldBossQueueHost boss={worldBossEvent} currentSector={currentSector} onClose={closeWorldBossQueue} character={character} creatorItems={wmCreatorItems} savedBloodlines={savedBloodlines} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} onRecordBattle={onRecordBattle} /></Suspense>, document.body)}
                            {bossDialog && createPortal(
                                <ModalDialogScrim label={`${bossDialog.name} — encounter`} onBackdrop={() => undefined} onEscape={() => undefined}>
                                    <div className="weekly-boss-challenge" style={{ maxHeight: "88dvh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
                                        <img src={bossDialog.portrait} alt={bossDialog.name} />
                                        <h3 style={{ margin: "0 0 4px", color: "#ffb4a0" }}><GameArtIcon kind="attack" size={17} /> {bossDialog.name}</h3>
                                        <p>Fight the Weekly Boss to add damage to your leaderboard score.</p>
                                        <strong>Attempts used: {bossDialog.attemptsUsed}/3</strong>
                                        <p>Fleeing saves your attempt. {roadFleePriceLine(character)}</p>
                                        {bossDialog.error && <p role="alert" style={{ fontSize: ".76rem", color: "var(--red-300)", margin: "-6px 0 12px" }}>{bossDialog.error}</p>}
                                        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                                            <button disabled={!globalMutationsOpen || bossDialog.busy} onClick={standBossFight} style={{ background: "var(--sj-seal)", borderColor: "var(--red-400)", fontWeight: 700, opacity: globalMutationsOpen ? 1 : 0.55 }}>{globalMutationsOpen ? "Stand & fight" : "Fight paused"}</button>
                                            <button disabled={bossDialog.busy} onClick={() => void fleeBoss()}>Flee</button>
                                        </div>
                                    </div>
                                </ModalDialogScrim>,
                                document.body,
                            )}
                            {legacyAvailable && sageChoiceOpen && sageOffer && (
                                <SageOfferModal
                                    key={`${character.name.trim().toLowerCase()}:${sageOffer.spawnedAt}:${sageOffer.status}:${sageOffer.offers.map((entry) => entry.legacyId).join(",")}`}
                                    offer={sageOffer}
                                    playerName={character.name}
                                    actionsAllowed={legacyActionsAvailable}
                                    canMutate={() => capabilityAdmissionAllowed(mutationAvailability("legacy"))}
                                    onVersionedCharacter={onVersionedCharacter}
                                    onClose={() => setSageChoiceOpen(false)}
                                    onDeclined={() => {
                                        setSageOffer(null);
                                        try { window.localStorage?.removeItem("legacy.sage.lastOffer"); } catch { /* best-effort */ }
                                        // The decline cooldown must be COMMUNICATED, not
                                        // silent — the player should know he returns.
                                        setWhisper({
                                            kicker: "The Sage departs",
                                            text: "There is no shame in waiting. Give me a few days on the road. I will find you again.",
                                        });
                                    }}
                                    onDismissed={() => {
                                        // Dead offer (expired/sealed): despawn quietly —
                                        // no "I will find you again" promise here.
                                        setSageOffer(null);
                                        try { window.localStorage?.removeItem("legacy.sage.lastOffer"); } catch { /* best-effort */ }
                                    }}
                                    onAccepted={() => {
                                        setSageOffer(null);
                                        try { window.localStorage?.removeItem("legacy.sage.lastOffer"); } catch { /* best-effort */ }
                                    }}
                                />
                            )}
                            {huntToast && (
                                <WorldToast
                                    key={huntToast.id}
                                    kicker={huntToast.kicker}
                                    text={huntToast.text}
                                    icon={<GiPawPrint size={22} />}
                                    onClose={() => setHuntToast(null)}
                                />
                            )}
                            {travelToast && (
                                <WorldToast
                                    key={travelToast.id}
                                    kicker={travelToast.kicker}
                                    text={travelToast.text}
                                    icon={<GiTrail size={22} />}
                                    onClose={() => setTravelToast(null)}
                                />
                            )}
                            {huntEncounterCard}
                            {whisper && (
                                <SageWhisper
                                    text={whisper.text}
                                    {...(whisper.kicker ? { kicker: whisper.kicker } : {})}
                                    onClose={() => setWhisper(null)}
                                />
                            )}
                            {sectorIsCurrent && topics.length > 0 && !encounterDialog && <Modal open title={topics[0].w.name} size="md" onClose={() => setSpeakingTo(null)}>
                                <NearbyContacts contacts={topics} engage={w => { setSpeakingTo(null); handleWandererEngage(w); }} />
                            </Modal>}
                            {encounterDialog && createPortal(
                                <ModalDialogScrim label={`${encounterDialog.w.name} — encounter`} onBackdrop={handleWandererBackdropClick} onEscape={dismissWandererDialog}>
                                    <WorldWandererDialog
                                        wandererDialog={encounterDialog}
                                        character={character}
                                        now={wandererDialogNow}
                                        emissaryDayBucket={wandererDialogDayBucket}
                                        atWar={wandererDialogAtWar}
                                        studyTomoe={() => { setWandererDialog(null); petMentor.engage(encounterDialog.w); }}
                                        legacyTrial={wandererLegacyTrial} sageOffer={questLines("sage")}
                                        sageLegacy={sageLegacyHere ? openSageVn : undefined}
                                        closeWandererDialog={() => setWandererDialog(null)}
                                        dismissWandererDialog={dismissWandererDialog}
                                        startWandererAttack={startWandererAttack}
                                        fleeWanderer={fleeWanderer}
                                        tradeWithWanderer={tradeWithWanderer}
                                        askRoadRumor={askRoadRumor}
                                        askAngler={askAngler}
                                        visitWandererMedic={visitWandererMedic}
                                        startPatrolFight={startPatrolFight}
                                        followTracker={followTracker}
                                        followTrackerTrail={followTrackerTrail}
                                        abandonTrackerTrail={(w) => abandonTrackerTrail(w)}
                                        startWandererFavor={startWandererFavor}
                                        claimWandererFavor={claimWandererFavor}
                                        claimWandererGift={claimWandererGift}
                                        startWandererPetDuel={startWandererPetDuel}
                                        startWandererCardDuel={startWandererCardDuel}
                                        chooseEpicOption={chooseEpicOption}
                                        abandonEpic={abandonEpic}
                                        claimEpic={claimEpic}
                                        advanceEpic={advanceEpic}
                                        fightEpicBoss={fightEpicBoss}
                                        claimWandererQuest={claimWandererQuest}
                                        abandonWandererQuest={abandonWandererQuest}
                                        acceptWandererQuest={acceptWandererQuest}
                                        acceptEpic={acceptEpic}
                                        handleStoryReckoningAbandon={handleStoryReckoningAbandon}
                                    />
                                </ModalDialogScrim>,
                                document.body,
                            )}
                            </>
                        }
                        encounterLayer={sectorIsCurrent ? (
                            <>
                            {creatorEvents
                                .filter((event) => event.eventKind !== "visualNovel" && event.targetSector === selectedSector)
                                .map((event) => {
                                    const col = ((event.tileX ?? 0) % 12 + 12) % 12;
                                    const row = ((event.tileY ?? 0) % 12 + 12) % 12;
                                    return (
                                        <button
                                            key={`sector-event-${event.id}`}
                                            className="sector-encounter-marker sector-event-marker"
                                            style={{
                                                gridColumn: `${col + 1} / span 1`,
                                                gridRow: `${row + 1} / span 1`,
                                                alignSelf: "center",
                                                justifySelf: "center",
                                                zIndex: 5,
                                                background: "rgba(2,6,23,.85)",
                                                color: "#f8fafc",
                                                border: "2px solid #fef3c7",
                                                borderRadius: 8,
                                                padding: "4px 6px",
                                                fontSize: 10,
                                                lineHeight: 1.05,
                                                display: "grid",
                                                gap: 1,
                                                textAlign: "center",
                                                cursor: "pointer",
                                                boxShadow: "0 3px 0 rgba(2,6,23,.8), 0 0 16px rgba(0,0,0,.58)",
                                            }}
                                            onClick={() => triggerCreatorEvent(event)}
                                            title={`${event.name} | Lvl ${event.levelReq}`}
                                        >
                                            <GameArtIcon kind="event" size={22} />
                                            <span>{event.name}</span>
                                        </button>
                                    );
                                })}

                            {creatorRaids
                                .filter((raid) => raid.targetSector === selectedSector)
                                .map((raid) => {
                                    const col = ((raid.tileX ?? 0) % 12 + 12) % 12;
                                    const row = ((raid.tileY ?? 0) % 12 + 12) % 12;
                                    return (
                                        <button
                                            key={`sector-raid-${raid.id}`}
                                            className="sector-encounter-marker sector-raid-marker"
                                            disabled={raidStartCooldownMs > 0}
                                            style={{
                                                gridColumn: `${col + 1} / span 1`,
                                                gridRow: `${row + 1} / span 1`,
                                                alignSelf: "center",
                                                justifySelf: "center",
                                                zIndex: 5,
                                                background: "rgba(60,10,10,.88)",
                                                color: "#fff",
                                                border: "2px solid var(--red-300)",
                                                borderRadius: 8,
                                                padding: "4px 6px",
                                                fontSize: 10,
                                                lineHeight: 1.05,
                                                display: "grid",
                                                gap: 1,
                                                textAlign: "center",
                                                cursor: raidStartCooldownMs > 0 ? "not-allowed" : "pointer",
                                                boxShadow: "0 3px 0 rgba(2,6,23,.8), 0 0 16px rgba(220,38,38,.45)",
                                            }}
                                            onClick={() => {
                                                if (character.level < raid.levelReq) {
                                                    alert(`Requires level ${raid.levelReq}.`);
                                                    return;
                                                }
                                                runWhenSectorConfirmed(raid.targetSector!, () => launchAiGuardRaid(raid.aiProfileId || "", raid.levelReq, raid.targetSector!, () => {
                                                    setCurrentSector(raid.targetSector!);
                                                    setCurrentBiome(raid.biome);
                                                    setCurrentWeather(weatherForBiome(raid.biome));
                                                }));
                                            }}
                                            title={`${raid.name} | ${raid.waves} waves | Lvl ${raid.levelReq}`}
                                        >
                                            <GameArtIcon kind="attack" size={22} />
                                            <span>{raidStartCooldownMs > 0 ? `Retry in ${Math.max(1, Math.ceil(raidStartCooldownMs / 1000))}s` : raid.name}</span>
                                        </button>
                                    );
                                })}
                            </>
                        ) : null}
                    />


                </div>
                {codexRevealOverlay}
            </div>
        );
    }

    if (openingTrip) return <ScreenLoadingFallback screen="worldMap" />;
    if (selectedLandmark?.type === "boat") return <Suspense fallback={null}><CoastCrossing docks={docks} sail={sail} leave={() => setSelectedLandmark(null)} /></Suspense>;
    if (selectedLandmark) {
        const villageImage =
            selectedLandmark.name === "Ashen Leaf Village" ? houseImg :
                selectedLandmark.name === "Frostfang Village" ? castleImg :
                    selectedLandmark.name === "Stormveil Village" ? towerImg :
                        selectedLandmark.name === "Moonshadow Village" ? moonshadowImage :
                            castleImg;

        return (
            <div className="map-instance">
                <div className="village-full-scene">
                    <img src={villageImage} alt={selectedLandmark.name} />

                    <DayNightSky className="amb-under" />
                    <SceneAmbience className="amb-under" biome={selectedLandmark.biome} weather={weatherForBiome(selectedLandmark.biome)} />
                    <SceneCritters className="amb-under" biome={selectedLandmark.biome} density={0.85} />

                    <div className="village-full-overlay">
                        <h2>{selectedLandmark.name}</h2>
                        <p>{biomeLabel(selectedLandmark.biome)}</p>

                        <div className="menu">
                            <button onClick={() => setScreen("village")}>Enter {selectedLandmark.name.split(" ")[0]}</button>
                            <button onClick={() => {
                                const outskirtsSector = villageOutskirtsSector(character.village);
                                setSelectedLandmark(null);
                                triggerTravelPoint(outskirtsSector);
                            }}>
                                Outskirts
                            </button>

                            <button onClick={() => setSelectedLandmark(null)}>Leave</button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="card world-atlas-card">
            {savedFindsBanner}
            <div className="wm-topbar">
                <BackToVillageButton
                    onClick={() => currentSector === FESTIVAL_SECTOR ? setScreen("sunscarFestival") : isWildSector(currentSector) ? setSelectedSector(currentSector) : setScreen("village")}
                    label={currentSector === FESTIVAL_SECTOR ? "← Sunscar Festival" : isWildSector(currentSector) ? "← Return to Sector " + currentSector : "← Village"}
                />
                {whisper && (
                    <SageWhisper
                        key={whisper.text}
                        atlas={wmZoom.active}
                        text={whisper.text}
                        {...(whisper.kicker ? { kicker: whisper.kicker } : {})}
                        onClose={() => setWhisper(null)}
                    />
                )}
                {directions()}
            </div>
            {hollowGateMenu && (
                <HollowGateEntryMenu
                    playerName={character.name} hollowGateEventConfig={hollowGateEventConfig}
                    onEnterHollowGateEvent={onEnterHollowGateEvent}
                    onEnterHollowGate={onEnterHollowGate} onEnterCatacombs={() => setScreen("catacombs")}
                    onClose={() => setHollowGateMenu(false)}
                    onShowAttunement={() => setShowAttunement(true)}
                />
            )}
            {showAttunement && <HollowGateAttunement character={character} onClose={() => setShowAttunement(false)} onVersionedCharacter={onVersionedCharacter} />}
            {/* All map coordinates share one camera. The six mobile areas
                overlap and re-fit to the available screen after rotation. */}
            <div className="world-atlas-frame" ref={wmFrameRef}>
            {!wmZoom.active && <StoryFieldJournal character={character} currentSector={currentSector} onLocate={setSelectedSector}
                onOpen={(questId, pointId) => setFieldScene({ questId, pointId })}
                onReview={(questId, pointId) => setFieldScene({ questId, pointId, review: true })}
                abandonBusy={storyReckoningAbandonBusy} onAbandon={() => void handleStoryReckoningAbandon()} />}
            {!wmZoom.active && <DesktopAtlasControls currentSector={currentSector} academyTarget={academySectorTargetId} />}
            <div
                className="world-map-scroll"
                role="group"
                aria-label="World map"
                ref={wmZoom.viewportRef}
                {...wmZoom.viewportHandlers}
            >
            <div className="wm-camera" ref={wmZoom.contentRef}>
            <div
                className="anime-world-map atlas-world-map generated-world-map"
                style={{ backgroundImage: `url(${worldMapBg})`, ...wmZoom.contentStyle }}
            >
                {/* Desktop particle canvases stay below the map pins. Mobile
                    keeps the static time-of-day wash without their paint loops. */}
                {!wmZoom.active && <SceneAmbience biome="central" intensity={0.5} />}
                {/* Real-clock time-of-day wash + a high, sparse bird flock drifting
                    over the atlas. Both sit below the z-10 markers. */}
                <DayNightSky className="amb-under" intensity={0.8} />
                {!wmZoom.active && <SceneCritters biome="central" mode="world" className="amb-under" />}
                {/* Per-nation biome atmosphere — a soft elemental glow over each
                    homeland so the four regions read at a glance. */}
                {[
                    { c: "volcano", x: 16, y: 20 },
                    { c: "snow", x: 76, y: 20 },
                    { c: "forest", x: 16, y: 74 },
                    { c: "shadow", x: 84, y: 71 },
                    { c: "central", x: 48, y: 40 },
                    { c: "volcano", x: 47, y: 8 },
                ].map((g) => (
                    <div key={`${g.c}-${g.x}-${g.y}`} className={"world-biome-glow wbg-" + g.c} style={{ left: g.x + "%", top: g.y + "%" }} aria-hidden="true" />
                ))}
                {/* The road graph + region name plates — the connective tissue
                    that makes the scattered sector markers read as one world. */}
                <WorldRoadsOverlay counterScalePins={wmZoom.active} />
                {/* Name plaques for the eight headline places — the 2026-07
                    keyart carries no baked lettering. */}
                <WorldPoiPlates counterScalePins={wmZoom.active} />
                {/* Hovered (or in-flight) walking route from where the player
                    stands — the sandbox-MMO-style "how would I walk there" glow. */}
                <RouteGlowOverlay from={currentSector} to={routeHoverSector} />
                {sectorPoints.map((sector) => {
                    if (sector.id === FESTIVAL_SECTOR) return (
                        <WorldMapPin key={sector.id} active={wmZoom.active} x={sector.x} y={sector.y} layer={currentSector === sector.id ? 24 : 10}>
                        <button
                            className={"atlas-sector atlas-sector-central" + (currentSector === sector.id ? " atlas-sector-current" : "")}
                            style={{ left: sector.x + "%", top: sector.y + "%" }}
                            onClick={() => triggerTravelPoint(sector.id)}
                            title="Open Sunscar Festival"
                            aria-label="Open Sunscar Festival"
                        >
                            {currentSector === sector.id && <span className="atlas-you-label" aria-hidden="true">YOU</span>}
                            <img src={festivalMarkerArt} alt="" style={{ width: 28, height: 28, objectFit: "contain", borderRadius: "50%" }} />
                        </button>
                        </WorldMapPin>
                    );
                    const huntTrail = huntTrailForSector(sector.id);
                    const sectorShrine = isSectorTracesEnabled() ? shrineForSector(sector.id) : undefined;
                    // Resolved ONCE per marker. Both of these are real work — the
                    // richness tier reads the territory row and sizes the pool,
                    // the contract consults the day's board — and the className
                    // and the title each want them, over ~67 markers, every render.
                    const richness = sectorRichnessTier(sector.id);
                    const richnessLabel = sectorRichnessLabel(richness);
                    const contract = localSectorContract(sector.id);
                    const weeklyHere = sector.id === weeklyBossSector;
                    const clanHere = sector.id === clanBossSector;
                    const worldHere = sector.id === worldBossSector;
                    const bossLabels = (weeklyHere ? `, weekly boss ${weeklyName}` : "")
                        + (clanHere ? `, clan boss ${clanBossName}` : "")
                        + (worldHere ? `, ${worldBossEvent?.bossName}, world boss ${currentSector === sector.id ? "event" : "location"}` : "");
                    const sectorTitle = sector.id === 99
                        ? "Death's Gate PvP zone: +25% Ryo & Jutsu XP, 5% Bone Charm on win"
                        : huntTrail
                            ? `${huntTrail.mission.name} trail | ${sectorName(sector.id) ?? `Sector ${sector.id}`} (S${sector.id})`
                            : `${sectorName(sector.id) ?? `Sector ${sector.id}`} (S${sector.id}) | ${weatherEffects[weatherForSector(sector.id, biomeForSector(sector.id))].name}${sectorShrine ? ` | ⛩ ${sectorShrine.name}` : ""}`;
                    return (
                    <WorldMapPin key={sector.id} active={wmZoom.active} x={sector.x} y={sector.y}
                        layer={academySectorTargetId === sector.id ? 26 : currentSector === sector.id ? 24 : bossLabels ? 12 : 10}>
                    <button
                        className={
                            (sector.id === 99
                                ? "atlas-sector atlas-sector-deaths-gate"
                                : "atlas-sector atlas-sector-" + biomeForSector(sector.id))
                            + (weeklyHere ? " atlas-sector-weekly-boss" : "")
                            + (worldHere ? " atlas-sector-world-boss" : "")
                            + (clanHere ? " atlas-sector-clan-boss" : "")
                            + (huntTrail ? " atlas-sector-hunt-trail" : "")
                            + (sectorShrine ? " atlas-sector-shrine" : "")
                            + (currentSector === sector.id ? " atlas-sector-current" : "")
                            + (academySectorTargetId === sector.id ? " academy-click-target" : "")
                            + ` atlas-sector-pool-${richness}`
                            + (contract ? ` atlas-sector-contract${contract.nightOnly ? " atlas-sector-contract-night" : ""}` : "")
                        }
                        style={{ left: sector.x + "%", top: sector.y + "%", ...sectorMarkerStyle(sector.id) }}
                        data-academy-hint={academySectorTargetId === sector.id ? "Next · travel here" : undefined} data-academy-autoscroll={academySectorTargetId === sector.id ? "true" : undefined}
                        onClick={() => triggerTravelPoint(sector.id)} onMouseEnter={() => setRouteHoverSector(sector.id)} onMouseLeave={() => setRouteHoverSector((current) => (current === sector.id ? null : current))}
                        title={(currentSector === sector.id ? `You are here | ${sectorTitle}` : sectorTitle)
                            + (weeklyHere ? ` | Weekly Boss · ${weeklyName} is hunting here` : "")
                            + (clanHere ? ` | Clan Boss · Select ${clanBossName} in the sector to open the clan lobby` : "")
                            + (worldHere ? ` | World Boss · Select ${worldBossEvent?.bossName} in the sector to join the raid` : "")
                            + (richnessLabel ? ` | ${richnessLabel}` : "") + (contract ? (contract.nightOnly ? " | Night contract posted today" : " | Contract posted today") : "")}
                        aria-label={(currentSector === sector.id ? "You are here, " + (sectorName(sector.id) ?? ("Sector " + sector.id))
                            : "Travel to " + (sectorName(sector.id) ?? ("Sector " + sector.id)) + " (Sector " + sector.id + ")") + bossLabels}
                    >
                        {currentSector === sector.id && <span className="atlas-you-label" aria-hidden="true">YOU</span>}
                        {sector.id === 99 ? <GameArtIcon kind="warning" size={20} /> : sector.id}
                        {scoutedSectors.has(sector.id) && (
                            <span
                                style={{ position: "absolute", top: -5, right: -5, fontSize: 11, lineHeight: 1, filter: "drop-shadow(0 0 2px #000)", pointerEvents: "none" }}
                                title={scoutDotTitle(scoutedSectors.get(sector.id)!, (scoutInfo.tier || 1) as 1 | 2 | 3)}
                            ><span aria-hidden="true" style={{ display: "inline-block", width: 7, height: 7, borderRadius: "50%", background: "#ef4444", boxShadow: "0 0 5px #ef4444" }} />{scoutedSectors.get(sector.id)!.length > 1 ? scoutedSectors.get(sector.id)!.length : ""}</span>
                        )}
                        {contacts.some(c => c.w.id === LEGACY_SAGE_WANDERER_ID && c.sector === sector.id) && (
                            <img
                                src={worldStandingFigureUrl('wandering-sage')}
                                alt=""
                                style={{ position: "absolute", top: -12, left: -12, width: 22, height: 22, pointerEvents: "none", filter: "drop-shadow(0 0 5px var(--purple-400))" }}
                                title="A Wandering Sage waits here"
                            />
                        )}
                        {weeklyHere && <span className="atlas-boss-flag" aria-hidden="true"><img src={weeklyImage} alt="" /></span>}
                        {clanHere && <span className="atlas-clan-flag" aria-hidden="true"><GameArtIcon kind="clanBoss" size={18} /></span>}
                        {eventMarks.has(sector.id) && <span className="atlas-hunt-flag" data-event-flag title={eventMarks.get(sector.id)!.text}><GameArtIcon kind={eventMarks.get(sector.id)!.icon} size={18} title={eventMarks.get(sector.id)!.text} /></span>}
                        {huntTrail && (
                            <span
                                className="atlas-hunt-flag"
                                title={`${huntTrail.mission.name} trail is active here`}
                            ><GiPawPrint /></span>
                        )}
                        {!huntTrail && trackerTrailTarget === sector.id && activeTrackerTrail && (
                            <span
                                className="atlas-hunt-flag"
                                title={`${activeTrackerTrail.giver} is waiting here on the trail`}
                            ><GiPawPrint /></span>
                        )}
                        {academySectorTargetId === sector.id && (
                            <span className="academy-map-target-label" aria-hidden="true">Next · travel here</span>
                        )}
                    </button>
                    </WorldMapPin>
                ); })}

                {/* Village War Map ownership: holder banners + siege pulses over the
                    sector markers. Flag-gated (villageWarMap.v1) + pointer-events:none,
                    so it stays inert/invisible on the default world map. */}
                {warMapOn && <SectorOwnershipOverlay sectorPoints={sectorPoints} counterScalePins={wmZoom.active} />}

                {/* (War Ground beacons were removed from the world map.
                    The Central Hub banner + the explicit Village War
                    screen already surface active wars; a third overlay
                    on the atlas was cluttering the village markers.) */}

                {locations.map((location) => (
                        <WorldMapPin key={location.name} active={wmZoom.active} x={location.x} y={location.y}
                            layer={currentSector === 0 && location.name === character.village ? 24 : 7}>
                        <button
                            className={"atlas-landmark atlas-" + location.type + (currentSector === 0 && location.name === character.village ? " atlas-current-location" : "")}
                            style={{
                                left: location.x + "%",
                                top: location.y + "%",
                            }}
                            onClick={() => enterLandmark(location)}
                            title={currentSector === 0 && location.name === character.village ? `You are here | ${location.name}` : location.name}
                            aria-label={currentSector === 0 && location.name === character.village ? `You are here, ${location.name}` : `Enter ${location.name}`}
                            data-landmark-art="true"
                        >
                            {currentSector === 0 && location.name === character.village && <span className="atlas-you-label" aria-hidden="true">YOU</span>}
                            <img className="atlas-landmark-art" data-map-clearance-art={location.name === "Moonshadow Village" ? "true" : undefined} src={location.art} alt="" draggable={false} />
                        </button>
                        </WorldMapPin>
                ))}

                {/* (The Hollow Gate Rift structure is deliberately NOT drawn on the
                    world overview. It appears only inside its target sector's scene,
                    so a rift is reachable ONLY by going to the correct sector — see the
                    in-sector render in the sector-stage panel.) */}

                {/* Settlement life — a soft hearth glow + a rising hearth-smoke
                    wisp over each village/Central, so the towns read as lived-in.
                    Pointer-events:none + below the z-10 markers, so clicks are
                    untouched. */}
                {locations.filter((l) => l.type === "village" || l.type === "central" || l.type === "npcVillage").map((l) => (
                    <div key={"poi-life-" + l.name} className="world-poi-life" style={{ left: l.x + "%", top: l.y + "%" }} aria-hidden="true">
                        <span className="world-poi-glow" />
                        <span className="world-poi-smoke" />
                        <span className="world-poi-smoke world-poi-smoke-2" />
                    </div>
                ))}
            </div>
            </div>{/* end wm-camera */}
            </div>{/* end world-map-scroll */}
            {firstContractVisible(character) && (
                <button
                    type="button"
                    className="world-map-mission-trigger"
                    onClick={(event) => { event.currentTarget.focus(); openFirstContract(); }}
                    title="First Contract: open your field journal"
                    aria-label="First Contract: open your field journal"
                >
                    <GameIcon name="scroll" size={22} />
                    <span className="world-map-mission-trigger__label">First Contract</span>
                    <span className="world-map-mission-trigger__badge" aria-hidden="true">1</span>
                </button>
            )}
            {wmZoom.active && (
                <div className="wm-village-bar" role="group" aria-label="Jump to region">
                    {WORLD_MAP_REGIONS.map((region) => (
                            <button key={region.id} type="button" className="wm-village-chip"
                                data-region={region.id} aria-label={region.label} aria-pressed={wmZoom.selectedRegion === region.id}
                                title={`${region.position} of the world map`}
                                onClick={() => wmZoom.focusRegion(region.id)}>
                                {region.id === "frost" ? <>Frost<wbr />fang</>
                                    : region.id === "storm" ? <>Storm<wbr />veil</>
                                        : region.id === "moon" ? <>Moon<wbr />shadow</>
                                            : region.id === "gate" ? <>Cinder<wbr />hold</>
                                                : region.label}
                            </button>
                    ))}
                </div>
            )}
            </div>{/* end world-atlas-frame */}

            {huntToast && (
                <WorldToast
                    key={huntToast.id}
                    kicker={huntToast.kicker}
                    text={huntToast.text}
                    icon={<GiPawPrint size={22} />}
                    onClose={() => setHuntToast(null)}
                />
            )}
            {travelToast && (
                <WorldToast
                    key={travelToast.id}
                    kicker={travelToast.kicker}
                    text={travelToast.text}
                    icon={<GiTrail size={22} />}
                    onClose={() => setTravelToast(null)}
                />
            )}
            {huntEncounterCard}
            {codexRevealOverlay}
        </div>
    );
}

type WorldMapProps = Parameters<typeof WorldMapContent>[0];
export function WorldMap(props: WorldMapProps) {
    // The map has its own zoom and its geometry is tuned to the real phone
    // width, so it keeps full scale while the menus around it shrink.
    useFullScaleViewport();
    const loading = <ScreenLoadingFallback screen="worldMap" travelingUntil={props.isTraveling ? props.travelingUntil : 0} />;
    if (isCoastSector(props.currentSector)) return <Suspense fallback={loading}><CoastWorld {...props} sector={props.currentSector} /></Suspense>; // across the sea the coast has its own screen
    return <StoryFieldRouteBoundary onReturn={() => props.setScreen("village")} fallback={loading}>
        <WorldMapContent {...props} />
    </StoryFieldRouteBoundary>;
}
