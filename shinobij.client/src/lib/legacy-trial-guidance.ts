import { LEGACY_GATHERING_SKILLS } from "../../../shared/legacy-discovery";

/** Active-trial guidance only; qualification formulas and rarity stay hidden. */
export function legacyTrialHint(stat: string): string {
    if (/^(ninjutsu|genjutsu|taijutsu|bukijutsu)(Kills|Damage)$/.test(stat))
        return "Use your permanent specialty in rewarded PvE or eligible player battles. Practice does not count.";
    if (stat === "pveKills")
        return "Claim a combat mission victory or win a rewarded Arena AI fight before the daily soft cap. Practice fights do not count.";
    if (stat === "rankedWins") return "Win a ranked shinobi match. Pet matches have a separate record.";
    if (stat === "sameRankWins") return "Defeat a player in your level band. Repeated opponents give less credit until the next UTC day.";
    if (stat === "higherLevelWins") return "Beat an opponent at least five levels higher. At level 96 or above, a ranked win against a player whose rating is 100 or more above yours also counts.";
    if (stat === "defensiveWins" || stat === "sectorDefenses")
        return "Defend your village on guard duty or win as the defender in a sector war.";
    if (stat === "warPvpKills") return "Win a sector war battle against another player or defeat a village guard while raiding.";
    if (stat === "pvpWins" || stat === "pvpKills")
        return "Win a player battle. Repeated opponents earn less credit until the next UTC day.";
    if (stat === "towerCleanClears") return "Win a Battle Tower floor without any squad knockout. You can repeat an accessible floor. Spire is optional.";
    if (stat === "towerParClears") return "Win an accessible Battle Tower floor within its listed round par.";
    if (stat === "towerMechanicClears") return "Win a Battle Tower floor after disrupting a pylon, baiting a charge, or evading a marked strike.";
    if (stat === "towerClears") return "Complete verified Battle Tower victories. Repeated accessible floors count.";
    if (stat === "riftQuests") return "Finish the Rift run, exit it, then claim its quest from the giver. A boss defeat alone is insufficient.";
    if (stat === "gatheringClaims") return `Collect saved gathering finds or succeed at ${LEGACY_GATHERING_SKILLS}. Each successful claim counts once.`;
    if (stat === "craftsCompleted") return "Forge actual items from materials. Currency conversions, purchases and failed crafts do not count.";
    if (stat === "professionActions") return "Heal another player, win an eligible Vanguard battle, finish a Tamer expedition or contribute to a Clan Boss operation.";
    if (stat === "clanBossOperations") return "Actively contribute to a victorious Clan Boss operation. Idling in the party does not count.";
    if (stat === "healingDone") return "Restore missing HP in verified battles. Basic Heal and recovery effects count up to the target’s missing HP.";
    if (stat === "shieldsApplied") return "Grant shields in verified battles. Each successful shield grant counts.";
    if (stat === "damageBlocked") return "Let shields absorb actual incoming damage in verified battles. Shield expiry is not absorption.";
    if (stat === "petExpeditions") return "Complete and collect server-sealed pet expeditions.";
    if (stat === "petDuelWins") return "Win a ranked pet duel or a rewarded pet battle. AI wins count before the daily reward cap. Casual sparring does not.";
    if (stat === "cardClashWins") return "Win supported Chronicle Showdown matches. Eligible AI matches count.";
    if (stat === "hollowGateClears") return "Complete a qualifying Hollow Gate extraction. Leaving an unfinished run earns no credit.";
    if (stat === "dungeonClears") return "Complete a verified Hidden Dungeon or qualifying Hollow Gate clear.";
    if (stat === "villageDonations") return "Donate currency or items to the village treasury. Progress tracks the credited ryo value. Daily limits apply to seals and charms.";
    if (stat === "raidsCompleted") return "Finish a village raid or a successful infiltration.";
    if (stat === "warContribution") return "Complete village raids or infiltrations, or defeat an opposing player in a sector war.";
    if (stat === "wandererQuests") return "Finish and claim Wanderer or Emissary quests.";
    if (stat === "sectorDiscoveries") return "Accept a gift or use a service from a Wanderer. Each encounter counts once.";
    if (stat === "hiddenFinds") return "Complete eligible Wanderer ambush gauntlets.";
    if (stat === "huntCompletions") return "Finish and claim Hunter Guild hunts.";
    if (stat === "missionCompletions") return "Finish and claim eligible missions. Academy checklists do not count.";
    if (stat === "eliteKills") return "Defeat credited elites in Hollow Gate, Wanderer ambushes and other supported settlements.";
    return "Complete rewarded, server-verified activity after this trial started, then check progress.";
}
