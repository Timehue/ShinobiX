import { useEffect, type Dispatch, type SetStateAction } from "react";
import { isWalkableTile, nearestWalkableTile } from "../../../shared/sector-walk-mask";
import { sectorObstaclesOn, useSectorObstacles } from "./sector-presentation";

// Map consumers share the same flags as the small boot prefetch. Only a
// view that needs movement also needs the floor layouts and walk mask.
export * from "./sector-presentation";

export const safeSectorTile = (sector: number, tile: number) => nearestWalkableTile(sector, tile, sectorObstaclesOn());
export function useSectorTileGrounding(sector: number | null, tile: number, setTile: Dispatch<SetStateAction<number>>) {
    const obstacles = useSectorObstacles();
    useEffect(() => {
        if (sector === null) return;
        const safe = nearestWalkableTile(sector, tile, obstacles);
        if (safe !== tile) setTile(safe);
    }, [sector, tile, obstacles, setTile]);
    return obstacles;
}
export function stepSectorTile(sector: number, tile: number, key: string): number {
    const col = tile % 12, row = Math.floor(tile / 12);
    const next = key === "w" && row > 0 ? tile - 12 : key === "s" && row < 11 ? tile + 12
        : key === "a" && col > 0 ? tile - 1 : key === "d" && col < 11 ? tile + 1 : tile;
    return isWalkableTile(sector, next, sectorObstaclesOn()) ? next : tile;
}
