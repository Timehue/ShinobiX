import type { CSSProperties } from "react";
import roleDefender from "../assets/roles/role-defender.webp";
import roleTracker from "../assets/roles/role-tracker.webp";
import roleAssassin from "../assets/roles/role-assassin.webp";
import roleSage from "../assets/roles/role-sage.webp";
import elementEarth from "../assets/elements/element-earth.webp";
import elementFire from "../assets/elements/element-fire.webp";
import elementLightning from "../assets/elements/element-lightning.webp";
import elementWater from "../assets/elements/element-water.webp";
import elementWind from "../assets/elements/element-wind.webp";
import biomeForest from "../assets/towers/arena-floor-forest.webp";
import biomeSnow from "../assets/towers/arena-floor-snow.webp";
import biomeVolcano from "../assets/towers/arena-floor-volcano.webp";
import biomeCentral from "../assets/towers/arena-floor-central.webp";
import biomeShadow from "../assets/towers/arena-floor-shadow.webp";
import professionHealer from "../assets/professions/healer.webp";
import professionVanguard from "../assets/professions/vanguard.webp";
import professionPetTamer from "../assets/professions/pettamer.webp";
import facilityTavern from "../assets/village-icons/tavern.webp";
import facilityArena from "../assets/village-icons/battle-arena.webp";
import facilityCardHall from "../assets/village-icons/card-hall.webp";
import facilityMissionHall from "../assets/village-icons/mission-hall.webp";
import facilityShop from "../assets/village-icons/shop.webp";
import facilityClanHall from "../assets/village-icons/clan-hall.webp";
import facilityCafeteria from "../assets/village-icons/cafeteria.webp";
import facilityTownHall from "../assets/village-icons/townhall.webp";
import facilityBank from "../assets/village-icons/bank.webp";
import facilityTraining from "../assets/village-icons/stat-training.webp";
import facilityUpgrades from "../assets/village-icons/village-upgrades-v1.webp";
import facilityHospital from "../assets/village-icons/hospital.webp";
import facilityWorldMap from "../assets/village-icons/world-map.webp";
import facilityStoryHall from "../assets/village-icons/story-hall.webp";
import facilityPetHome from "../assets/village-icons/pet-yard.webp";
import facilityCommunity from "../assets/village-icons/community.webp";
import facilityBlacksmith from "../assets/village-icons/blacksmith-anvil.webp";
import facilityLogbook from "../assets/village-icons/logbook.webp";
import facilityPremiumShop from "../assets/village-icons/premium-shop.webp";

export type GameArtIconKind = "vitality" | "attack" | "guard" | "speed" | "mission" | "ryo" | "fateShard" | "hollowShard" | "boneCharm"
    | "roleDefender" | "roleTracker" | "roleAssassin" | "roleSage"
    | "elementFire" | "elementWater" | "elementWind" | "elementEarth" | "elementLightning"
    | "biomeForest" | "biomeSnow" | "biomeVolcano" | "biomeCentral" | "biomeShadow"
    | "healer" | "vanguard" | "petTamer" | "tavern" | "arena" | "missionHall" | "cardHall"
    | "dice" | "crown" | "warning" | "shop" | "key" | "scroll" | "clanHall" | "rations"
    | "townHall" | "bank" | "training" | "upgrades" | "hospital" | "worldMap" | "storyHall"
    | "petHome" | "community" | "blacksmith" | "logbook" | "premiumShop"
    | "auraStone" | "reward" | "potion" | "gate" | "map" | "supply" | "event"
    | "mining" | "fishing" | "harvesting" | "woodcutting"
    | "clanMentor" | "clanRoster" | "clanBoss" | "clanBoost" | "clanExchange" | "clanNotices" | "clanChat";

const ART: Record<GameArtIconKind, string> = {
    vitality: "/ui/game-icons/vitality.webp",
    attack: "/ui/clan-missions/clan-mission-battle.webp",
    guard: "/ui/clan-missions/clan-mission-guard.webp",
    speed: "/ui/game-icons/speed.webp",
    mission: "/ui/clan-missions/clan-mission-mission.webp",
    ryo: "/ui/clan-missions/clan-mission-donation.webp",
    fateShard: "/item-elemental-shard.webp",
    hollowShard: "/ui/game-icons/hollow-shard.webp",
    boneCharm: "/ui/game-icons/bone-charm.webp",
    // Gathering emblems: painted to match the crossed-kunai hunt emblem
    // (attack) that they sit beside in the profile card's daily limits.
    mining: "/ui/game-icons/mining.webp",
    fishing: "/ui/game-icons/fishing.webp",
    harvesting: "/ui/game-icons/harvesting.webp",
    woodcutting: "/items/tool-basic-felling-axe-v1.webp",
    roleDefender, roleTracker, roleAssassin, roleSage,
    elementFire, elementWater, elementWind, elementEarth, elementLightning,
    biomeForest, biomeSnow, biomeVolcano, biomeCentral, biomeShadow,
    healer: professionHealer, vanguard: professionVanguard, petTamer: professionPetTamer,
    tavern: facilityTavern, arena: facilityArena, missionHall: facilityMissionHall, cardHall: facilityCardHall,
    dice: "/items/event-forged-die.webp", crown: "/items/ranked-seal-crown-v1.webp",
    warning: "/combat-vfx/debuff.webp", shop: facilityShop,
    key: "/items/item-hollow-gate-key-v1.webp",
    scroll: "/items/item-territory-control-scroll-v1.webp",
    clanHall: facilityClanHall, rations: facilityCafeteria,
    townHall: facilityTownHall, bank: facilityBank, training: facilityTraining,
    upgrades: facilityUpgrades,
    hospital: facilityHospital, worldMap: facilityWorldMap,
    storyHall: facilityStoryHall, petHome: facilityPetHome, community: facilityCommunity,
    blacksmith: facilityBlacksmith, logbook: facilityLogbook,
    premiumShop: facilityPremiumShop,
    auraStone: "/items/shop-aura-sphere-v1.webp",
    reward: "/items/village-supply-crate-v1.webp",
    potion: "/items/shop-rejuvenation-potion-v1.webp",
    gate: "/landmarks/shrine-hollowgate.webp",
    map: "/landmarks/trail-sign.webp",
    supply: "/items/village-supply-bundle-v1.webp",
    event: "/ui/clan-missions/clan-mission-raid.webp",
    clanMentor: "/ui/clan-icons/clan-mentor-v1.webp",
    clanRoster: "/ui/clan-icons/clan-roster-v1.webp",
    clanBoss: "/ui/clan-icons/clan-boss-v1.webp",
    clanBoost: "/ui/clan-icons/clan-boosts-v1.webp",
    clanExchange: "/ui/clan-icons/clan-exchange-v1.webp",
    clanNotices: "/ui/clan-icons/clan-notices-v1.webp",
    clanChat: "/ui/clan-icons/clan-chat-v1.webp",
};

// The sources above are full illustrations (256 px emblems, 1024 px profession
// art, a 512 px VFX sheet), but nearly every icon is drawn at 14-34 px. Up to 48
// px the icon uses its 96 px delivery copy instead, which is enough for 2x screens
// at 48 px. Regenerate the copies with scripts/gen-game-art-icon-variants.mjs.
const SMALL_ICON_MAX_PX = 48;

function gameArtIconSrc(kind: GameArtIconKind, requested: number | string = 20): string {
    // The shared glyph adapter defaults to inline text size. Keep its CSS
    // dimensions intact and use the same source as a small numeric icon.
    const size = requested === "1em" ? 20 : requested;
    return typeof size === "number" && size <= SMALL_ICON_MAX_PX ? `/ui/icon-96/${kind}.webp` : ART[kind];
}

// Not loading="lazy": these are small glyphs shared by URL, and a lazy icon
// inside an off-screen scroller (a tab strip, a card rail) is never fetched at
// all, which leaves a blank hole where an emoji used to always render.
export function GameArtIcon({ kind, size = 20, className, title, style }: { kind: GameArtIconKind; size?: number | string; className?: string; title?: string; style?: CSSProperties }) {
    return <img className={className} src={gameArtIconSrc(kind, size)} alt={title ?? ""} aria-hidden={title ? undefined : "true"} title={title} role={title ? "img" : undefined} width={size} height={size} decoding="async" style={{ width: size, height: size, objectFit: "contain", verticalAlign: "middle", flex: "0 0 auto", ...style }} />;
}

/** Old saves and authored events can supply a glyph or legacy abbreviation.
 * Never interpolate an unknown value into text or a URL. */
const legacyArt = new Map<string, GameArtIconKind>([
    ["AT", "attack"], ["PT", "petTamer"], ["HE", "healer"], ["MI", "mining"],
    ["FI", "elementFire"], ["WA", "elementWater"], ["WI", "elementWind"],
    ["EA", "elementEarth"], ["LI", "elementLightning"], ["LE", "biomeForest"],
    ["SN", "biomeSnow"], ["MO", "biomeShadow"], ["SR", "scroll"], ["DG", "gate"],
    ["📜", "scroll"], ["📖", "scroll"], ["⚔", "attack"], ["🛡", "guard"],
    ["🐾", "petTamer"], ["🏯", "clanHall"], ["🎴", "cardHall"], ["🔒", "key"],
    ["🗝", "key"], ["🏆", "crown"], ["👑", "crown"], ["🔥", "elementFire"],
    ["🌊", "elementWater"], ["⚡", "elementLightning"], ["🌪", "elementWind"],
    ["⛰", "elementEarth"], ["❄", "biomeSnow"], ["🌙", "biomeShadow"], ["🌿", "biomeForest"],
]);

export function DataIcon({ value, size = 20 }: { value?: string | null; size?: number }) {
    if (!value) return null;
    const kind = Object.hasOwn(ART, value) ? value as GameArtIconKind : legacyArt.get(value.replaceAll("\uFE0F", ""));
    return kind ? <GameArtIcon kind={kind} size={size} /> : null;
}
