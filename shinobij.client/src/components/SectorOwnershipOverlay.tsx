/*
 * Sector-ownership overlay for the world map (Village War Map, §10.2 / §10.3).
 * A pointer-events:none layer planted over the existing sector markers: each
 * owned war-sector gets the holder's banner standee rising above its marker plus
 * an accent claim-ring at the base, and sectors with an active siege pulse so the
 * front line reads at a glance. Central (>= 56) and Death's Gate (99) are neutral,
 * unclaimable landmarks and never get a banner. Cinderhold's block (67-74) sits
 * past 56 but is village land: a sector of it a player village captures flies
 * that village's banner, and a sector Cinderhold captures flies Cinderhold's.
 *
 * Flag-gated by the CALLER (isVillageWarMapEnabled) — inert otherwise, and the
 * prior atlas war-overlay was removed for clutter, so this only paints when the
 * War-Map mode is on. Reads the server war-map view for the home-sector ownership
 * map + active contests, then overrides each sector with the local territory
 * cache so a CAPTURED sector shows the conqueror's banner (the plan's "captured
 * sector shows the conqueror's banner"). isLowEndMobile() drops the glow/pulse FX.
 *
 * Self-contained: WorldMap passes its sectorPoints (the same %-coords its markers
 * use) and renders <SectorOwnershipOverlay> inside .anime-world-map. No new war
 * engine — pure view over the existing server state.
 */
import { useEffect, useState, type CSSProperties } from "react";
import "../styles/village-war-map-skin.css";
import { fetchWarMap, villageAccent } from "../lib/village-war-map";
import { loadSectorTerritory } from "../lib/world-state";
import { visiblePoll } from "../lib/poll";
import { HOME_SECTORS } from "../data/war-map-sectors";
import { isLowEndMobile } from "../lib/device-tier";
import { WorldMapPin } from "./WorldMapPin";
import ashenBanner from "../assets/village-war/owned-sector-ashenleaf.webp";
import frostBanner from "../assets/village-war/owned-sector-frostfang.webp";
import moonBanner from "../assets/village-war/owned-sector-moonshadow.webp";
import stormBanner from "../assets/village-war/owned-sector-stormveil.webp";
import cinderBanner from "../assets/village-war/owned-sector-cinderhold.webp";
import { NPC_HOME_SECTORS, NPC_VILLAGE, isNpcHomeSector } from "../../../shared/npc-village";

// village display name -> planted-banner asset (the four §13 markers, and
// Cinderhold's: both sides capture land in its wars, so a sector it takes
// flies its banner).
const BANNER_BY_VILLAGE: Record<string, string> = {
    "Ashen Leaf Village": ashenBanner,
    "Frostfang Village": frostBanner,
    "Moonshadow Village": moonBanner,
    "Stormveil Village": stormBanner,
    [NPC_VILLAGE]: cinderBanner,
};

type SectorPoint = { id: number; x: number; y: number };

/** Base ownership = each village's static home sectors (the client mirror, so it
 *  works with no server), overridden by any captured sector from the local
 *  territory cache so a flipped sector flies the conqueror's banner. */
function readOwners(): Map<number, string> {
    const owners = new Map<number, string>();
    for (const [village, sectors] of Object.entries(HOME_SECTORS)) {
        for (const s of sectors) owners.set(s, village);
    }
    for (const s of [...owners.keys()]) {
        const owner = loadSectorTerritory(s).ownerVillage;
        if (owner) owners.set(s, owner);
    }
    // Cinderhold's own block flies a banner only once a player village has
    // taken a sector of it: its eight pins sit too close together on the volcano
    // for a standee on each (they cover each other's numbers).
    for (const s of NPC_HOME_SECTORS) {
        const owner = loadSectorTerritory(s).ownerVillage;
        if (owner && owner !== NPC_VILLAGE) owners.set(s, owner);
    }
    return owners;
}

function sameOwners(a: ReadonlyMap<number, string>, b: ReadonlyMap<number, string>): boolean {
    return a.size === b.size && [...a].every(([sector, village]) => b.get(sector) === village);
}

/** Banners re-read the LOCAL territory cache (the world map's own polls keep
 *  it current), so this costs no request. */
const OWNER_REFRESH_MS = 30_000;
/** Siege pulses come from the War Map aggregator, a territory scan on the
 *  server: this overlay is on the main world map for every player, so it asks
 *  rarely. A siege runs 72 hours; a pulse that lags two minutes is fine. */
const SIEGE_REFRESH_MS = 120_000;

export function SectorOwnershipOverlay({ sectorPoints, counterScalePins = false }: { sectorPoints: readonly SectorPoint[]; counterScalePins?: boolean }) {
    const [ownerBySector, setOwnerBySector] = useState(readOwners);
    // Active sieges drive the pulse — best-effort from the server; simply absent when
    // the war feature is off server-side (the ownership banners still show).
    const [contested, setContested] = useState<Set<number>>(new Set());
    // Both used to be read once at mount, so a sector captured, or a siege
    // opened or settled, while the map stayed open kept its old banner and
    // pulse until the player left and came back.
    useEffect(() => visiblePoll(() => {
        const owners = readOwners();
        setOwnerBySector((prev) => (sameOwners(prev, owners) ? prev : owners));
    }, OWNER_REFRESH_MS), []);
    useEffect(() => {
        let alive = true;
        const stop = visiblePoll(() => fetchWarMap()
            .then((view) => { if (alive && view.enabled) setContested(new Set(view.contests.map((c) => c.sector))); })
            .catch(() => { /* no live sieges available */ }), SIEGE_REFRESH_MS, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, []);

    if (ownerBySector.size === 0) return null;
    const lite = isLowEndMobile();
    const pointById = new Map(sectorPoints.map((p) => [p.id, p] as const));

    return (
        <div className="vw-owner-overlay" aria-hidden="true">
            {[...ownerBySector.entries()].map(([sector, village]) => {
                const p = pointById.get(sector);
                // Skip the neutral central keep (>= 56) and Death's Gate (99);
                // Cinderhold's block (67-74) sits past 56 but is village land
                // (listed in readOwners only when a player village holds it).
                if (!p || (sector >= 56 && !isNpcHomeSector(sector)) || sector === 99) return null;
                const banner = BANNER_BY_VILLAGE[village];
                if (!banner) return null;
                // A siege is information, so `lite` (weak phones and Reduce Motion)
                // keeps the contested class and gets a static ring instead of the pulse.
                const isContested = contested.has(sector);
                return (
                    <WorldMapPin key={sector} active={counterScalePins} x={p.x} y={p.y} layer={0}>
                    <div
                        key={sector}
                        data-sector={sector}
                        className={"vw-sector-claim" + (isContested ? " contested" : "") + (lite ? " lite" : "")}
                        style={{ left: `${p.x}%`, top: `${p.y}%`, "--vw-accent": villageAccent(village) } as CSSProperties}
                        title={`${village} territory, Sector ${sector}${contested.has(sector) ? " (under siege)" : ""}`}
                    >
                        <span className="vw-claim-ring" />
                        <img className="vw-banner" src={banner} alt="" draggable={false} />
                    </div>
                    </WorldMapPin>
                );
            })}
        </div>
    );
}
