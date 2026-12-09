import { VILLAGE_OUTSKIRTS } from "../../../shared/sector-geo";
import { sectorFloorImage } from "./sector-floor-layout";

/** Presentation board only; callers keep their existing gameplay sector. */
export function villageOuterTerritoryMapSector(villageName: string, virtualSector: number): number {
    return VILLAGE_OUTSKIRTS[villageName] ?? virtualSector;
}

/** Show the village compound to every visitor, independently of the virtual
 * sector retained by exploration and raid gameplay. */
export function villageOuterTerritoryMapUrl(villageName: string, virtualSector: number): string {
    const boardSector = villageOuterTerritoryMapSector(villageName, virtualSector);
    return sectorFloorImage(boardSector);
}
