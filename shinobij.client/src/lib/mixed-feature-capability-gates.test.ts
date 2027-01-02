import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function between(text: string, start: string, end: string): string {
    const from = text.indexOf(start);
    assert.notEqual(from, -1, `missing source boundary: ${start}`);
    const to = text.indexOf(end, from + start.length);
    assert.notEqual(to, -1, `missing source boundary: ${end}`);
    return text.slice(from, to);
}

describe("mixed-feature public capability wiring", () => {
    it("fails Clan Boss core closed while retaining party-off solo and recovery paths", () => {
        const hall = source("../screens/ClanHall.tsx");
        const boss = source("../screens/ClanBoss.tsx");
        const api = source("./clan-boss-api.ts");

        assert.match(hall, /const bossTabAvailability = useCapabilityViewAvailability\("clanBoss"\)/);
        assert.match(hall, /const bossTabEnabled = bossTabAvailability === "available"/);
        assert.match(hall, /if \(bossTabAvailability === "unavailable" && view === "boss"\) setView\("overview"\)/);
        assert.match(hall, /const ClanBoss = lazyWithRetry\(\(\) => import\("\.\/ClanBoss"\)/);
        assert.doesNotMatch(hall, /from "\.\/ClanBoss"/);
        assert.match(hall, /\{bossTabEnabled && <button[\s\S]*>Boss<\/button>\}/);
        assert.match(hall, /view === "boss" && bossTabAvailability !== "unavailable" && \(\s*<Suspense fallback=\{<p role="status">[^<]+<\/p>\}>\s*<ClanBoss/);
        assert.doesNotMatch(api, /clanBoss\.v1|clanBossEnabled/);

        assert.match(boss, /useCapabilityViewAvailability\("clanBoss"\)/);
        assert.match(boss, /useCapabilityViewAvailability\("clanBossParties"\)/);
        assert.match(boss, /useCapabilityMutationAvailability\("clanBoss"\)/);
        assert.match(boss, /useCapabilityMutationAvailability\("clanBossParties"\)/);
        assert.match(boss, /partiesAvailable \? fetchClanBossParty\(character\.name\) : Promise\.resolve\(null\)/);
        const partyPoll = between(boss, "useEffect(() => {\n        if (!clanBossAvailable || !partiesUsable) return;", "}, [character.name, clanBossAvailable, partiesUsable]);");
        assert.match(partyPoll, /fetchClanBossParty/);
        const recoveryPoll = between(boss, "useEffect(() => {\n        if (!clanBossAvailable || fight) return;", "}, [character.name, clanBossAvailable, fight]);");
        assert.match(recoveryPoll, /fetchMyRun/);
        assert.doesNotMatch(recoveryPoll, /partiesAvailable/);
        assert.match(boss, /partyState\?\.errorCode === "parties-disabled"/);
        assert.match(boss, /const soloCompatibility = !partiesUsable/);
        assert.match(boss, /const party = partiesUsable \? partyState\?\.party : undefined/);
        assert.match(boss, /if \(fight && !clanBossActionsAvailable\)/);
        assert.match(boss, /Status and accepted-operation recovery remain available/);
    });

    it("gates breeding starts separately while keeping session reads and hatch recovery visible", () => {
        const home = source("../screens/Home.tsx");
        const barn = source("../components/PetBreedingBarn.tsx");
        const app = source('../App.tsx');
        const incubator = source('../components/PetEggIncubator.tsx');

        assert.match(home, /<PetBreedingBarn/);
        assert.match(barn, /useCapabilityViewAvailability\(\)/);
        assert.match(barn, /useCapabilityMutationAvailability\("petBreedingStarts"\)/);
        assert.match(barn, /const canStart = !session && breedingStartsAvailable && pairingEligible;/);
        assert.match(barn, /const confirmOpen = canStart && confirmation === pairingKey;/);
        const confirmStart = between(barn, "async function confirmStart()", 'return <section className="breeding-barn"');
        const submit = confirmStart.indexOf("startPetBreeding(");
        assert.ok(submit > 0);
        assert.match(confirmStart.slice(0, submit), /if \(!confirmOpen \|\| !capabilityAdmissionAllowed\(mutationAvailability\("petBreedingStarts"\)\).*\) return;/);
        assert.match(app, /character && gameplayMutationsOpen && [^\n]*<PetEggIncubator/);
        assert.match(incubator, /hatchPetBreeding/);
        assert.doesNotMatch(incubator, /breedingStartsAvailable/);
        assert.match(incubator, /if \(!hatchSessionId \|\| blocked/);
        assert.match(barn, /if \(!breedingReadAvailable\) return;[\s\S]*window\.setTimeout\(\(\) => void refresh\(controller\.signal\), 0\)/, "one initial reconciliation read remains available for stale or cross-device sessions");
        // The repeating session read is armed through lib/poll's visiblePoll (it
        // pauses while the tab is hidden and jitters the interval), not a bare
        // setInterval. What this pins is unchanged: the capability gate and the
        // tracked-session guard both precede whatever schedules that read.
        assert.match(barn, /if \(!breedingReadAvailable \|\| !trackedSessionId\) return;[\s\S]*visiblePoll\(/);
        assert.match(barn, /BreedingCountdown[\s\S]*onElapsed=\{\(\) => void refresh\(\)\}/);
        assert.match(barn, /<PetEggCard session=\{session\}/);
    });

    it("uses the shared Legacy capability without probing definitions for availability", () => {
        const legacy = source("./legacy.ts");
        const hall = source("../screens/HallOfLegends.tsx");
        const briefing = source("../components/DailyBriefingModal.tsx");
        const profile = source("../screens/Profile.tsx");
        const tavern = source("../screens/VillageTavern.tsx");
        const userView = source("../screens/UserView.tsx");

        assert.match(legacy, /useCapabilityViewAvailability\("legacy"\)/);
        assert.match(legacy, /useCapabilityMutationAvailability\("legacy"\)/);
        assert.match(legacy, /capabilityViewAvailability\(liveCapabilitiesStore\.getSnapshot\(\), "legacy"\)/);
        assert.match(legacy, /capabilityMutationAvailability\(liveCapabilitiesStore\.getSnapshot\(\), "legacy"\)/);
        assert.doesNotMatch(legacy, /legacyProbe|legacyAvailabilityListeners|fetchLegacyDefinitions\(\)\.then/);

        assert.match(hall, /LEGACY_HALL_TABS = new Set<LbTab>\(\["legends", "eras"\]\)/);
        assert.match(hall, /!legacyAvailable && LEGACY_HALL_TABS\.has\(selectedTab\) \? "ranked" : selectedTab/);
        assert.match(hall, /if \(tab !== "news" && \(!legacyAvailable \|\| \(tab !== "legends"/);
        assert.match(hall, /\{ id: "news",\s+label: "World news"/);
        for (const tab of ["ranked", "kills", "weeklyBoss", "professions"]) {
            assert.match(hall, new RegExp(`\\{ id: "${tab}"`));
        }

        assert.match(briefing, /if \(!shouldShow\) return;/);
        assert.match(briefing, /const hasAwakenedFirstElement = getCharacterElements\(character\)\.length > 0;/);
        assert.match(briefing, /!dismissed && tutorialDone && hasAwakenedFirstElement && !quiet && !storyActive/,
            "the Daily Briefing must wait until the first awakening handoff is complete");
        assert.match(briefing, /const quiet = firstSessionQuiet\(character, now\);/,
            "a fresh graduate's first field-journal step comes before the Briefing");
        assert.match(briefing, /if \(legacyAvailable\) void fetchEras/);
        assert.match(briefing, /\{legacyAvailable && activeEra/);
        assert.match(briefing, /\{worldNews\.length > 0/);
        assert.match(briefing, /if \(!shouldShow \|\| !legacyAvailable\) return;\s*if \(character\.legacy \|\| character\.level >= LEGACY_MIN_LEVEL\) return;/);
        assert.match(briefing, /\{legacyAvailable && !character\.legacy && character\.level < LEGACY_MIN_LEVEL && rumor\?\.characterName === character\.name/);

        assert.doesNotMatch(profile, /isLegacyServerLive/);
        assert.match(profile, /const legacyLive = legacyAvailable/);
        assert.match(profile, /const legacyActionsAvailable = useLegacyMutationAvailability\(\)/);
        const stylePurchase = between(profile, "async function purchaseTitleStyle", "async function purchaseTitleIcon");
        assert.ok(stylePurchase.indexOf('mutationAvailability("legacy")') < stylePurchase.indexOf("purchase-title-style"));
        assert.match(stylePurchase, /gameConfirm[\s\S]*mutationAvailability\("legacy"\)[\s\S]*purchase-title-style/);
        assert.match(profile, /disabled=\{profileMutationBusy \|\| !legacyActionsAvailable\}/);
        assert.match(profile, /Legacy title purchases are temporarily paused\. Your current title remains visible/);
        assert.doesNotMatch(tavern, /isLegacyServerLive/);
        assert.match(tavern, /const legacyAvailable = useLegacyAvailability\(\)/);
        assert.match(userView, /if \(!legacyAvailable \|\| !viewedLegacyId\) return;/);
    });

    it("presents Weekly Boss guard-cycle status without gating the core fight", () => {
        const arena = source("../screens/WeeklyBossArena.tsx");
        assert.match(arena, /useCapabilityViewAvailability\("weeklyBossGuardCycle"\)/);
        assert.match(arena, /useCapabilityViewAvailability\(\)/);
        assert.match(arena, /useCapabilityMutationAvailability\(\)/);
        assert.match(arena, /guard cycle is temporarily disabled\. The core fight remains available/);
        const launch = between(arena, "async function launchAuthoritativeFight()", "async function recoverAuthoritativeFight");
        const recovery = between(arena, "async function recoverAuthoritativeFight()", "async function settleAuthoritativeFight");
        assert.match(launch, /kind: "startFight"/);
        assert.ok(launch.indexOf("weeklyBossActionsAvailable") < launch.indexOf('kind: "startFight"'));
        assert.ok(launch.indexOf("mutationAvailability()") < launch.indexOf('kind: "startFight"'));
        assert.match(launch, /kind: "startFight", weekKey: bossState\?\.weekKey/);
        assert.doesNotMatch(launch, /guardCycleAvailability/);
        assert.match(recovery, /capabilityAdmissionAllowed\(viewAvailability\(\)\)[\s\S]*recoverFight=1&weekKey=/);
        assert.match(recovery, /weekly-boss-recovery-needs-finalization[\s\S]*capabilityAdmissionAllowed\(mutationAvailability\(\)\)[\s\S]*kind: "resumeFight"/);
        assert.doesNotMatch(arena, /if \(fight && !weeklyBossActionsAvailable\)/, "a mutation freeze must not unmount the accepted fight");
        assert.match(arena, /if \(fight\)[\s\S]*!weeklyBossActionsAvailable[\s\S]*accepted fight stays mounted[\s\S]*<WeeklyBossFight/);
        assert.match(arena, /const acceptedFightRecoveryNeeded = lockedOut \|\| staminaBlocked \|\| !weeklyBossActionsAvailable/);
        // Roaming mode has no fight button on this screen, so the read-only
        // recovery probe is offered there unconditionally.
        assert.match(arena, /\(roaming \|\| acceptedFightRecoveryNeeded\) && \([\s\S]*disabled=\{startingFight \|\| !weeklyBossViewOpen\}[\s\S]*Check for interrupted fight/);
        assert.doesNotMatch(arena, />Resume accepted fight</, "the probe must not claim a run exists before the server confirms it");
        assert.match(arena, /disabled=\{startingFight \|\| !weeklyBossActionsAvailable \|\| expired \|\| lockedOut \|\| contributionDisabled \|\| staminaBlocked\}/);
    });

    it("keeps cached World Map operations visible but blocks fresh Village War, Anbu, and Legacy mutations", () => {
        const worldMap = source("../screens/WorldMap.tsx");
        const sageModal = source("../components/SageOfferModal.tsx");
        const wandererDialog = source("../components/WorldWandererDialog.tsx");

        assert.match(worldMap, /useCapabilityViewAvailability\("villageWar"\)/);
        assert.match(worldMap, /useCapabilityMutationAvailability\("villageWar"\)/);
        assert.match(worldMap, /useCapabilityViewAvailability\("hushInfiltration"\)/);
        assert.match(worldMap, /useCapabilityMutationAvailability\("hushInfiltration"\)/);
        const mercenaryAdmission = between(worldMap, "async function engageRoamingMerc", "function dismissWandererDialog");
        const permission = mercenaryAdmission.indexOf('mutationAvailability("villageWar")');
        assert.ok(permission >= 0 && mercenaryAdmission.indexOf("visit.engage(w.id)") > permission);
        assert.ok(mercenaryAdmission.indexOf("if (!visit || !isCurrent?.())") > permission);
        assert.ok(mercenaryAdmission.indexOf("if (!visit || !isCurrent?.())") < mercenaryAdmission.indexOf("visit.engage(w.id)"));
        assert.match(worldMap, /mutationAvailability\("hushInfiltration"\)[\s\S]*setVaultRaid\(vaultPrompt\)/);
        assert.match(worldMap, /vaultRaid && createPortal\([\s\S]*hushAdmissionOpen \? \([\s\S]*<HushVaultRaid[\s\S]*Anbu operation paused[\s\S]*vault run remains recoverable/);
        assert.match(worldMap, /if \(legacyAvailable\) return;[\s\S]*setSageOffer\(null\);[\s\S]*setSageVnEvent\(null\);[\s\S]*setSageChoiceOpen\(false\)/);
        assert.match(worldMap, /legacyAvailable && sageChoiceOpen && sageOffer/);
        assert.match(worldMap, /const wandererLegacyTrial = legacyAvailable && character\.legacy && wandererDialogEmissary/);
        assert.match(worldMap, /legacyTrial=\{wandererLegacyTrial\}/);
        assert.doesNotMatch(wandererDialog, /\b(?:legacyAvailable|mutationAvailability|capabilityAdmissionAllowed|EmissaryTrialPanel)\b/);
        assert.match(worldMap, /actionsAllowed=\{legacyActionsAvailable\}/);
        assert.match(worldMap, /canMutate=\{\(\) => capabilityAdmissionAllowed\(mutationAvailability\("legacy"\)\)\}/);
        assert.match(sageModal, /if \(!actionsAllowed \|\| !canMutate\(\)\)/);
    });
});
