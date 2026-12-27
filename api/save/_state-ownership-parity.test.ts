import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import {
    PUBLIC_CHAR_FIELDS,
    PUBLIC_TOPLEVEL_FIELDS,
    PUBLIC_COMBAT_TOPLEVEL_FIELDS,
    SHARED_ADMIN_CONTENT_FIELDS,
    COMBAT_STRIP_CHAR_FIELDS,
    COMBAT_STRIP_TOPLEVEL_FIELDS,
    STRICT_SERVER_LEDGER_CHARACTER_FIELDS,
    ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS,
    SERVER_PAYOUT_CHARACTER_FIELDS,
    SERVER_LEDGER_TOPLEVEL_FIELDS,
    SERVER_OWNED_CLAN_POINT_FIELDS,
    CURRENCY_CAPS,
    LIFETIME_COUNTERS,
    SERVER_MIRRORED_CHARACTER_FIELDS,
    PROGRESSION_ENTITLEMENT_CHARACTER_FIELDS,
    SERVER_ARRAY_LEDGER_CHARACTER_FIELDS,
    BOOLEAN_LATCH_CHARACTER_FIELDS,
    DAILY_CLAIM_DATE_FIELDS,
    MONOTONIC_DATE_CHARACTER_FIELDS,
    FORBIDDEN_CREATOR_CHARACTER_FIELDS,
    PET_IDENTITY_FIELDS,
} from './_state-ownership.js';

/*
 * P0-1 extraction parity: the manifest-derived lists must reproduce the exact
 * membership of the literal lists that lived in api/save/[name].ts on main
 * @ de50b3385 (frozen below, verbatim). If a list is meant to change after
 * P0-1, change the manifest AND this frozen copy in the same commit — the
 * diff is the review artifact.
 *
 * Ordering: only PUBLIC_CHAR_FIELDS order is behavior (public-DTO response
 * key order) and is compared exactly. Every other boundary feeds Sets,
 * delete-loops, or stored-copy loops whose output lands in Postgres jsonb —
 * membership is the contract, so those compare as sorted sets.
 */

const FROZEN = {
    PUBLIC_CHAR_FIELDS: [
        'name', 'accountName', 'level', 'village', 'rank', 'avatarImage', 'specialty', 'storyProgress',
        'hp', 'maxHp', 'chakra', 'maxChakra', 'stamina', 'maxStamina',
        'customTitle', 'hospitalized', 'hospitalizedUntil',
        'profession', 'professionRank', 'professionXp',
    ],
    PUBLIC_TOPLEVEL_FIELDS: [] as string[],
    PUBLIC_COMBAT_TOPLEVEL_FIELDS: ['savedBloodlines', 'creatorJutsus', 'creatorItems'],
    SHARED_ADMIN_CONTENT_FIELDS: [
        'creatorJutsus', 'creatorItems', 'creatorAis', 'creatorEvents',
        'creatorMissions', 'creatorRaids', 'creatorCards',
        'editablePets', 'petEncounterVn', 'ancientChestVn', 'hollowGateEventConfig',
    ],
    COMBAT_STRIP_CHAR_FIELDS: [
        'playerModel', // Overworld equipment is omitted from combat projections.
        'playerModelOwnerId',
        'playerModelSlots',
        'starterWorldModel',
        'sectorBuildings', // Private building work, material escrow and payout receipts.
        'petShowdownAdmission',
        'brokerCertificates', 'brokerCrateLedger',
        'residence', 'compactCase', 'resourceGathering', 'gatheringToolUses',
        'pendingGatherFinds', 'redeemedGatherFinds', 'gatherIntroSeen', 'gearTierUnlocks', 'equippedNamedGear',
        'sunscarExchangeReceipts', 'sunscarRally', 'sunscarCaravan',
        // Approved clan recovery evidence is private, co-written server state.
        'clanExchangeSettlements', 'clanMissionPointReceipts', 'clanWarRewardReceipts', 'mentorRewardReceipts', 'clanDonationXp',
        'inventory', 'itemStacks', 'tileCards', 'savedTileDeck',
        'missions', 'missionLog', 'completedMissions', 'activeMissions', 'questLog', 'bankLog',
        'storyTraits', 'storyChoices', 'storyScene', 'pendingStoryReports', 'storyEpilogues', 'storyTitle', 'storyFieldRecords', 'activeStoryReckoning',
        // Academy identity and first-session records are private narrative state,
        // not fighter inputs. This is an intentional, reviewed extension of the
        // pre-manifest combat projection as the authored onboarding arc expands.
        'onboardingStep', 'academySectorVisited', 'academyVow',
        'academyIncidentSeen', 'academyTraceSector', 'academyFieldSeal', 'academyAmbushCleared', 'firstContract',
        'petTutorialProgress', 'playRewardPurchaseReceipts',
        'weeklyBossKills', 'claimedWarCrateIds',
        'unlockedAchievements', 'achievementUnlockedAt',
        'battleHistory',
        'hollowGateRun', 'hollowGateWardenKills', 'hollowGateIntroSeen', 'hollowGateAttunement', 'lastHollowGateStart', 'hollowGateExternalCredits', 'settledHollowGateEventIds', 'settledHollowGateCombatIds', 'hollowGatePendingOperation',
        'hollowGateDeepestFloor', 'hollowGateDepthMilestones',
        'riftFirstClears', 'riftQuestBossReceipt',
        'endlessTowerRun', 'endlessTowerBestWave',
        'battleTowerRecords', // New private Tower clear records, stripped from combat snapshots.
        'battleTowerBestFloor', 'battleTowerRating', 'battleTowerClearedFloors',
        'battleTowerClaimedRewards', 'battleTowerAssistRewardsClaimed', 'battleTowerMilestones',
        'totalStatsTrained', 'totalMissionsCompleted', 'totalAiKills', 'totalVillageRaids',
        'totalTilesExplored', 'totalTournamentsCompleted', 'totalEndlessTowerWins', 'totalPetWins',
        'tournamentWinReceipts',
        // Relic-survey quest bookkeeping — non-combat, so stripped from the
        // sealed fighter snapshot like every other progress counter.
        'relicSurvey', 'relicSurveyCount',
        // Reviewed relic extension: roster conversion and exact reward outcomes
        // are private server bookkeeping, never sealed fighter inputs.
        'relicRosterVersion', 'relicRewardLedger',
        'totalPvpKills', 'monthlyPvpKills', 'pvpKillMonth', 'elderWinDays', 'elderRankedWinReceipts', 'villageMerit',
        'dailyAiKills', 'dailyPetWins', 'dailyTilesExplored', 'dailyMissionsCompleted',
        'dailyFateSpins', 'lastDailyReset',
        'claimedVillageAgendaDate', 'claimedMapControlDate', 'warGroundBountyDate',
        'defeatedAiIds', 'elderFocus', 'examsPassed',
        'lastBankInterestAt', 'bankRyo',
        'villageWarMissionDate', 'villageWarRaidProgress', 'villageWarMissionsCompleted',
        // Reviewed extension 2026-12-16: lifetime war missions (War Veteran).
        'villageWarMissionsLifetime',
        'clanBattleContrib', 'clanEventContrib', 'clanMissionContrib', 'clanContribMonth',
        'clanPoints', 'weeklyClanPoints', 'weeklyClanPointsWeek', 'lifetimeClanPoints',
        'clanPointHistory', 'clanExchangePurchases',
        // Reviewed extension 2026-12-03: clan scroll uses (api/clan/_clan-scroll-uses.ts).
        'clanScrollUses',
        // Reviewed extension 2026-12-03: the week a clan objective last paid Fate Shards.
        'clanObjectiveShardWeek',
        'dailyHonorSealsEarned', 'dailyHonorSealsByTarget', 'vanguardDailyResetDate',
        'lastExpeditionClaimDate', 'expeditionsClaimedToday',
        'expeditionStartAllowance', 'expeditionStartReceipts', 'petExpeditionLog',
        'dailyDonatedSeals', 'dailyDonationDate', 'miraaWagerDate', 'miraaWagerCount',
        'petEscortBonusReady', 'hunterRank',
        'petBreeding', 'petBreedingMigrationVersion', 'petBreedingReceipts',
        'petBreedingHatchReceipts', 'petBreedingProgressReceipts',
        'ryo', 'honorSeals', 'fateShards', 'chroniclePoints', 'boneCharms', 'auraStones', 'mythicSeals', 'auraDust', 'hollowShards',
        // Reviewed extension 2026-12-06: the Coast of Exiles Tide Coin wallet.
        'tideCoins',
        // Echoes of War campaign record — non-combat bookkeeping.
        'echoesOfWar', 'keeperPath', 'hallLadder', 'echoesWitnessChoices', 'eraJourneys',
        // First Pact Aura Stone payout stamp (first-pact/state), 2026-10-26.
        'firstPactAuraPaid', 'firstPactSealGift', 'firstPactJourneyTraining', 'firstPactHospitalReturn',
        'rankedWins', 'rankedLosses', 'rankedSeasonSettlementReceipts', 'pvpRewardSettlementReceipts',
        'petRankedSettlementStamp', 'playerRankedSettlementStamp', 'vanguardRewardSettlementStamp', 'warDeclarationFundingReceipts', 'warMercenaryHireReceipts',
        'aiFightRewardSettlements', 'combatMissionClaimSettlements',
        'worldAiChainWins', 'worldAiChainHeals', 'worldAiContextWins', 'worldAiPendingChain', 'worldAiPendingOutcome', 'serverHuntTrails', 'serverFieldMissionRuns', 'raidProgressionSettlements', 'serverFreeDungeonProbeReceipts',
        'createdAt', 'professionChosenAt', 'professionRespecUsed',
        // Village Stores daily cook/donate counters — non-combat bookkeeping.
        'rationsCookedDate', 'rationsCookedToday', 'storesDonatedDate', 'rationsDonatedToday', 'craftPointsDonatedToday', 'villageRareMeritDate', 'villageRareMeritToday',
    ],
    COMBAT_STRIP_TOPLEVEL_FIELDS: [
        'banditTollReceipts',
        'currentBiome', 'activeTraining', 'activeJutsuTraining',
        'acceptedMissionIds', 'missionProgress',
        // Owner-approved continuous-world cursor, 2026-10-07.
        'triggeredEvents', 'pendingAiProfileId', 'currentSector', 'worldPosition', 'worldTravelReceipt',
        'creatorAis', 'creatorEvents', 'creatorMissions', 'creatorRaids', 'creatorCards',
        'petEncounterVn', 'ancientChestVn', 'editablePets',
    ],
    STRICT_SERVER_LEDGER_CHARACTER_FIELDS: [
        'petShowdownAdmission',
        'clanExchangeSettlements', 'clanMissionPointReceipts', 'clanWarRewardReceipts', 'mentorRewardReceipts', 'clanDonationXp',
        'settledHollowGateEventIds', 'settledHollowGateCombatIds', 'hollowGatePendingOperation',
        'level', 'xp', 'experience', 'ryo', 'bankRyo',
        'honorSeals', 'fateShards', 'chroniclePoints', 'boneCharms', 'auraStones', 'auraDust',
        'mythicSeals', 'hollowShards', 'tideCoins',
        'stats', 'unspentStats', 'totalStatsTrained', 'maxHp', 'maxChakra', 'maxStamina',
        'rankTitle', 'professionXp', 'professionRank', 'auraSphereLevel',
        'jutsu',
        'professionRespecUsed',
        'hollowGateAttunement', 'rankedRating', 'petRankedRating',
        'rankedSeasonSettlementReceipts', 'pvpRewardSettlementReceipts', 'petRankedSettlementStamp', 'playerRankedSettlementStamp', 'vanguardRewardSettlementStamp', 'warDeclarationFundingReceipts', 'warMercenaryHireReceipts',
        'warGroundBountyDate', 'villageWarMissionDate', 'villageWarRaidProgress',
        'miraaWagerDate', 'miraaWagerCount',
        'petBreeding', 'petBreedingMigrationVersion', 'petBreedingReceipts',
        'petBreedingHatchReceipts', 'petBreedingProgressReceipts',
        'expeditionStartAllowance', 'expeditionStartReceipts', 'petExpeditionLog',
        // Full-admin tournament finalization owns this idempotency ledger.
        'tournamentWinReceipts',
        'aiFightRewardSettlements', 'combatMissionClaimSettlements',
        'worldAiChainWins', 'worldAiChainHeals', 'worldAiContextWins', 'worldAiPendingChain', 'worldAiPendingOutcome', 'serverHuntTrails', 'serverFieldMissionRuns', 'raidProgressionSettlements', 'serverFreeDungeonProbeReceipts',
    ],
    ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS: [
        'petShowdownAdmission',
        'clanExchangeSettlements', 'clanMissionPointReceipts', 'clanWarRewardReceipts', 'mentorRewardReceipts', 'clanDonationXp',
        'bankRyo', 'rankedRating', 'petRankedRating', 'rankedSeasonSettlementReceipts',
        'professionXp', 'professionRank', 'serverSettlementReceipts', 'pvpRewardSettlementReceipts', 'hollowGateExternalCredits', 'settledHollowGateEventIds', 'settledHollowGateCombatIds', 'hollowGatePendingOperation',
        // Reviewed 2026-10-02 extension: paid attunement is authoritative even
        // when the strict raw-save rollout flag is disabled.
        'hollowGateAttunement',
        'warGroundBountyDate', 'villageWarMissionDate', 'villageWarRaidProgress',
        'petRankedSettlementStamp', 'playerRankedSettlementStamp', 'vanguardRewardSettlementStamp', 'warDeclarationFundingReceipts', 'warMercenaryHireReceipts',
        'professionRespecUsed',
        'patreon', 'weaponElements', 'jutsu',
        'miraaWagerDate', 'miraaWagerCount',
        'petBreeding', 'petBreedingMigrationVersion', 'petBreedingReceipts',
        'petBreedingHatchReceipts', 'petBreedingProgressReceipts',
        'expeditionStartAllowance',
        'aiFightRewardSettlements', 'combatMissionClaimSettlements',
        'worldAiChainWins', 'worldAiChainHeals', 'worldAiContextWins', 'worldAiPendingChain', 'worldAiPendingOutcome', 'serverHuntTrails', 'serverFieldMissionRuns', 'raidProgressionSettlements', 'serverFreeDungeonProbeReceipts',
    ],
    SERVER_PAYOUT_CHARACTER_FIELDS: [
        'lastBankInterestAt', 'lastLoginRewardDate', 'loginStreak',
        'academyChecklistClaimed', 'academyTrialClaimed',
        'cardClashDailyWinDate', 'claimedWarCrateIds',
        'claimedVillageAgendaDate', 'claimedMapControlDate', 'warGroundBountyDate',
        'lastExpeditionClaimDate', 'expeditionsClaimedToday', 'petEscortBonusReady',
        'dailyHonorSealsEarned', 'dailyHonorSealsByTarget', 'vanguardDailyResetDate',
        'dailyDonatedSeals', 'dailyDonationDate', 'pendingCombatMissionClaims',
        'battleTowerClaimedRewards', 'battleTowerAssistRewardsClaimed', 'battleTowerMilestones',
        'dailyBattleFloors', 'dailyBattleDate', 'lastTaxDate',
    ],
    SERVER_LEDGER_TOPLEVEL_FIELDS: [
        'banditTollReceipts',
        'currentSector', 'currentTile', 'worldPosition', 'worldTravelReceipt', 'pendingTravel',
        '_trainingReceipts', 'activeTraining',
        'activeWandererQuestSeal', 'activeStoryReckoningSeal',
        'activeRiftQuestSeal', 'activeQuestbookSeal', 'questLines',
        'creatorJutsus', 'creatorAis', 'creatorMissions', 'creatorEvents',
        'creatorCards', 'creatorRaids',
    ],
    SERVER_OWNED_CLAN_POINT_FIELDS: [
        'clanPoints', 'weeklyClanPoints', 'weeklyClanPointsWeek',
        'lifetimeClanPoints', 'clanPointHistory', 'clanExchangePurchases',
        // Reviewed extension 2026-12-03: clan scroll uses spent per clan win.
        'clanScrollUses',
        // Reviewed extension 2026-12-03: the week a clan objective last paid Fate Shards.
        'clanObjectiveShardWeek',
    ],
    CURRENCY_CAP_FIELDS: [
        'fateShards', 'chroniclePoints', 'boneCharms', 'auraStones', 'auraDust',
        'mythicSeals', 'honorSeals', 'hollowShards', 'tideCoins',
    ],
    LIFETIME_COUNTER_FIELDS: [
        'totalPvpKills', 'totalAiKills', 'totalVillageRaids', 'warsWon', 'warMvpCount',
        'lifetimeWarDamage', 'monthlyPvpKills', 'dailyAiKills', 'totalPetWins',
        'totalEndlessTowerWins', 'battleTowerBestFloor', 'battleTowerRating',
        'totalTournamentsCompleted', 'totalTilesExplored', 'hollowGateWardenKills', 'hollowGateDeepestFloor',
        'rankedWins', 'rankedLosses', 'villageWarMissionsCompleted', 'villageWarMissionsLifetime',
        'totalStatsTrained', 'totalMissionsCompleted',
        'cardClashWins', 'cardClashLosses', 'cardClashDraws',
    ],
    // The four copy-if-defined groups that were separate inline loops
    // (exploration trio, chest trio, achievements quad, endless seven) — now
    // one uniform mirror loop; semantics per group were identical.
    SERVER_MIRRORED_CHARACTER_FIELDS: [
        'avatarBanner', // Only an earned selection made in Profile can replace this.
        'playerModel', // A normal save cannot change the equipped model.
        'playerModelOwnerId',
        'playerModelSlots',
        'starterWorldModel',
        'sectorBuildings', // Only authoritative counter actions advance this state.
        'residence', 'compactCase', 'resourceGathering', 'gatheringToolUses',
        'professionChosenAt', // Scroll retry fencing must survive all generic saves.
        'gearTierUnlocks', // Only a shop purchase or a craft raises it.
        'pendingGatherFinds', 'redeemedGatherFinds', 'gatherIntroSeen',
        'battleTowerRecords', // Tower settlement is the only writer.
        'battleTowerBestFloor', 'battleTowerRating', 'battleTowerClearedFloors', // Preserve confirmed progress and free Story replays.
        'hollowGateDeepestFloor', 'hollowGateDepthMilestones', // hollow-gate/descend is the only writer.
        'accountName',
        'sunscarRally', 'sunscarCaravan', 'brokerCertificates', 'brokerCrateLedger',
        'firstContract', // journal milestones are committed by existing authoritative actions, never generic saves
        'elderWinDays', 'elderRankedWinReceipts', 'villageMerit',
        'pvpKillMonth', // Monthly Anbu rankings must not accept a client-written reset month.
        'clanContribMonth', // Same for the clan counters: a client stamp re-dated last month's totals.
        'serverExploreDate', 'serverExploresToday', 'serverFreeDungeonProbeDate', 'serverFreeDungeonProbesToday', 'redeemedSectorExplorations',
        'serverChestDate', 'serverChestsToday', 'redeemedAncientChests',
        // Relic survey: world/explore appends the biome, quest accept resets it.
        // Mirrored so a client cannot write its own objective progress.
        'relicSurvey', 'relicSurveyCount',
        // Only the server migration and earned-relic settlement may write these.
        'relicRosterVersion', 'relicRewardLedger',
        'unlockedAchievements', 'achievementUnlockedAt', 'claimedAchievementRewards', 'earnedTitles',
        'endlessTowerRun', 'endlessTowerBestWave', 'totalEndlessTowerWins',
        'dailyTowerXp', 'dailyEndlessRuns', 'dailyEndlessDate', 'redeemedEndlessActions',
        // Village Stores daily cook/donate counters (api/village-stores/*).
        'rationsCookedDate', 'rationsCookedToday', 'storesDonatedDate', 'rationsDonatedToday', 'craftPointsDonatedToday', 'villageRareMeritDate', 'villageRareMeritToday',
        // Echoes of War campaign record (card-clash/ai-move echoes settle).
        'echoesOfWar', 'keeperPath', 'hallLadder', 'echoesWitnessChoices', 'eraJourneys',
        'riftFirstClears', 'riftQuestBossReceipt',
        // First Pact Aura Stone payout stamp: only first-pact/state writes it,
        // in the same save write as the stones (2026-10-26).
        'firstPactAuraPaid', 'firstPactSealGift', 'firstPactJourneyTraining', 'firstPactHospitalReturn',
        // Classified 2026-11-30 when unclassified fields stopped passing through
        // a generic save (api/save/_unknown-fields.ts): endpoint-written state
        // that had ridden the save unclassified.
        'activeQuestbook', 'activeRiftQuest', 'activeTrackerTrail', 'activeWandererFavor',
        'activeWandererQuest', 'aiKills', 'battleTowerSpireWeekKey', 'battleTowerSpireWeeklyBest',
        'petRankedWins', 'petRankedLosses', 'ranked2v2Rating', 'ranked2v2Wins', 'ranked2v2Losses',
        'questStandings', 'questTitles', 'riftCooldownUntil', 'robberStreak', 'wandererNemesis',
        // Reviewed extension 2026-12-06: Coast of Exiles standing and pledge (docs/coast-of-exiles-plan.md).
        'coastStanding', 'coastPledge', 'coastGoods',
        'warMercs', 'dailyBlackMarketCrates', 'dailyBlackMarketCratesDay',
        // Roster-only display field on the client Character type: never stored.
        'publicBloodline',
    ],
    PROGRESSION_ENTITLEMENT_CHARACTER_FIELDS: [
        'auraSphereLevel', 'redeemedAuraFeeds', 'battleTowerAscension', 'rankedSeasonsWon',
        'weeklyBossKills', 'defeatedAiIds', 'hunterRank', 'redeemedHunterRanks',
        'apexWeekClaimed', 'element', 'elements', 'claimedAwakenings',
        'redeemedAwakeningActions', 'elderFocus', 'activeDungeonRun', 'redeemedDungeonRuns',
        'redeemedHollowGateRuns', 'redeemedPetBattleTokens', 'redeemedPetExpeditionTokens',
        'claimedServerMissions', 'boneCharmClaimDays', 'petTrainingDustBoosts', 'redeemedPetGauntletRuns', 'petGauntletRewardDate',
        'petGauntletRewardCount', 'petGauntletPremiumDate', 'petGauntletFateClaimed',
        'petGauntletBoneClaimed', 'petGauntletEntryDate', 'petGauntletEntryCount',
        'redeemedWandererQuests', 'redeemedWandererAmbushes',
        'wandererAmbushRewardDate', 'wandererAmbushRewardCount', 'redeemedQuestbookRuns',
        'storyReckoningRewardDate', 'storyReckoningRewardCount', 'redeemedStoryReckonings', 'storyFieldRecords', 'activeStoryReckoning',
        // `villageUpgrades` LEFT this list on 2026-08-17 (owner ruling): village
        // upgrades became SHARED village infrastructure bought from the treasury
        // seal pool, so the character field is now a cross-validated mirror of
        // game:village-state:<slug>.upgrades rather than a per-character
        // entitlement frozen to stored. Freezing it here would have blocked the
        // mirror from ever refreshing. See api/village/_upgrade.ts.
    ],
    // The individual copy-if-array statements, unified into one loop.
    // redeemedCardClashAiSessions added in P0-2 (AI-match payout receipts) —
    // a deliberate, reviewed extension of the frozen P0-1 membership.
    // redeemedTebexPurchases added 2026-08-31 for the Tebex shard webhook: it
    // holds the Tebex transaction id, written in the same committed save as the
    // shards it paid for, which is what makes a redelivered webhook a no-op.
    // playRewardPurchaseReceipts retains Play's repeatable currency offer
    // token hashes in the same save write as the Ryo credit.
    SERVER_ARRAY_LEDGER_CHARACTER_FIELDS: [
        'sunscarExchangeReceipts',
        'redeemedTrainingTokens', 'redeemedJutsuTrainingActions', 'redeemedAiFightRewards',
        'redeemedShopPurchases', 'redeemedShopSales', 'redeemedCrafts', 'redeemedNamedForges', 'redeemedSchematicBuilds',
        'redeemedTebexPurchases',
        'tournamentWinReceipts',
        'redeemedStoryBattles', 'redeemedPetEncounters', 'claimedCreatorEvents',
        'claimedWarCrateIds', 'redeemedCardClashAiSessions',
        'redeemedPetRankedMatchTokens', 'chroniclePetWitnesses', 'chroniclePetArenaProgressReceipts',
        'expeditionStartReceipts', 'petExpeditionLog',
        'playRewardPurchaseReceipts',
    ],
    BOOLEAN_LATCH_CHARACTER_FIELDS: ['academySparClaimed', 'starterPetClaimed', 'starterCardsClaimed'],
    DAILY_CLAIM_DATE_FIELDS: ['claimedVillageAgendaDate', 'claimedMapControlDate'],
    MONOTONIC_DATE_CHARACTER_FIELDS: ['lastDailyReset', 'lastHuntReset'],
    FORBIDDEN_CREATOR_CHARACTER_FIELDS: [
        'creatorJutsus', 'creatorItems', 'creatorAis', 'creatorMissions',
        'creatorEvents', 'creatorCards', 'creatorRaids',
    ],
    PET_IDENTITY_FIELDS: [
        'id', 'rarity', 'maxLevel', 'jutsus', 'unlockedForPve', 'trait', 'element',
        'evolutionStage', 'wildSpawnable', 'role', 'subRole', 'updatedAt',
        'level', 'xp', 'hp', 'attack', 'defense', 'speed',
        'growthVersion', 'speciesBalanceVersion', 'growthBaseStats', 'growthAllocation', 'growthPoints', 'happiness', 'foodXpDay', 'foodXpUsed',
        // Reviewed extension 2026-08-31: the bond-decay stamp + the free-petting
        // budget counter must be server-owned for the same reason `happiness`
        // itself is — a client save could otherwise rewind the daily decay.
        'happinessDay', 'happinessPets',
        'training', 'expedition', 'nickname', 'loadout',
        // Ranked loadouts commit through pet/progress; stale autosaves preserve them.
        'rankedBuild',
        'templateId', 'origin', 'breedingUsesMax', 'breedingUsesRemaining',
        'paletteVariantId', 'generation', 'parentInstanceIds', 'parentTemplateIds',
        'hatchedAt', 'breedable', 'chronicleArenaWins', 'breedingSessionId',
    ],
};

const asSortedSet = (values: Iterable<string>) => [...new Set(values)].sort();

function assertSetParity(name: string, derived: Iterable<string>, frozen: readonly string[]) {
    assert.deepEqual(
        asSortedSet(derived),
        asSortedSet(frozen),
        `${name} membership diverged from the pre-manifest literal`,
    );
}

describe('state-ownership manifest parity with pre-extraction literals', () => {
    it('preserves PUBLIC_CHAR_FIELDS exactly, including order (response key order)', () => {
        assert.deepEqual([...PUBLIC_CHAR_FIELDS], FROZEN.PUBLIC_CHAR_FIELDS);
    });

    it('preserves membership of every other boundary list', () => {
        assertSetParity('PUBLIC_TOPLEVEL_FIELDS', PUBLIC_TOPLEVEL_FIELDS, FROZEN.PUBLIC_TOPLEVEL_FIELDS);
        assertSetParity('PUBLIC_COMBAT_TOPLEVEL_FIELDS', PUBLIC_COMBAT_TOPLEVEL_FIELDS, FROZEN.PUBLIC_COMBAT_TOPLEVEL_FIELDS);
        assertSetParity('SHARED_ADMIN_CONTENT_FIELDS', SHARED_ADMIN_CONTENT_FIELDS, FROZEN.SHARED_ADMIN_CONTENT_FIELDS);
        assertSetParity('COMBAT_STRIP_CHAR_FIELDS', COMBAT_STRIP_CHAR_FIELDS, FROZEN.COMBAT_STRIP_CHAR_FIELDS);
        assertSetParity('COMBAT_STRIP_TOPLEVEL_FIELDS', COMBAT_STRIP_TOPLEVEL_FIELDS, FROZEN.COMBAT_STRIP_TOPLEVEL_FIELDS);
        assertSetParity('STRICT_SERVER_LEDGER_CHARACTER_FIELDS', STRICT_SERVER_LEDGER_CHARACTER_FIELDS, FROZEN.STRICT_SERVER_LEDGER_CHARACTER_FIELDS);
        assertSetParity('ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS', ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS, FROZEN.ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS);
        assertSetParity('SERVER_PAYOUT_CHARACTER_FIELDS', SERVER_PAYOUT_CHARACTER_FIELDS, FROZEN.SERVER_PAYOUT_CHARACTER_FIELDS);
        assertSetParity('SERVER_LEDGER_TOPLEVEL_FIELDS', SERVER_LEDGER_TOPLEVEL_FIELDS, FROZEN.SERVER_LEDGER_TOPLEVEL_FIELDS);
        assertSetParity('SERVER_OWNED_CLAN_POINT_FIELDS', SERVER_OWNED_CLAN_POINT_FIELDS, FROZEN.SERVER_OWNED_CLAN_POINT_FIELDS);
        assertSetParity('CURRENCY_CAPS', Object.keys(CURRENCY_CAPS), FROZEN.CURRENCY_CAP_FIELDS);
        assertSetParity('LIFETIME_COUNTERS', Object.keys(LIFETIME_COUNTERS), FROZEN.LIFETIME_COUNTER_FIELDS);
        assertSetParity('SERVER_MIRRORED_CHARACTER_FIELDS', SERVER_MIRRORED_CHARACTER_FIELDS, FROZEN.SERVER_MIRRORED_CHARACTER_FIELDS);
        assertSetParity('PROGRESSION_ENTITLEMENT_CHARACTER_FIELDS', PROGRESSION_ENTITLEMENT_CHARACTER_FIELDS, FROZEN.PROGRESSION_ENTITLEMENT_CHARACTER_FIELDS);
        assertSetParity('SERVER_ARRAY_LEDGER_CHARACTER_FIELDS', SERVER_ARRAY_LEDGER_CHARACTER_FIELDS, FROZEN.SERVER_ARRAY_LEDGER_CHARACTER_FIELDS);
        assertSetParity('BOOLEAN_LATCH_CHARACTER_FIELDS', BOOLEAN_LATCH_CHARACTER_FIELDS, FROZEN.BOOLEAN_LATCH_CHARACTER_FIELDS);
        assertSetParity('DAILY_CLAIM_DATE_FIELDS', DAILY_CLAIM_DATE_FIELDS, FROZEN.DAILY_CLAIM_DATE_FIELDS);
        assertSetParity('MONOTONIC_DATE_CHARACTER_FIELDS', MONOTONIC_DATE_CHARACTER_FIELDS, FROZEN.MONOTONIC_DATE_CHARACTER_FIELDS);
        assertSetParity('FORBIDDEN_CREATOR_CHARACTER_FIELDS', FORBIDDEN_CREATOR_CHARACTER_FIELDS, FROZEN.FORBIDDEN_CREATOR_CHARACTER_FIELDS);
        assertSetParity('PET_IDENTITY_FIELDS', PET_IDENTITY_FIELDS, FROZEN.PET_IDENTITY_FIELDS);
    });

    it('keeps every cap record at zero (gains only via domain endpoints)', () => {
        assert.ok(Object.values(CURRENCY_CAPS).every((v) => v === 0), 'currency gain caps are all 0');
        assert.ok(Object.values(LIFETIME_COUNTERS).every((v) => v === 0), 'lifetime counter deltas are all 0');
    });
});
