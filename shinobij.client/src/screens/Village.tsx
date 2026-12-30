import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { VillageScene } from "../components/VillageScene";
import { getVillageView } from "../lib/village-view";
import { VILLAGE_TO_KEY, villageMapPreview } from "../lib/facility-thumbs";
import type { Biome, Screen, WeatherType } from "../types/core";
import { villagePageImage } from "../lib/village-page-image";
import type { Character } from "../types/character";
import { SceneAmbience } from "../components/SceneAmbience";
import { SceneCritters } from "../components/SceneCritters";
import { DayNightSky } from "../components/DayNightSky";
import { JourneyGuide } from "../components/JourneyGuide";
import { preloadScreen } from "../lib/screen-preload";
import { VILLAGE_FACILITIES, type FacilityEntry, type FacilityId } from "../lib/facility-presentation";
import { VillageFacilityTile } from "../components/VillageFacilityTile";
import { VillageSafetySeal } from "../components/VillageSafetySeal";
import { CircuitNotice } from "../features/dojo-circuit/CircuitEntry";
import "../styles/village-map.css";

// Keep keyboard traversal in the same order as the visible rows. The last
// four compact destinations are the market stalls at the village entrance.
const phoneOrder: FacilityId[] = [
    "story-hall", "town-hall", "clan-hall",
    "battle-arena", "stat-training", "jutsu-training",
    "home", "village-home", "hospital",
    "mission-hall", "world-map", "card-hall",
    "shop", "bank", "cafeteria", "tavern",
];
const phoneFacilities = [...VILLAGE_FACILITIES].sort((a, b) => phoneOrder.indexOf(a.id) - phoneOrder.indexOf(b.id));
const phoneMap = typeof window !== "undefined" ? window.matchMedia?.("(max-width: 599px)") : null;
function subscribeToMap(change: () => void) {
    phoneMap?.addEventListener("change", change);
    return () => phoneMap?.removeEventListener("change", change);
}

// Ambience tuned to each village's painted scene: snow over Frostfang, drifting
// petals over Moonshadow, leaves over the forest villages, rain over Stormveil's
// storm-coast. Drives the same SceneAmbience overlay used in sector views.
const VILLAGE_AMBIENCE: Record<string, { biome: Biome; weather?: WeatherType }> = {
    "Frostfang Village": { biome: "snow" },
    "Stormveil Village": { biome: "forest", weather: "rain" },
    "Ashen Leaf Village": { biome: "forest" },
    "Moonshadow Village": { biome: "shadow" },
};

export function Village({ character, setScreen }: { character: Character; setScreen: (screen: Screen) => void }) {
    const compact = useSyncExternalStore(subscribeToMap, () => !!phoneMap?.matches, () => false);
    const characterVillage = character.village;
    const [view, setView] = useState(getVillageView);
    const place = VILLAGE_TO_KEY[characterVillage];
    const preview = villageMapPreview(characterVillage);
    const tile = (location: FacilityEntry) => (
        <VillageFacilityTile key={location.screen} id={location.id} village={characterVillage}
            preload={() => preloadScreen(location.screen, character.storyVillage || character.village)}
            enter={() => setScreen(location.screen)} />
    );
    const ambience = VILLAGE_AMBIENCE[characterVillage] ?? VILLAGE_AMBIENCE["Frostfang Village"];

    return (
        <div className="stormveil-village-screen">
            <CircuitNotice village={characterVillage} playerName={character.name} onOpen={() => setScreen('dojoCircuit')} />

            {view === 'walk' && place ? <>
                <div className="village-walk-guide">
                    <JourneyGuide key={character.name} character={character} setScreen={setScreen} />
                </div>
                <VillageScene key={place} place={place} character={character} setScreen={setScreen}
                    fallback={() => setView('menu')} destinations={VILLAGE_FACILITIES.map(site => ({
                        id: site.id, name: site.name, action: () => setScreen(site.screen),
                    }))} />
            </> : <div
                className="stormveil-map"
                style={{
                    "--map-original": `url(${villagePageImage(characterVillage)})`,
                    "--map-preview": preview ? `url(${preview})` : undefined,
                } as CSSProperties}
            >
                <DayNightSky className="amb-under" />
                <SceneAmbience className="amb-under" biome={ambience.biome} weather={ambience.weather} />
                <SceneCritters className="amb-under" biome={ambience.biome} density={0.9} />
                <JourneyGuide key={character.name} character={character} setScreen={setScreen} />
                <nav className="village-destinations" aria-label="Village destinations">
                    {compact ? phoneFacilities.map(tile) : VILLAGE_FACILITIES.map(tile)}
                    <VillageSafetySeal village={characterVillage} />
                </nav>
            </div>}
        </div>
    );
}
