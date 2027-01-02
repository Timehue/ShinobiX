import { useEffect } from "react";

import { notifyScreen } from "../lib/perfTelemetry";
import type { Screen } from "../types/core";
import { TravelingOverlay } from "./TravelingOverlay";
import { JourneySeal } from "./JourneySeal";
import { isWorldMapZoomEnabled } from "../lib/world-map-zoom-preference";

const SCREEN_MESSAGES: Record<Screen, string> = {
    start: "Loading Shinobi Journey",
    professionPicker: "Loading Professions",
    village: "Entering Village",
    battleLog: "Opening Battle Log",
    dojoCircuit: "Preparing Dojo Circuit",
    clanTown: "Entering Clan Town",
    worldCrisis: "Loading World Crisis",
    premiumShop: "Opening Premium Shop",
    grandMarketplace: "Entering Grand Marketplace",
    centralHub: "Entering Central",
    petShowdown: "Preparing Training Grounds",
    firstPact: "Opening The First Pact",
    petColiseum: "Entering Pet Coliseum",
    villageHome: "Returning Home",
    eventPetBattle: "Preparing Companion Challenge",
    eventTiles: "Preparing Card Challenge",
    hunting: "Entering Shinobi Outpost",
    shinobiCouncil: "Opening Shinobi Council",
    userHub: "Loading Users",
    userView: "Loading Shinobi Profile",
    catacombs: "Entering Catacombs",
    villageWar: "Loading Village War",
    villageWarMap: "Loading War Map",
    tilecardsDuel: "Restoring Card Duel",
    sectorCard: "Restoring Sector Card Duel",
    sectorPet: "Restoring Sector Pet Battle",
    sectorGarrison: "Approaching the Garrison",
    clanWarPet: "Restoring Clan Pet Battle",
    clanWar2v2: "Restoring Clan Battle",
    cardClashFreePlay: "Preparing Chronicle Showdown",
    guides: "Opening Guides",
    adminLogin: "Loading Admin Login",
    adminPanel: "Loading Admin Tools",
    arena: "Preparing Arena",
    battleArena: "Preparing Arena",
    arenaDistrict: "Loading Arena District",
    bloodlineMaker: "Opening Bloodline Awakening",
    worldMap: "Loading World Map",
    storyHall: "Loading Story Hall",
    storyBoss: "Loading Story Scene",
    training: "Loading Training Grounds",
    jutsuTraining: "Loading Jutsu Training",
    missions: "Loading Missions",
    profile: "Loading Profile",
    settings: "Loading Settings",
    bank: "Loading Bank",
    shop: "Loading Shop",
    hospital: "Loading Hospital",
    cafeteria: "Loading Noodle Den",
    townHall: "Loading Town Hall",
    clan: "Loading Clan Hall",
    petArena: "Preparing Pet Arena",
    petLadder: "Loading Pet Ladder",
    battleTowers: "Loading Battle Towers",
    dungeon: "Entering Dungeon",
    hollowGateShrine: "Restoring Shrine",
    hollowGateTiles: "Restoring Seal Trial",
    pvpBattle: "Restoring Battle",
    inventory: "Loading Inventory",
    logbook: "Loading Logbook",
    professions: "Loading Professions",
    pets: "Loading Pet Yard",
    home: "Loading Pet Home",
    shinobiTiles: "Loading Card Hall",
    weeklyBoss: "Loading World Bosses",
    tavern: "Loading Tavern",
    messages: "Loading Mail",
    hallOfLegends: "Loading Hall of Legends",
    sunscarFestival: "Loading Sunscar Festival",
    echoesOfWar: "Loading Echoes of War",
    endlessTower: "Loading Endless Tower",
};

export function ScreenLoadingFallback({ screen, travelingUntil = 0 }: { screen: Screen; travelingUntil?: number }) {
    useEffect(() => { notifyScreen(screen); }, [screen]);

    // A refresh mid-trip reopens the World Map, but the map is a lazy chunk and
    // the trip keeps running in real time while it downloads. The mask lives in
    // WorldMap, so a slow load used to spend the whole remaining trip on this
    // generic card and never show "Traveling" at all. Show the mask here too.
    if (screen === "worldMap" && travelingUntil > 0) return <TravelingOverlay arrivalAt={travelingUntil} />;

    return <ScreenStatus message={SCREEN_MESSAGES[screen] ?? "Loading…"} atlas={screen === "worldMap" && isWorldMapZoomEnabled()} />;
}

export function ScreenStatus({ message, atlas = false }: { message: string; atlas?: boolean }) {
    return (
        <div className={atlas ? "lazy-screen-fallback atlas-pending" : "lazy-screen-fallback"}
            role="status" aria-live="polite" aria-busy="true">
            <div className="screen-status">
                <JourneySeal />
                <strong>{message}</strong>
                <span className="screen-loading-rule" aria-hidden="true" />
            </div>
        </div>
    );
}
