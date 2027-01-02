/*
 * One-shot "return to sector" latch, shared between the World Map and the rest
 * of the app.
 *
 * WorldMap's exploreSector() sets this to the explored sector right before it
 * drops the player into an ambush fight, so that WINNING returns the player to
 * the sector they were exploring (the World Map consumes it on its next mount).
 *
 * It must NOT survive a knockout. A KO routes the player to the hospital instead
 * of straight back to the map, so the latch would otherwise still be set the
 * next time they hit "Travel" — dumping them right back into the sector they
 * were just knocked out in. The Hospital screen clears it on entry to prevent
 * that. Module scope so it survives WorldMap's unmount/remount during a battle.
 */
import { isWildSector } from "./screen-guards";
import { isPlayableWildSector } from "../../../shared/sector-geo";

let pendingSectorReopen: number | null = null;
let pendingSectorTravel: { owner: string; sector: number } | null = null;

/** An explicit destination must survive App's ordinary current-sector reopen. */
export function setSectorTravelIntent(playerName: string, sector: number) {
    const owner = playerName.trim().toLowerCase();
    pendingSectorTravel = owner && isPlayableWildSector(sector) ? { owner, sector } : null;
}

/** Whether a trip is waiting for the World Map to start it. Reads without consuming. */
export function hasSectorTravelIntent(playerName: string): boolean {
    return pendingSectorTravel !== null && pendingSectorTravel.owner === playerName.trim().toLowerCase();
}

export function takeSectorTravelIntent(playerName: string): number | null {
    const intent = pendingSectorTravel;
    pendingSectorTravel = null;
    return intent?.owner === playerName.trim().toLowerCase() ? intent.sector : null;
}

export function setSectorReopen(sector: number | null) {
    pendingSectorReopen = sector;
}
// Read-and-clear: WorldMap calls this on mount to reopen the sector exactly once.
export function takeSectorReopen(): number | null {
    const sector = pendingSectorReopen;
    pendingSectorReopen = null;
    return sector;
}

export function clearSectorReopen() {
    pendingSectorReopen = null;
    pendingSectorTravel = null;
}

/**
 * Preserve the field detail for ordinary Travel, but let an explicit global-map action opt out.
 *
 * `returningFromFight`: a sealed AI fight is an overlay, so the screen under it
 * is still "worldMap" when it closes. Without this flag that close read as "open
 * the map from the map" and remounted onto the overview, dropping the player out
 * of the sector they had just fought in. The tile itself survives in
 * presence-store, so reopening the sector puts them back on the same spot.
 */
export function worldMapReopenTarget(screen: string, sector: number, overview = false, returningFromFight = false): number | null {
    return !overview && (returningFromFight || screen !== "worldMap") && isWildSector(sector) ? sector : null;
}

/*
 * Non-consuming read, for deciding WHERE in the sector to put the player.
 *
 * WorldMap's `sectorPlayerPos` is a useState initializer, which runs during the
 * first render — before the mount effect that calls takeSectorReopen(). So the
 * tile decision cannot use the read-and-clear without stealing the latch from
 * the effect that reopens the sector. Peek there, take here.
 */
export function peekSectorReopen(): number | null {
    return pendingSectorReopen;
}

/*
 * One-shot "did the page reload straight into a sector" signal.
 *
 * The World Map's open-sector state (selectedSector) is ephemeral React state, so
 * a browser refresh otherwise drops the player back on the world overview even
 * though they were standing inside a sector. WorldMap calls this on mount: it
 * returns true exactly once per page load, and ONLY when that load was a real
 * browser reload (or a non-cached back/forward) rather than a fresh in-app
 * navigation. Consumed on the first call so a later in-session trip to the map
 * still opens on the overview. The caller additionally gates on currentSector
 * being a real explorable sector, so a hub refresh (currentSector reset to 0)
 * never reopens anything.
 */
let reloadReopenConsumed = false;
function navigationWasReload(): boolean {
    try {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        return !!nav && (nav.type === "reload" || nav.type === "back_forward");
    } catch {
        return false;
    }
}
export function consumeReloadIntoSector(): boolean {
    if (reloadReopenConsumed) return false;
    reloadReopenConsumed = true;
    return navigationWasReload();
}

/*
 * Non-consuming read of the same signal, for deciding WHERE in the sector to
 * put the player on that first mount — WorldMap's `sectorPlayerPos` initializer
 * runs before the mount effect that consumes the reload. The board position is
 * then the tile the server persisted for the last settled arrival
 * (`currentTile`, hydrated into presence-store at boot) rather than the grid
 * centre. True only until the reload has been consumed.
 */
export function peekReloadIntoSector(): boolean {
    return !reloadReopenConsumed && navigationWasReload();
}
