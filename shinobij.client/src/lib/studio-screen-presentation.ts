import { FACILITY_PRESENTATION, type FacilityId, type FacilityPresentation } from "./facility-presentation";
import type { Screen } from "../types/core";

export type StudioScreenFamily =
  | "archive"
  | "civic"
  | "clan"
  | "combat"
  | "companion"
  | "frontier"
  | "town";

export type StudioScreenPresentation = {
  family: StudioScreenFamily;
  artwork: string;
  facility?: FacilityPresentation;
};

// Backgrounds sit under the signed-in shell at 16% opacity. Full-size art
// belongs to foreground panels. Rebuild these copies with gen-menu-art.mjs.
const archive = {
  family: "archive",
  artwork: "/ui/menu-v1/backdrop-archive.webp",
} as const;

const civic = {
  family: "civic",
  artwork: "/ui/menu-v1/backdrop-civic.webp",
} as const;

const clan = {
  family: "clan",
  artwork: FACILITY_PRESENTATION["clan-hall"].hero,
} as const;

const combat = {
  family: "combat",
  artwork: "/ui/menu-v1/backdrop-combat.webp",
} as const;

const companion = {
  family: "companion",
  artwork: "/ui/menu-v1/backdrop-companion.webp",
} as const;

const frontier = {
  family: "frontier",
  artwork: "/ui/menu-v1/backdrop-frontier.webp",
} as const;

const town = {
  family: "town",
  artwork: FACILITY_PRESENTATION["town-hall"].hero,
} as const;

function atFacility(base: StudioScreenPresentation, facilityId: FacilityId, backdrop?: string): StudioScreenPresentation {
  const facility = FACILITY_PRESENTATION[facilityId];
  return { ...base, artwork: backdrop ?? facility.hero, facility };
}

export const STUDIO_SCREEN_PRESENTATION: Record<Screen, StudioScreenPresentation> = {
  start: archive,
  adminLogin: archive,
  adminPanel: archive,
  professionPicker: companion,
  professions: companion,
  village: civic,
  clanTown: civic,
  profile: archive,
  settings: archive,
  inventory: archive,
  logbook: archive,
  battleLog: archive,
  training: atFacility(combat, "stat-training"),
  jutsuTraining: atFacility(combat, "jutsu-training"),
  missions: atFacility(archive, "mission-hall"),
  arena: atFacility(combat, "battle-arena"),
  battleArena: atFacility(combat, "battle-arena"),
  arenaDistrict: atFacility(combat, "battle-arena"),
  dojoCircuit: combat,
  bloodlineMaker: archive,
  clan: atFacility(clan, "clan-hall"),
  worldMap: atFacility(frontier, "world-map"),
  worldCrisis: frontier,
  townHall: atFacility(town, "town-hall"),
  bank: atFacility(civic, "bank"),
  shop: atFacility(civic, "shop"),
  premiumShop: atFacility(civic, "shop", "/ui/menu-v1/bank.webp"),
  grandMarketplace: atFacility(civic, "shop", "/ui/menu-v1/market.webp"),
  hospital: atFacility(civic, "hospital"),
  cafeteria: atFacility(civic, "cafeteria"),
  storyHall: atFacility(archive, "story-hall"),
  storyBoss: combat,
  sunscarFestival: civic,
  centralHub: archive,
  petArena: atFacility(companion, "pet-yard"),
  petShowdown: atFacility(companion, "pet-yard"),
  firstPact: { family: "companion", artwork: "/ui/menu-v1/backdrop-pact.webp" },
  // The paid Coliseum bout shares the Showdown presentation — same arena.
  petColiseum: atFacility(companion, "pet-yard"),
  petLadder: atFacility(companion, "pet-yard"),
  villageHome: atFacility(civic, "village-home"),
  home: atFacility(companion, "home"),
  pets: atFacility(companion, "pet-yard"),
  shinobiTiles: atFacility(combat, "card-hall"),
  eventPetBattle: companion,
  eventTiles: combat,
  dungeon: frontier,
  hunting: frontier,
  tavern: atFacility(civic, "tavern"),
  hallOfLegends: archive,
  shinobiCouncil: { ...town, artwork: "/ui/menu-v1/council.webp" },
  userHub: archive,
  userView: archive,
  pvpBattle: combat,
  hollowGateShrine: frontier,
  catacombs: frontier,
  hollowGateTiles: frontier,
  endlessTower: combat,
  battleTowers: combat,
  echoesOfWar: combat,
  weeklyBoss: frontier,
  villageWar: frontier,
  villageWarMap: frontier,
  tilecardsDuel: combat,
  sectorCard: combat,
  sectorPet: companion,
  sectorGarrison: combat,
  clanWarPet: companion,
  clanWar2v2: combat,
  cardClashFreePlay: atFacility(combat, "card-hall"),
  guides: archive,
  messages: civic,
};
