import bankHero from "../assets/facilities/bank.webp";
import cafeteriaHero from "../assets/facilities/cafeteria.webp";
import hospitalHero from "../assets/facilities/hospital.webp";
import tavernHero from "../assets/facilities/tavern.webp";
import townHallHero from "../assets/town-hall/town-hall-command-center.webp";
import type { Screen } from "../types/core";

export type FacilityId =
  | "battle-arena"
  | "story-hall"
  | "town-hall"
  | "bank"
  | "shop"
  | "clan-hall"
  | "hospital"
  | "mission-hall"
  | "cafeteria"
  | "tavern"
  | "stat-training"
  | "jutsu-training"
  | "world-map"
  | "home"
  | "village-home"
  | "pet-yard"
  | "card-hall";

export type FacilityPresentation = {
  name: string;
  screen: Screen;
  hero: string;
  accent: string;
  mapX: string;
  mapY: string;
  showOnVillageMap: boolean;
};

// Facility card icons are painted per village and resolved at render time via
// lib/facility-thumbs.ts. The village map shows the emblem plus the name only.
function facility(
  name: string, screen: Screen, hero: string,
  accent: string, mapX: string, mapY: string, showOnVillageMap = true,
): FacilityPresentation {
  return { name, screen, hero, accent, mapX, mapY, showOnVillageMap };
}

// Rooms with a foreground masthead keep its full-resolution import. The other
// paintings appear behind the menu at 16% opacity. Rebuild with gen-menu-art.mjs.
export const FACILITY_PRESENTATION: Record<FacilityId, FacilityPresentation> = {
  "battle-arena": facility("Battle Arena", "battleArena", "/ui/menu-v1/room-battle-arena.webp", "#ef7b62", "11%", "25%"),
  "story-hall": facility("Story Hall", "storyHall", "/ui/menu-v1/room-story-hall.webp", "#d4a8ff", "30%", "22%"),
  "town-hall": facility("Town Hall", "townHall", townHallHero, "#e6b85c", "50%", "21%"),
  "clan-hall": facility("Clan Hall", "clan", "/ui/menu-v1/room-clan-hall.webp", "#8fc6e8", "70%", "22%"),
  "card-hall": facility("Card Hall", "shinobiTiles", "/ui/menu-v1/room-card-hall.webp", "#ab91e8", "89%", "25%"),

  "stat-training": facility("Stat Training", "training", "/ui/menu-v1/room-stat-training.webp", "#dc805d", "11%", "50%"),
  "jutsu-training": facility("Jutsu Training", "jutsuTraining", "/ui/menu-v1/room-jutsu-training.webp", "#68cde6", "30%", "50%"),
  "village-home": facility("Home", "villageHome", "/ui/menu-v1/room-village-home.webp", "#ddb462", "50%", "50%"),
  home: facility("Pet Home", "home", "/ui/menu-v1/room-home.webp", "#8fca8d", "70%", "50%"),
  hospital: facility("Hospital", "hospital", hospitalHero, "#75d4a8", "89%", "50%"),

  shop: facility("Shop", "shop", "/ui/menu-v1/shop.webp", "#df9a55", "10%", "75%"),
  bank: facility("Bank", "bank", bankHero, "#d9b35d", "26%", "75%"),
  "mission-hall": facility("Mission Hall", "missions", "/ui/menu-v1/room-mission-hall.webp", "#d98769", "42%", "75%"),
  "world-map": facility("World Map", "worldMap", "/ui/menu-v1/room-world-map.webp", "#78bfd2", "58%", "75%"),
  cafeteria: facility("Noodle Den", "cafeteria", cafeteriaHero, "#e59a56", "74%", "75%"),
  tavern: facility("Tavern", "tavern", tavernHero, "#c87e68", "90%", "75%"),

  "pet-yard": facility("Pet Yard", "pets", "/ui/menu-v1/room-pet-yard.webp", "#8fca8d", "70%", "50%", false),
};

export type FacilityEntry = FacilityPresentation & { id: FacilityId };

// Object.entries loses the key type, so re-assert it — every entry carries its
// FacilityId so the Village map can resolve the per-village themed thumbnail.
export const VILLAGE_FACILITIES: FacilityEntry[] =
  (Object.entries(FACILITY_PRESENTATION) as [FacilityId, FacilityPresentation][])
    .map(([id, presentation]) => ({ id, ...presentation }))
    .filter((entry) => entry.showOnVillageMap);
