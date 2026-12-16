// Single source of truth for screen-navigation guards:
//   1. which screens can be restored as-is after a page refresh, and
//   2. which screens represent an in-progress fight you must not walk out of.
//
// Kept out of App.tsx (which is at its line-budget ceiling) so the routing and
// the navigation lock share one definition instead of drifting apart.

import type { Screen } from "../types/core";
import { isWildSector } from "../../../shared/sector-geo";
import { isCoastSector } from "../../../shared/world-maps";

export { isWildSector };

/** Out in the world on either map: a home wild sector, or a sector of the Unmapped Coast. */
export function isFieldSector(sector: number): boolean {
    return isWildSector(sector) || isCoastSector(sector);
}

// ─── Refresh-restore routing ────────────────────────────────────────────────
//
// Hub/lobby screens that render correctly from the LOADED SAVE ALONE after a
// refresh — safe to deep-link to (URL hash) and to restore from lastScreen.v1.
// Anything NOT here is transient or session-bound; on reload its dedicated
// recovery path restores a sealed server session or routes to a safe parent.
export const DEEP_LINKABLE_SCREENS: ReadonlySet<Screen> = new Set<Screen>([
    "village", "profile", "settings", "inventory", "logbook", "training",
    "jutsuTraining", "missions", "bloodlineMaker", "clan", "worldMap", "worldCrisis", "townHall",
    "bank", "shop", "premiumShop", "grandMarketplace", "hospital", "cafeteria", "storyHall",
    "centralHub", "home", "villageHome", "pets", "petLadder", "hunting", "tavern", "hallOfLegends", "shinobiCouncil",
    "messages", "professions", "villageWarMap",
    // Added: safe, save-only hub screens that previously fell through to the
    // village on refresh (the reported "refresh dumps me to the village" bug).
    "guides", "shinobiTiles", "sunscarFestival",
    "dojoCircuit",
    // Echoes of War renders its whole ladder from the save alone; an
    // interrupted Showdown resumes through its sessionStorage pointer, which
    // the screen tolerates missing.
    "echoesOfWar",
    // The Catacombs party and run live on the server (api/catacombs); the
    // screen reads them again on mount, so a refresh returns to the same run.
    "catacombs",
]);

// Screens we restore on refresh: the deep-linkable hubs plus the Arena
// lobby/district family, which is presentation-only after the local combat
// retirement. Live fights recover through their sealed session hosts, never by
// restoring combat state into these lobbies.
export const RESTORABLE_SCREENS: ReadonlySet<Screen> = new Set<Screen>([
    ...DEEP_LINKABLE_SCREENS,
    "arena", "battleArena", "arenaDistrict", "userHub",
    // Battle Towers resumes from the SERVER session on refresh: the run lives in
    // tower:<runId> and the screen re-fetches it by id (see hasActiveTowerFight +
    // BattleTowers' resume effect). So it's safe to restore the screen — the fight
    // is rehydrated from the server, not reconstructed from lost React state.
    // (NOT in DEEP_LINKABLE_SCREENS — an in-fight URL shouldn't be shareable.)
    "battleTowers",
    // Pet Showdown follows the Battle Towers precedent: the fight lives in a
    // SERVER session (pet:showdown:<player>:<id>, 45-min TTL) and the screen
    // re-fetches it by id on mount, so restoring the screen re-enters the live
    // fight instead of reconstructing lost React state. Without this entry the
    // allowlist rejection is what dumped a mid-fight reload in the village.
    "petShowdown",
    // Lobbies and server-sealed encounters that render from the save alone (or
    // from a sessionStorage stash that survives a reload and is handled when
    // missing). Before these were listed, a refresh on any of them fell through
    // to the village — i.e. teleported the player home out of the world.
    "weeklyBoss", "villageWar", "endlessTower", "petArena", "petColiseum", "firstPact",
    "cardClashFreePlay", "clanWarPet", "tilecardsDuel",
    "sectorCard", "sectorPet", "sectorGarrison", "storyBoss",
    // Clan War 2v2 reads the same sessionStorage handoff as clanWarPet and
    // tilecardsDuel, and its entry is idempotent — all four members call the
    // same start, so a reload re-enters the live fight rather than rebuilding
    // lost React state. Without this entry a mid-fight refresh dropped the
    // player in the village while their three teammates fought on.
    "clanWar2v2",
]);

// Screens that only exist around ephemeral React state (a viewed profile, a
// battle-log id, a pending encounter). On a refresh they cannot render, so we
// return to the screen they were opened FROM — never to the village, which
// would move the player out of the world.
export const TRANSIENT_SCREEN_PARENT: Readonly<Partial<Record<Screen, Screen>>> = {
    pvpBattle: "worldMap",
    eventPetBattle: "worldMap",
    eventTiles: "worldMap",
    userView: "userHub",
    battleLog: "profile",
};

// ─── Location ──────────────────────────────────────────────────────────────
//
// Your SECTOR is where you are in the world; the SCREEN is just the panel you
// are looking at. Opening the inventory / profile / pets / messages from a wild
// sector must not move you — you stay present (and attackable) where you
// stand. Only walking into a town resets the sector to 0: the village and
// Central hubs (entered explicitly from the map or the "← Village" button) and
// the hospital (you were carried there).
export const TOWN_SCREENS: ReadonlySet<Screen> = new Set<Screen>(["village", "centralHub", "hospital"]);

export type TownFacilityStop = { player: string; sector: number; clan?: string; screen: Screen };
export function atTownStop(stop: TownFacilityStop | null, screen: Screen, player: { name: string; clan?: string; hospitalized?: boolean } | null, sector: number) {
    return !!stop && !!player && !player.hospitalized && stop.player === player.name && stop.clan === player.clan && stop.sector === sector && stop.screen === screen;
}

export function screenResetsSector(screen: Screen, visitingTownHospital = false): boolean {
    return TOWN_SCREENS.has(screen) && !(screen === "hospital" && visitingTownHospital);
}

/** Where a player lands when no screen can be restored: the world if they are in it, else town. */
export function safeFallbackScreen(inWildSector: boolean): Screen {
    return inWildSector ? "worldMap" : "village";
}

// An active Hollow Gate run is the strongest restore signal. Older builds sent
// Gate encounters through Battle Towers, so that breadcrumb must not strand an
// upgraded player in the retired combat mode.
export function restoreScreenForSave(
    persisted: Screen | null,
    inHollowGateRun: boolean,
    hospitalized = false,
    inDungeonRun = false,
    inWildSector = false,
    inWorldTravel = false,
): Screen {
    // Hospital admission is stronger than a bookmarked/last-visited hub and
    // than a stale dungeon breadcrumb. Admitted HP intentionally does not
    // regenerate, so restoring anywhere else strands the player at zero HP.
    if (hospitalized) return "hospital";
    if (inHollowGateRun) return "hollowGateShrine";
    if (inDungeonRun) return "dungeon";
    // A resumed journey stays on its map, even from town or a village bookmark.
    if (inWorldTravel) return "worldMap";
    // Stale town bookmarks cannot move a field character without a journey.
    if (persisted && TOWN_SCREENS.has(persisted) && inWildSector) return "worldMap";
    if (persisted && RESTORABLE_SCREENS.has(persisted)) return persisted;
    const parent = persisted ? TRANSIENT_SCREEN_PARENT[persisted] : undefined;
    if (parent) return parent;
    return safeFallbackScreen(inWildSector);
}

/**
 * Keep a newly-settled or remotely-loaded admission on the Hospital screen.
 * An unresolved battle wins precedence until its terminal state has landed;
 * the next render then redirects without every PvE host duplicating routing.
 */
export function shouldRedirectToHospital(
    hospitalized: boolean,
    screen: Screen,
    unresolvedBattle: boolean,
): boolean {
    return hospitalized && screen !== "hospital" && !unresolvedBattle;
}

export function isHospitalNavigationBlocked(hospitalized: boolean, screen: Screen, nextScreen: Screen): boolean {
    return hospitalized && screen === "hospital" && nextScreen !== "hospital";
}

// ─── Battle screens (navigation lock) ───────────────────────────────────────
//
// Screens that are battle-only, session hosts, or retained compatibility
// routing surfaces. `arena` is now lobby-only; `petArena` still has both lobby
// and fight states, so the runtime guard gates mixed screens on explicit state.
// Used by App-level battle-flow effects as the broad catalog, while
// isUnresolvedBattle() below decides whether a mixed lobby/fight screen is
// actively locked.
export const BATTLE_SCREENS: ReadonlySet<Screen> = new Set<Screen>([
    "pvpBattle", "petArena", "petShowdown", "petColiseum", "petLadder", "arena", "storyBoss", "weeklyBoss", "villageWar",
    "hollowGateShrine", "hollowGateTiles", "endlessTower", "dungeon", "eventTiles",
    "eventPetBattle", "tilecardsDuel", "sectorCard", "cardClashFreePlay", "battleTowers",
    "clanWar2v2", "firstPact",
    // The Sector War garrison assault: a live Solo-PvE fight, battle-only like
    // the card table above. Without it the nav bar, Back and a story trigger
    // could all unmount an assault mid-fight.
    "sectorGarrison",
]);

// Battle Towers has no server BattleLockKeeper — the run lives in tower:<runId>
// and a refresh RESUMES it (the screen is restorable and re-fetches the session
// by id). The combined BattleTowers screen stores the active runId under this key
// while a fight is on the board, so its presence doubles as the "in a fight"
// signal the nav lock reads here; the lobby state leaves it unset. The event is
// same-tab reactivity for App's ref-backed guard (`storage` only fires in other
// documents), and is dispatched synchronously after every Tower-owned write.
export const TOWER_RUN_KEY = "shinobix:towerRunId";
export const TOWER_RECOVERY_RUN_KEY = "shinobix:towerRecoveryRunId:v1";
const TOWER_RUN_STATUS_KEY = "shinobix:towerRunStatus:v1";
export const TOWER_FIGHT_STATE_EVENT = "shinobix:tower-fight-state";
export const TOWER_PVP_RUN_PREFIX = "pvp:";

export function setTowerFightRunId(runId: string | null): void {
    try {
        if (runId) localStorage.setItem(TOWER_RUN_KEY, runId);
        else localStorage.removeItem(TOWER_RUN_KEY);
    } catch { /* storage disabled */ }
    if (typeof window !== "undefined") window.dispatchEvent(new Event(TOWER_FIGHT_STATE_EVENT));
}

/** Display-only hint. The server still authenticates and restores the run. */
export function setTowerRunStatus(runId: string | null, status?: "active" | "done"): void {
    try {
        if (runId && status) localStorage.setItem(TOWER_RUN_STATUS_KEY, status + ":" + runId);
        else localStorage.removeItem(TOWER_RUN_STATUS_KEY);
    } catch { /* storage disabled */ }
}

export function towerRunStatus(): "active" | "done" | null {
    try {
        const run = localStorage.getItem(TOWER_RECOVERY_RUN_KEY);
        const hint = localStorage.getItem(TOWER_RUN_STATUS_KEY);
        const activeRun = towerFightRunKey();
        if (!run || (activeRun && activeRun !== run)) return null;
        if (hint === "done:" + run) return "done";
        if (hint === "active:" + run && activeRun === run) return "active";
    } catch { /* storage disabled */ }
    return null;
}

export function setTowerPvpMatchId(matchId: string | null): void {
    setTowerFightRunId(matchId ? `${TOWER_PVP_RUN_PREFIX}${matchId}` : null);
}

export function towerPvpMatchIdFromRunKey(value: string | null | undefined): string | null {
    if (!value?.startsWith(TOWER_PVP_RUN_PREFIX)) return null;
    const matchId = value.slice(TOWER_PVP_RUN_PREFIX.length);
    return /^tpvp-[a-f0-9]{32}$/i.test(matchId) ? matchId : null;
}
/**
 * True when the stored run key names a live Team Arena 2v2.
 *
 * The Battle Arena uses this only to decide WHICH TAB opens first, never to
 * reconstruct a fight: the match itself is re-entered from authoritative
 * presence, so a stale key can pick a tab but can never fabricate a board.
 * It lives here because this module owns TOWER_RUN_KEY — a lobby reading the
 * raw key would be exactly the "browser storage as combat authority" pattern
 * Arena.authority.test.ts forbids.
 */
export function hasActiveTeamArenaMatch(): boolean {
    try {
        return towerPvpMatchIdFromRunKey(localStorage.getItem(TOWER_RUN_KEY)) !== null;
    } catch {
        return false;
    }
}

export function hasActiveTowerFight(): boolean {
    return !!towerFightRunKey();
}

/** The stored Tower run key, or null. Notifications read its prefix to find the host. */
export function towerFightRunKey(): string | null {
    try {
        return localStorage.getItem(TOWER_RUN_KEY);
    } catch {
        return null;
    }
}

// A screen that hosts its sealed fight in its OWN state, where App's guard
// signals cannot see it — the Weekly Boss screen is a tracker until a fight
// mounts on it. The screen announces the fight here, and the nav lock reads it
// for THAT screen only, so a stale flag can never trap a player elsewhere.
// Same same-tab event pattern as TOWER_FIGHT_STATE_EVENT: App's ref-backed guard
// re-reads on the event, since mounting a fight changes none of its inputs.
// Nothing is persisted: the fight state it mirrors does not survive a reload
// either, and the screen's recovery button resumes the server session.
export const SCREEN_FIGHT_STATE_EVENT = "shinobix:screen-fight-state";
/** Screens that host a fight in their own state: the Weekly Boss tracker and the
 * Card Hall, whose live AI showdown forfeits when left. */
export const SCREEN_FIGHT_HOSTS: ReadonlySet<Screen> = new Set<Screen>(["weeklyBoss", "shinobiTiles", "arenaDistrict", "catacombs"]);
const screensWithLiveFight = new Set<Screen>();

export function setScreenFightActive(screen: Screen, active: boolean): void {
    const had = screensWithLiveFight.has(screen);
    if (active) screensWithLiveFight.add(screen);
    else screensWithLiveFight.delete(screen);
    if (had !== active && typeof window !== "undefined") window.dispatchEvent(new Event(SCREEN_FIGHT_STATE_EVENT));
}

export function hasLiveScreenFight(screen: Screen): boolean {
    return screensWithLiveFight.has(screen);
}

// Runtime signals (all App-level state) the navigation lock reads to decide
// whether the player is currently committed to an unresolved fight. Kept as a
// plain bag so navigate()/goBack() pass a snapshot and the decision lives here.
export interface BattleGuardSignals {
    screen: Screen;
    raidBattleKind: string;            // "none" | "raidAi" | "raidPlayer" | "defense"
    pvpBattleId: string | null;        // tactical PvP server session
    pvpBattleResolved?: boolean;       // result screen is showing; safe to leave
    endlessBattleActive: boolean;      // server-owned Endless fight over its lobby
    pendingArenaStoryBattle: boolean;  // pre-cutover routing breadcrumb; boot retires it
    pendingEventEncounter: boolean;    // event card / pet battle
    activeDungeonEvent: boolean;       // dungeon run in progress
    hollowGateTileGameActive: boolean; // hollow-gate tile seal
    pendingPetBattle: boolean;         // pet PvP just accepted (partial — see note)
    arenaBattleActive: boolean;        // retired compatibility slot; App supplies false
    petBattleActive: boolean;          // lifted from PetArena: pet sim in progress
    missionBattleActive: boolean;      // lifted from Missions: server-owned MissionArenaFight
}

// True when the player must NOT be allowed to navigate away (they can only
// Forfeit, which applies the loss). Battle screens mostly drive their OWN exits
// via raw setScreen, so this primarily blocks the global nav/travel bar.
// Screen-gated so a stale lock can never trap a player on a hub screen, and so
// the arena/pet lobbies (no fight in flight) stay freely navigable.
export function isUnresolvedBattle(s: BattleGuardSignals): boolean {
    if (s.raidBattleKind !== "none") return true; // mission raid / human raid / defense
    switch (s.screen) {
        case "missions":
            return s.missionBattleActive;
        case "arena":
        case "battleArena":
        case "arenaDistrict":
            // Arena District also hosts sealed tournament fights. Its recovered
            // lease blocks interruptions before the battle panel has mounted.
            // The old local Arena reducer is retired. Its unowned compatibility
            // marker can outlive a completed fight/reload; it cannot lock these
            // lobbies. Sealed portal hosts supply App's separate presence guard.
            // The remaining Hollow Gate card marker belongs to its own screen.
            return s.arenaBattleActive || (s.screen === 'arenaDistrict' && (hasLiveScreenFight('arenaDistrict') || hasActiveTowerFight()))
                || s.endlessBattleActive || s.pendingArenaStoryBattle;
        case "pvpBattle":
            return !!s.pvpBattleId && !s.pvpBattleResolved;
        case "petArena":
            return s.petBattleActive || s.pendingPetBattle;
        case "petLadder":
            return s.petBattleActive;
        case "petShowdown":
        case "petColiseum":
            // Showdown lifts the same signal PetArena does: true only while a
            // server session is unresolved. A road challenger also carries a
            // pending selector while the server is minting its session.
            return s.petBattleActive || (s.screen === "petColiseum" && s.pendingPetBattle);
        case "firstPact":
            // The overworld is freely explorable; only its embedded, sealed
            // four-pet tournament battle commits the player to the arena.
            return s.petBattleActive;
        case "endlessTower":
            return s.endlessBattleActive;
        case "storyBoss":          // battle-only screen, no lobby
        case "tilecardsDuel":      // clan-war card duel, battle-only
        case "sectorCard":         // sector-war card battle, battle-only
        case "sectorGarrison":     // sector-war garrison assault, battle-only (its own exits leave it)
        case "cardClashFreePlay":  // free-play PvP card duel, battle-only
        case "clanWar2v2":         // clan-war 2v2, battle-only: teammates fight on
        case "hollowGateShrine":   // dungeon MAP: no retreat — exit only via the
                                   // in-map Leave tile or death (both setScreen
                                   // directly, bypassing the nav lock). Without
                                   // this, players walked out → hospital → healed
                                   // → resumed the run free, voiding the no-heal rule.
            return true;
        case "eventTiles":
        case "eventPetBattle":
            return s.pendingEventEncounter;
        case "hollowGateTiles":
            return s.hollowGateTileGameActive;
        case "dungeon":
            return s.activeDungeonEvent;
        case "battleTowers":       // squad tower: lobby is free, an on-board fight isn't
            return hasActiveTowerFight();
        case "worldCrisis":        // level-80 crisis hosts sealed Tower and Showdown fronts
            return hasActiveTowerFight();
        case "weeklyBoss":         // tracker is free; the boss fight mounted on it is not.
                                   // Walking out through the menus used to leave the run
                                   // to lapse — the attempt spent, the damage unbanked.
            return hasLiveScreenFight("weeklyBoss");
        case "catacombs":          // walking the floors is free; a boss fight opened on it is not.
            return hasLiveScreenFight("catacombs");
        case "shinobiTiles":       // Card Hall is free; a live AI showdown on it is not.
                                   // Its own exits forfeit it (a loss), like the PvP
                                   // card duel screens above.
            return hasLiveScreenFight("shinobiTiles");
        default:
            return false;
    }
}
